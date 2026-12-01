-- =============================================================================
-- Taska Coin: internal TSK-only mining phase.
-- Disable every cash-linked conversion/redemption entry point while preserving
-- user TSK balances, reward ledgers, historic postbacks and withdrawal records.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.yt_process_offerwall_gg_postback(
  p_external_tx_id text,
  p_user_id uuid,
  p_raw_amount numeric,
  p_raw_currency text,
  p_payout_usd numeric DEFAULT NULL,
  p_offer_id text DEFAULT NULL,
  p_offer_name text DEFAULT NULL,
  p_goal_id text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'TASKA_REWARDS_NOT_CASH_CONVERTIBLE'
    USING MESSAGE = 'Taska mining rewards are internal TSK units only. Cash and YER postbacks cannot be converted to TSK.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_process_offerwall_gg_postback(
  text,uuid,numeric,text,numeric,text,text,text,jsonb
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yt_liquidate_mined(p_units bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'TASKA_CASH_REDEMPTION_DISABLED'
    USING MESSAGE = 'TSK mining rewards cannot be converted into cash or withdrawable balances during the internal mining phase.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_liquidate_mined(bigint)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yt_liquidate_mined(
  p_amount_yt numeric,
  p_pin text,
  p_session_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'TASKA_CASH_REDEMPTION_DISABLED'
    USING MESSAGE = 'TSK mining rewards cannot be converted into cash or withdrawable balances during the internal mining phase.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_liquidate_mined(numeric,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yt_request_withdrawal(
  p_amount_yt numeric,
  p_payout_method text,
  p_payout_destination text,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'TASKA_CASH_REDEMPTION_DISABLED'
    USING MESSAGE = 'External cash withdrawals are disabled during the internal TSK mining phase.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_request_withdrawal(numeric,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yt_admin_review_withdrawal(
  p_request_id uuid,
  p_action text,
  p_receipt_url text DEFAULT NULL,
  p_admin_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.yt_is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;
  RAISE EXCEPTION 'TASKA_CASH_REDEMPTION_DISABLED'
    USING MESSAGE = 'No TSK cash payout can be approved during the internal mining phase. Existing history is preserved.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_admin_review_withdrawal(uuid,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yt_start_liquidation_ad(
  p_ad_id uuid,
  p_agent text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'TASKA_CASH_REDEMPTION_DISABLED'
    USING MESSAGE = 'Liquidation verification ads are disabled until cash redemption is formally enabled.';
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_start_liquidation_ad(uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.yt_process_offerwall_gg_postback(text,uuid,numeric,text,numeric,text,text,text,jsonb) IS
  'Disabled during internal TSK mining phase. No cash/YER-to-TSK conversion. Re-enable only after explicit economic and contract approval.';
COMMENT ON FUNCTION public.yt_liquidate_mined(bigint) IS
  'Disabled during internal TSK mining phase. Preserves mined TSK and prohibits cash conversion.';
COMMENT ON FUNCTION public.yt_liquidate_mined(numeric,text,text) IS
  'Disabled during internal TSK mining phase. Preserves mined TSK and prohibits cash conversion.';
COMMENT ON FUNCTION public.yt_request_withdrawal(numeric,text,text,text) IS
  'Disabled during internal TSK mining phase. No external cash withdrawals.';
COMMENT ON FUNCTION public.yt_admin_review_withdrawal(uuid,text,text,text) IS
  'Disabled during internal TSK mining phase. Historical withdrawal records are retained.';

NOTIFY pgrst, 'reload schema';
