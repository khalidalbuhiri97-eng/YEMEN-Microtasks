-- Taska advertising revenue is cumulative: every received batch contributes
-- 70% to liquidity reserves and 30% to operations. No token price is calculated.
CREATE OR REPLACE FUNCTION public.yt_deposit_ad_revenue(p_total_usd numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_pool_70 numeric;
  v_admin_30 numeric;
  v_pool_total numeric;
  v_admin_total numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.yt_is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;

  IF p_total_usd IS NULL OR p_total_usd <= 0 OR p_total_usd > 100000000 THEN
    RAISE EXCEPTION 'INVALID_REVENUE_AMOUNT';
  END IF;

  v_pool_70 := round(p_total_usd * 0.70, 8);
  v_admin_30 := round(p_total_usd, 8) - v_pool_70;

  UPDATE public.yt_liquidity_engine
  SET
    ad_pool_usd = ad_pool_usd + v_pool_70,
    yt_ad_pool_usd = yt_ad_pool_usd + v_pool_70,
    admin_revenue_usd = admin_revenue_usd + v_admin_30,
    yt_admin_revenue_usd = yt_admin_revenue_usd + v_admin_30,
    updated_at = now()
  WHERE singleton = true
  RETURNING ad_pool_usd, admin_revenue_usd
  INTO v_pool_total, v_admin_total;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LIQUIDITY_POOL_NOT_FOUND';
  END IF;

  INSERT INTO public.yt_revenue_deposits (
    total_usd, liquidity_usd, admin_revenue_usd, deposited_by
  )
  VALUES (round(p_total_usd, 8), v_pool_70, v_admin_30, auth.uid());

  RETURN jsonb_build_object(
    'success', true,
    'cumulative', true,
    'price_announced', false,
    'received_usd', round(p_total_usd, 8),
    'pool_70_added', v_pool_70,
    'operations_30_added', v_admin_30,
    'pool_total_usd', v_pool_total,
    'operations_total_usd', v_admin_total,
    'liquidity_percent', 70,
    'operations_percent', 30,
    'message_ar', 'تمت إضافة عائد الإعلانات إلى الصناديق: 70% للسيولة و30% للإدارة والتشغيل. لا يوجد سعر ابتدائي معلن للعملة.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.yt_deposit_ad_revenue(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yt_deposit_ad_revenue(numeric) TO authenticated;

COMMENT ON FUNCTION public.yt_deposit_ad_revenue(numeric) IS
  'Cumulatively allocates each received net advertising revenue batch: 70% liquidity reserve and 30% operations. Does not calculate or announce any TSK price.';

NOTIFY pgrst, 'reload schema';
