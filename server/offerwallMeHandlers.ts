import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

type AuthRequest = Request & { user?: { id: string } };
const PUBLIC_KEY_ENV = 'OFFERWALL_ME_API';
const LEGACY_PUBLIC_KEY_ENV = 'OFFERWALL_ME_PUBLIC_KEY';
const SECRET_ENV = 'OFFERWALL_ME_SECRET';
const WALL_BASE_URL = 'https://offerwall.me/offerwall';

function readField(req: Request, key: string): string {
  const value = req.body?.[key] !== undefined ? req.body[key] : req.query[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}
function safeEqualHex(expected: string, received: string): boolean {
  if (!/^[a-f0-9]{32}$/i.test(received)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(received, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function normalizeCurrency(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/\s*[-–—]\s*/g, '-').trim().toUpperCase();
}
function safePayload(input: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...input };
  for (const key of Object.keys(copy)) if (/signature|secret|token|authorization|bearer/i.test(key)) copy[key] = '[REDACTED]';
  return copy;
}

export function createOfferwallMeHandlers(deps: {
  getAdminClient: () => SupabaseClient;
  onRewardCredited?: (info: { userId: string; amountYer: string; offerName: string }) => Promise<void>;
  onPostbackError?: (info: { reason: string; transactionId?: string; userId?: string }) => Promise<void>;
}) {
  const getOfferWallUrl = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id;
      const publicKey = (process.env[PUBLIC_KEY_ENV] || process.env[LEGACY_PUBLIC_KEY_ENV] || '').trim();
      const secret = (process.env[SECRET_ENV] || '').trim();
      if (!userId) return res.status(401).json({ error: 'جلسة الدخول مطلوبة.' });
      if (!publicKey || !secret) return res.status(503).json({ error: 'إعداد Offerwall.me غير مكتمل على الخادم.' });
      const expires = String(Math.floor(Date.now() / 1000) + 3600);
      const message = ['offerwall-user-v1', publicKey, userId, expires].join('\n');
      const signature = crypto.createHmac('sha256', secret).update(message, 'utf8').digest('hex');
      const url = new URL(WALL_BASE_URL + '/' + encodeURIComponent(publicKey) + '/' + encodeURIComponent(userId));
      url.searchParams.set('identityExpires', expires);
      url.searchParams.set('identitySignature', signature);
      return res.json({ offerWallUrl: url.toString(), userId, expiresAt: Number(expires) });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || 'تعذر إنشاء رابط Offerwall.me.' });
    }
  };

  const getRewards = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: 'جلسة الدخول مطلوبة.' });
      const { data, error } = await deps.getAdminClient().from('offerwall_me_postbacks')
        .select('id,transaction_id,status,offer_name,offer_type,reward_amount,reward_name,ledger_transaction_id,created_at')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      const rows = data || [];
      const credited = rows.filter((row: any) => row.status === 'credited');
      const reversed = rows.filter((row: any) => row.status === 'reversed');
      const total = credited.reduce((sum: number, row: any) => sum + Number(row.reward_amount || 0), 0)
        - reversed.reduce((sum: number, row: any) => sum + Number(row.reward_amount || 0), 0);
      return res.json({ rewards: rows, summary: {
        totalYerCredited: Number(total.toFixed(6)), offersCount: credited.length, reversedCount: reversed.length,
      } });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || 'تعذر تحميل سجل Offerwall.me.' });
    }
  };

  const handlePostback = async (req: Request, res: Response) => {
    let transactionId = '';
    let userId = '';
    try {
      const secret = (process.env[SECRET_ENV] || '').trim();
      if (!secret) return res.status(503).send('CONFIGURATION_ERROR');
      userId = readField(req, 'subId');
      transactionId = readField(req, 'transId');
      const reward = readField(req, 'reward');
      const statusRaw = readField(req, 'status');
      const status = statusRaw === '1' ? 'credited' : statusRaw === '2' ? 'reversed' : '';
      const signature = readField(req, 'signature').toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) return res.status(400).send('INVALID_USER');
      if (!transactionId || transactionId.length > 200 || !/^\d{1,18}(?:\.\d{1,6})?$/.test(reward) || Number(reward) <= 0 || !status) {
        return res.status(400).send('INVALID_POSTBACK');
      }
      const currency = normalizeCurrency(readField(req, 'reward_name'));
      if (!['REAL YEMENI', 'REAL YEMENI-ريال يمني', 'YER', 'YEMENI RIAL', 'ريال يمني', 'الريال اليمني', 'ر.ي', 'ر.ي.'].includes(currency)) {
        return res.status(400).send('UNSUPPORTED_CURRENCY');
      }
      // Offerwall.me postback signature: MD5(subId + transId + reward + private secret).
      const expected = crypto.createHash('md5').update(userId + transactionId + reward + secret, 'utf8').digest('hex');
      if (!safeEqualHex(expected, signature)) return res.status(403).send('INVALID_SIGNATURE');

      const offerName = readField(req, 'offer_name') || 'عرض Offerwall.me';
      const offerType = readField(req, 'offer_type') || null;
      const rewardValueRaw = readField(req, 'reward_value');
      const payoutRaw = readField(req, 'payout');
      const rewardValue = /^\d{1,12}(?:\.\d{1,8})?$/.test(rewardValueRaw) ? Number(rewardValueRaw) : null;
      const payoutUsd = /^\d{1,12}(?:\.\d{1,8})?$/.test(payoutRaw) ? Number(payoutRaw) : null;
      const amount = Number(reward);
      const payload = safePayload({
        subId: userId, transId: transactionId, reward, reward_name: currency, reward_value: rewardValueRaw,
        payout: payoutRaw, offer_name: offerName, offer_type: offerType, userIp: readField(req, 'userIp'),
        country: readField(req, 'country'), status: statusRaw,
      });
      const { data, error } = await deps.getAdminClient().rpc('process_offerwall_me_postback', {
        p_transaction_id: transactionId, p_user_id: userId, p_status: status,
        p_reward_amount: status === 'reversed' ? -amount : amount, p_reward_name: 'Real Yemeni',
        p_reward_value: rewardValue, p_payout_usd: payoutUsd, p_offer_name: offerName, p_offer_type: offerType,
        p_user_ip: readField(req, 'userIp') || null, p_country: readField(req, 'country') || null, p_payload: payload,
      });
      if (error) throw error;
      if (status === 'credited' && data?.duplicate !== true && deps.onRewardCredited) {
        try { await deps.onRewardCredited({ userId, amountYer: String(data.reward_amount_yer ?? amount), offerName }); } catch {}
      }
      return res.status(200).send('ok');
    } catch (error: any) {
      if (deps.onPostbackError) {
        try { await deps.onPostbackError({ reason: error?.message || 'OFFERWALL_ME_POSTBACK_ERROR', transactionId: transactionId || undefined, userId: userId || undefined }); } catch {}
      }
      return res.status(500).send('PROCESSING_ERROR');
    }
  };
  return { getOfferWallUrl, getRewards, handlePostback };
}
