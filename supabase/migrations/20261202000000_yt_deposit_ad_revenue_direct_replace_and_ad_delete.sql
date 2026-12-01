-- ==============================================================================
-- Taska Coin (yt-ecosystem) Targeted Fixes & Offerwall.GG Direct Integration
-- Scope: Strictly isolated to Taska Coin (yt_*) tables only.
-- Zero modifications to Yemen Task core financial tables
-- (wallets, financial_accounts, ledger_transactions, ledger_entries).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Non-Cumulative Ad Revenue Distribution (70% Liquidity / 30% Admin)
--    Targets real live table: public.yt_liquidity_engine (singleton = true)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yt_deposit_ad_revenue(p_total_usd NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pool_70 NUMERIC;
  v_admin_30 NUMERIC;
BEGIN
  -- التحقق الصارم من صلاحية المدير
  IF NOT public.yt_is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;

  IF p_total_usd IS NULL OR p_total_usd <= 0 THEN
    RAISE EXCEPTION 'INVALID_REVENUE_AMOUNT';
  END IF;

  -- المحافظة على دقة 6 منازل عشرية (70% سيولة / 30% إدارة)
  v_pool_70 := ROUND(p_total_usd * 0.70, 6);
  v_admin_30 := ROUND(p_total_usd * 0.30, 6);

  -- التحقق من وجود سجل الصندوق واستبدال القيم مباشرة بدون جمع تراكمي
  UPDATE public.yt_liquidity_engine
  SET
    ad_pool_usd = v_pool_70,
    yt_ad_pool_usd = v_pool_70,
    admin_revenue_usd = v_admin_30,
    yt_admin_revenue_usd = v_admin_30,
    updated_at = NOW()
  WHERE singleton = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LIQUIDITY_POOL_NOT_FOUND';
  END IF;

  -- تسجيل عملية التحديث الإداري في سجل إيداعات الإيرادات إن وجد الجدول ومعرف المدير
  IF auth.uid() IS NOT NULL AND to_regclass('public.yt_revenue_deposits') IS NOT NULL THEN
    INSERT INTO public.yt_revenue_deposits (total_usd, liquidity_usd, admin_revenue_usd, deposited_by)
    VALUES (ROUND(p_total_usd, 6), v_pool_70, v_admin_30, auth.uid());
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message_ar', 'تم تسجيل صافي عائد الإعلانات وتوزيعه: 70% لصندوق السيولة و30% للإدارة والتشغيل، دون تحديد سعر للعملة.',
    'pool_70', v_pool_70,
    'admin_30', v_admin_30,
    'price_announced', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.yt_deposit_ad_revenue(NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yt_deposit_ad_revenue(NUMERIC) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. Safe Permanent Deletion of Published Mining Ads (Preserves All History)
--    Converts any FK referencing yt_mining_ads(id) on historical/session tables
--    to ON DELETE SET NULL so deleting an ad NEVER deletes rewards or wallets.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT
      con.conname,
      rel.relname AS child_table,
      att.attname AS child_column
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f'
      AND nsp.nspname = 'public'
      AND con.confrelid = 'public.yt_mining_ads'::regclass
      AND rel.relname IN ('yt_user_ad_claims', 'yt_link_tracking_sessions', 'yt_ad_sessions')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL', v_rec.child_table, v_rec.child_column);
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', v_rec.child_table, v_rec.conname);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.yt_mining_ads(id) ON DELETE SET NULL',
      v_rec.child_table,
      v_rec.conname,
      v_rec.child_column
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.yt_admin_delete_mining_ad(p_ad_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_title TEXT;
BEGIN
  IF NOT public.yt_is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;

  IF p_ad_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_AD_ID';
  END IF;

  -- إلغاء الجلسات المعلقة فقط وفك الارتباط بدون حذف أي سجلات تاريخية أو مطالبات مكافآت
  IF to_regclass('public.yt_link_tracking_sessions') IS NOT NULL THEN
    UPDATE public.yt_link_tracking_sessions
    SET status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END,
        ad_id = NULL
    WHERE ad_id = p_ad_id;
  END IF;

  IF to_regclass('public.yt_ad_sessions') IS NOT NULL THEN
    UPDATE public.yt_ad_sessions
    SET ad_id = NULL
    WHERE ad_id = p_ad_id;
  END IF;

  -- الحفاظ الكامل على سجل مطالبات المستخدمين التاريخي yt_user_ad_claims دون حذفه
  IF to_regclass('public.yt_user_ad_claims') IS NOT NULL THEN
    UPDATE public.yt_user_ad_claims
    SET ad_id = NULL
    WHERE ad_id = p_ad_id;
  END IF;

  -- حذف الإعلان المطلوب نهائياً من قاعدة البيانات فقط
  DELETE FROM public.yt_mining_ads
  WHERE id = p_ad_id
  RETURNING title INTO v_deleted_title;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'AD_NOT_FOUND',
      'message_ar', 'الإعلان غير موجود أو تم حذفه مسبقاً.'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_id', p_ad_id,
    'message_ar', 'تم حذف الإعلان "' || COALESCE(v_deleted_title, '') || '" نهائياً مع الحفاظ على جميع أرصدة وسجلات المستخدمين.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.yt_admin_delete_mining_ad(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yt_admin_delete_mining_ad(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. Performance Indexes for Taska Mining Queries (Safe IF NOT EXISTS)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_yt_wallets_updated_at
  ON public.yt_wallets (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_mining_ads_active_sort
  ON public.yt_mining_ads (is_active, sort_order, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_user_ad_claims_user_date
  ON public.yt_user_ad_claims (user_id, claimed_date);

CREATE INDEX IF NOT EXISTS idx_yt_daily_click_claims_user_date
  ON public.yt_daily_click_claims (user_id, claim_date);

CREATE INDEX IF NOT EXISTS idx_yt_daily_checkins_user_created
  ON public.yt_daily_checkins (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_ledger_transactions_wallet_created
  ON public.yt_ledger_transactions (wallet_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_price_history_created
  ON public.yt_price_history (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_withdrawal_requests_user_created
  ON public.yt_withdrawal_requests (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_withdrawal_requests_status_created
  ON public.yt_withdrawal_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_yt_link_tracking_sessions_ad_id
  ON public.yt_link_tracking_sessions (ad_id);

-- Taska Offerwall.GG cash-to-TSK conversion intentionally omitted.

NOTIFY pgrst, 'reload schema';