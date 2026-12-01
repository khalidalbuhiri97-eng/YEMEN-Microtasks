import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Taska mining rewards are internal TSK units only.
 * Offerwall.GG cash/YER payouts must never be converted into TSK.
 * Yemen Microtasks' separate YER postback flow remains independent.
 */
export function createTaskaOfferwallHandlers(_deps: {
  getAdminClient: () => SupabaseClient;
  onPostbackError?: (info: { reason: string; transactionId?: string; userId?: string }) => Promise<void>;
}) {
  const disabledMessage =
    'مكافآت تعدين Taska تُمنح بعملة TSK فقط، ولا يتم تحويل عائدات نقدية أو أرصدة YER إلى TSK في المرحلة الحالية.';

  const getOfferWallUrl = async (_req: Request, res: Response) =>
    res.status(410).json({
      code: 'TASKA_OFFERWALL_DISABLED',
      message: disabledMessage,
    });

  const handlePostback = async (req: Request, res: Response) => {
    const queryTest = String(req.query?.test ?? '').trim().toLowerCase();
    const bodyTest = String((req.body as Record<string, unknown> | undefined)?.test ?? '')
      .trim()
      .toLowerCase();

    // Keep the provider's harmless connectivity ping working without crediting any wallet.
    if (queryTest === '1' || queryTest === 'true' || bodyTest === '1' || bodyTest === 'true') {
      return res.status(200).send('OK');
    }

    return res.status(410).send('TASKA_REWARDS_NOT_CASH_CONVERTIBLE');
  };

  return { getOfferWallUrl, handlePostback };
}
