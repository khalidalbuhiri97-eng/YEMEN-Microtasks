-- Targeted repair: accept the escrow account already linked to funded advertiser campaigns.
-- Keeps UUID signature, admin checks, row locks, idempotency, double-entry payout,
-- commission handling, audit logging, and referral processing from the reviewed v032 RPC.
-- 5a. review_task_submission(UUID, TEXT, TEXT) RETURNS UUID
CREATE OR REPLACE FUNCTION public.review_task_submission(
    p_submission_id UUID,
    p_decision TEXT,
    p_review_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin_id UUID := auth.uid();
    v_decision TEXT := LOWER(TRIM(COALESCE(p_decision, '')));
    v_clean_note TEXT := NULLIF(TRIM(COALESCE(p_review_note, '')), '');
    v_now TIMESTAMPTZ := NOW();
    v_sub RECORD;
    v_task RECORD;
    v_wallet RECORD;
    v_escrow_acc RECORD;
    v_wallet_acc RECORD;
    v_rev_tasks_acc RECORD;
    v_rev_tasks_acc_id UUID := NULL;
    v_existing_tx RECORD;
    v_tx_id UUID;
    v_comm_tx_id UUID := NULL;
    v_idempotency_key TEXT;
    v_legacy_idempotency_key TEXT;
    v_comm_idempotency_key TEXT;
    v_reward_units NUMERIC(30,6);
    v_commission_units NUMERIC(30,6) := 0;
    v_total_escrow_debit NUMERIC(30,6);
    v_escrow_new_bal NUMERIC(30,6);
    v_wallet_new_bal NUMERIC(30,6);
    v_rev_new_bal NUMERIC(30,6);
    v_rows_affected INT := 0;
    v_lock_ids UUID[];
BEGIN
    IF v_admin_id IS NULL OR NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator permission required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_admin_id AND role = 'admin') THEN
        RAISE EXCEPTION 'Administrator permission required' USING ERRCODE = '42501';
    END IF;

    IF p_submission_id IS NULL THEN
        RAISE EXCEPTION 'Submission ID is required';
    END IF;

    IF v_decision NOT IN ('approve', 'reject') THEN
        RAISE EXCEPTION 'Decision must be approve or reject';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('review_task_submission_' || p_submission_id::text));

    SELECT * INTO v_sub FROM public.task_submissions WHERE id = p_submission_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Submission not found';
    END IF;

    v_idempotency_key := 'TASK_REWARD_PAYOUT:' || p_submission_id::text;
    v_legacy_idempotency_key := 'TASK-REWARD:' || p_submission_id::text;
    v_comm_idempotency_key := 'TASK-COMMISSION:' || p_submission_id::text;

    IF LOWER(v_sub.status) = 'approved' THEN
        IF v_decision = 'reject' THEN
            RAISE EXCEPTION 'Cannot reject an already approved submission';
        END IF;
        RETURN v_sub.reward_transaction_id;
    END IF;

    IF LOWER(v_sub.status) = 'rejected' THEN
        IF v_decision = 'approve' THEN
            RAISE EXCEPTION 'Cannot approve an already rejected submission';
        END IF;
        RETURN NULL::uuid;
    END IF;

    IF v_decision = 'reject' THEN
        UPDATE public.task_submissions
        SET status = 'rejected',
            review_note = v_clean_note,
            reviewed_by = v_admin_id,
            reviewed_at = v_now
        WHERE id = p_submission_id;

        INSERT INTO public.admin_logs (actor_id, action, entity_type, entity_id, details, created_at)
        VALUES (
            v_admin_id, 'REJECT_SUBMISSION', 'task_submission', p_submission_id,
            jsonb_build_object('task_id', v_sub.task_id, 'user_id', v_sub.user_id, 'review_note', v_clean_note),
            v_now
        );

        RETURN NULL::uuid;
    END IF;

    SELECT id INTO v_existing_tx
    FROM public.ledger_transactions
    WHERE idempotency_key IN (v_idempotency_key, v_legacy_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
        UPDATE public.task_submissions
        SET status = 'approved',
            reward_transaction_id = COALESCE(reward_transaction_id, v_existing_tx.id),
            reviewed_by = COALESCE(reviewed_by, v_admin_id),
            reviewed_at = COALESCE(reviewed_at, v_now)
        WHERE id = p_submission_id;

        RETURN v_existing_tx.id;
    END IF;

    SELECT * INTO v_task FROM public.tasks WHERE id = v_sub.task_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Task not found'; END IF;
    v_reward_units := ROUND(COALESCE(v_task.reward_units, 0)::numeric, 6);
    IF v_reward_units <= 0 THEN RAISE EXCEPTION 'Invalid task reward units'; END IF;
    IF v_task.approved_count >= v_task.slots THEN RAISE EXCEPTION 'Task slots have already been filled'; END IF;
    IF v_task.escrow_account_id IS NULL THEN RAISE EXCEPTION 'Task ESCROW account is not configured or funded'; END IF;

    v_commission_units := ROUND(GREATEST(0, COALESCE(v_task.commission_units, 0)::numeric), 6);

    IF v_commission_units > 0 THEN
        SELECT * INTO v_rev_tasks_acc
        FROM public.financial_accounts
        WHERE account_code = 'PLATFORM-REVENUE-TASKS'
        LIMIT 1;

        IF NOT FOUND OR LOWER(v_rev_tasks_acc.status) <> 'active' THEN
            RAISE EXCEPTION 'حساب إيرادات المهام (PLATFORM-REVENUE-TASKS) غير موجود أو غير مفعل؛ تم إيقاف اعتماد المهمة دون أي خصم جزئي.';
        END IF;
        v_rev_tasks_acc_id := v_rev_tasks_acc.id;
    END IF;

    SELECT * INTO v_wallet FROM public.wallets WHERE user_id = v_sub.user_id LIMIT 1;
    IF NOT FOUND OR LOWER(v_wallet.status) <> 'active' THEN
        RAISE EXCEPTION 'Performer wallet not found or inactive';
    END IF;

    SELECT * INTO v_wallet_acc
    FROM public.financial_accounts
    WHERE wallet_id = v_wallet.id AND account_type = 'wallet' AND LOWER(status) = 'active'
    LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Performer financial account not found or inactive'; END IF;

    IF v_task.escrow_account_id = v_wallet_acc.id THEN
        RAISE EXCEPTION 'Escrow account cannot equal performer wallet account';
    END IF;

    v_lock_ids := ARRAY[v_task.escrow_account_id, v_wallet_acc.id];
    IF v_rev_tasks_acc_id IS NOT NULL THEN
        v_lock_ids := array_append(v_lock_ids, v_rev_tasks_acc_id);
    END IF;

    PERFORM id FROM public.financial_accounts WHERE id = ANY(v_lock_ids) ORDER BY id ASC FOR UPDATE;

    SELECT * INTO v_escrow_acc FROM public.financial_accounts WHERE id = v_task.escrow_account_id;
    IF NOT FOUND OR LOWER(v_escrow_acc.status) <> 'active' THEN
        RAISE EXCEPTION 'Task ESCROW account not found or inactive';
    END IF;

    v_total_escrow_debit := ROUND(v_reward_units + v_commission_units, 6);
    IF v_escrow_acc.balance_units < v_total_escrow_debit THEN
        RAISE EXCEPTION 'رصيد ضمان المهمة غير كافٍ لتغطية المكافأة والعمولة (المتاح %، المطلوب %)',
            v_escrow_acc.balance_units, v_total_escrow_debit;
    END IF;

    INSERT INTO public.ledger_transactions (
        transaction_type, reference, idempotency_key, status, metadata, created_by, created_at
    ) VALUES (
        'TASK_REWARD_PAYOUT',
        'TASK-SUBMISSION:' || p_submission_id::text,
        v_idempotency_key,
        'posted',
        jsonb_build_object(
            'task_id', v_task.id,
            'task_title', v_task.title,
            'submission_id', p_submission_id,
            'performer_user_id', v_sub.user_id,
            'wallet_id', v_wallet.id,
            'reward_units', v_reward_units,
            'commission_units', v_commission_units,
            'currency', 'YER',
            'unit_scale', 1
        ),
        v_admin_id,
        v_now
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_entries (transaction_id, account_id, entry_side, amount_units, memo, created_at)
    VALUES
        (v_tx_id, v_escrow_acc.id, 'debit', v_reward_units, 'صرف مكافأة مهمة من الضمان: ' || v_task.title, v_now),
        (v_tx_id, v_wallet_acc.id, 'credit', v_reward_units, 'مكافأة إنجاز مهمة: ' || v_task.title, v_now);

    IF v_commission_units > 0 THEN
        INSERT INTO public.ledger_transactions (
            transaction_type, reference, idempotency_key, status, metadata, created_by, created_at
        ) VALUES (
            'TASK_COMMISSION_REVENUE',
            'TASK-SUBMISSION:' || p_submission_id::text,
            v_comm_idempotency_key,
            'posted',
            jsonb_build_object(
                'task_id', v_task.id,
                'submission_id', p_submission_id,
                'commission_units', v_commission_units,
                'currency', 'YER',
                'unit_scale', 1,
                'description', 'عمولة المنصة من المهمة: ' || v_task.title
            ),
            v_admin_id,
            v_now
        )
        RETURNING id INTO v_comm_tx_id;

        INSERT INTO public.ledger_entries (transaction_id, account_id, entry_side, amount_units, memo, created_at)
        VALUES
            (v_comm_tx_id, v_escrow_acc.id, 'debit', v_commission_units, 'خصم عمولة المنصة من ضمان المهمة: ' || v_task.title, v_now),
            (v_comm_tx_id, v_rev_tasks_acc_id, 'credit', v_commission_units, 'إيراد عمولة مهمة: ' || v_task.title, v_now);

        UPDATE public.financial_accounts
        SET balance_units = ROUND(balance_units + CASE WHEN LOWER(normal_side) = 'credit' THEN v_commission_units ELSE -v_commission_units END, 6)
        WHERE id = v_rev_tasks_acc_id
        RETURNING balance_units INTO v_rev_new_bal;

        GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
        IF v_rows_affected <> 1 OR v_rev_new_bal < 0 THEN
            RAISE EXCEPTION 'Failed to update PLATFORM-REVENUE-TASKS balance safely';
        END IF;
    END IF;

    UPDATE public.financial_accounts
    SET balance_units = ROUND(balance_units + CASE WHEN LOWER(normal_side) = 'debit' THEN v_total_escrow_debit ELSE -v_total_escrow_debit END, 6)
    WHERE id = v_escrow_acc.id
    RETURNING balance_units INTO v_escrow_new_bal;

    GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
    IF v_rows_affected <> 1 OR v_escrow_new_bal < 0 THEN
        RAISE EXCEPTION 'Failed to update ESCROW balance safely';
    END IF;

    UPDATE public.financial_accounts
    SET balance_units = ROUND(balance_units + CASE WHEN LOWER(normal_side) = 'credit' THEN v_reward_units ELSE -v_reward_units END, 6)
    WHERE id = v_wallet_acc.id
    RETURNING balance_units INTO v_wallet_new_bal;

    GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
    IF v_rows_affected <> 1 OR v_wallet_new_bal < 0 THEN
        RAISE EXCEPTION 'Failed to update performer wallet balance safely';
    END IF;

    UPDATE public.task_submissions
    SET status = 'approved',
        review_note = v_clean_note,
        reviewed_by = v_admin_id,
        reviewed_at = v_now,
        reward_transaction_id = v_tx_id
    WHERE id = p_submission_id;

    UPDATE public.tasks
    SET approved_count = approved_count + 1,
        budget_spent_yer = ROUND(COALESCE(budget_spent_yer, 0)::numeric + v_total_escrow_debit, 6),
        status = CASE WHEN approved_count + 1 >= slots THEN 'completed' ELSE status END
    WHERE id = v_task.id;

    INSERT INTO public.admin_logs (actor_id, action, entity_type, entity_id, details, created_at)
    VALUES (
        v_admin_id, 'APPROVE_SUBMISSION_PAYOUT', 'task_submission', p_submission_id,
        jsonb_build_object(
            'task_id', v_task.id, 'performer_user_id', v_sub.user_id,
            'reward_units', v_reward_units, 'commission_units', v_commission_units,
            'transaction_id', v_tx_id, 'commission_transaction_id', v_comm_tx_id,
            'escrow_new_balance', v_escrow_new_bal, 'wallet_new_balance', v_wallet_new_bal
        ),
        v_now
    );

    INSERT INTO public.financial_audit_logs (
        actor_user_id, action, entity_type, entity_id, metadata, created_at
    )
    VALUES (
        v_admin_id,
        'TASK_SUBMISSION_APPROVED',
        'task_submission',
        p_submission_id,
        jsonb_build_object(
            'submission_id', p_submission_id,
            'task_id', v_task.id,
            'transaction_id', v_tx_id,
            'reward_units', v_reward_units,
            'commission_units', v_commission_units,
            'commission_transaction_id', v_comm_tx_id
        ),
        v_now
    );

    IF to_regprocedure('public.process_referral_reward_for_submission(uuid)') IS NOT NULL THEN
        PERFORM public.process_referral_reward_for_submission(p_submission_id);
    END IF;

    RETURN v_tx_id;
END;
$$;
