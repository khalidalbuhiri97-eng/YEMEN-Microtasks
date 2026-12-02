CREATE OR REPLACE FUNCTION public.yt_start_link_session_internal(p_ad_id uuid, p_agent text, p_purpose text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); a public.yt_mining_ads%rowtype; token text; w public.yt_wallets%rowtype;
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_purpose not in('reward','liquidation') then raise exception 'INVALID_SESSION_PURPOSE'; end if;
 select * into w from public.yt_wallets where user_id=u for update;
 if not found or w.is_frozen or w.wallet_status<>'active' then raise exception 'WALLET_FROZEN'; end if;
 select * into a from public.yt_mining_ads where id=p_ad_id and is_active=true for share;
 if not found then raise exception 'AD_NOT_AVAILABLE'; end if;
 if p_purpose='liquidation' and a.ad_type<>'banner_ad' then raise exception 'LIQUIDATION_REQUIRES_BANNER_AD'; end if;
 if p_purpose='reward' and exists(select 1 from public.yt_user_ad_claims where user_id=u and ad_id=p_ad_id and claimed_date=(now() at time zone 'Asia/Aden')::date) then raise exception 'AD_ALREADY_COMPLETED_TODAY'; end if;
 update public.yt_link_tracking_sessions set status='cancelled' where user_id=u and ad_id=p_ad_id and purpose=p_purpose and status='pending';
 token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.yt_link_tracking_sessions(user_id,ad_id,session_token_hash,purpose,status,required_seconds,agent)
 values(u,p_ad_id,encode(extensions.digest(token,'sha256'),'hex'),p_purpose,'pending',a.duration_seconds,jsonb_build_object('user_agent',left(coalesce(p_agent,''),300),'active_seconds',0,'last_heartbeat_at',null,'active',false)::text);
 return jsonb_build_object('session_token',token,'ad_url',a.ad_url,'ad_code',a.ad_code,'ad_type',a.ad_type,'required_seconds',a.duration_seconds);
end; $function$


CREATE OR REPLACE FUNCTION public.yt_heartbeat_link_session(p_session_token text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid(); s public.yt_link_tracking_sessions%rowtype; state jsonb; last_at timestamptz; delta_sec numeric:=0; active_sec numeric:=0; next_active boolean:=coalesce(p_is_active,false);
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF p_session_token IS NULL OR length(p_session_token)<32 THEN RAISE EXCEPTION 'INVALID_SESSION_TOKEN'; END IF;
 SELECT * INTO s FROM public.yt_link_tracking_sessions WHERE user_id=u AND session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_NOT_FOUND'; END IF;
 IF s.status<>'pending' THEN RETURN jsonb_build_object('success',false,'status',s.status,'active_seconds',0); END IF;
 IF s.expires_at<=now() THEN UPDATE public.yt_link_tracking_sessions SET status='expired' WHERE id=s.id; RAISE EXCEPTION 'SESSION_EXPIRED'; END IF;
 BEGIN state:=s.agent::jsonb; EXCEPTION WHEN others THEN state:='{}'::jsonb; END;
 active_sec:=greatest(0,coalesce((state->>'active_seconds')::numeric,0));
 last_at:=nullif(state->>'last_heartbeat_at','')::timestamptz;
 IF coalesce((state->>'active')::boolean,false) AND last_at IS NOT NULL THEN
   delta_sec:=extract(epoch FROM(now()-last_at));
   IF delta_sec>=0 AND delta_sec<=7.5 THEN active_sec:=active_sec+delta_sec; END IF;
 END IF;
 UPDATE public.yt_link_tracking_sessions SET agent=jsonb_build_object('user_agent',coalesce(state->>'user_agent',left(coalesce(s.agent,''),300)),'active_seconds',round(active_sec,2),'last_heartbeat_at',now(),'active',next_active)::text WHERE id=s.id;
 RETURN jsonb_build_object('success',true,'active_seconds',round(active_sec,2),'required_seconds',s.required_seconds,'ready',active_sec>=s.required_seconds);
END;
$function$


CREATE OR REPLACE FUNCTION public.yt_verify_and_complete_link(p_session_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 u uuid:=auth.uid(); s public.yt_link_tracking_sessions%rowtype; a public.yt_mining_ads%rowtype;
 w public.yt_wallets%rowtype; rw public.yt_wallets%rowtype; ref uuid;
 reward bigint; bonus bigint:=0; activation_bonus bigint:=0; referral_total bigint:=0;
 e public.yt_liquidity_engine%rowtype; d date:=(now() at time zone 'Asia/Aden')::date;
 g uuid:=gen_random_uuid(); refrow public.yt_referrals%rowtype;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF p_session_token IS NULL OR length(p_session_token)<32 THEN RAISE EXCEPTION 'INVALID_SESSION_TOKEN'; END IF;
 SELECT * INTO s FROM public.yt_link_tracking_sessions
 WHERE user_id=u AND session_token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_NOT_FOUND'; END IF;
 IF s.status<>'pending' THEN RAISE EXCEPTION 'SESSION_NOT_PENDING'; END IF;
 IF s.expires_at<=now() THEN UPDATE public.yt_link_tracking_sessions SET status='expired' WHERE id=s.id; RAISE EXCEPTION 'SESSION_EXPIRED'; END IF;
 IF s.purpose='reward' THEN
  IF coalesce(CASE WHEN left(coalesce(s.agent,''),1)='{' THEN (s.agent::jsonb->>'active_seconds')::numeric ELSE 0 END,0) < s.required_seconds THEN
    RAISE EXCEPTION 'AD_DURATION_NOT_COMPLETED';
  END IF;
 ELSE
  IF extract(epoch FROM(now()-s.started_at))<s.required_seconds THEN
    RAISE EXCEPTION 'AD_DURATION_NOT_COMPLETED';
  END IF;
 END IF;
 SELECT * INTO a FROM public.yt_mining_ads WHERE id=s.ad_id AND is_active=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'AD_NOT_AVAILABLE'; END IF;
 IF s.purpose='liquidation' THEN
  UPDATE public.yt_link_tracking_sessions SET status='completed',completed_at=now() WHERE id=s.id;
  RETURN jsonb_build_object('success',true,'purpose','liquidation','session_token',p_session_token);
 END IF;
 IF EXISTS(SELECT 1 FROM public.yt_user_ad_claims WHERE user_id=u AND ad_id=s.ad_id AND claimed_date=d) THEN RAISE EXCEPTION 'AD_ALREADY_COMPLETED_TODAY'; END IF;
 SELECT * INTO w FROM public.yt_wallets WHERE user_id=u FOR UPDATE;
 IF NOT FOUND OR w.is_frozen OR w.wallet_status<>'active' THEN RAISE EXCEPTION 'WALLET_FROZEN'; END IF;
 SELECT * INTO e FROM public.yt_liquidity_engine WHERE singleton=true FOR UPDATE;
 reward:=a.reward_units;
 IF e.mining_remaining_units<reward THEN RAISE EXCEPTION 'MINING_ALLOCATION_EXHAUSTED'; END IF;
 ref:=w.referred_by;
 IF ref IS NOT NULL AND ref<>u THEN
  SELECT * INTO refrow FROM public.yt_referrals WHERE referred_user_id=u FOR UPDATE;
  IF NOT FOUND THEN
   INSERT INTO public.yt_referrals(referred_user_id,referrer_user_id) VALUES(u,ref)
   ON CONFLICT(referred_user_id) DO NOTHING;
   SELECT * INTO refrow FROM public.yt_referrals WHERE referred_user_id=u FOR UPDATE;
  END IF;
  IF refrow.referrer_user_id<>ref THEN RAISE EXCEPTION 'REFERRAL_RELATIONSHIP_MISMATCH'; END IF;
  bonus:=(reward*5)/100;
  IF refrow.successful_ad_count<3 THEN
   UPDATE public.yt_referrals SET successful_ad_count=successful_ad_count+1,updated_at=now()
   WHERE referred_user_id=u RETURNING * INTO refrow;
   IF refrow.successful_ad_count>=3 AND NOT refrow.activation_rewarded THEN
    activation_bonus:=50000;
    UPDATE public.yt_referrals SET activation_rewarded=true,updated_at=now() WHERE referred_user_id=u;
   END IF;
  ELSE
   UPDATE public.yt_referrals SET successful_ad_count=successful_ad_count+1,updated_at=now()
   WHERE referred_user_id=u RETURNING * INTO refrow;
  END IF;
  referral_total:=bonus+activation_bonus;
  IF referral_total>0 AND e.referral_remaining_units<referral_total THEN
   RAISE EXCEPTION 'REFERRAL_ALLOCATION_EXHAUSTED';
  END IF;
  IF referral_total>0 THEN
   INSERT INTO public.yt_wallets(user_id) VALUES(ref) ON CONFLICT(user_id) DO NOTHING;
   SELECT * INTO rw FROM public.yt_wallets WHERE user_id=ref FOR UPDATE;
   IF NOT FOUND OR rw.is_frozen OR rw.wallet_status<>'active' THEN
    RAISE EXCEPTION 'REFERRER_WALLET_UNAVAILABLE';
   END IF;
  END IF;
 END IF;
 UPDATE public.yt_wallets SET mined_units=mined_units+reward,last_daily_mine_date=d,updated_at=now() WHERE user_id=u;
 INSERT INTO public.yt_ledger_transactions(transaction_group_id,wallet_user_id,actor_user_id,transaction_type,balance_bucket,amount_units,balance_before_units,balance_after_units,reference_id,description)
 VALUES(g,u,u,'ad_reward','mined',reward,w.mined_units,w.mined_units+reward,s.id,'Rewarded ad claim');
 IF referral_total>0 THEN
  UPDATE public.yt_wallets SET mined_units=mined_units+referral_total,
   referral_earned_units=referral_earned_units+referral_total,updated_at=now() WHERE user_id=ref;
  IF bonus>0 THEN
   INSERT INTO public.yt_ledger_transactions(transaction_group_id,wallet_user_id,actor_user_id,transaction_type,balance_bucket,amount_units,balance_before_units,balance_after_units,reference_id,description,metadata)
   VALUES(g,ref,u,'referral_bonus','mined',bonus,rw.mined_units,rw.mined_units+bonus,s.id,'مكافأة إحالة',jsonb_build_object('rate_percent',5,'source_reward_units',reward));
  END IF;
  IF activation_bonus>0 THEN
   INSERT INTO public.yt_ledger_transactions(transaction_group_id,wallet_user_id,actor_user_id,transaction_type,balance_bucket,amount_units,balance_before_units,balance_after_units,reference_id,description,metadata)
   VALUES(g,ref,u,'referral_activation_bonus','mined',activation_bonus,rw.mined_units+bonus,rw.mined_units+referral_total,s.id,'مكافأة تفعيل الإحالة',jsonb_build_object('completed_ads_required',3));
  END IF;
  UPDATE public.yt_liquidity_engine SET referral_remaining_units=referral_remaining_units-referral_total WHERE singleton=true;
 END IF;
 UPDATE public.yt_liquidity_engine SET mining_remaining_units=mining_remaining_units-reward,
  total_mined_units=total_mined_units+reward+referral_total,updated_at=now() WHERE singleton=true;
 INSERT INTO public.yt_user_ad_claims(user_id,ad_id,claimed_date,reward_units,referrer_user_id,referral_bonus_units,session_id)
 VALUES(u,s.ad_id,d,reward,CASE WHEN referral_total>0 THEN ref ELSE NULL END,bonus,s.id);
 UPDATE public.yt_link_tracking_sessions SET status='completed',completed_at=now() WHERE id=s.id;
 INSERT INTO public.yt_price_history(price_usd_per_yt,ad_pool_usd,total_mined_units,event_type)
 SELECT CASE WHEN total_mined_units>0 THEN ad_pool_usd*100000/total_mined_units ELSE 0 END,ad_pool_usd,total_mined_units,'daily_mining'
 FROM public.yt_liquidity_engine WHERE singleton=true;
 RETURN jsonb_build_object('success',true,'reward_yt',reward::numeric/100000,
  'referral_bonus_yt',bonus::numeric/100000,'referral_activation_bonus_yt',activation_bonus::numeric/100000,
  'referral_ads_completed',coalesce(refrow.successful_ad_count,0),'completed_today',true);
END;$function$


CREATE OR REPLACE FUNCTION public.touch_profile_last_seen()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RETURN false; END IF;
 UPDATE public.profiles SET updated_at=now() WHERE id=u;
 RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.touch_profile_last_seen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.touch_profile_last_seen() TO authenticated;
