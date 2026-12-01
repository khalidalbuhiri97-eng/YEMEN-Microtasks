-- =============================================================================
-- Taska Coin: canonical 20,000,000 TSK allocation + no initial cash price
-- Precision: 100,000 internal parts = 1 TSK.
-- Scope: Taska-only yt_* tables and private Taska metadata.
-- Never modifies Yemen Microtasks' core financial tables.
-- =============================================================================

-- 1) Guard the live balances before changing allocation ceilings.
DO $$
DECLARE
  v_admin_user_id uuid;
  v_mining_distributed bigint;
  v_referral_distributed bigint;
  v_total_mined bigint;
BEGIN
  IF (SELECT count(*) FROM public.yt_token_allocations
      WHERE allocation_key IN ('liquidity','mining','marketing','reserve')) <> 4 THEN
    RAISE EXCEPTION 'TASKA_CANONICAL_ALLOCATION_ROWS_MISSING';
  END IF;

  SELECT admin_user_id INTO v_admin_user_id
  FROM public.yt_system_settings
  WHERE singleton = true;

  IF v_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'TASKA_DEVELOPER_ADMIN_WALLET_NOT_CONFIGURED';
  END IF;

  SELECT distributed_units INTO v_mining_distributed
  FROM public.yt_token_allocations WHERE allocation_key = 'mining';

  SELECT distributed_units INTO v_referral_distributed
  FROM public.yt_token_allocations WHERE allocation_key = 'marketing';

  SELECT total_mined_units INTO v_total_mined
  FROM public.yt_liquidity_engine WHERE singleton = true;

  IF v_mining_distributed IS NULL OR v_referral_distributed IS NULL OR v_total_mined IS NULL THEN
    RAISE EXCEPTION 'TASKA_ALLOCATION_OR_ENGINE_STATE_MISSING';
  END IF;

  IF v_mining_distributed + v_referral_distributed <> v_total_mined THEN
    RAISE EXCEPTION 'TASKA_DISTRIBUTED_UNITS_DO_NOT_MATCH_ENGINE';
  END IF;

  IF v_mining_distributed > 900000000000 OR v_referral_distributed > 60000000000 THEN
    RAISE EXCEPTION 'TASKA_ALREADY_DISTRIBUTED_UNITS_EXCEED_NEW_CAP';
  END IF;
END;
$$;

-- 2) Temporarily remove the immutable-definition guard only inside this migration.
DROP TRIGGER IF EXISTS yt_token_allocations_immutable ON public.yt_token_allocations;

-- allocation_key is a stored generated column. Extend its canonical mapping to include
-- separate developer and operations pools while preserving all existing allocation codes.
ALTER TABLE public.yt_token_allocations DROP COLUMN allocation_key;
ALTER TABLE public.yt_token_allocations
ADD COLUMN allocation_key text GENERATED ALWAYS AS (
  CASE allocation_code
    WHEN 'mining_ads' THEN 'mining'
    WHEN 'liquidity_trading' THEN 'liquidity'
    WHEN 'marketing_referrals' THEN 'marketing'
    WHEN 'founder_team' THEN 'team'
    WHEN 'emergency_development' THEN 'reserve'
    WHEN 'developer_wallet' THEN 'developer'
    WHEN 'operations_treasury' THEN 'operations'
    ELSE NULL
  END
) STORED;

-- 3) Rebase existing canonical allocations without changing any distributed rewards.
UPDATE public.yt_token_allocations
SET
  percentage = CASE allocation_key
    WHEN 'liquidity' THEN 30
    WHEN 'mining' THEN 45
    WHEN 'marketing' THEN 3
    WHEN 'reserve' THEN 12
  END,
  name_ar = CASE allocation_key
    WHEN 'liquidity' THEN 'صندوق السيولة'
    WHEN 'mining' THEN 'التعدين والمكافآت'
    WHEN 'marketing' THEN 'صندوق الإحالات'
    WHEN 'reserve' THEN 'الاحتياطي المستقبلي'
  END,
  allocated_units = CASE allocation_key
    WHEN 'liquidity' THEN 600000000000
    WHEN 'mining' THEN 900000000000
    WHEN 'marketing' THEN 60000000000
    WHEN 'reserve' THEN 240000000000
  END,
  remaining_units = CASE allocation_key
    WHEN 'liquidity' THEN 600000000000
    WHEN 'mining' THEN 900000000000 - distributed_units
    WHEN 'marketing' THEN 60000000000 - distributed_units
    WHEN 'reserve' THEN 240000000000
  END,
  is_locked = CASE allocation_key
    WHEN 'liquidity' THEN true
    WHEN 'mining' THEN false
    WHEN 'marketing' THEN false
    WHEN 'reserve' THEN true
  END,
  updated_at = now()
WHERE allocation_key IN ('liquidity','mining','marketing','reserve');

-- 4) Add the developer wallet and operations allocations as separate locked reserves.
INSERT INTO public.yt_token_allocations (
  allocation_code,
  name_ar,
  percentage,
  allocated_units,
  distributed_units,
  remaining_units,
  is_locked,
  updated_at
)
VALUES
  ('developer_wallet','محفظة المطور',5,100000000000,0,100000000000,true,now()),
  ('operations_treasury','الإدارة والتشغيل',5,100000000000,0,100000000000,true,now())
ON CONFLICT (allocation_code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  percentage = EXCLUDED.percentage,
  allocated_units = EXCLUDED.allocated_units,
  remaining_units = EXCLUDED.allocated_units - public.yt_token_allocations.distributed_units,
  is_locked = EXCLUDED.is_locked,
  updated_at = now();

CREATE UNIQUE INDEX IF NOT EXISTS yt_token_allocations_allocation_key_uidx
  ON public.yt_token_allocations (allocation_key)
  WHERE allocation_key IS NOT NULL;

-- Restore the immutability guard for normal application activity.
CREATE TRIGGER yt_token_allocations_immutable
BEFORE INSERT OR DELETE OR UPDATE ON public.yt_token_allocations
FOR EACH ROW EXECUTE FUNCTION public.yt_lock_token_allocations();

-- 5) Update the live Taska supply ceilings and remaining mining/referral balances.
-- The existing supply-cap guard and CHECK constraints hard-coded the retired 100m supply.
-- Temporarily suspend them for this controlled migration, then pin them to the new 20m cap.
DROP TRIGGER IF EXISTS yt_liquidity_engine_supply_cap_immutable ON public.yt_liquidity_engine;
ALTER TABLE public.yt_liquidity_engine
  DROP CONSTRAINT IF EXISTS yt_liquidity_engine_max_supply_units_check,
  DROP CONSTRAINT IF EXISTS yt_liquidity_engine_mining_remaining_units_check,
  DROP CONSTRAINT IF EXISTS yt_liquidity_engine_referral_remaining_units_check;

UPDATE public.yt_liquidity_engine e
SET
  max_supply_units = 2000000000000,
  mining_remaining_units = a.mining_remaining,
  referral_remaining_units = a.referral_remaining,
  is_trading_locked = true,
  updated_at = now()
FROM (
  SELECT
    max(remaining_units) FILTER (WHERE allocation_key = 'mining') AS mining_remaining,
    max(remaining_units) FILTER (WHERE allocation_key = 'marketing') AS referral_remaining
  FROM public.yt_token_allocations
) a
WHERE e.singleton = true;

CREATE OR REPLACE FUNCTION public.yt_lock_supply_cap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.max_supply_units <> 2000000000000 THEN
    RAISE EXCEPTION 'YT_TOTAL_SUPPLY_IMMUTABLE';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER yt_liquidity_engine_supply_cap_immutable
BEFORE INSERT OR DELETE OR UPDATE ON public.yt_liquidity_engine
FOR EACH ROW EXECUTE FUNCTION public.yt_lock_supply_cap();

ALTER TABLE public.yt_liquidity_engine
  ADD CONSTRAINT yt_liquidity_engine_max_supply_units_check
    CHECK (max_supply_units = 2000000000000),
  ADD CONSTRAINT yt_liquidity_engine_mining_remaining_units_check
    CHECK (mining_remaining_units >= 0 AND mining_remaining_units <= 900000000000),
  ADD CONSTRAINT yt_liquidity_engine_referral_remaining_units_check
    CHECK (referral_remaining_units >= 0 AND referral_remaining_units <= 60000000000);

ALTER TABLE public.yt_system_settings
  DROP CONSTRAINT IF EXISTS yt_system_settings_max_supply_units_check;

UPDATE public.yt_system_settings
SET max_supply_units = 2000000000000,
    precision_factor = 100000,
    updated_at = now()
WHERE singleton = true;

ALTER TABLE public.yt_system_settings
  ADD CONSTRAINT yt_system_settings_max_supply_units_check
  CHECK (max_supply_units = 2000000000000);

-- 6) Keep the developer allocation mapped to the configured developer/admin account.
--    The mapping is private and does not expose the admin user ID through the public API.
CREATE SCHEMA IF NOT EXISTS taska_private;
REVOKE ALL ON SCHEMA taska_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA taska_private TO service_role;

CREATE TABLE IF NOT EXISTS taska_private.allocation_beneficiaries (
  allocation_key text PRIMARY KEY,
  beneficiary_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  beneficiary_type text NOT NULL CHECK (beneficiary_type IN ('project_developer','project_operator')),
  evm_wallet_address text NULL CHECK (
    evm_wallet_address IS NULL OR evm_wallet_address ~ '^0x[0-9a-fA-F]{40}$'
  ),
  chain_id bigint NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE taska_private.allocation_beneficiaries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE taska_private.allocation_beneficiaries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE taska_private.allocation_beneficiaries TO service_role;

INSERT INTO taska_private.allocation_beneficiaries (
  allocation_key, beneficiary_user_id, beneficiary_type, updated_at
)
SELECT 'developer', admin_user_id, 'project_developer', now()
FROM public.yt_system_settings
WHERE singleton = true
ON CONFLICT (allocation_key) DO UPDATE SET
  beneficiary_user_id = EXCLUDED.beneficiary_user_id,
  beneficiary_type = EXCLUDED.beneficiary_type,
  updated_at = now();

-- 7) No reference/indicative price is returned by the public metrics RPC.
CREATE OR REPLACE FUNCTION public.yt_get_live_metrics()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'price_usd_per_yt', NULL::numeric,
    'price_yer_per_yt', NULL::numeric,
    'ad_pool_usd', e.ad_pool_usd,
    'admin_revenue_usd', e.admin_revenue_usd,
    'total_mined_units', e.total_mined_units,
    'total_mined_yt', e.total_mined_units::numeric / 100000,
    'total_burned_units', e.total_burned_units,
    'total_burned_yt', e.total_burned_units::numeric / 100000,
    'daily_mining_reward_units', (
      SELECT coalesce(sum(reward_units),0)
      FROM public.yt_mining_ads
      WHERE is_active AND ad_type IN ('video','smart_link')
    ),
    'daily_mining_reward_yt', (
      SELECT coalesce(sum(reward_units),0)::numeric / 100000
      FROM public.yt_mining_ads
      WHERE is_active AND ad_type IN ('video','smart_link')
    ),
    'daily_mining_reward_usd', NULL::numeric,
    'max_supply_units', e.max_supply_units,
    'max_supply_yt', e.max_supply_units::numeric / 100000,
    'mining_remaining_units', e.mining_remaining_units,
    'referral_remaining_units', e.referral_remaining_units,
    'yer_per_usd', e.yer_per_usd,
    'admin_pay_id', (
      SELECT pay_id FROM public.yt_wallets WHERE user_id = s.admin_user_id
    )
  )
  FROM public.yt_liquidity_engine e
  CROSS JOIN public.yt_system_settings s
  WHERE e.singleton = true AND s.singleton = true;
$function$;

-- 8) Revenue distribution remains 70% liquidity / 30% operations, with no token price calculation.
--    Each submission is recorded; the live engine fields retain the existing direct-replacement behavior.
CREATE OR REPLACE FUNCTION public.yt_deposit_ad_revenue(p_total_usd numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_pool_70 numeric;
  v_admin_30 numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.yt_is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;

  IF p_total_usd IS NULL OR p_total_usd <= 0 OR p_total_usd > 100000000 THEN
    RAISE EXCEPTION 'INVALID_REVENUE_AMOUNT';
  END IF;

  v_pool_70 := round(p_total_usd * 0.70, 8);
  v_admin_30 := round(p_total_usd, 8) - v_pool_70;

  -- Every received advertising-revenue batch is added to its cumulative fund.
  -- The historical yt_revenue_deposits row records each individual split.
  UPDATE public.yt_liquidity_engine
  SET
    ad_pool_usd = ad_pool_usd + v_pool_70,
    yt_ad_pool_usd = yt_ad_pool_usd + v_pool_70,
    admin_revenue_usd = admin_revenue_usd + v_admin_30,
    yt_admin_revenue_usd = yt_admin_revenue_usd + v_admin_30,
    updated_at = now()
  WHERE singleton = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LIQUIDITY_POOL_NOT_FOUND';
  END IF;

  INSERT INTO public.yt_revenue_deposits (
    total_usd, liquidity_usd, admin_revenue_usd, deposited_by
  )
  VALUES (
    round(p_total_usd, 8), v_pool_70, v_admin_30, auth.uid()
  );

  RETURN jsonb_build_object(
    'success', true,
    'cumulative', true,
    'price_announced', false,
    'total_usd', round(p_total_usd, 8),
    'pool_70', v_pool_70,
    'admin_30', v_admin_30,
    'liquidity_percent', 70,
    'operations_percent', 30,
    'message_ar', 'تم تسجيل عائد الإعلانات وتوزيعه بنسبة 70% لصندوق السيولة و30% للإدارة والتشغيل. لا يوجد سعر ابتدائي معلن للعملة.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_deposit_ad_revenue(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yt_deposit_ad_revenue(numeric) TO authenticated;

-- 9) Keep historical price rows for audit only; they are not a current price or market quote.
COMMENT ON TABLE public.yt_price_history IS
  'Legacy internal estimates retained for audit. Not an official TSK price, not a market quote, and not used by the current UI.';

COMMENT ON TABLE public.yt_token_allocations IS
  'Canonical Taska Coin allocations. All unit columns use 100,000 internal parts per 1 TSK.';

COMMENT ON SCHEMA yt_coin IS
  'Legacy Taska schema retained for compatibility and audit. Canonical live Taska balances, rewards, allocations and revenue use public.yt_* tables. Do not use legacy yt_coin tables as the live tokenomics source.';

NOTIFY pgrst, 'reload schema';