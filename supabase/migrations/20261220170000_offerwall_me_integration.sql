-- Offerwall.me publisher integration for Yemen Microtasks.
-- This provider's reward parameter is already the user's configured site-currency reward.
-- Keep this flow isolated from Taska Coin and from Offerwall.GG postback functions.

CREATE TABLE IF NOT EXISTS public.offerwall_me_postbacks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('credited', 'reversed')),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  offer_name text,
  offer_type text,
  reward_amount numeric(30,6) NOT NULL CHECK (reward_amount > 0),
  reward_name text NOT NULL DEFAULT 'Real Yemeni',
  reward_value numeric(20,8),
  payout_usd numeric(20,8),
  user_ip text,
  country text,
  ledger_transaction_id uuid REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT offerwall_me_postbacks_transaction_status_key UNIQUE (transaction_id, status)
);

CREATE INDEX IF NOT EXISTS idx_offerwall_me_postbacks_user_created
  ON public.offerwall_me_postbacks (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_offerwall_me_postbacks_status_created
  ON public.offerwall_me_postbacks (status, created_at DESC);

ALTER TABLE public.offerwall_me_postbacks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.offerwall_me_postbacks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.offerwall_me_postbacks TO service_role;

INSERT INTO public.financial_accounts (
  account_code, account_type, normal_side, balance_units, status
)
VALUES (
  'OFFERWALL-ME-RECEIVABLE', 'asset', 'debit', 0, 'active'
)
ON CONFLICT (account_code) DO NOTHING;

CREATE OR REPLACE FUNCTION public.process_offerwall_me_postback(
  p_transaction_id text,
  p_user_id uuid,
  p_status text,
  p_reward_amount numeric,
  p_reward_name text,
  p_reward_value numeric DEFAULT NULL,
  p_payout_usd numeric DEFAULT NULL,
  p_offer_name text DEFAULT NULL,
  p_offer_type text DEFAULT NULL,
  p_user_ip text DEFAULT NULL,
  p_country text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_currency text := upper(regexp_replace(btrim(coalesce(p_reward_name, '')), '\s+', ' ', 'g'));
  v_reward_amount numeric(30,6);
  v_event_id uuid;
  v_existing_user uuid;
  v_original public.offerwall_me_postbacks%ROWTYPE;
  v_wallet_account uuid;
  v_receivable_account uuid;
  v_ledger_id uuid;
  v_entries jsonb;
  v_country text;
BEGIN
  IF p_transaction_id IS NULL OR length(btrim(p_transaction_id)) = 0
     OR length(p_transaction_id) > 200
     OR p_user_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id)
     OR v_status NOT IN ('credited', 'reversed')
     OR p_reward_amount IS NULL
     OR abs(p_reward_amount) <= 0
     OR abs(p_reward_amount) > 100000000
     OR (p_reward_value IS NOT NULL AND p_reward_value <= 0)
     OR (p_payout_usd IS NOT NULL AND p_payout_usd < 0) THEN
    RAISE EXCEPTION 'INVALID_OFFERWALL_ME_POSTBACK';
  END IF;

  IF v_currency NOT IN (
    'REAL YEMENI',
    'REAL YEMENI-ريال يمني',
    'YER',
    'YEMENI RIAL',
    'ريال يمني',
    'الريال اليمني',
    'ر.ي',
    'ر.ي.'
  ) THEN
    RAISE EXCEPTION 'UNSUPPORTED_OFFERWALL_ME_CURRENCY';
  END IF;

  v_country := CASE
    WHEN p_country ~ '^[A-Za-z]{2}$' THEN upper(p_country)
    ELSE NULL
  END;

  IF v_status = 'credited' THEN
    IF p_reward_amount <= 0 THEN
      RAISE EXCEPTION 'INVALID_OFFERWALL_ME_CREDIT_AMOUNT';
    END IF;

    v_reward_amount := round(p_reward_amount, 6);

    INSERT INTO public.offerwall_me_postbacks (
      transaction_id, status, user_id, offer_name, offer_type,
      reward_amount, reward_name, reward_value, payout_usd,
      user_ip, country, payload
    )
    VALUES (
      p_transaction_id, 'credited', p_user_id, p_offer_name, p_offer_type,
      v_reward_amount, 'Real Yemeni', p_reward_value, p_payout_usd,
      p_user_ip, v_country, coalesce(p_payload, '{}'::jsonb)
    )
    ON CONFLICT (transaction_id, status) DO NOTHING
    RETURNING id INTO v_event_id;
  ELSE
    SELECT *
      INTO v_original
      FROM public.offerwall_me_postbacks
     WHERE transaction_id = p_transaction_id
       AND user_id = p_user_id
       AND status = 'credited'
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OFFERWALL_ME_REVERSAL_WITHOUT_CREDIT';
    END IF;

    v_reward_amount := v_original.reward_amount;

    IF round(abs(p_reward_amount), 6) <> v_reward_amount THEN
      RAISE EXCEPTION 'OFFERWALL_ME_REVERSAL_AMOUNT_MISMATCH';
    END IF;

    INSERT INTO public.offerwall_me_postbacks (
      transaction_id, status, user_id, offer_name, offer_type,
      reward_amount, reward_name, reward_value, payout_usd,
      user_ip, country, payload
    )
    VALUES (
      p_transaction_id, 'reversed', p_user_id,
      coalesce(p_offer_name, v_original.offer_name),
      coalesce(p_offer_type, v_original.offer_type),
      v_reward_amount, 'Real Yemeni',
      coalesce(p_reward_value, v_original.reward_value),
      p_payout_usd, p_user_ip, v_country, coalesce(p_payload, '{}'::jsonb)
    )
    ON CONFLICT (transaction_id, status) DO NOTHING
    RETURNING id INTO v_event_id;
  END IF;

  IF v_event_id IS NULL THEN
    SELECT user_id
      INTO v_existing_user
      FROM public.offerwall_me_postbacks
     WHERE transaction_id = p_transaction_id
       AND status = v_status
     LIMIT 1;

    IF v_existing_user IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'OFFERWALL_ME_TRANSACTION_USER_MISMATCH';
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'status', v_status,
      'transaction_id', p_transaction_id
    );
  END IF;

  SELECT id
    INTO v_wallet_account
    FROM public.financial_accounts
   WHERE owner_user_id = p_user_id
     AND account_type = 'wallet'
     AND status = 'active'
   ORDER BY created_at ASC
   LIMIT 1;

  SELECT id
    INTO v_receivable_account
    FROM public.financial_accounts
   WHERE account_code = 'OFFERWALL-ME-RECEIVABLE'
     AND status = 'active'
   LIMIT 1;

  IF v_wallet_account IS NULL OR v_receivable_account IS NULL THEN
    RAISE EXCEPTION 'OFFERWALL_ME_FINANCIAL_ACCOUNT_MISSING';
  END IF;

  IF v_status = 'credited' THEN
    v_entries := jsonb_build_array(
      jsonb_build_object(
        'account_id', v_receivable_account,
        'side', 'debit',
        'amount_units', v_reward_amount,
        'memo', 'Offerwall.me provider reward receivable'
      ),
      jsonb_build_object(
        'account_id', v_wallet_account,
        'side', 'credit',
        'amount_units', v_reward_amount,
        'memo', 'Offerwall.me user reward in YER'
      )
    );

    v_ledger_id := public.post_ledger_transaction(
      'OFFERWALL_ME_REWARD',
      'OFFERWALL_ME:' || p_transaction_id || ':CREDIT',
      v_entries,
      'OFFERWALL_ME:' || p_transaction_id,
      jsonb_build_object(
        'provider', 'Offerwall.me',
        'user_id', p_user_id,
        'currency', 'YER',
        'currency_name', 'Real Yemeni',
        'reward_amount_yer', v_reward_amount,
        'reward_value', p_reward_value,
        'payout_usd', p_payout_usd,
        'offer_type', p_offer_type
      )
    );
  ELSE
    v_entries := jsonb_build_array(
      jsonb_build_object(
        'account_id', v_wallet_account,
        'side', 'debit',
        'amount_units', v_reward_amount,
        'memo', 'Offerwall.me user reward reversal'
      ),
      jsonb_build_object(
        'account_id', v_receivable_account,
        'side', 'credit',
        'amount_units', v_reward_amount,
        'memo', 'Offerwall.me provider reward reversal'
      )
    );

    v_ledger_id := public.post_ledger_transaction(
      'OFFERWALL_ME_REVERSAL',
      'OFFERWALL_ME:' || p_transaction_id || ':REVERSAL',
      v_entries,
      'OFFERWALL_ME:' || p_transaction_id,
      jsonb_build_object(
        'provider', 'Offerwall.me',
        'user_id', p_user_id,
        'currency', 'YER',
        'currency_name', 'Real Yemeni',
        'reversed_reward_yer', v_reward_amount,
        'original_transaction_id', p_transaction_id
      )
    );
  END IF;

  UPDATE public.offerwall_me_postbacks
     SET ledger_transaction_id = v_ledger_id
   WHERE id = v_event_id;

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'status', v_status,
    'event_id', v_event_id,
    'ledger_transaction_id', v_ledger_id,
    'currency', 'YER',
    'currency_name', 'Real Yemeni',
    'reward_amount_yer', v_reward_amount
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.process_offerwall_me_postback(
  text, uuid, text, numeric, text, numeric, numeric, text, text, text, text, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.process_offerwall_me_postback(
  text, uuid, text, numeric, text, numeric, numeric, text, text, text, text, jsonb
) TO service_role;
