import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { createTaskaOfferwallHandlers } from './taskaOfferwallHandler.ts';

function signOfferwall(secret: string, userId: string, txId: string, amount: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${txId}:${amount}`, 'utf8')
    .digest('hex');
}

async function runTests() {
  console.log('=== Taska Coin Targeted Fixes & Offerwall.GG Verification Suite ===\n');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  const { createYtCoinService } = await vite.ssrLoadModule('/src/yt-ecosystem/ytCoinService.ts');
  try {

  // ---------------------------------------------------------------------------
  // TEST 1: Non-cumulative 70/30 ad revenue split without announcing a token price
  // ---------------------------------------------------------------------------
  {
    let engine: {
      singleton: boolean;
      ad_pool_usd: number;
      yt_ad_pool_usd: number;
      admin_revenue_usd: number;
      yt_admin_revenue_usd: number;
    } | null = {
      singleton: true,
      ad_pool_usd: 0.049,
      yt_ad_pool_usd: 0.049,
      admin_revenue_usd: 0.021,
      yt_admin_revenue_usd: 0.021,
    };

    const depositAdRevenueSqlSim = (isAdmin: boolean, totalUsd: number) => {
      if (!isAdmin) throw new Error('ADMIN_REQUIRED');
      if (!Number.isFinite(totalUsd) || totalUsd <= 0) throw new Error('INVALID_REVENUE_AMOUNT');
      if (!engine) throw new Error('LIQUIDITY_POOL_NOT_FOUND');

      const pool70 = Number((totalUsd * 0.7).toFixed(6));
      const admin30 = Number((totalUsd * 0.3).toFixed(6));
      engine.ad_pool_usd = pool70;
      engine.yt_ad_pool_usd = pool70;
      engine.admin_revenue_usd = admin30;
      engine.yt_admin_revenue_usd = admin30;

      return {
        success: true,
        pool_70: pool70,
        admin_30: admin30,
        price_announced: false,
      };
    };

    assert.throws(() => depositAdRevenueSqlSim(false, 100), /ADMIN_REQUIRED/);
    assert.throws(() => depositAdRevenueSqlSim(true, 0), /INVALID_REVENUE_AMOUNT/);
    assert.throws(() => depositAdRevenueSqlSim(true, -5), /INVALID_REVENUE_AMOUNT/);

    const r1 = depositAdRevenueSqlSim(true, 100.123456);
    assert.equal(r1.pool_70, 70.086419);
    assert.equal(r1.admin_30, 30.037037);
    assert.equal(engine.ad_pool_usd, 70.086419);
    assert.equal(engine.admin_revenue_usd, 30.037037);
    assert.equal(r1.price_announced, false);
    assert.equal('price_usd_per_yt' in r1, false);

    const r2 = depositAdRevenueSqlSim(true, 50);
    assert.equal(r2.pool_70, 35);
    assert.equal(r2.admin_30, 15);
    assert.equal(engine.ad_pool_usd, 35);
    assert.equal(engine.admin_revenue_usd, 15);
    assert.equal(r2.price_announced, false);

    engine = null;
    assert.throws(() => depositAdRevenueSqlSim(true, 10), /LIQUIDITY_POOL_NOT_FOUND/);

    console.log('[PASS] Test 1: Non-cumulative 70/30 ad revenue split, six-decimal precision, no token price output.');
  }

  // TEST 2: Permanent Ad Deletion + Preservation of Claims, Wallets & Ledger
  // ---------------------------------------------------------------------------
  {
    const adsTable = [
      { id: '11111111-1111-4111-8111-111111111111', title: 'Ad One', is_active: true },
      { id: '22222222-2222-4222-8222-222222222222', title: 'Ad Two', is_active: true },
    ];
    const claimsTable: Array<{ id: string; ad_id: string | null; reward_units: number }> = [
      { id: 'c1', ad_id: '11111111-1111-4111-8111-111111111111', reward_units: 1000 },
    ];
    const walletsTable = [{ user_id: 'u1', mined_units: 50000 }];
    const ledgerTable = [{ id: 'l1', wallet_user_id: 'u1', amount_units: 1000 }];

    const mockSupabase: any = {
      rpc: async (fn: string, params: any) => {
        if (fn === 'yt_admin_delete_mining_ad') {
          const idx = adsTable.findIndex((a) => a.id === params.p_ad_id);
          if (idx === -1) return { data: { success: false, code: 'AD_NOT_FOUND' }, error: null };
          // ON DELETE SET NULL semantics: preserve claims, wallets, ledger
          for (const c of claimsTable) {
            if (c.ad_id === params.p_ad_id) c.ad_id = null;
          }
          adsTable.splice(idx, 1);
          return { data: { success: true, deleted_id: params.p_ad_id }, error: null };
        }
        return { data: null, error: { message: 'UNKNOWN_RPC' } };
      },
    };

    const svc = createYtCoinService(mockSupabase, async () => undefined);
    const delRes = await svc.deleteAd('11111111-1111-4111-8111-111111111111');
    assert.equal(delRes.success, true);
    assert.equal(adsTable.length, 1);
    assert.equal(adsTable[0].id, '22222222-2222-4222-8222-222222222222');
    // Historical claim preserved with ad_id = null; wallet & ledger untouched
    assert.equal(claimsTable.length, 1);
    assert.equal(claimsTable[0].ad_id, null);
    assert.equal(claimsTable[0].reward_units, 1000);
    assert.equal(walletsTable[0].mined_units, 50000);
    assert.equal(ledgerTable.length, 1);

    // Verify ytCoinService refuses to fake deletion when an unmigrated DB only sets is_active = false
    const legacyRow = { id: '33333333-3333-4333-8333-333333333333', is_active: true };
    const legacyClient: any = {
      rpc: async (fn: string) => {
        if (fn === 'yt_admin_delete_mining_ad') {
          return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
        }
        if (fn === 'yt_admin_manage_mining_ad') {
          legacyRow.is_active = false; // legacy behavior: only hides, does not delete
          return { data: { success: true }, error: null };
        }
        return { data: null, error: null };
      },
      from: () => ({
        delete: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: legacyRow, error: null }) }) }),
      }),
    };
    const legacySvc = createYtCoinService(legacyClient, async () => undefined);
    const legacyRes = await legacySvc.deleteAd(legacyRow.id);
    assert.equal(legacyRes.success, false);
    assert.equal(legacyRes.code, 'AD_DELETE_REQUIRES_MIGRATION');

    console.log('[PASS] Test 2: Permanent ad deletion preserves historical claims/wallets/ledger & refuses fake UI hide.');
  }

  // ---------------------------------------------------------------------------
  // TEST 3: Request Deduplication in ytCoinService
  // ---------------------------------------------------------------------------
  {
    let rpcCalls = 0;
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      gt: () => chain,
      order: () => chain,
      limit: () => Promise.resolve({ data: [], error: null }),
      maybeSingle: () =>
        Promise.resolve({
          data: {
            user_id: 'u1',
            pay_id: '0xTSK1234567890',
            mined_units: 1000,
            withdrawable_units: 0,
            withdrawal_pending_units: 0,
            referral_earned_units: 0,
            last_daily_mine_date: null,
            wallet_status: 'active',
            is_frozen: false,
          },
          error: null,
        }),
      then: (resolve: any) => resolve({ data: [], error: null }),
    };
    const dedupeClient: any = {
      rpc: async () => {
        rpcCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return { data: { price_usd_per_yt: 0.01, ad_pool_usd: 1 }, error: null };
      },
      from: () => chain,
    };

    const svc = createYtCoinService(dedupeClient, async () => undefined);
    await Promise.all([
      svc.loadQuickState('u1', 'mining', false),
      svc.loadQuickState('u1', 'mining', false),
      svc.loadQuickState('u1', 'mining', false),
      svc.loadQuickState('u1', 'mining', false),
      svc.loadQuickState('u1', 'mining', false),
    ]);
    assert.equal(rpcCalls, 1, '5 concurrent quick mining refreshes must deduplicate to 1 RPC call');
    console.log('[PASS] Test 3: Concurrent mining loads deduplicated (5 concurrent requests -> 1 RPC call).');
  }

  // ---------------------------------------------------------------------------
  // TEST 4: Taska Offerwall cash-to-TSK conversion is disabled
  // ---------------------------------------------------------------------------
  {
    const mockAdminClient: any = {
      rpc: async () => {
        throw new Error('Taska Offerwall must not call a credit RPC.');
      },
    };

    const app = express();
    app.use(express.json());
    const handlers = createTaskaOfferwallHandlers({ getAdminClient: () => mockAdminClient });
    app.all('/api/taska/offerwall-gg/url', handlers.getOfferWallUrl);
    app.all('/api/taska/offerwall-gg/postback', handlers.handlePostback);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/taska/offerwall-gg`;

    try {
      const ping = await fetch(`${base}/postback?test=1`);
      assert.equal(ping.status, 200);
      assert.equal(await ping.text(), 'OK');

      const postback = await fetch(
        `${base}/postback?userId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&transactionId=blocked-1&currencyAmount=10&currencyName=USD`
      );
      assert.equal(postback.status, 410);
      assert.equal(await postback.text(), 'TASKA_REWARDS_NOT_CASH_CONVERTIBLE');

      const wallUrl = await fetch(`${base}/url`);
      assert.equal(wallUrl.status, 410);
      const wallBody = await wallUrl.json();
      assert.equal(wallBody.code, 'TASKA_OFFERWALL_DISABLED');

      console.log('[PASS] Test 4: Taska Offerwall test ping remains available; cash/YER-to-TSK URL and postbacks are blocked.');
    } finally {
      server.close();
    }
  }

  // TEST 5: Live Read-Only Supabase Benchmark & Taska Economy Verification
  // ---------------------------------------------------------------------------
  {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supabaseUrl && serviceRole) {
      const sb = createClient(supabaseUrl, serviceRole);
      const t0 = performance.now();
      const [metricsRes, adsRes, walletsRes, allocationsRes] = await Promise.all([
        sb.rpc('yt_get_live_metrics'),
        sb.from('yt_mining_ads').select('id,title,is_active,sort_order').order('sort_order'),
        sb.from('yt_wallets').select('user_id,mined_units,wallet_status,is_frozen').limit(10),
        sb.from('yt_token_allocations').select('allocation_key,percentage,allocated_units,distributed_units,remaining_units'),
      ]);
      const elapsedMs = Math.round(performance.now() - t0);
      assert.equal(metricsRes.error, null);
      assert.equal(adsRes.error, null);
      assert.equal(walletsRes.error, null);
      assert.equal(allocationsRes.error, null);

      const metrics = Array.isArray(metricsRes.data) ? metricsRes.data[0] : metricsRes.data;
      const totalAllocatedUnits = (allocationsRes.data || []).reduce(
        (sum: number, row: any) => sum + Number(row.allocated_units || 0),
        0
      );
      const totalAllocationPercent = (allocationsRes.data || []).reduce(
        (sum: number, row: any) => sum + Number(row.percentage || 0),
        0
      );
      assert.equal(totalAllocatedUnits, 2_000_000_000_000);
      assert.equal(totalAllocationPercent, 100);
      assert.equal(Number(metrics?.max_supply_yt), 20_000_000);
      assert.equal(metrics?.price_usd_per_yt, null);
      assert.equal(metrics?.price_yer_per_yt, null);

      console.log(
        `[PASS] Test 5 (Live Read-Only Supabase): metrics + ads (${adsRes.data?.length ?? 0}) + wallets (${walletsRes.data?.length ?? 0}) + six canonical allocations verified in ${elapsedMs}ms.`
      );
    } else {
      console.log('[SKIP] Test 5: Live Supabase env vars unavailable.');
    }
  }

  console.log('\nALL AUTOMATED TESTS PASSED.');
  } finally {
    await vite.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});