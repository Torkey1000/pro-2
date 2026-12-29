-- Baseline schema-only dump (no row data, no secrets).
-- Source project ref intentionally omitted. Apply to an EMPTY Supabase project, then apply migrations 20261229100000 and 20261229110000 in order.
-- Note: unused plv8 extension line removed (unavailable on current Postgres); no plv8 objects existed.



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgsodium";






COMMENT ON SCHEMA "public" IS 'standard public schema';









CREATE EXTENSION IF NOT EXISTS "hypopg" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "index_advisor" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "insert_username" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgjwt" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "wrappers" WITH SCHEMA "extensions";






CREATE TYPE "public"."app_role" AS ENUM (
    'admin',
    'owner',
    'accountant',
    'hr_manager',
    'sales_manager',
    'viewer',
    'member',
    'hr',
    'project_manager',
    'employee',
    'cashier',
    'barber',
    'branch_manager'
);


ALTER TYPE "public"."app_role" OWNER TO "postgres";


CREATE TYPE "public"."entry_status" AS ENUM (
    'draft',
    'posted',
    'reversed',
    'cancelled'
);


ALTER TYPE "public"."entry_status" OWNER TO "postgres";


CREATE TYPE "public"."match_status" AS ENUM (
    'pending',
    'matched',
    'manual',
    'ignored'
);


ALTER TYPE "public"."match_status" OWNER TO "postgres";


CREATE TYPE "public"."tender_stage" AS ENUM (
    'lead',
    'qualification',
    'go_no_go',
    'proposal',
    'submitted',
    'awarded',
    'rejected',
    'cancelled'
);


ALTER TYPE "public"."tender_stage" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") RETURNS bigint
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  pred text := 'company_id = $1';
  col text;
  n bigint;
begin
  if to_regclass('public.employees') is null then
    return 0;
  end if;
  foreach col in array array['status', 'employment_status', 'employee_status']
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'employees'
                 and column_name = col) then
      pred := pred || format(
        ' and lower(coalesce(%I::text, '''')) not in (%s)', col,
        '''archived'',''terminated'',''ended'',''inactive'',''resigned'', '
        || '''dismissed'',''contract_ended'',''left'',''former'', '
        || '''مؤرشف'',''منتهي'',''منتهٍ'',''غير نشط'',''مستقيل'',''مفصول''');
    end if;
  end loop;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'is_archived') then
    pred := pred || ' and coalesce(is_archived, false) = false';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'archived_at') then
    pred := pred || ' and archived_at is null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'is_active') then
    pred := pred || ' and coalesce(is_active, true) = true';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'terminated_at') then
    pred := pred || ' and terminated_at is null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'termination_date') then
    pred := pred || ' and termination_date is null';
  end if;
  execute 'select count(*) from public.employees where ' || pred
    into n using p_company_id;
  return coalesce(n, 0);
end $_$;


ALTER FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") RETURNS bigint
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  pred text := 'company_id = $1';
  n bigint;
begin
  if to_regclass('public.users_companies') is null then
    return 0;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'users_companies' and column_name = 'status') then
    pred := pred ||
      ' and lower(coalesce(status::text, '''')) not in ('
      || '''inactive'',''suspended'',''revoked'',''archived'',''disabled'', '
      || '''ended'',''غير نشط'',''معلّق'',''معلق'',''مؤرشف'')';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'users_companies'
               and column_name = 'is_active') then
    pred := pred || ' and coalesce(is_active, true) = true';
  end if;
  execute 'select count(*) from public.users_companies where ' || pred
    into n using p_company_id;
  return coalesce(n, 0);
end $_$;


ALTER FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    AS $$
  select case
    when p_kind = 'employees' then
      coalesce((p_row ->> 'is_archived')::boolean, false)
      or coalesce((p_row ->> 'archived')::boolean, false)
      or nullif(p_row ->> 'archived_at', '') is not null
      or (p_row ->> 'is_active') = 'false'
      or nullif(p_row ->> 'terminated_at', '') is not null
      or nullif(p_row ->> 'termination_date', '') is not null
      or lower(coalesce(p_row ->> 'status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
      or lower(coalesce(p_row ->> 'employment_status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
      or lower(coalesce(p_row ->> 'employee_status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
    else
      (p_row ->> 'is_active') = 'false'
      or lower(coalesce(p_row ->> 'status', '')) in
         ('inactive','suspended','revoked','archived','disabled','ended',
          'غير نشط','معلّق','معلق','مؤرشف')
    end
$$;


ALTER FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."approve_agreement_change_request"("p_request_id" "uuid", "p_approver" "uuid" DEFAULT NULL::"uuid", "p_decision_reason" "text" DEFAULT NULL::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  req record;
  new_id uuid;
  eff date;
begin
  select * into req from public.agreement_change_requests
  where id = p_request_id for update;
  if not found then
    raise exception 'طلب تعديل الاتفاقية غير موجود';
  end if;
  if req.status <> 'submitted' then
    raise exception 'لا يُعتمد إلا طلب مقدم (الحالة الحالية: %)', req.status;
  end if;
  if req.requested_max_login_users is not null
     and req.requested_max_login_users
         < public.agreement_count_login_users(req.company_id) then
    raise exception 'الحد المطلوب لمستخدمي الدخول أقل من الاستخدام الحالي';
  end if;
  if req.requested_max_active_employees is not null
     and req.requested_max_active_employees
         < public.agreement_count_active_employees(req.company_id) then
    raise exception 'الحد المطلوب للموظفين النشطين أقل من الاستخدام الحالي';
  end if;
  eff := coalesce(req.effective_from, current_date);
  insert into public.company_agreements (
    company_id, max_login_users, max_active_employees, max_branches,
    effective_from, effective_to, status, approved_by, approved_at, notes)
  values (
    req.company_id, req.requested_max_login_users,
    req.requested_max_active_employees, req.requested_max_branches,
    eff, null, 'active', p_approver, now(), req.reason)
  returning id into new_id;
  if eff <= current_date then
    update public.company_agreements
    set status = 'superseded', updated_at = now()
    where company_id = req.company_id and id <> new_id
      and status = 'active' and effective_from <= current_date;
  end if;
  -- أقسام/ميزات الطلب تُطبق من تاريخ السريان نفسه؛ إغلاق قسم لا
  -- يحذف بياناته وفتحه يعيدها.
  insert into public.company_entitlements (
    company_id, agreement_id, module_key, feature_key, enabled,
    effective_from, notes)
  select req.company_id, new_id, e ->> 'module_key',
         nullif(e ->> 'feature_key', ''),
         coalesce((e ->> 'enabled')::boolean, true), eff, req.reason
  from jsonb_array_elements(
    coalesce(req.requested_entitlements, '[]'::jsonb)) as e
  where coalesce(e ->> 'module_key', '') <> ''
  on conflict (company_id, module_key, coalesce(feature_key, ''),
               effective_from)
  do update set enabled = excluded.enabled,
                agreement_id = excluded.agreement_id,
                notes = excluded.notes, updated_at = now();
  update public.agreement_change_requests
  set status = 'approved', decided_by = p_approver, decided_at = now(),
      decision_reason = nullif(trim(coalesce(p_decision_reason, '')), ''),
      updated_at = now()
  where id = p_request_id;
  return new_id;
end $$;


ALTER FUNCTION "public"."approve_agreement_change_request"("p_request_id" "uuid", "p_approver" "uuid", "p_decision_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."approve_payroll_run_atomic"("p_run_id" "uuid", "p_journal_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb", "p_expense_account_id" "uuid", "p_payable_account_id" "uuid", "p_gosi_payable_account_id" "uuid", "p_deductions_payable_account_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_run public.payroll_runs%rowtype;
  v_journal uuid;
begin
  select * into v_run from public.payroll_runs where id = p_run_id for update;
  if not found then raise exception 'المسيّر غير موجود'; end if;
  perform public.assert_company_writer(v_run.company_id,
    array['owner', 'admin', 'hr', 'accountant']);
  if v_run.status in ('approved', 'paid')
     and v_run.accrual_journal_entry_id is not null then
    return jsonb_build_object('run_id', v_run.id,
      'journal_entry_id', v_run.accrual_journal_entry_id, 'already', true);
  end if;
  if v_run.status not in ('draft', 'pending_approval') then
    raise exception 'المسيّر ليس بانتظار الاعتماد';
  end if;
  v_journal := public.post_journal_internal(v_run.company_id,
    'payroll-accrual:' || v_run.id::text, p_journal_date,
    p_journal_description, v_run.number, p_journal_lines);
  update public.payroll_runs set
    status = 'approved', accrual_journal_entry_id = v_journal,
    expense_account_id = p_expense_account_id,
    payable_account_id = p_payable_account_id,
    gosi_payable_account_id = p_gosi_payable_account_id,
    deductions_payable_account_id = p_deductions_payable_account_id,
    approved_by = auth.uid(), approved_at = now(), updated_at = now()
  where id = v_run.id;
  return jsonb_build_object('run_id', v_run.id,
    'journal_entry_id', v_journal, 'already', false);
end $$;


ALTER FUNCTION "public"."approve_payroll_run_atomic"("p_run_id" "uuid", "p_journal_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb", "p_expense_account_id" "uuid", "p_payable_account_id" "uuid", "p_gosi_payable_account_id" "uuid", "p_deductions_payable_account_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."approve_request"("p_type" "text", "p_id" "uuid", "p_action" "text", "p_notes" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
  v_company uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرّح';
  END IF;
  IF p_action NOT IN ('approve','reject') THEN
    RAISE EXCEPTION 'إجراء غير صالح';
  END IF;

  IF p_type = 'leave' THEN
    IF NOT public.has_any_role(v_uid, ARRAY['admin','owner','hr_manager']) THEN
      RAISE EXCEPTION 'لا تملك صلاحية اعتماد الإجازات';
    END IF;

    SELECT to_jsonb(l), l.company_id INTO v_old, v_company FROM public.leaves l WHERE l.id = p_id;
    IF v_old IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود'; END IF;
    IF v_old->>'status' <> 'pending' THEN RAISE EXCEPTION 'تمت معالجة الطلب مسبقاً'; END IF;

    UPDATE public.leaves
      SET status = CASE WHEN p_action = 'approve' THEN 'approved' ELSE 'rejected' END,
          approved_by = v_uid,
          approved_at = now(),
          rejection_reason = CASE WHEN p_action = 'reject' THEN p_notes ELSE rejection_reason END,
          updated_at = now()
      WHERE id = p_id
      RETURNING to_jsonb(leaves.*) INTO v_new;

  ELSIF p_type = 'journal_entry' THEN
    IF NOT public.has_any_role(v_uid, ARRAY['admin','owner','accountant','finance_manager']) THEN
      RAISE EXCEPTION 'لا تملك صلاحية اعتماد القيود';
    END IF;

    SELECT to_jsonb(j), j.company_id INTO v_old, v_company FROM public.journal_entries j WHERE j.id = p_id;
    IF v_old IS NULL THEN RAISE EXCEPTION 'القيد غير موجود'; END IF;
    IF v_old->>'status' <> 'draft' THEN RAISE EXCEPTION 'تمت معالجة القيد مسبقاً'; END IF;
    IF p_action = 'approve' AND COALESCE((v_old->>'total_debit')::numeric,0) <> COALESCE((v_old->>'total_credit')::numeric,0) THEN
      RAISE EXCEPTION 'القيد غير متوازن، لا يمكن ترحيله';
    END IF;

    UPDATE public.journal_entries
      SET status = CASE WHEN p_action = 'approve' THEN 'posted' ELSE 'cancelled' END,
          approved_by = v_uid,
          approved_at = now(),
          posted_by = CASE WHEN p_action = 'approve' THEN v_uid ELSE posted_by END,
          posted_at = CASE WHEN p_action = 'approve' THEN now() ELSE posted_at END,
          updated_at = now()
      WHERE id = p_id
      RETURNING to_jsonb(journal_entries.*) INTO v_new;
  ELSE
    RAISE EXCEPTION 'نوع طلب غير مدعوم';
  END IF;

  INSERT INTO public.audit_trail (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES (
    CASE WHEN p_type = 'leave' THEN 'leaves' ELSE 'journal_entries' END,
    p_id::text,
    CASE WHEN p_action = 'approve' THEN 'APPROVE' ELSE 'REJECT' END,
    v_old,
    v_new || jsonb_build_object('approval_notes', p_notes),
    v_uid,
    v_company
  );

  RETURN jsonb_build_object('success', true, 'status', v_new->>'status');
END;
$$;


ALTER FUNCTION "public"."approve_request"("p_type" "text", "p_id" "uuid", "p_action" "text", "p_notes" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assert_company_writer"("p_company_id" "uuid", "p_roles" "text"[]) RETURNS "void"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if p_company_id is null then
    raise exception 'شركة العملية غير محددة';
  end if;
  if auth.uid() is null or public.is_platform_owner() then return; end if;
  if not public.has_company_role(p_company_id, p_roles) then
    raise exception 'دورك في هذه المنشأة لا يسمح بهذه العملية المحاسبية';
  end if;
end $$;


ALTER FUNCTION "public"."assert_company_writer"("p_company_id" "uuid", "p_roles" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assert_journal_item_account_scope"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_company_id uuid;
  v_account_company_id uuid;
  v_account_is_active boolean;
BEGIN
  SELECT company_id
    INTO v_company_id
  FROM public.journal_entries
  WHERE id = NEW.journal_entry_id;

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'لا يمكن إضافة بند لقيد بلا شركة محددة';
  END IF;

  SELECT company_id, is_active
    INTO v_account_company_id, v_account_is_active
  FROM public.chart_of_accounts
  WHERE id = NEW.account_id;

  IF NOT FOUND OR NOT COALESCE(v_account_is_active, false) THEN
    RAISE EXCEPTION 'الحساب المحاسبي غير موجود أو غير نشط';
  END IF;

  IF v_account_company_id IS NOT NULL AND v_account_company_id <> v_company_id THEN
    RAISE EXCEPTION 'لا يمكن استخدام حساب تابع لشركة أخرى';
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."assert_journal_item_account_scope"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."audit_chart_of_accounts_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_trail (table_name, record_id, action, new_data, user_id, company_id)
    VALUES ('chart_of_accounts', NEW.id::text, 'INSERT', to_jsonb(NEW), auth.uid(), NEW.company_id);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO audit_trail (table_name, record_id, action, old_data, new_data, user_id, company_id)
    VALUES ('chart_of_accounts', NEW.id::text, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid(), NEW.company_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO audit_trail (table_name, record_id, action, old_data, user_id, company_id)
    VALUES ('chart_of_accounts', OLD.id::text, 'DELETE', to_jsonb(OLD), auth.uid(), OLD.company_id);
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."audit_chart_of_accounts_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."audit_journal_entries_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_trail (table_name, record_id, action, new_data, user_id, company_id)
    VALUES ('journal_entries', NEW.id::text, 'INSERT', to_jsonb(NEW), auth.uid(), NEW.company_id);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO audit_trail (table_name, record_id, action, old_data, new_data, user_id, company_id)
    VALUES ('journal_entries', NEW.id::text, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid(), NEW.company_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO audit_trail (table_name, record_id, action, old_data, user_id, company_id)
    VALUES ('journal_entries', OLD.id::text, 'DELETE', to_jsonb(OLD), auth.uid(), OLD.company_id);
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."audit_journal_entries_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."audit_trigger"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  INSERT INTO public.security_audit_log (
    user_id, action, table_name, record_id, old_values, new_values
  ) VALUES (
    auth.uid(),
    TG_OP,
    TG_TABLE_NAME,
    COALESCE(NEW.id, OLD.id),
    CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN to_jsonb(NEW) ELSE NULL END
  );
  
  RETURN CASE TG_OP
    WHEN 'DELETE' THEN OLD
    ELSE NEW
  END;
END;
$$;


ALTER FUNCTION "public"."audit_trigger"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."calculate_cash_flow"("start_date" "date", "end_date" "date") RETURNS TABLE("total_inflow" numeric, "total_outflow" numeric, "net_flow" numeric, "flow_ratio" numeric)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  WITH inflows AS (
    SELECT COALESCE(SUM(credit_amount), 0) as total_in
    FROM public.accounting_transactions
    WHERE transaction_date BETWEEN start_date AND end_date
    AND credit_amount > 0
  ),
  outflows AS (
    SELECT COALESCE(SUM(debit_amount), 0) as total_out
    FROM public.accounting_transactions
    WHERE transaction_date BETWEEN start_date AND end_date
    AND debit_amount > 0
  )
  SELECT 
    i.total_in,
    o.total_out,
    (i.total_in - o.total_out),
    CASE 
      WHEN o.total_out > 0 THEN ((i.total_in - o.total_out) / o.total_out) * 100
      ELSE 0
    END
  FROM inflows i, outflows o;
END;
$$;


ALTER FUNCTION "public"."calculate_cash_flow"("start_date" "date", "end_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."calculate_employee_kpi"("emp_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  result jsonb := '{}';
  task_completion_rate numeric := 0;
  project_success_rate numeric := 0;
  attendance_rate numeric := 100;
  total_tasks integer := 0;
  completed_tasks integer := 0;
  total_projects integer := 0;
  completed_projects integer := 0;
BEGIN
  SELECT COUNT(*) INTO total_tasks
  FROM public.project_tasks pt
  WHERE pt.assignee_id = emp_id;

  SELECT COUNT(*) INTO completed_tasks
  FROM public.project_tasks pt
  WHERE pt.assignee_id = emp_id AND pt.status = 'completed';

  IF total_tasks > 0 THEN
    task_completion_rate := (completed_tasks * 100.0) / total_tasks;
  END IF;

  SELECT COUNT(*) INTO total_projects
  FROM public.project_employee_assignments pea
  WHERE pea.employee_id = emp_id;

  SELECT COUNT(*) INTO completed_projects
  FROM public.project_employee_assignments pea
  JOIN public.projects p ON p.id = pea.project_id
  WHERE pea.employee_id = emp_id AND p.status = 'completed';

  IF total_projects > 0 THEN
    project_success_rate := (completed_projects * 100.0) / total_projects;
  END IF;

  result := jsonb_build_object(
    'task_completion_rate', task_completion_rate,
    'project_success_rate', project_success_rate,
    'attendance_rate', attendance_rate,
    'total_tasks', total_tasks,
    'completed_tasks', completed_tasks,
    'total_projects', total_projects,
    'completed_projects', completed_projects,
    'overall_score', (task_completion_rate + project_success_rate + attendance_rate) / 3
  );

  UPDATE public.employee_performance 
  SET 
    performance_score = (result->>'overall_score')::numeric,
    tasks_completed = completed_tasks,
    projects_completed = completed_projects,
    attendance_rate = attendance_rate,
    kpi_metrics = result
  WHERE employee_id = emp_id 
    AND evaluation_period = 'تقييم أولي';

  RETURN result;
END;
$$;


ALTER FUNCTION "public"."calculate_employee_kpi"("emp_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_access_company_finance"("_company" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT _company IS NOT NULL
     AND public.has_any_company_role(
       auth.uid(),
       _company,
       ARRAY['admin', 'owner', 'accountant']::public.app_role[]
     );
$$;


ALTER FUNCTION "public"."can_access_company_finance"("_company" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_journal_entry_balance"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  total_debit NUMERIC;
  total_credit NUMERIC;
BEGIN
  -- Calculate totals from journal_entry_items
  SELECT 
    COALESCE(SUM(debit), 0),
    COALESCE(SUM(credit), 0)
  INTO total_debit, total_credit
  FROM journal_entry_items
  WHERE journal_entry_id = NEW.id;
  
  -- Update the journal entry with calculated totals
  NEW.total_debit := total_debit;
  NEW.total_credit := total_credit;
  
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."check_journal_entry_balance"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_access_state"("p_company_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  agr record;
  sub record;
begin
  if p_company_id is null then return 'no_company'; end if;
  if not exists (select 1 from public.companies where id = p_company_id) then
    return 'no_company';
  end if;
  select * into agr from public.company_agreements
   where company_id = p_company_id
     and status in ('active', 'suspended', 'expired')
     and effective_from <= current_date
   order by effective_from desc, created_at desc limit 1;
  if not found then
    if exists (select 1 from public.company_agreements
               where company_id = p_company_id and status = 'active'
                 and effective_from > current_date) then
      return 'agreement_not_started';
    end if;
    return 'no_agreement';
  end if;
  if agr.status = 'suspended' then return 'agreement_suspended'; end if;
  if agr.status <> 'active'
     or (agr.effective_to is not null and agr.effective_to < current_date) then
    return 'agreement_ended';
  end if;
  select * into sub from public.company_subscriptions
   where company_id = p_company_id
   order by created_at desc limit 1;
  if not found then return 'writable'; end if;
  if sub.status = 'suspended' then return 'subscription_suspended'; end if;
  if sub.status in ('expired', 'cancelled') then
    return 'subscription_' || sub.status;
  end if;
  if sub.status = 'trial' and (
       (sub.trial_ends_at is not null and sub.trial_ends_at < now())
       or sub.current_period_end < current_date) then
    return 'subscription_expired';
  end if;
  if sub.status in ('active', 'past_due')
     and sub.current_period_end < current_date then
    return 'subscription_expired';
  end if;
  if sub.status in ('trial', 'active', 'past_due') then return 'writable'; end if;
  return 'subscription_' || coalesce(sub.status, 'unknown');
end $$;


ALTER FUNCTION "public"."company_access_state"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_creator_owner"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is not null and not public.is_investor_user() then
    insert into public.users_companies (user_id, company_id, role, status)
    values (auth.uid(), new.id, 'owner', 'active')
    on conflict (user_id, company_id) do nothing;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."company_creator_owner"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select public.company_module_enabled(p_company_id, p_module_key)
    and case
      when exists (
        select 1 from public.company_agreements
        where company_id = p_company_id and full_access
          and status = 'active' and effective_from <= current_date
          and (effective_to is null or effective_to >= current_date))
        then true
      when not exists (
        select 1 from public.company_entitlements
        where company_id = p_company_id and module_key = p_module_key
          and feature_key is not null
          and effective_from <= current_date) then true
      else coalesce((
        select enabled from public.company_entitlements
        where company_id = p_company_id and module_key = p_module_key
          and feature_key = p_feature_key
          and effective_from <= current_date
          and (effective_to is null or effective_to >= current_date)
        order by effective_from desc, created_at desc limit 1), false)
      end
$$;


ALTER FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select case
    when p_company_id is null then true
    when p_module_key = 'salon' and not exists (
      select 1 from public.companies
      where id = p_company_id and tenant_type = 'salon') then false
    when p_module_key in ('dashboard', 'billing') then true
    when exists (
      select 1 from public.company_agreements
      where company_id = p_company_id and full_access
        and status = 'active' and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date))
      then true
    else coalesce((
      select enabled from public.company_entitlements
      where company_id = p_company_id and module_key = p_module_key
        and feature_key is null
        and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date)
      order by effective_from desc, created_at desc limit 1), true)
    end
$$;


ALTER FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_role"("p_company_id" "uuid") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select role from public.users_companies
  where user_id = auth.uid() and company_id = p_company_id
    and status = 'active' limit 1
$$;


ALTER FUNCTION "public"."company_role"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."company_writable"("p_company_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select public.company_access_state(p_company_id) = 'writable'
$$;


ALTER FUNCTION "public"."company_writable"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."count_journal_entries"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  entry_count integer;
BEGIN
  SELECT COUNT(*) INTO entry_count
  FROM public.journal_entries;
  RETURN entry_count;
END;
$$;


ALTER FUNCTION "public"."count_journal_entries"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_accounting_event"("p_company_id" "uuid", "p_source_type" "text", "p_source_id" "uuid", "p_accounting_event" "text", "p_entry_date" "date", "p_description" "text", "p_currency" "text", "p_idempotency_key" "uuid", "p_lines" "jsonb", "p_auto_post" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.accounting_events%ROWTYPE;
  v_journal_entry_id uuid;
  v_total_debit numeric := 0;
  v_total_credit numeric := 0;
  v_line_count integer := 0;
  v_request_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'المصادقة مطلوبة';
  END IF;

  IF p_company_id IS NULL OR p_source_type IS NULL OR btrim(p_source_type) = ''
     OR p_source_id IS NULL OR p_accounting_event IS NULL OR btrim(p_accounting_event) = ''
     OR p_entry_date IS NULL OR p_description IS NULL OR btrim(p_description) = ''
     OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'بيانات الحدث المحاسبي غير مكتملة';
  END IF;

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على بندين محاسبيين على الأقل';
  END IF;

  IF NOT public.can_access_company_finance(p_company_id) THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء قيد مالي لهذه الشركة';
  END IF;

  v_request_hash := md5(
    jsonb_build_object(
      'company_id', p_company_id,
      'source_type', p_source_type,
      'source_id', p_source_id,
      'accounting_event', p_accounting_event,
      'entry_date', p_entry_date,
      'description', p_description,
      'currency', COALESCE(p_currency, 'SAR'),
      'lines', p_lines,
      'auto_post', p_auto_post
    )::text
  );

  INSERT INTO public.accounting_events (
    company_id,
    source_type,
    source_id,
    accounting_event,
    idempotency_key,
    request_hash,
    requested_by,
    status
  ) VALUES (
    p_company_id,
    p_source_type,
    p_source_id,
    p_accounting_event,
    p_idempotency_key,
    v_request_hash,
    v_user_id,
    'processing'
  ) ON CONFLICT DO NOTHING
  RETURNING * INTO v_event;

  IF v_event.id IS NULL THEN
    SELECT *
      INTO v_event
    FROM public.accounting_events
    WHERE company_id = p_company_id
      AND (
        idempotency_key = p_idempotency_key
        OR (source_type = p_source_type AND source_id = p_source_id AND accounting_event = p_accounting_event)
      )
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_event.request_hash <> v_request_hash THEN
      RAISE EXCEPTION 'لا يمكن إعادة استخدام مفتاح التكرار أو المصدر مع بيانات مختلفة';
    END IF;

    IF v_event.status IN ('draft', 'posted') AND v_event.journal_entry_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'event_id', v_event.id,
        'journal_entry_id', v_event.journal_entry_id,
        'status', v_event.status,
        'reused', true
      );
    END IF;

    RAISE EXCEPTION 'الحدث المحاسبي قيد المعالجة؛ أعد المحاولة لاحقاً';
  END IF;

  WITH parsed_lines AS (
    SELECT *
    FROM jsonb_to_recordset(p_lines) AS x(
      account_id uuid,
      description text,
      debit numeric,
      credit numeric,
      currency text,
      exchange_rate numeric,
      tax_amount numeric,
      tax_code text,
      dimension1 text,
      dimension2 text
    )
  )
  SELECT
    COALESCE(SUM(COALESCE(debit, 0)), 0),
    COALESCE(SUM(COALESCE(credit, 0)), 0),
    COUNT(*)
  INTO v_total_debit, v_total_credit, v_line_count
  FROM parsed_lines;

  IF v_line_count < 2 OR ABS(v_total_debit - v_total_credit) > 0.009 THEN
    RAISE EXCEPTION 'بنود القيد غير متوازنة';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_lines) AS x(account_id uuid, debit numeric, credit numeric)
    WHERE account_id IS NULL
       OR (COALESCE(debit, 0) <= 0 AND COALESCE(credit, 0) <= 0)
       OR (COALESCE(debit, 0) > 0 AND COALESCE(credit, 0) > 0)
  ) THEN
    RAISE EXCEPTION 'يتضمن القيد بنوداً غير صالحة';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_lines) AS x(account_id uuid)
    LEFT JOIN public.chart_of_accounts coa ON coa.id = x.account_id
    WHERE coa.id IS NULL
       OR NOT COALESCE(coa.is_active, false)
       OR (coa.company_id IS NOT NULL AND coa.company_id <> p_company_id)
  ) THEN
    RAISE EXCEPTION 'يتضمن القيد حساباً غير نشط أو تابعاً لشركة أخرى';
  END IF;

  INSERT INTO public.journal_entries (
    entry_date,
    description,
    reference_number,
    status,
    total_debit,
    total_credit,
    created_by,
    entry_name,
    entry_type,
    currency,
    company_id,
    source_type,
    source_id,
    accounting_event,
    idempotency_key
  ) VALUES (
    p_entry_date,
    p_description,
    upper(left(p_source_type, 12)) || '-' || left(p_source_id::text, 8),
    'draft',
    v_total_debit,
    v_total_credit,
    v_user_id,
    p_description,
    p_accounting_event,
    COALESCE(NULLIF(btrim(p_currency), ''), 'SAR'),
    p_company_id,
    p_source_type,
    p_source_id,
    p_accounting_event,
    p_idempotency_key
  ) RETURNING id INTO v_journal_entry_id;

  INSERT INTO public.journal_entry_items (
    journal_entry_id,
    account_id,
    description,
    debit,
    credit,
    currency,
    exchange_rate,
    tax_amount,
    tax_code,
    dimension1,
    dimension2
  )
  SELECT
    v_journal_entry_id,
    x.account_id,
    NULLIF(btrim(x.description), ''),
    COALESCE(x.debit, 0),
    COALESCE(x.credit, 0),
    COALESCE(NULLIF(btrim(x.currency), ''), COALESCE(NULLIF(btrim(p_currency), ''), 'SAR')),
    COALESCE(x.exchange_rate, 1),
    COALESCE(x.tax_amount, 0),
    x.tax_code,
    x.dimension1,
    x.dimension2
  FROM jsonb_to_recordset(p_lines) AS x(
    account_id uuid,
    description text,
    debit numeric,
    credit numeric,
    currency text,
    exchange_rate numeric,
    tax_amount numeric,
    tax_code text,
    dimension1 text,
    dimension2 text
  );

  IF p_auto_post THEN
    UPDATE public.journal_entries
    SET status = 'posted',
        posted_by = v_user_id,
        posted_at = now(),
        is_approved = true,
        approved_by = v_user_id,
        approved_at = now()
    WHERE id = v_journal_entry_id;
  END IF;

  UPDATE public.accounting_events
  SET journal_entry_id = v_journal_entry_id,
      status = CASE WHEN p_auto_post THEN 'posted' ELSE 'draft' END,
      processed_at = now()
  WHERE id = v_event.id;

  INSERT INTO public.audit_trail (
    company_id,
    user_id,
    table_name,
    record_id,
    action,
    old_data,
    new_data
  ) VALUES (
    p_company_id,
    v_user_id,
    'journal_entries',
    v_journal_entry_id::text,
    CASE WHEN p_auto_post THEN 'POST' ELSE 'CREATE_DRAFT' END,
    NULL,
    jsonb_build_object(
      'accounting_event_id', v_event.id,
      'source_type', p_source_type,
      'source_id', p_source_id,
      'accounting_event', p_accounting_event,
      'total_debit', v_total_debit,
      'total_credit', v_total_credit
    )
  );

  RETURN jsonb_build_object(
    'event_id', v_event.id,
    'journal_entry_id', v_journal_entry_id,
    'status', CASE WHEN p_auto_post THEN 'posted' ELSE 'draft' END,
    'reused', false
  );
END;
$$;


ALTER FUNCTION "public"."create_accounting_event"("p_company_id" "uuid", "p_source_type" "text", "p_source_id" "uuid", "p_accounting_event" "text", "p_entry_date" "date", "p_description" "text", "p_currency" "text", "p_idempotency_key" "uuid", "p_lines" "jsonb", "p_auto_post" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_api_integration"("integration_name" "text", "integration_type" "text", "integration_endpoint" "text", "integration_api_key" "text" DEFAULT NULL::"text", "integration_headers" "text" DEFAULT '{}'::"text", "integration_events" "text"[] DEFAULT '{}'::"text"[], "integration_active" boolean DEFAULT true, "integration_config" "text" DEFAULT '{}'::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.is_admin_owner() THEN
    RAISE EXCEPTION 'غير مصرّح';
  END IF;
  INSERT INTO public.api_integrations (name, type, endpoint, api_key_encrypted, headers, events, is_active, configuration)
  VALUES (integration_name, integration_type, integration_endpoint, integration_api_key,
          integration_headers::jsonb, integration_events, integration_active, integration_config::jsonb)
  RETURNING id INTO new_id;
  RETURN new_id;
END; $$;


ALTER FUNCTION "public"."create_api_integration"("integration_name" "text", "integration_type" "text", "integration_endpoint" "text", "integration_api_key" "text", "integration_headers" "text", "integration_events" "text"[], "integration_active" boolean, "integration_config" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text" DEFAULT NULL::"text", "p_activity" "text" DEFAULT NULL::"text", "p_cr_number" "text" DEFAULT NULL::"text", "p_cr_city" "text" DEFAULT NULL::"text", "p_cr_expiry" "date" DEFAULT NULL::"date") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_company_id uuid;
begin
  insert into public.companies (name, tax_number, phone, legal_form, activity, cr_number, cr_city, cr_expiry)
  values (p_name, p_tax_number, p_phone, p_legal_form, p_activity, p_cr_number, p_cr_city, p_cr_expiry)
  returning id into v_company_id;

  insert into public.user_companies (user_id, company_id, role)
  values (p_owner_user_id, v_company_id, 'owner');

  return v_company_id;
end;
$$;


ALTER FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_employee_accounts"("emp_id" "uuid", "emp_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  emp_number text;
BEGIN
  SELECT employment_number INTO emp_number FROM public.employees WHERE id = emp_id;
  IF emp_number IS NULL THEN
    emp_number := 'EMP' || LPAD(extract(epoch from now())::text, 10, '0');
    UPDATE public.employees SET employment_number = emp_number WHERE id = emp_id;
  END IF;

  INSERT INTO public.employee_accounts (employee_id, account_number, account_name, account_type)
  VALUES (emp_id, '5100' || emp_number, 'راتب ' || emp_name, 'expense');

  INSERT INTO public.employee_accounts (employee_id, account_number, account_name, account_type)
  VALUES (emp_id, '2100' || emp_number, 'مستحقات ' || emp_name, 'liability');

  INSERT INTO public.employee_accounts (employee_id, account_number, account_name, account_type)
  VALUES (emp_id, '5200' || emp_number, 'تأمينات اجتماعية - حصة الشركة - ' || emp_name, 'expense');

  INSERT INTO public.employee_accounts (employee_id, account_number, account_name, account_type)
  VALUES (emp_id, '2200' || emp_number, 'تأمينات اجتماعية - حصة الموظف - ' || emp_name, 'liability');
END;
$$;


ALTER FUNCTION "public"."create_employee_accounts"("emp_id" "uuid", "emp_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_salary_journal_entry"("emp_id" "uuid", "salary_record_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  journal_id uuid; emp_name text; emp_number text; emp_company uuid;
  salary_data record; acc_expense uuid; acc_payable uuid; acc_gosi uuid;
BEGIN
  SELECT e.name, e.employment_number, e.company_id
    INTO emp_name, emp_number, emp_company
  FROM public.employees e WHERE e.id = emp_id;

  SELECT * INTO salary_data FROM public.salary_records WHERE id = salary_record_id;
  IF salary_data IS NULL THEN RAISE EXCEPTION 'سجل الراتب غير موجود'; END IF;

  acc_expense := public.get_or_create_account(emp_company, '5110', 'مصروف الرواتب والأجور', 'expense', 'debit');
  acc_payable := public.get_or_create_account(emp_company, '2110', 'رواتب مستحقة الدفع', 'liability', 'credit');
  acc_gosi    := public.get_or_create_account(emp_company, '2120', 'التأمينات الاجتماعية المستحقة', 'liability', 'credit');

  INSERT INTO public.journal_entries (
    description, entry_date, reference_number, status, entry_type, company_id
  ) VALUES (
    'راتب الموظف ' || COALESCE(emp_name,'') || ' لشهر ' || to_char(salary_data.payment_date, 'YYYY-MM'),
    salary_data.payment_date,
    'SAL-' || COALESCE(emp_number, LEFT(emp_id::text,8)) || '-' || to_char(salary_data.payment_date, 'YYYYMM'),
    'draft', 'payroll', emp_company
  ) RETURNING id INTO journal_id;

  INSERT INTO public.journal_entry_items (journal_entry_id, account_id, description, debit, credit)
  VALUES (journal_id, acc_expense, 'راتب إجمالي - ' || COALESCE(emp_name,''), salary_data.total_salary, 0);

  INSERT INTO public.journal_entry_items (journal_entry_id, account_id, description, debit, credit)
  VALUES (journal_id, acc_payable, 'صافي الراتب المستحق', 0,
    salary_data.total_salary - COALESCE(salary_data.gosi_subscription, 0));

  IF COALESCE(salary_data.gosi_subscription, 0) > 0 THEN
    INSERT INTO public.journal_entry_items (journal_entry_id, account_id, description, debit, credit)
    VALUES (journal_id, acc_gosi, 'تأمينات اجتماعية - حصة الموظف', 0, salary_data.gosi_subscription);
  END IF;

  UPDATE public.journal_entries SET status = 'posted' WHERE id = journal_id;

  INSERT INTO public.payroll_journal_entries (
    employee_id, journal_entry_id, salary_record_id,
    gross_salary, net_salary, total_deductions, gosi_employee
  ) VALUES (
    emp_id, journal_id, salary_record_id,
    salary_data.total_salary,
    salary_data.total_salary - COALESCE(salary_data.gosi_subscription, 0),
    COALESCE(salary_data.gosi_subscription, 0),
    COALESCE(salary_data.gosi_subscription, 0)
  );

  RETURN journal_id;
END; $$;


ALTER FUNCTION "public"."create_salary_journal_entry"("emp_id" "uuid", "salary_record_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_salon_invoice_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_client_id" "uuid", "p_service_id" "uuid", "p_issue_date" "date", "p_issue_time" "text", "p_subtotal" numeric, "p_taxable" numeric, "p_vat" numeric, "p_total" numeric, "p_vat_rate" numeric, "p_cash" numeric, "p_card" numeric, "p_journal_lines" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  v_client public.clients%rowtype;
  v_service public.products%rowtype;
  v_registered boolean;
  v_existing public.invoices%rowtype;
  v_number text;
  v_invoice uuid;
  v_journal uuid;
  v_seq bigint;
begin
  perform public.assert_company_writer(p_company_id,
    array['owner', 'admin', 'accountant']);
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 3 then
    raise exception 'مفتاح منع التكرار مطلوب لفاتورة الصالون';
  end if;
  perform pg_advisory_xact_lock(
    hashtext('salon-invoice:' || p_company_id::text || ':' || p_idempotency_key));
  select * into v_existing from public.invoices
  where company_id = p_company_id and idempotency_key = p_idempotency_key
  order by created_at limit 1;
  if found then
    return jsonb_build_object('invoice_id', v_existing.id,
      'number', v_existing.number, 'already', true);
  end if;
  select * into v_client from public.clients where id = p_client_id;
  if not found or (v_client.company_id is not null
                   and v_client.company_id is distinct from p_company_id) then
    raise exception 'العميلة غير مسجلة في هذه المنشأة';
  end if;
  select * into v_service from public.products where id = p_service_id;
  if not found or (v_service.company_id is not null
                   and v_service.company_id is distinct from p_company_id)
     or coalesce(v_service.is_stock_tracked, true)
     or not coalesce(v_service.is_active, true) then
    raise exception 'الخدمة غير مسجلة كخدمة بلا تتبع مخزوني في هذه المنشأة';
  end if;
  select coalesce(vat_registered, false) into v_registered
  from public.companies where id = p_company_id;
  if not coalesce(v_registered, false) and coalesce(p_vat, 0) <> 0 then
    raise exception 'منشأة غير مسجلة ضريبياً: ضريبة الفاتورة يجب أن تكون صفراً';
  end if;
  if p_total <= 0 or round(p_taxable + p_vat, 2) <> round(p_total, 2)
     or round(p_cash + p_card, 2) <> round(p_total, 2)
     or p_cash < 0 or p_card < 0 then
    raise exception 'مبالغ فاتورة الصالون غير متسقة: الأساس والضريبة والدفع يجب أن تساوي الإجمالي';
  end if;
  perform pg_advisory_xact_lock(
    hashtext('invoice-number:' || p_company_id::text || ':INV:'
             || extract(year from p_issue_date)::text));
  select coalesce(max((substring(number from
    ('^INV-' || extract(year from p_issue_date)::text || '-([0-9]+)$')))::bigint), 0) + 1
    into v_seq
  from public.invoices
  where company_id = p_company_id
    and number ~ ('^INV-' || extract(year from p_issue_date)::text || '-[0-9]+$');
  v_number := 'INV-' || extract(year from p_issue_date)::text || '-'
    || lpad(v_seq::text, 4, '0');
  insert into public.invoices
    (company_id, kind, number, document_type, client_id, partner_name,
     partner_vat_number, issue_date, issue_time, status,
     subtotal, discount, taxable, vat, total, idempotency_key, created_by)
  values
    (p_company_id, 'sales', v_number, 'simplified', p_client_id, v_client.name,
     nullif(v_client.vat_number, ''), p_issue_date,
     nullif(p_issue_time, '')::time, 'issued',
     p_subtotal, 0, p_taxable, p_vat, p_total, p_idempotency_key, auth.uid())
  returning id into v_invoice;
  insert into public.invoice_lines
    (company_id, invoice_id, product_id, description, quantity,
     unit_price, discount_percent, vat_rate)
  values
    (p_company_id, v_invoice, p_service_id, v_service.name_ar, 1,
     p_taxable, 0, coalesce(p_vat_rate, 0));
  if p_cash > 0 then
    insert into public.invoice_payments
      (company_id, invoice_id, amount, payment_date, method, created_by)
    values (p_company_id, v_invoice, p_cash, p_issue_date, 'cash', auth.uid());
  end if;
  if p_card > 0 then
    insert into public.invoice_payments
      (company_id, invoice_id, amount, payment_date, method, created_by)
    values (p_company_id, v_invoice, p_card, p_issue_date, 'card', auth.uid());
  end if;
  v_journal := public.post_journal_internal(p_company_id,
    p_idempotency_key || ':journal', p_issue_date,
    'فاتورة صالون ' || v_number, v_number, p_journal_lines);
  update public.invoices set journal_entry_id = v_journal, updated_at = now()
  where id = v_invoice;
  return jsonb_build_object('invoice_id', v_invoice, 'number', v_number,
    'journal_entry_id', v_journal, 'already', false);
end $_$;


ALTER FUNCTION "public"."create_salon_invoice_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_client_id" "uuid", "p_service_id" "uuid", "p_issue_date" "date", "p_issue_time" "text", "p_subtotal" numeric, "p_taxable" numeric, "p_vat" numeric, "p_total" numeric, "p_vat_rate" numeric, "p_cash" numeric, "p_card" numeric, "p_journal_lines" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."delete_journal_entry"("p_entry_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NOT public.is_admin_owner() THEN
    RAISE EXCEPTION 'غير مصرّح بحذف القيود';
  END IF;
  IF EXISTS (SELECT 1 FROM public.journal_entries WHERE id = p_entry_id AND status = 'posted') THEN
    RAISE EXCEPTION 'لا يمكن حذف قيد مُرحّل';
  END IF;
  DELETE FROM public.journal_entries WHERE id = p_entry_id;
END; $$;


ALTER FUNCTION "public"."delete_journal_entry"("p_entry_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."enforce_posted_entry_balance"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_total_debit numeric := 0;
  v_total_credit numeric := 0;
  v_line_count integer := 0;
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR COALESCE(OLD.status, '') <> 'posted') THEN
    SELECT
      COALESCE(SUM(debit), 0),
      COALESCE(SUM(credit), 0),
      COUNT(*)
    INTO v_total_debit, v_total_credit, v_line_count
    FROM public.journal_entry_items
    WHERE journal_entry_id = NEW.id;

    IF v_line_count < 2 THEN
      RAISE EXCEPTION 'لا يمكن ترحيل قيد يحتوي على أقل من بندين';
    END IF;

    IF ABS(v_total_debit - v_total_credit) > 0.009 THEN
      RAISE EXCEPTION 'القيد غير متوازن: المدين % لا يساوي الدائن %', v_total_debit, v_total_credit;
    END IF;

    NEW.total_debit := v_total_debit;
    NEW.total_credit := v_total_credit;
    NEW.posted_at := COALESCE(NEW.posted_at, now());
    NEW.posted_by := COALESCE(NEW.posted_by, auth.uid());
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."enforce_posted_entry_balance"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ensure_user_setup"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_uid uuid := auth.uid(); v_company uuid; v_count int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'غير مصرّح'; END IF;

  SELECT company_id INTO v_company FROM public.users_companies WHERE user_id = v_uid LIMIT 1;
  IF v_company IS NULL THEN
    SELECT id INTO v_company FROM public.companies WHERE is_active = true ORDER BY created_at LIMIT 1;
    IF v_company IS NULL THEN
      INSERT INTO public.companies (name, name_en, is_active)
      VALUES ('الشركة الرئيسية', 'Main Company', true) RETURNING id INTO v_company;
    END IF;
    INSERT INTO public.users_companies (user_id, company_id, is_default)
    VALUES (v_uid, v_company, true) ON CONFLICT DO NOTHING;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid) THEN
    SELECT COUNT(*) INTO v_count FROM public.user_roles;
    INSERT INTO public.user_roles (user_id, company_id, role)
    VALUES (v_uid, v_company, CASE WHEN v_count = 0 THEN 'admin' ELSE 'viewer' END)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN jsonb_build_object('company_id', v_company);
END; $$;


ALTER FUNCTION "public"."ensure_user_setup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."generate_payroll_run_atomic"("p_company_id" "uuid", "p_number" "text", "p_period_year" integer, "p_period_month" integer, "p_totals" "jsonb", "p_lines" "jsonb", "p_penalty_assignment_ids" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_run uuid;
  v_existing public.payroll_runs%rowtype;
  v_line jsonb;
  v_line_id uuid;
begin
  perform public.assert_company_writer(p_company_id,
    array['owner', 'admin', 'hr', 'accountant']);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) = 0 then
    raise exception 'المسيّر يحتاج سطر موظف واحداً على الأقل';
  end if;
  perform pg_advisory_xact_lock(hashtext(
    'payroll-period:' || p_company_id::text || ':'
    || p_period_year::text || '-' || p_period_month::text));
  select * into v_existing from public.payroll_runs
  where company_id = p_company_id and period_year = p_period_year
    and period_month = p_period_month and status <> 'cancelled'
  order by created_at limit 1;
  if found then
    return jsonb_build_object('run_id', v_existing.id,
      'number', v_existing.number, 'already', true);
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
             left join public.employees e on e.id = (l->>'employee_id')::uuid
             where e.id is null or (e.company_id is not null
                    and e.company_id is distinct from p_company_id)) then
    raise exception 'سطر مسيّر بموظف غير موجود أو من شركة أخرى';
  end if;
  insert into public.payroll_runs
    (company_id, number, period_year, period_month, status,
     total_gross, total_deductions, total_gosi_employee,
     total_gosi_employer, total_net, employee_count, created_by)
  values
    (p_company_id, p_number, p_period_year, p_period_month, 'draft',
     coalesce((p_totals->>'total_gross')::numeric, 0),
     coalesce((p_totals->>'total_deductions')::numeric, 0),
     coalesce((p_totals->>'total_gosi_employee')::numeric, 0),
     coalesce((p_totals->>'total_gosi_employer')::numeric, 0),
     coalesce((p_totals->>'total_net')::numeric, 0),
     coalesce((p_totals->>'employee_count')::int, jsonb_array_length(p_lines)),
     auth.uid())
  returning id into v_run;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    insert into public.payroll_lines
      (company_id, payroll_run_id, employee_id, employee_name,
       identity_number, is_saudi, gosi_new_system, iban, bank_name,
       basic_salary, housing_allowance, transportation_allowance,
       other_allowances, allowances_total, overtime_hours, overtime_amount,
       gross, gosi_wage, gosi_employee, gosi_employer,
       absence_days, absence_deduction, late_minutes, late_deduction,
       other_deductions, deductions_total, net, attendance_summary_id)
    values
      (p_company_id, v_run, (v_line->>'employee_id')::uuid,
       v_line->>'employee_name', nullif(v_line->>'identity_number', ''),
       coalesce((v_line->>'is_saudi')::boolean, true),
       coalesce((v_line->>'gosi_new_system')::boolean, false),
       nullif(v_line->>'iban', ''), nullif(v_line->>'bank_name', ''),
       coalesce((v_line->>'basic_salary')::numeric, 0),
       coalesce((v_line->>'housing_allowance')::numeric, 0),
       coalesce((v_line->>'transportation_allowance')::numeric, 0),
       coalesce((v_line->>'other_allowances')::numeric, 0),
       coalesce((v_line->>'allowances_total')::numeric, 0),
       coalesce((v_line->>'overtime_hours')::numeric, 0),
       coalesce((v_line->>'overtime_amount')::numeric, 0),
       coalesce((v_line->>'gross')::numeric, 0),
       coalesce((v_line->>'gosi_wage')::numeric, 0),
       coalesce((v_line->>'gosi_employee')::numeric, 0),
       coalesce((v_line->>'gosi_employer')::numeric, 0),
       coalesce((v_line->>'absence_days')::numeric, 0),
       coalesce((v_line->>'absence_deduction')::numeric, 0),
       coalesce((v_line->>'late_minutes')::int, 0),
       coalesce((v_line->>'late_deduction')::numeric, 0),
       coalesce((v_line->>'other_deductions')::numeric, 0),
       coalesce((v_line->>'deductions_total')::numeric, 0),
       coalesce((v_line->>'net')::numeric, 0),
       nullif(v_line->>'attendance_summary_id', '')::uuid)
    returning id into v_line_id;
    insert into public.payroll_line_components
      (company_id, payroll_line_id, component_id, name, kind, amount)
    select p_company_id, v_line_id, nullif(c->>'component_id', '')::uuid,
           c->>'name', c->>'kind', coalesce((c->>'amount')::numeric, 0)
    from jsonb_array_elements(coalesce(v_line->'components', '[]'::jsonb)) c;
    if nullif(v_line->>'attendance_summary_id', '') is not null then
      update public.attendance_monthly_summaries
      set payroll_run_id = v_run, updated_at = now()
      where id = (v_line->>'attendance_summary_id')::uuid
        and (company_id is null or company_id = p_company_id);
    end if;
  end loop;
  -- جزاء الغياب دخل هذا المسيّر: عطّل إسناده في المعاملة نفسها.
  update public.employee_component_assignments a
  set is_active = false, updated_at = now()
  where a.id in (select (x)::uuid
                 from jsonb_array_elements_text(
                   coalesce(p_penalty_assignment_ids, '[]'::jsonb)) x)
    and (a.company_id is null or a.company_id = p_company_id);
  insert into public.audit_log
    (company_id, actor_id, module, entity, entity_id, action, source)
  select p_company_id, auth.uid(), 'الرواتب',
         'employee_component_assignments', x,
         'طُبق بند خصم جزاء غياب في مسيّر ' || p_number || ' وعُطّل إسناده', 'web'
  from jsonb_array_elements_text(
    coalesce(p_penalty_assignment_ids, '[]'::jsonb)) x;
  return jsonb_build_object('run_id', v_run, 'number', p_number, 'already', false);
end $$;


ALTER FUNCTION "public"."generate_payroll_run_atomic"("p_company_id" "uuid", "p_number" "text", "p_period_year" integer, "p_period_month" integer, "p_totals" "jsonb", "p_lines" "jsonb", "p_penalty_assignment_ids" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_account_path"("account_id" "uuid") RETURNS "text"[]
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  path TEXT[];
  current_id UUID := account_id;
  current_name TEXT;
  parent_id UUID;
BEGIN
  WHILE current_id IS NOT NULL LOOP
      SELECT account_name, parent_account_id INTO current_name, parent_id
      FROM public.chart_of_accounts
      WHERE id = current_id;
      
      path := current_name || path;
      current_id := parent_id;
  END LOOP;
  
  RETURN path;
END;
$$;


ALTER FUNCTION "public"."get_account_path"("account_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_all_companies"() RETURNS TABLE("id" "uuid", "name" "text", "unified_national_number" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  SELECT ci.id, ci.company_name as name, ci."Unified National Number"::text as unified_national_number
  FROM public."company_Info" ci;
END;
$$;


ALTER FUNCTION "public"."get_all_companies"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_all_journal_entries"() RETURNS TABLE("id" "uuid", "title" "text", "content" "text", "attachment_url" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  RETURN QUERY
  SELECT je.id, je.description as title, je.description as content, je.attachment_url
  FROM public.journal_entries je;
END;
$$;


ALTER FUNCTION "public"."get_all_journal_entries"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_api_integrations"() RETURNS TABLE("id" "uuid", "name" "text", "type" "text", "endpoint" "text", "api_key_encrypted" "text", "headers" "jsonb", "is_active" boolean, "events" "text"[], "last_sync" timestamp with time zone, "configuration" "jsonb", "created_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NOT public.is_admin_owner() THEN
    RAISE EXCEPTION 'غير مصرّح';
  END IF;
  RETURN QUERY
  SELECT ai.id, ai.name, ai.type, ai.endpoint,
         CASE WHEN ai.api_key_encrypted IS NOT NULL AND ai.api_key_encrypted <> '' THEN '••••••••' ELSE NULL END,
         ai.headers, ai.is_active, ai.events, ai.last_sync, ai.configuration, ai.created_at
  FROM public.api_integrations ai
  ORDER BY ai.created_at DESC;
END; $$;


ALTER FUNCTION "public"."get_api_integrations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_current_user_role"() RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT role FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1;
$$;


ALTER FUNCTION "public"."get_current_user_role"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_default_company"("_user_id" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
    SELECT company_id FROM users_companies 
    WHERE user_id = _user_id AND is_default = true
    LIMIT 1;
$$;


ALTER FUNCTION "public"."get_default_company"("_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_integration_stats"("integration_id" "uuid") RETURNS TABLE("totalrequests" integer, "successfulrequests" integer, "failedrequests" integer, "lastsync" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  total_count INTEGER := 0;
  success_count INTEGER := 0;
  failed_count INTEGER := 0;
  last_sync_time TIMESTAMP WITH TIME ZONE;
BEGIN
  SELECT COUNT(*) INTO total_count
  FROM public.integration_logs
  WHERE integration_logs.integration_id = get_integration_stats.integration_id;
  
  SELECT COUNT(*) INTO success_count
  FROM public.integration_logs
  WHERE integration_logs.integration_id = get_integration_stats.integration_id
    AND status = 'success';
    
  SELECT COUNT(*) INTO failed_count
  FROM public.integration_logs
  WHERE integration_logs.integration_id = get_integration_stats.integration_id
    AND status = 'error';
    
  SELECT MAX(created_at) INTO last_sync_time
  FROM public.integration_logs
  WHERE integration_logs.integration_id = get_integration_stats.integration_id;
  
  RETURN QUERY SELECT total_count, success_count, failed_count, last_sync_time;
END;
$$;


ALTER FUNCTION "public"."get_integration_stats"("integration_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_journal_entry_attachment"("p_entry_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_attachment_url TEXT;
BEGIN
  SELECT attachment_url INTO v_attachment_url
  FROM public.journal_entries
  WHERE id = p_entry_id;
  RETURN v_attachment_url;
END;
$$;


ALTER FUNCTION "public"."get_journal_entry_attachment"("p_entry_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_or_create_account"("p_company" "uuid", "p_number" "text", "p_name" "text", "p_type" "text", "p_balance_type" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.chart_of_accounts
   WHERE account_number = p_number AND (company_id = p_company OR company_id IS NULL)
   ORDER BY (company_id = p_company) DESC LIMIT 1;
  IF v_id IS NULL THEN
    INSERT INTO public.chart_of_accounts (account_number, account_name, account_type, level, is_active, balance_type, company_id)
    VALUES (p_number, p_name, p_type, 3, true, p_balance_type, p_company)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END; $$;


ALTER FUNCTION "public"."get_or_create_account"("p_company" "uuid", "p_number" "text", "p_name" "text", "p_type" "text", "p_balance_type" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_unified_national_number"("company_id" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  national_number text;
BEGIN
  SELECT "Unified National Number" INTO national_number
  FROM public.company_info
  WHERE id = company_id;
  RETURN national_number;
END;
$$;


ALTER FUNCTION "public"."get_unified_national_number"("company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_companies"("_user_id" "uuid") RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
    SELECT company_id FROM users_companies WHERE user_id = _user_id;
$$;


ALTER FUNCTION "public"."get_user_companies"("_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_accounting_period"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'الفترة المحاسبية لا تُحذف؛ تُقفل وتُفتح بتوثيق';
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'locked' then
      raise exception 'الفترة تُنشأ مفتوحة ثم تُقفل بعد المراجعة';
    end if;
    if new.end_date < new.start_date then
      raise exception 'نهاية الفترة قبل بدايتها';
    end if;
    return new;
  end if;
  if new.company_id is distinct from old.company_id then
    raise exception 'شركة الفترة لا تتغير';
  end if;
  if old.status = 'locked' and new.status = 'locked'
     and (new.start_date is distinct from old.start_date
          or new.end_date is distinct from old.end_date) then
    raise exception 'تواريخ الفترة المقفلة لا تتغير؛ أعد فتحها بسبب موثق أولاً';
  end if;
  if old.status = 'locked' and new.status = 'open'
     and length(trim(coalesce(new.reopen_reason, ''))) < 3 then
    raise exception 'إعادة فتح فترة مقفلة تحتاج سبباً موثقاً';
  end if;
  new.updated_at := now();
  return new;
end $$;


ALTER FUNCTION "public"."guard_accounting_period"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_agreement_limit"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  kind text := tg_argv[0];
  agr record;
  used bigint;
  lim integer;
begin
  if new.company_id is null then
    return new;
  end if;
  if public.agreement_row_is_inactive(to_jsonb(new), kind) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.company_id is not distinct from new.company_id
     and not public.agreement_row_is_inactive(to_jsonb(old), kind) then
    return new; -- تعديل صف نشط قائم لا يستهلك مقعداً جديداً
  end if;
  perform pg_advisory_xact_lock(
    hashtext('agreement-limit:' || kind || ':' || new.company_id::text));
  select * into agr
  from public.company_agreements
  where company_id = new.company_id
    and status = 'active'
    and effective_from <= current_date
    and (effective_to is null or effective_to >= current_date)
  order by effective_from desc, created_at desc
  limit 1;
  if not found then
    if exists (select 1 from public.company_agreements
               where company_id = new.company_id
                 and effective_from <= current_date
                 and status in ('active', 'suspended', 'expired')) then
      raise exception 'اتفاقية الشركة منتهية أو معلّقة؛ لا إضافة جديدة حتى تجديد الاتفاقية';
    end if;
    return new; -- لا اتفاقية مسجلة بعد: وضع قائم بلا منع
  end if;
  if kind = 'login_users' then
    lim := agr.max_login_users;
    used := public.agreement_count_login_users(new.company_id);
  else
    lim := agr.max_active_employees;
    used := public.agreement_count_active_employees(new.company_id);
  end if;
  if lim is not null and used >= lim then
    raise exception 'بلغت الشركة حد الاتفاقية (%: %)؛ اطلب تعديل الاتفاقية قبل الإضافة',
      kind, lim;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_agreement_limit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_company_row_writable"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is null or public.is_platform_owner()
     or current_setting('app.provisioning', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'إنشاء شركة مباشرة ممنوع: التجربة أو مالك النظام فقط';
  end if;
  if not public.company_writable(old.id) then
    raise exception 'الحساب قراءة وتصدير فقط (%): اطلب الترقية أو التجديد من مالك النظام',
      public.company_access_state(old.id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_company_row_writable"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_company_writable"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  old_company uuid;
  new_company uuid;
begin
  if auth.uid() is null or public.is_platform_owner()
     or current_setting('app.provisioning', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    old_company := nullif(to_jsonb(old) ->> 'company_id', '')::uuid;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new_company := nullif(to_jsonb(new) ->> 'company_id', '')::uuid;
  end if;
  if (old_company is not null and not public.company_writable(old_company))
     or (new_company is not null and not public.company_writable(new_company)) then
    raise exception 'الحساب قراءة وتصدير فقط (%): اطلب الترقية أو التجديد من مالك النظام',
      public.company_access_state(coalesce(new_company, old_company));
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_company_writable"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_journal_entry_v2"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  total_debit numeric; total_credit numeric; line_count int;
  v_year int;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.status, 'draft') <> 'draft' then
      raise exception
        'القيد يُدرج مسودة فقط ثم يُرحَّل بعد بنوده؛ لا إدراج مرحل مباشرة';
    end if;
    new.status := 'draft';
    new.posted_at := null;
    new.posted_by := null;
    new.reversed_by := null;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'لا يمكن حذف قيد مرحَّل أو معكوس؛ التصحيح بقيد عكسي';
    end if;
    return old;
  end if;
  -- UPDATE
  if new.company_id is distinct from old.company_id
     or new.entry_no is distinct from old.entry_no then
    raise exception 'شركة القيد ورقمه لا يتغيران';
  end if;
  if old.status = 'reversed' then
    raise exception 'القيد المعكوس مقفل نهائياً';
  end if;
  if old.status = 'posted' then
    if new.status = 'draft' then
      raise exception 'القيد المرحَّل لا يُفك إلى مسودة؛ التصحيح بقيد عكسي';
    end if;
    if new.status = 'posted' then
      raise exception 'القيد المرحَّل مقفل؛ التصحيح بقيد عكسي';
    end if;
    if new.status <> 'reversed' then
      raise exception 'انتقال حالة قيد غير مسموح: % إلى %',
        old.status, new.status;
    end if;
    -- posted→reversed: الحالة والرابط فقط، بعكسي مرحل من نفس الشركة.
    if new.entry_date is distinct from old.entry_date
       or new.description is distinct from old.description
       or new.document_ref is distinct from old.document_ref
       or new.reversal_of is distinct from old.reversal_of
       or new.posted_at is distinct from old.posted_at
       or new.posted_by is distinct from old.posted_by
       or new.created_by is distinct from old.created_by then
      raise exception 'القيد المرحَّل لا يتعدل عند عكسه إلا حالته ورابط عكسيه';
    end if;
    if new.reversed_by is null or not exists (
      select 1 from public.journal_entries_v2 r
      where r.id = new.reversed_by and r.reversal_of = old.id
        and r.status = 'posted'
        and r.company_id is not distinct from old.company_id) then
      raise exception 'العكس يحتاج قيداً عكسياً مرحَّلاً مرتبطاً من نفس الشركة';
    end if;
    new.updated_at := now();
    return new;
  end if;
  -- مسودة
  if new.status = 'reversed' then
    raise exception 'المسودة لا تُعكس؛ احذفها أو رحّلها ثم اعكسها';
  end if;
  if new.status = 'posted' then
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*)
      into total_debit, total_credit, line_count
      from public.journal_lines where entry_id = new.id;
    if line_count < 2 then
      raise exception 'القيد يحتاج بندين على الأقل قبل الترحيل';
    end if;
    if total_debit <> total_credit or total_debit = 0 then
      raise exception 'قيد غير متوازن: مدين % ودائن %',
        total_debit, total_credit;
    end if;
    if exists (
      select 1 from public.journal_lines l
      join public.chart_of_accounts a on a.id = l.account_id
      where l.entry_id = new.id
        and ((a.company_id is not null
              and a.company_id is distinct from new.company_id)
             or (l.company_id is not null
                 and l.company_id is distinct from new.company_id))) then
      raise exception 'بنود أو حسابات القيد من شركة أخرى';
    end if;
    if public.period_locked_for(new.company_id, new.entry_date) then
      v_year := extract(year from new.entry_date)::int;
      if not (
        new.document_ref = 'CLOSE-' || v_year::text
        and new.entry_date = make_date(v_year, 12, 31)
        and to_regclass('public.period_closings') is not null
        and not exists (select 1 from public.period_closings pc
                        where pc.company_id = new.company_id
                          and pc.fiscal_year = v_year)
        and (auth.uid() is null or public.has_company_role(
               new.company_id, array['owner','admin','accountant']))
      ) then
        raise exception
          'الفترة مقفلة: لا يُرحَّل قيد بتاريخ % فيها؛ أعد فتحها بسبب موثق أو رحّل بتاريخ مفتوح',
          new.entry_date;
      end if;
    end if;
    new.posted_at := coalesce(new.posted_at, now());
    new.posted_by := coalesce(new.posted_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;


ALTER FUNCTION "public"."guard_journal_entry_v2"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_journal_line"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_status text; v_company uuid;
  v_postable boolean; v_active boolean; v_account_company uuid;
begin
  select status, company_id into v_status, v_company
  from public.journal_entries_v2
  where id = coalesce(new.entry_id, old.entry_id);
  if v_status is null then
    raise exception 'قيد البند غير موجود';
  end if;
  if v_status <> 'draft' then
    raise exception 'بنود القيد المرحَّل أو المعكوس مقفلة؛ التصحيح بقيد عكسي';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.company_id is null then
    new.company_id := v_company;
  elsif v_company is not null
        and new.company_id is distinct from v_company then
    raise exception 'شركة بند القيد يجب أن تكون شركة قيده';
  end if;
  select is_postable, is_active, company_id
    into v_postable, v_active, v_account_company
  from public.chart_of_accounts where id = new.account_id;
  if v_postable is null then
    raise exception 'حساب البند غير موجود';
  end if;
  if not v_postable or not v_active then
    raise exception 'الحساب غير قابل للترحيل أو غير نشط';
  end if;
  if v_account_company is not null and v_company is not null
     and v_account_company is distinct from v_company then
    raise exception 'حساب البند من شركة أخرى';
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_journal_line"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_membership_not_investor"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if to_regclass('public.investor_links') is not null and exists (select 1 from public.investor_links where user_id = new.user_id) then
    raise exception 'حساب المستثمر لا يُمنح عضوية موظف في أي شركة';
  end if;
  new.updated_at := now();
  return new;
end $$;


ALTER FUNCTION "public"."guard_membership_not_investor"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_membership_roles"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_actor_role text;
  v_privileged boolean := auth.uid() is null
    or public.is_platform_owner()
    or current_setting('app.provisioning', true) = 'on';
  v_company uuid := coalesce(
    case when tg_op <> 'INSERT' then old.company_id end,
    case when tg_op <> 'DELETE' then new.company_id end);
begin
  -- قفل استشاري لكل شركة: مالكان لا ينزّلان بعضهما معاً فيبقى صفر.
  perform pg_advisory_xact_lock(hashtext('users_companies:' || v_company::text));

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id
       or new.company_id is distinct from old.company_id then
      raise exception 'هوية العضوية (المستخدم/الشركة) لا تتغير؛ علّق وأنشئ عضوية جديدة';
    end if;
  end if;

  -- آخر مالك نشط: لا تنزيل ولا تعليق ولا حذف.
  if tg_op in ('UPDATE', 'DELETE')
     and old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active')
     and not exists (
       select 1 from public.users_companies
       where company_id = old.company_id and id <> old.id
         and role = 'owner' and status = 'active') then
    raise exception 'آخر مالك نشط للشركة محمي: عيّن مالكاً آخر أولاً';
  end if;

  if v_privileged then
    if tg_op = 'DELETE' then return old; end if;
    new.updated_at := now();
    return new;
  end if;

  v_actor_role := public.company_role(v_company);
  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'إدارة العضويات لمالك أو مشرف الشركة فقط';
  end if;

  if tg_op = 'INSERT' then
    if new.user_id = auth.uid() then
      raise exception 'لا يمنح المستخدم عضوية لنفسه';
    end if;
    if new.role = 'owner' and v_actor_role <> 'owner' then
      raise exception 'منح دور المالك للمالك فقط';
    end if;
  elsif tg_op = 'UPDATE' then
    if old.user_id = auth.uid()
       and (new.role is distinct from old.role
            or new.status is distinct from old.status) then
      raise exception 'لا يغيّر المستخدم دوره أو حالته بنفسه (ترقية ذاتية ممنوعة)';
    end if;
    if (old.role = 'owner' or new.role = 'owner')
       and v_actor_role <> 'owner' then
      raise exception 'تعديل عضوية مالك أو منح الملكية للمالك فقط';
    end if;
    if old.role = 'admin' and v_actor_role <> 'owner' then
      raise exception 'تعديل عضوية مشرف للمالك فقط';
    end if;
  elsif tg_op = 'DELETE' then
    if old.user_id = auth.uid() then
      raise exception 'لا يحذف المستخدم عضويته بنفسه؛ التعليق بيد مالك أو مشرف آخر';
    end if;
    if old.role in ('owner', 'admin') and v_actor_role <> 'owner' then
      raise exception 'حذف عضوية مالك أو مشرف للمالك فقط';
    end if;
    return old;
  end if;
  new.updated_at := now();
  return new;
end $$;


ALTER FUNCTION "public"."guard_membership_roles"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_permission_grant"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if auth.uid() is not null and not public.is_platform_owner()
     and current_setting('app.provisioning', true) <> 'on' then
    if new.user_id = auth.uid()
       and not public.is_company_owner(new.company_id) then
      raise exception 'لا يمنح المستخدم صلاحية لنفسه';
    end if;
    if new.expires_at is null or new.expires_at <= now() then
      raise exception 'منح الصلاحية يحتاج انتهاءً مستقبلياً';
    end if;
    new.granted_by := auth.uid();
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_permission_grant"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_subscription_limit"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  sub record;
  used bigint;
  lim integer;
  kind text := tg_argv[0];
begin
  if new.company_id is null then
    return new;
  end if;
  select s.*, p.max_users, p.max_employees, p.max_invoices_per_period,
         public.subscription_effective_status(
           s.status, s.trial_ends_at, s.current_period_end) as eff
    into sub
  from public.company_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.company_id = new.company_id
    and s.status in ('trial', 'active', 'past_due', 'suspended')
  order by s.created_at desc limit 1;
  if not found then
    return new;
  end if;
  if sub.eff not in ('trial', 'active', 'past_due') then
    raise exception 'اشتراك الشركة %: لا إضافة جديدة حتى التجديد', sub.eff;
  end if;
  if kind = 'users' then
    lim := sub.max_users;
    select count(*) into used from public.users_companies
    where company_id = new.company_id and status = 'active';
  elsif kind = 'employees' then
    lim := sub.max_employees;
    select count(*) into used from public.employees
    where company_id = new.company_id;
  else
    lim := sub.max_invoices_per_period;
    select count(*) into used from public.invoices
    where company_id = new.company_id
      and issue_date >= sub.current_period_start
      and issue_date <= sub.current_period_end;
  end if;
  if used >= lim then
    raise exception 'بلغت الشركة حد الخطة (%)؛ رقِّ الخطة قبل الإضافة', lim;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."guard_subscription_limit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user_setup"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$ BEGIN RETURN NEW; END; $$;


ALTER FUNCTION "public"."handle_new_user_setup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_tender_stage_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.stage IS DISTINCT FROM NEW.stage THEN
    INSERT INTO public.tender_activities (tender_id, activity_type, from_stage, to_stage, notes, created_by)
    VALUES (NEW.id, 'stage_change', OLD.stage, NEW.stage, NEW.go_decision_notes, auth.uid());

    -- Auto-create project on award
    IF NEW.stage = 'awarded' AND OLD.stage != 'awarded' AND NEW.project_id IS NULL THEN
      INSERT INTO public.projects (
        name, description, client_name, status, start_date,
        budget, contract_value, company_id, manager_id, created_by
      ) VALUES (
        NEW.title,
        COALESCE(NEW.description, 'Auto-created from tender ' || NEW.tender_number),
        NEW.client_name,
        'active',
        COALESCE(NEW.award_date, CURRENT_DATE),
        COALESCE(NEW.contract_value, NEW.estimated_value),
        COALESCE(NEW.contract_value, NEW.estimated_value),
        NEW.company_id,
        NEW.proposed_pm_id,
        auth.uid()
      ) RETURNING id INTO v_project_id;
      NEW.project_id := v_project_id;
      NEW.award_date := COALESCE(NEW.award_date, CURRENT_DATE);
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."handle_tender_stage_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_any_company_role"("_user_id" "uuid", "_company_id" "uuid", "_roles" "public"."app_role"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = _user_id
        AND company_id = _company_id
        AND role = ANY(_roles)
    );
$$;


ALTER FUNCTION "public"."has_any_company_role"("_user_id" "uuid", "_company_id" "uuid", "_roles" "public"."app_role"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_any_role"("_user_id" "uuid", "_roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text = ANY(_roles)
  );
$$;


ALTER FUNCTION "public"."has_any_role"("_user_id" "uuid", "_roles" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id
      and status = 'active' and role = any (p_roles))
$$;


ALTER FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_company_role"("_user_id" "uuid", "_company_id" "uuid", "_role" "public"."app_role") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = _user_id
        AND company_id = _company_id
        AND role = _role
    );
$$;


ALTER FUNCTION "public"."has_company_role"("_user_id" "uuid", "_company_id" "uuid", "_role" "public"."app_role") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_permission"("_user_id" "uuid", "_permission" "text", "_resource_id" "uuid" DEFAULT NULL::"uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  user_role_exists BOOLEAN := FALSE;
  permission_exists BOOLEAN := FALSE;
BEGIN
  -- التحقق من دور المستخدم
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = _user_id
    AND ur.role IN ('admin', 'owner')
  ) INTO user_role_exists;
  
  IF user_role_exists THEN
    RETURN TRUE;
  END IF;
  
  -- التحقق من الأذونات في الأدوار
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = _user_id
    AND ur.permissions IS NOT NULL
    AND ur.permissions ? _permission
  ) INTO permission_exists;
  
  IF permission_exists THEN
    RETURN TRUE;
  END IF;
  
  -- التحقق من الأذونات المخصصة
  SELECT EXISTS (
    SELECT 1 FROM public.custom_permissions cp
    WHERE cp.user_id = _user_id
    AND cp.permission_type = _permission
    AND cp.is_active = true
    AND (cp.expires_at IS NULL OR cp.expires_at > NOW())
    AND (cp.resource_id IS NULL OR cp.resource_id = _resource_id)
  ) INTO permission_exists;
  
  RETURN permission_exists;
END;
$$;


ALTER FUNCTION "public"."has_permission"("_user_id" "uuid", "_permission" "text", "_resource_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_role"("_role" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role::text = _role
  );
$$;


ALTER FUNCTION "public"."has_role"("_role" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_role"("_user_id" "uuid", "_role" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text = _role
  );
$$;


ALTER FUNCTION "public"."has_role"("_user_id" "uuid", "_role" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."insert_stock_movements_internal"("p_company_id" "uuid", "p_key" "text", "p_movements" "jsonb", "p_source_id" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_count int;
begin
  if p_movements is null or jsonb_typeof(p_movements) <> 'array'
     or jsonb_array_length(p_movements) = 0 then
    return 0;
  end if;
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_company_id::text || ':' || p_key));
  if exists (select 1 from public.stock_movements
             where company_id = p_company_id
               and idempotency_key like p_key || ':%') then
    return 0;
  end if;
  if exists (select 1 from jsonb_array_elements(p_movements) m
             left join public.products pr
               on pr.id = (m->>'product_id')::uuid
             left join public.warehouses w
               on w.id = (m->>'warehouse_id')::uuid
             where pr.id is null or w.id is null
                or (pr.company_id is not null
                    and pr.company_id is distinct from p_company_id)
                or (w.company_id is not null
                    and w.company_id is distinct from p_company_id)) then
    raise exception 'حركة مخزون بمنتج أو مستودع من شركة أخرى أو غير موجود';
  end if;
  insert into public.stock_movements
    (company_id, product_id, warehouse_id, kind, quantity, unit_cost,
     movement_date, source_type, source_id, transfer_group_id, reference,
     notes, idempotency_key, created_by)
  select p_company_id, (m->>'product_id')::uuid,
         (m->>'warehouse_id')::uuid, m->>'kind',
         (m->>'quantity')::numeric,
         coalesce((m->>'unit_cost')::numeric,0),
         coalesce(nullif(m->>'movement_date','')::date, current_date),
         coalesce(nullif(m->>'source_type',''),'manual'),
         coalesce(p_source_id, nullif(m->>'source_id','')::uuid),
         nullif(m->>'transfer_group_id','')::uuid,
         nullif(m->>'reference',''), nullif(m->>'notes',''),
         p_key || ':' || (ord - 1)::text, auth.uid()
  from jsonb_array_elements(p_movements) with ordinality as t(m, ord);
  get diagnostics v_count = row_count;
  return v_count;
end $$;


ALTER FUNCTION "public"."insert_stock_movements_internal"("p_company_id" "uuid", "p_key" "text", "p_movements" "jsonb", "p_source_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."investor_company_ids"() RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select company_id from public.investor_links
  where user_id = auth.uid() and status = 'active'
$$;


ALTER FUNCTION "public"."investor_company_ids"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."investor_company_report"("p_company_id" "uuid") RETURNS TABLE("sales_total" numeric, "sales_count" bigint, "purchase_total" numeric, "receivables" numeric, "projects_count" bigint, "opportunities_weighted" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select
    coalesce((select sum(total) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)), 0),
    (select count(*) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)),
    coalesce((select sum(total) from public.invoices
      where kind = 'purchase' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)), 0),
    coalesce((select sum(i.total - coalesce(p.paid, 0))
      from public.invoices i
      left join lateral (
        select sum(amount) as paid from public.invoice_payments
        where invoice_id = i.id) p on true
      where i.kind = 'sales' and i.status in ('issued', 'partially_paid', 'overdue')
        and (i.company_id is null or i.company_id = p_company_id)
        and i.total - coalesce(p.paid, 0) > 0), 0),
    (select count(*) from public.projects),
    coalesce((select sum(value * probability / 100.0) from public.crm_opportunities
      where stage not in ('won', 'lost')
        and (company_id is null or company_id = p_company_id)), 0)
  where exists (
    select 1 from public.investor_links
    where user_id = auth.uid() and status = 'active' and company_id = p_company_id)
$$;


ALTER FUNCTION "public"."investor_company_report"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."investor_my_history"("p_company_id" "uuid") RETURNS TABLE("effective_date" "date", "event_type" "text", "shares_delta" numeric, "price_per_share" numeric, "valuation" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select e.effective_date, e.event_type, el.shares_delta,
         el.price_per_share, e.valuation
  from public.investor_links l
  join public.ownership_event_lines el on el.partner_id = l.partner_id
  join public.ownership_events e on e.id = el.event_id
  where l.user_id = auth.uid() and l.status = 'active'
    and l.company_id = p_company_id and e.status = 'approved'
    and (e.company_id is null or e.company_id = l.company_id)
  order by e.effective_date, e.created_at
$$;


ALTER FUNCTION "public"."investor_my_history"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."investor_my_portal"() RETURNS TABLE("company_id" "uuid", "company_name" "text", "partner_id" "uuid", "partner_name" "text", "shares" numeric, "total_shares" numeric, "percentage" numeric, "approved_events" bigint, "last_event_date" "date")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select
    l.company_id,
    coalesce(c.name, ''),
    l.partner_id,
    coalesce(p.name, ''),
    coalesce(mine.shares, 0),
    coalesce(tot.shares, 0),
    case when coalesce(tot.shares, 0) > 0
      then round(coalesce(mine.shares, 0) / tot.shares * 100, 4) else 0 end,
    coalesce(mine.events, 0),
    mine.last_date
  from public.investor_links l
  left join public.companies c on c.id = l.company_id
  left join public.company_partners p on p.id = l.partner_id
  left join lateral (
    select sum(el.shares_delta) as shares, count(distinct e.id) as events,
           max(e.effective_date) as last_date
    from public.ownership_event_lines el
    join public.ownership_events e on e.id = el.event_id
    where el.partner_id = l.partner_id and e.status = 'approved'
      and (e.company_id is null or e.company_id = l.company_id)
  ) mine on true
  left join lateral (
    select sum(el.shares_delta) as shares
    from public.ownership_event_lines el
    join public.ownership_events e on e.id = el.event_id
    where e.status = 'approved'
      and (e.company_id is null or e.company_id = l.company_id)
  ) tot on true
  where l.user_id = auth.uid() and l.status = 'active'
$$;


ALTER FUNCTION "public"."investor_my_portal"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."investor_partner_ids"() RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select partner_id from public.investor_links
  where user_id = auth.uid() and status = 'active'
$$;


ALTER FUNCTION "public"."investor_partner_ids"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."invoices_guard_phase4"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_original public.invoices%rowtype;
  v_prior numeric;
  v_registered boolean;
begin
  if new.document_type = 'credit_note' and new.status <> 'cancelled'
     and (tg_op = 'INSERT' or new.total is distinct from old.total
          or new.original_invoice_id is distinct from old.original_invoice_id) then
    if new.original_invoice_id is null then
      raise exception 'الإشعار الدائن بلا فاتورة أصلية مرتبطة';
    end if;
    select * into v_original from public.invoices
    where id = new.original_invoice_id for update;
    if not found or v_original.kind <> 'sales'
       or v_original.company_id is distinct from new.company_id then
      raise exception 'الفاتورة الأصلية للإشعار غير موجودة أو من شركة أخرى';
    end if;
    select coalesce(sum(total), 0) into v_prior from public.invoices
    where document_type = 'credit_note' and status <> 'cancelled'
      and original_invoice_id = new.original_invoice_id
      and id is distinct from new.id;
    if round(v_prior + new.total, 2) > round(v_original.total, 2) then
      raise exception 'الإشعار الدائن يتجاوز سقف الفاتورة الأصلية؛ المتبقي %',
        round(v_original.total - v_prior, 2);
    end if;
  end if;
  if new.kind = 'sales'
     and coalesce(new.document_type, 'simplified') in ('simplified', 'standard')
     and new.status in ('issued', 'partially_paid', 'paid', 'overdue')
     and coalesce(new.vat, 0) > 0
     and (tg_op = 'INSERT' or old.status = 'draft') then
    select coalesce(vat_registered, false) into v_registered
    from public.companies where id = new.company_id;
    if not coalesce(v_registered, false) then
      raise exception 'منشأة غير مسجلة في ضريبة القيمة المضافة لا تصدر فاتورة بضريبة';
    end if;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."invoices_guard_phase4"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_admin_owner"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT public.has_any_role(auth.uid(), ARRAY['admin','owner']);
$$;


ALTER FUNCTION "public"."is_admin_owner"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_company_admin"("p_company_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id
      and status = 'active' and role in ('owner', 'admin'))
$$;


ALTER FUNCTION "public"."is_company_admin"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_company_member"("p_company_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id and status = 'active')
$$;


ALTER FUNCTION "public"."is_company_member"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_company_owner"("p_company_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select public.has_company_role(p_company_id, array['owner'])
$$;


ALTER FUNCTION "public"."is_company_owner"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_finance_staff"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT public.has_any_role(auth.uid(), ARRAY['admin','owner','accountant','finance_manager']);
$$;


ALTER FUNCTION "public"."is_finance_staff"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_hr_or_finance"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT public.has_any_role(auth.uid(), ARRAY['admin','owner','hr_manager','accountant','finance_manager']);
$$;


ALTER FUNCTION "public"."is_hr_or_finance"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_hr_staff"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT public.has_any_role(auth.uid(), ARRAY['admin','owner','hr_manager']);
$$;


ALTER FUNCTION "public"."is_hr_staff"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_investor_user"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  -- أي ربط سابق يحصر الحساب عن جداول الموظفين؛ البوابة للنشط فقط
  -- عبر investor_partner_ids ودوال RPC. من صار موظفاً فعلاً يُحذف
  -- صف ربطه يدوياً من لوحة Supabase.
  select exists (
    select 1 from public.investor_links where user_id = auth.uid())
$$;


ALTER FUNCTION "public"."is_investor_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_platform_owner"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (select 1 from public.platform_owners where user_id = auth.uid())
$$;


ALTER FUNCTION "public"."is_platform_owner"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."issue_invoice_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb", "p_stock_movements" "jsonb" DEFAULT '[]'::"jsonb", "p_stock_journal_description" "text" DEFAULT NULL::"text", "p_stock_journal_lines" "jsonb" DEFAULT '[]'::"jsonb", "p_zatca_qr" "text" DEFAULT NULL::"text", "p_issue_time" "text" DEFAULT NULL::"text", "p_match_status" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_inv public.invoices%rowtype;
  v_journal uuid; v_stock_journal uuid; v_moved int := 0;
begin
  select * into v_inv from public.invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  perform public.assert_company_writer(v_inv.company_id,
    array['owner','admin','accountant']);
  if v_inv.status <> 'draft' then
    if v_inv.journal_entry_id is not null then
      return jsonb_build_object('invoice_id', v_inv.id,
        'journal_entry_id', v_inv.journal_entry_id, 'already', true);
    end if;
    raise exception 'الفاتورة ليست مسودة ولا قيد مرتبطاً بها؛ راجعها قبل الإصدار';
  end if;
  v_journal := public.post_journal_internal(v_inv.company_id,
    p_idempotency_key, p_journal_date, p_journal_description,
    v_inv.number, p_journal_lines);
  if p_stock_movements is not null
     and jsonb_array_length(coalesce(p_stock_movements,'[]'::jsonb)) > 0
     and not exists (select 1 from public.stock_movements
                     where source_id = v_inv.id) then
    v_moved := public.insert_stock_movements_internal(v_inv.company_id,
      p_idempotency_key || ':stock', p_stock_movements, v_inv.id);
  end if;
  if p_stock_journal_lines is not null
     and jsonb_array_length(coalesce(p_stock_journal_lines,'[]'::jsonb)) > 0 then
    v_stock_journal := public.post_journal_internal(v_inv.company_id,
      p_idempotency_key || ':stock-journal', p_journal_date,
      coalesce(p_stock_journal_description, p_journal_description),
      v_inv.number, p_stock_journal_lines);
  end if;
  update public.invoices set
    status = 'issued', journal_entry_id = v_journal,
    stock_journal_entry_id = coalesce(v_stock_journal, stock_journal_entry_id),
    stock_posted_at = case when v_moved > 0 or v_stock_journal is not null
                           then now() else stock_posted_at end,
    zatca_qr = coalesce(p_zatca_qr, zatca_qr),
    issue_time = coalesce(nullif(p_issue_time,'')::time, issue_time),
    match_status = coalesce(p_match_status, match_status),
    matched_at = case when p_match_status = 'matched' then now()
                      else matched_at end,
    updated_at = now()
  where id = v_inv.id;
  return jsonb_build_object('invoice_id', v_inv.id,
    'journal_entry_id', v_journal,
    'stock_journal_entry_id', v_stock_journal, 'already', false);
end $$;


ALTER FUNCTION "public"."issue_invoice_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb", "p_stock_movements" "jsonb", "p_stock_journal_description" "text", "p_stock_journal_lines" "jsonb", "p_zatca_qr" "text", "p_issue_time" "text", "p_match_status" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."log_audit_trail"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.audit_trail (company_id, user_id, table_name, record_id, action, new_data)
        VALUES (NEW.company_id, auth.uid(), TG_TABLE_NAME, NEW.id::TEXT, 'INSERT', to_jsonb(NEW));
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO public.audit_trail (company_id, user_id, table_name, record_id, action, old_data, new_data)
        VALUES (NEW.company_id, auth.uid(), TG_TABLE_NAME, NEW.id::TEXT, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW));
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO public.audit_trail (company_id, user_id, table_name, record_id, action, old_data)
        VALUES (OLD.company_id, auth.uid(), TG_TABLE_NAME, OLD.id::TEXT, 'DELETE', to_jsonb(OLD));
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;


ALTER FUNCTION "public"."log_audit_trail"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."log_integration_error"("integration_id" "uuid", "event_name" "text", "error_msg" "text", "payload_data" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO public.integration_logs (
    integration_id, event, status, error_message, payload
  ) VALUES (
    integration_id, event_name, 'error', error_msg, payload_data::jsonb
  );
END;
$$;


ALTER FUNCTION "public"."log_integration_error"("integration_id" "uuid", "event_name" "text", "error_msg" "text", "payload_data" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."log_system_activity"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO public.system_activity (
    user_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) VALUES (
    auth.uid(),
    TG_OP,
    TG_TABLE_NAME,
    COALESCE(NEW.id, OLD.id),
    jsonb_build_object(
      'old_values', CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END,
      'new_values', CASE WHEN TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN to_jsonb(NEW) ELSE NULL END
    )
  );
  
  RETURN CASE TG_OP
    WHEN 'DELETE' THEN OLD
    ELSE NEW
  END;
END;
$$;


ALTER FUNCTION "public"."log_system_activity"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."my_company_ids"() RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
$$;


ALTER FUNCTION "public"."my_company_ids"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."my_primary_company_id"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
  order by created_at, company_id limit 1
$$;


ALTER FUNCTION "public"."my_primary_company_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pay_payroll_run_atomic"("p_run_id" "uuid", "p_kind" "text", "p_amount" numeric, "p_bank_account_id" "uuid", "p_payment_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_run public.payroll_runs%rowtype;
  v_journal uuid;
  v_expected numeric;
begin
  select * into v_run from public.payroll_runs where id = p_run_id for update;
  if not found then raise exception 'المسيّر غير موجود'; end if;
  perform public.assert_company_writer(v_run.company_id,
    array['owner', 'admin', 'hr', 'accountant']);
  if p_kind = 'net' then
    if v_run.status = 'paid' and v_run.payment_journal_entry_id is not null then
      return jsonb_build_object('run_id', v_run.id,
        'journal_entry_id', v_run.payment_journal_entry_id, 'already', true);
    end if;
    if v_run.status <> 'approved' then
      raise exception 'سداد الرواتب بعد الاعتماد فقط';
    end if;
    v_expected := v_run.total_net;
  elsif p_kind = 'gosi' then
    if v_run.gosi_paid_at is not null
       and v_run.gosi_payment_journal_entry_id is not null then
      return jsonb_build_object('run_id', v_run.id,
        'journal_entry_id', v_run.gosi_payment_journal_entry_id, 'already', true);
    end if;
    if v_run.status not in ('approved', 'paid') then
      raise exception 'سداد التأمينات بعد الاعتماد فقط';
    end if;
    v_expected := round(coalesce(v_run.total_gosi_employee, 0)
                        + coalesce(v_run.total_gosi_employer, 0), 2);
  else
    raise exception 'نوع سداد غير معروف';
  end if;
  if p_amount <= 0 or round(p_amount, 2) <> round(v_expected, 2) then
    raise exception 'مبلغ السداد لا يساوي المستحق في المسيّر %', v_expected;
  end if;
  v_journal := public.post_journal_internal(v_run.company_id,
    'payroll-pay-' || p_kind || ':' || v_run.id::text, p_payment_date,
    p_journal_description, v_run.number, p_journal_lines);
  if p_bank_account_id is not null then
    insert into public.bank_transactions
      (company_id, bank_account_id, txn_date, description, amount,
       reference, reconciled, reconciled_at)
    values (v_run.company_id, p_bank_account_id, p_payment_date,
            p_journal_description, -p_amount, v_run.number, true, now());
  end if;
  if p_kind = 'net' then
    update public.payroll_runs set status = 'paid', paid_at = now(),
      payment_journal_entry_id = v_journal,
      bank_account_id = p_bank_account_id, updated_at = now()
    where id = v_run.id;
  else
    update public.payroll_runs set gosi_paid_at = now(),
      gosi_payment_journal_entry_id = v_journal, updated_at = now()
    where id = v_run.id;
  end if;
  return jsonb_build_object('run_id', v_run.id,
    'journal_entry_id', v_journal, 'already', false);
end $$;


ALTER FUNCTION "public"."pay_payroll_run_atomic"("p_run_id" "uuid", "p_kind" "text", "p_amount" numeric, "p_bank_account_id" "uuid", "p_payment_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."payroll_absence_once_guard"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_code text;
begin
  if new.component_id is null then return new; end if;
  select code into v_code from public.salary_components where id = new.component_id;
  if v_code like 'ABS-PEN-%' and exists (
    select 1 from public.payroll_line_components plc
    join public.payroll_lines pl on pl.id = plc.payroll_line_id
    join public.payroll_runs pr on pr.id = pl.payroll_run_id
    where plc.component_id = new.component_id
      and plc.payroll_line_id is distinct from new.payroll_line_id
      and pr.status <> 'cancelled') then
    raise exception 'بند جزاء الغياب دخل مسيّراً سابقاً؛ لا يُحسم مرتين';
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."payroll_absence_once_guard"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select p_company_id is not null and p_date is not null and exists (
    select 1 from public.accounting_periods
    where company_id = p_company_id and status = 'locked'
      and p_date between start_date and end_date)
$$;


ALTER FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."platform_clients"() RETURNS TABLE("company_id" "uuid", "name" "text", "tenant_type" "text", "legal_form" "text", "activity" "text", "status" "text", "effective_from" "date", "effective_to" "date", "max_login_users" integer, "max_active_employees" integer, "max_branches" integer, "full_access" boolean, "modules" "jsonb", "created_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select c.id, c.name, c.tenant_type, c.legal_form, c.activity,
    coalesce(a.status,'none'), a.effective_from, a.effective_to,
    a.max_login_users, a.max_active_employees, a.max_branches,
    coalesce(a.full_access,false),
    coalesce((select jsonb_object_agg(e.module_key, e.enabled)
      from public.company_entitlements e
      where e.company_id=c.id and e.feature_key is null),'{}'::jsonb),
    c.created_at
  from public.companies c
  left join lateral (select * from public.company_agreements
    where company_id=c.id order by effective_from desc limit 1) a on true
  where public.is_platform_owner()
  order by c.created_at desc
$$;


ALTER FUNCTION "public"."platform_clients"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."platform_module_keys"() RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    AS $$
  select array['dashboard','assistant','accounting','financial_reports',
    'zakat_tax','fixed_assets','period_closing','partners','clients','crm',
    'projects','inventory','purchasing','salon','hr','payroll','attendance',
    'documents','investor_portal','billing','governance','settings']
$$;


ALTER FUNCTION "public"."platform_module_keys"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer DEFAULT 14) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_status text;
begin
  if not public.is_platform_owner() then raise exception 'platform owner only'; end if;
  if p_action not in ('extend_trial','activate_paid','suspend','resume') then
    raise exception 'unknown action';
  end if;
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'days 1-366'; end if;
  v_status := case p_action when 'extend_trial' then 'trial'
    when 'activate_paid' then 'active' when 'suspend' then 'suspended'
    else 'active' end;
  update public.company_subscriptions set
    status = v_status,
    trial_ends_at = case when p_action = 'extend_trial'
      then greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => p_days)
      else trial_ends_at end,
    current_period_end = case when p_action in ('extend_trial','activate_paid')
      then greatest(current_period_end, current_date) + p_days else current_period_end end,
    updated_at = now()
  where company_id = p_company_id
    and status in ('trial','active','suspended','expired','past_due');
  if not found then raise exception 'no subscription for company'; end if;
  update public.company_agreements set
    status = case when p_action = 'suspend' then 'suspended' else 'active' end,
    effective_to = case when p_action in ('extend_trial','activate_paid')
      then greatest(coalesce(effective_to, current_date), current_date) + p_days
      else effective_to end,
    approved_by = auth.uid(), approved_at = now(), updated_at = now()
  where company_id = p_company_id
    and id = (select id from public.company_agreements
      where company_id = p_company_id order by effective_from desc limit 1);
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
    values (auth.uid(), p_company_id, p_action, jsonb_build_object('days', p_days));
  return v_status;
end $$;


ALTER FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."platform_trial_companies"() RETURNS TABLE("company_id" "uuid", "name" "text", "tenant_type" "text", "status" "text", "trial_ends_at" timestamp with time zone, "period_end" "date", "created_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select c.id, c.name, c.tenant_type,
    coalesce(s.status, a.status, 'trial'),
    s.trial_ends_at, coalesce(s.current_period_end, a.effective_to),
    c.created_at
  from public.companies c
  left join public.company_subscriptions s
    on s.company_id = c.id and s.status in ('trial','active','suspended','expired')
  left join lateral (select status, effective_to from public.company_agreements
    where company_id = c.id order by effective_from desc limit 1) a on true
  where public.is_platform_owner()
  order by c.created_at desc
$$;


ALTER FUNCTION "public"."platform_trial_companies"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_agr uuid; v_from date;
begin
  if not public.is_platform_owner() then raise exception 'platform owner only'; end if;
  if p_months is null or p_months < 1 or p_months > 120 then raise exception 'months 1-120'; end if;
  select id, effective_from into v_agr, v_from from public.company_agreements
   where company_id=p_company_id order by effective_from desc limit 1;
  if v_agr is null then
    v_from := current_date;
    insert into public.company_agreements (company_id,effective_from,status)
    values (p_company_id,v_from,'active') returning id into v_agr;
  end if;
  update public.company_agreements set status='active',
    max_login_users=p_max_login, max_active_employees=p_max_employees,
    max_branches=p_max_branches, full_access=coalesce(p_full_access,false),
    effective_to=(v_from + make_interval(months=>p_months))::date,
    approved_by=auth.uid(), approved_at=now(), updated_at=now()
   where id=v_agr;
  insert into public.company_entitlements
    (company_id,module_key,feature_key,enabled,effective_from,agreement_id)
  select p_company_id, kv.key, null, kv.value::boolean, current_date, v_agr
    from jsonb_each_text(coalesce(p_modules,'{}'::jsonb)) kv
  on conflict (company_id,module_key,coalesce(feature_key,''),effective_from)
  do update set enabled=excluded.enabled;
  insert into public.platform_audit_log (actor_user_id,company_id,action,detail)
  values (auth.uid(),p_company_id,'client_updated',
    jsonb_build_object('months',p_months,'modules',p_modules,
      'max_login',p_max_login,'max_employees',p_max_employees));
  return 'updated';
end $$;


ALTER FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."post_goods_receipt_atomic"("p_purchase_order_id" "uuid", "p_idempotency_key" "text", "p_number" "text", "p_receipt_date" "date", "p_lines" "jsonb", "p_stock_movements" "jsonb" DEFAULT '[]'::"jsonb", "p_journal_description" "text" DEFAULT NULL::"text", "p_journal_lines" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_po public.purchase_orders%rowtype;
  v_existing uuid; v_receipt uuid; v_journal uuid;
  v_number text := p_number; v_suffix int := 1; v_status text;
begin
  select * into v_po from public.purchase_orders
  where id = p_purchase_order_id for update;
  if not found then raise exception 'أمر الشراء غير موجود'; end if;
  perform public.assert_company_writer(v_po.company_id,
    array['owner','admin','accountant']);
  select id into v_existing from public.goods_receipts
  where company_id = v_po.company_id
    and idempotency_key = p_idempotency_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('receipt_id', v_existing, 'already', true);
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'الاستلام يحتاج بنداً واحداً على الأقل';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    left join public.purchase_order_lines pol
      on pol.id = (l->>'purchase_order_line_id')::uuid
    where pol.id is null or pol.purchase_order_id <> v_po.id
       or (l->>'quantity_received')::numeric <= 0
       or (select coalesce(sum(grl.quantity_received),0)
           from public.goods_receipt_lines grl
           where grl.purchase_order_line_id = pol.id)
          + (l->>'quantity_received')::numeric > pol.quantity) then
    raise exception 'كمية استلام تتجاوز المتبقي من أمر الشراء أو بند من أمر آخر';
  end if;
  while exists (select 1 from public.goods_receipts
                where company_id = v_po.company_id and number = v_number) loop
    v_suffix := v_suffix + 1;
    v_number := p_number || '-' || v_suffix::text;
  end loop;
  insert into public.goods_receipts
    (company_id, number, purchase_order_id, warehouse_id, receipt_date,
     idempotency_key, created_by)
  values (v_po.company_id, v_number, v_po.id, v_po.warehouse_id,
          p_receipt_date, p_idempotency_key, auth.uid())
  returning id into v_receipt;
  insert into public.goods_receipt_lines
    (company_id, goods_receipt_id, purchase_order_line_id, product_id,
     quantity_received, unit_cost)
  select v_po.company_id, v_receipt,
         (l->>'purchase_order_line_id')::uuid,
         nullif(l->>'product_id','')::uuid,
         (l->>'quantity_received')::numeric,
         coalesce((l->>'unit_cost')::numeric,0)
  from jsonb_array_elements(p_lines) l;
  perform public.insert_stock_movements_internal(v_po.company_id,
    p_idempotency_key || ':stock', coalesce(p_stock_movements,'[]'::jsonb),
    v_receipt);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    v_journal := public.post_journal_internal(v_po.company_id,
      p_idempotency_key || ':journal', p_receipt_date,
      coalesce(p_journal_description, 'استلام بضاعة ' || v_number),
      v_number, p_journal_lines);
    update public.goods_receipts set journal_entry_id = v_journal
    where id = v_receipt;
  end if;
  select case
    when bool_and(coalesce(r.received,0) >= pol.quantity) then 'received'
    when bool_or(coalesce(r.received,0) > 0) then 'partially_received'
    else 'approved' end
    into v_status
  from public.purchase_order_lines pol
  left join (select purchase_order_line_id, sum(quantity_received) received
             from public.goods_receipt_lines group by 1) r
    on r.purchase_order_line_id = pol.id
  where pol.purchase_order_id = v_po.id;
  update public.purchase_orders
     set status = coalesce(v_status, status), updated_at = now()
   where id = v_po.id;
  return jsonb_build_object('receipt_id', v_receipt, 'number', v_number,
    'journal_entry_id', v_journal, 'status', v_status, 'already', false);
end $$;


ALTER FUNCTION "public"."post_goods_receipt_atomic"("p_purchase_order_id" "uuid", "p_idempotency_key" "text", "p_number" "text", "p_receipt_date" "date", "p_lines" "jsonb", "p_stock_movements" "jsonb", "p_journal_description" "text", "p_journal_lines" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."post_journal_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_entry_date" "date", "p_description" "text", "p_document_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  perform public.assert_company_writer(p_company_id,
    array['owner','admin','accountant','hr','project_manager']);
  return public.post_journal_internal(p_company_id, p_idempotency_key,
    p_entry_date, p_description, p_document_ref, p_lines, p_reversal_of);
end $$;


ALTER FUNCTION "public"."post_journal_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_entry_date" "date", "p_description" "text", "p_document_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."post_journal_internal"("p_company_id" "uuid", "p_key" "text", "p_date" "date", "p_description" "text", "p_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_id uuid; v_status text; v_no bigint;
  v_debit numeric; v_credit numeric; v_count int;
begin
  if p_key is null or length(trim(p_key)) < 3 then
    raise exception 'مفتاح منع التكرار مطلوب لترحيل القيد';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 2 then
    raise exception 'القيد يحتاج بندين على الأقل';
  end if;
  select coalesce(sum((l->>'debit')::numeric),0),
         coalesce(sum((l->>'credit')::numeric),0), count(*)
    into v_debit, v_credit, v_count
  from jsonb_array_elements(p_lines) l;
  if v_debit <> v_credit or v_debit = 0 then
    raise exception 'قيد غير متوازن: مدين % ودائن %', v_debit, v_credit;
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
             left join public.chart_of_accounts a
               on a.id = (l->>'account_id')::uuid
             where a.id is null or not a.is_postable or not a.is_active
                or (a.company_id is not null
                    and a.company_id is distinct from p_company_id)) then
    raise exception 'بند قيد بحساب غير موجود أو غير قابل للترحيل أو من شركة أخرى';
  end if;
  perform pg_advisory_xact_lock(
    hashtext('journal:' || p_company_id::text || ':' || p_key));
  select id, status into v_id, v_status from public.journal_entries_v2
  where company_id = p_company_id and idempotency_key = p_key
  order by created_at limit 1;
  if v_id is not null and v_status in ('posted','reversed') then
    return v_id;
  end if;
  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('journal_entry_no'));
    select coalesce(max(entry_no),0) + 1 into v_no
    from public.journal_entries_v2;
    insert into public.journal_entries_v2
      (company_id, entry_no, entry_date, description, document_ref,
       status, reversal_of, idempotency_key, created_by)
    values (p_company_id, v_no, p_date, p_description, p_ref,
            'draft', p_reversal_of, p_key, auth.uid())
    returning id into v_id;
  end if;
  if not exists (select 1 from public.journal_lines where entry_id = v_id) then
    insert into public.journal_lines
      (entry_id, company_id, account_id, debit, credit,
       cost_center, project_id, line_description)
    select v_id, p_company_id, (l->>'account_id')::uuid,
           coalesce((l->>'debit')::numeric,0),
           coalesce((l->>'credit')::numeric,0),
           nullif(l->>'cost_center',''),
           nullif(l->>'project_id','')::uuid,
           nullif(l->>'line_description','')
    from jsonb_array_elements(p_lines) l;
  end if;
  update public.journal_entries_v2
     set status = 'posted', posted_by = auth.uid()
   where id = v_id and status = 'draft';
  return v_id;
end $$;


ALTER FUNCTION "public"."post_journal_internal"("p_company_id" "uuid", "p_key" "text", "p_date" "date", "p_description" "text", "p_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."process_salary_record"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  journal_id uuid;
BEGIN
  IF NEW.status = 'paid' AND (OLD.status IS NULL OR OLD.status != 'paid') THEN
    journal_id := public.create_salary_journal_entry(NEW.employee_id, NEW.id);
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."process_salary_record"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."products_sync_name"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
      begin
        if new.name_ar is null and new.name is not null then
          new.name_ar := new.name;
        end if;
        if new.name_ar is not null then
          new.name := new.name_ar;
        end if;
        return new;
      end $$;


ALTER FUNCTION "public"."products_sync_name"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_posted_journal_entries"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN RAISE EXCEPTION 'لا يمكن حذف قيد مرحّل'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'posted' AND NEW.status = 'posted'
     AND (OLD.entry_date IS DISTINCT FROM NEW.entry_date
       OR OLD.description IS DISTINCT FROM NEW.description
       OR OLD.total_debit IS DISTINCT FROM NEW.total_debit
       OR OLD.total_credit IS DISTINCT FROM NEW.total_credit) THEN
    RAISE EXCEPTION 'لا يمكن تعديل قيد مرحّل، استخدم قيد عكسي';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END; $$;


ALTER FUNCTION "public"."protect_posted_journal_entries"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_posted_journal_entry"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'posted' THEN
    RAISE EXCEPTION 'لا يمكن حذف قيد مرحل؛ استخدم قيداً عكسياً';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'posted' THEN
    RAISE EXCEPTION 'لا يمكن تعديل قيد مرحل؛ استخدم قيداً عكسياً أو تصحيحياً';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;


ALTER FUNCTION "public"."protect_posted_journal_entry"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_posted_journal_item"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_old_entry_id uuid;
  v_new_entry_id uuid;
BEGIN
  v_old_entry_id := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.journal_entry_id ELSE NULL END;
  v_new_entry_id := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.journal_entry_id ELSE NULL END;

  IF v_old_entry_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries WHERE id = v_old_entry_id AND status = 'posted'
  ) THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف بند تابع لقيد مرحل';
  END IF;

  IF v_new_entry_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries WHERE id = v_new_entry_id AND status = 'posted'
  ) THEN
    RAISE EXCEPTION 'لا يمكن إضافة بند إلى قيد مرحل';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;


ALTER FUNCTION "public"."protect_posted_journal_item"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."protect_posted_journal_items"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.journal_entries
   WHERE id = COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  IF v_status = 'posted' THEN RAISE EXCEPTION 'لا يمكن تعديل بنود قيد مرحّل'; END IF;
  RETURN COALESCE(NEW, OLD);
END; $$;


ALTER FUNCTION "public"."protect_posted_journal_items"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."provision_tenant"("p_name" "text", "p_tenant_type" "text", "p_owner_user_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_company uuid; v_agr uuid;
begin
  if p_tenant_type not in ('company', 'salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if not exists (select 1 from auth.users where id = p_owner_user_id) then
    raise exception 'owner auth user does not exist';
  end if;
  perform set_config('app.provisioning', 'on', true);
  insert into public.companies (name, tenant_type)
  values (p_name, p_tenant_type)
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, null, 'active',
          'تجهيز يدوي بحدود صريحة؛ يراجع مالك النظام الحدود والمدة')
  returning id into v_agr;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then p_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (p_owner_user_id, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do update
    set role = 'owner', status = 'active';
  return v_company;
end $$;


ALTER FUNCTION "public"."provision_tenant"("p_name" "text", "p_tenant_type" "text", "p_owner_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_invoice_payment_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_amount" numeric, "p_payment_date" "date", "p_bank_account_id" "uuid", "p_journal_description" "text", "p_journal_lines" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_inv public.invoices%rowtype;
  v_existing uuid; v_journal uuid; v_payment uuid;
  v_paid numeric; v_status text; v_bank_company uuid;
  v_cols text; v_vals text;
begin
  select * into v_inv from public.invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  perform public.assert_company_writer(v_inv.company_id,
    array['owner','admin','accountant','member']);
  select id into v_existing from public.invoice_payments
  where company_id = v_inv.company_id
    and idempotency_key = p_idempotency_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('payment_id', v_existing, 'already', true);
  end if;
  if v_inv.status in ('draft','cancelled') then
    raise exception 'لا دفعة على فاتورة مسودة أو ملغاة';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ الدفعة يجب أن يكون أكبر من صفر';
  end if;
  select coalesce(sum(amount),0) into v_paid
  from public.invoice_payments where invoice_id = v_inv.id;
  if round(v_paid + p_amount, 2) > round(v_inv.total, 2) then
    raise exception 'الدفعة تتجاوز المبلغ المتبقي على الفاتورة';
  end if;
  if p_bank_account_id is not null then
    select company_id into v_bank_company from public.bank_accounts
    where id = p_bank_account_id;
    if v_bank_company is null and not exists (
      select 1 from public.bank_accounts where id = p_bank_account_id) then
      raise exception 'الحساب البنكي غير موجود';
    end if;
    if v_bank_company is not null
       and v_bank_company is distinct from v_inv.company_id then
      raise exception 'الحساب البنكي من شركة أخرى';
    end if;
  end if;
  v_journal := public.post_journal_internal(v_inv.company_id,
    p_idempotency_key, p_payment_date, p_journal_description,
    v_inv.number, p_journal_lines);
  insert into public.invoice_payments
    (company_id, invoice_id, bank_account_id, amount, payment_date,
     journal_entry_id, idempotency_key, created_by)
  values (v_inv.company_id, v_inv.id, p_bank_account_id, p_amount,
          p_payment_date, v_journal, p_idempotency_key, auth.uid())
  returning id into v_payment;
  if p_bank_account_id is not null then
    -- أعمدة حركة البنك تختلف بين البنية الحية والمهاجرة: تُكتب
    -- الموجودة فقط، في معاملة الدفعة نفسها لا بعدها.
    select string_agg(quote_ident(column_name), ','),
           string_agg(case column_name
             when 'company_id' then quote_literal(v_inv.company_id::text) || '::uuid'
             when 'bank_account_id' then quote_literal(p_bank_account_id::text) || '::uuid'
             when 'txn_date' then quote_literal(p_payment_date::text) || '::date'
             when 'transaction_date' then quote_literal(p_payment_date::text) || '::date'
             when 'description' then quote_literal(p_journal_description)
             when 'amount' then quote_literal(
               (case when v_inv.kind = 'sales' then p_amount else -p_amount end)::text) || '::numeric'
             when 'invoice_payment_id' then quote_literal(v_payment::text) || '::uuid'
             when 'reconciled' then 'true'
             when 'reconciled_at' then 'now()'
           end, ',')
      into v_cols, v_vals
    from information_schema.columns
    where table_schema = 'public' and table_name = 'bank_transactions'
      and column_name in ('company_id','bank_account_id','txn_date',
        'transaction_date','description','amount','invoice_payment_id',
        'reconciled','reconciled_at');
    execute format('insert into public.bank_transactions (%s) values (%s)',
                   v_cols, v_vals);
  end if;
  v_status := case
    when round(v_paid + p_amount,2) >= round(v_inv.total,2) then 'paid'
    when v_inv.due_date is not null and v_inv.due_date < current_date
      then 'overdue'
    else 'partially_paid' end;
  update public.invoices set status = v_status, updated_at = now()
  where id = v_inv.id;
  return jsonb_build_object('payment_id', v_payment,
    'journal_entry_id', v_journal, 'status', v_status, 'already', false);
end $$;


ALTER FUNCTION "public"."record_invoice_payment_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_amount" numeric, "p_payment_date" "date", "p_bank_account_id" "uuid", "p_journal_description" "text", "p_journal_lines" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_stock_movements_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_movements" "jsonb", "p_journal_description" "text" DEFAULT NULL::"text", "p_journal_date" "date" DEFAULT NULL::"date", "p_journal_lines" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_journal uuid; v_moved int;
begin
  perform public.assert_company_writer(p_company_id,
    array['owner','admin','accountant','project_manager','member']);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    perform public.assert_company_writer(p_company_id,
      array['owner','admin','accountant','hr','project_manager']);
  end if;
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_company_id::text || ':' || p_idempotency_key));
  if exists (select 1 from public.stock_movements
             where company_id = p_company_id
               and idempotency_key like p_idempotency_key || ':%') then
    return jsonb_build_object('already', true);
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_movements) m
    where (m->>'kind' in ('out','transfer_out')
           or (m->>'kind' = 'adjustment'
               and (m->>'quantity')::numeric < 0))
      and abs((m->>'quantity')::numeric) > coalesce((
        select sum(case
          when sm.kind in ('in','transfer_in') then abs(sm.quantity)
          when sm.kind in ('out','transfer_out') then -abs(sm.quantity)
          else sm.quantity end)
        from public.stock_movements sm
        where sm.company_id = p_company_id
          and sm.product_id = (m->>'product_id')::uuid
          and sm.warehouse_id = (m->>'warehouse_id')::uuid), 0)) then
    raise exception 'الكمية تتجاوز رصيد المستودع المتاح';
  end if;
  v_moved := public.insert_stock_movements_internal(p_company_id,
    p_idempotency_key, p_movements);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    v_journal := public.post_journal_internal(p_company_id,
      p_idempotency_key || ':journal',
      coalesce(p_journal_date, current_date),
      coalesce(p_journal_description, 'تسوية جرد'), 'ADJ', p_journal_lines);
  end if;
  return jsonb_build_object('moved', v_moved,
    'journal_entry_id', v_journal, 'already', false);
end $$;


ALTER FUNCTION "public"."record_stock_movements_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_movements" "jsonb", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reject_agreement_change_request"("p_request_id" "uuid", "p_decider" "uuid", "p_decision_reason" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if p_decision_reason is null or length(trim(p_decision_reason)) = 0 then
    raise exception 'رفض طلب تعديل الاتفاقية يتطلب سبباً';
  end if;
  update public.agreement_change_requests
  set status = 'rejected', decided_by = p_decider, decided_at = now(),
      decision_reason = trim(p_decision_reason), updated_at = now()
  where id = p_request_id and status = 'submitted';
  if not found then
    raise exception 'لا يُرفض إلا طلب مقدم موجود';
  end if;
end $$;


ALTER FUNCTION "public"."reject_agreement_change_request"("p_request_id" "uuid", "p_decider" "uuid", "p_decision_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not exists (select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id
      and status = 'active' and role in ('owner','admin')) then
    raise exception 'tenant owner/admin only';
  end if;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
    values (auth.uid(), p_company_id, 'upgrade_requested',
      jsonb_build_object('note', left(coalesce(p_note,''), 500)));
end $$;


ALTER FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reset_journal_entry_attachment"("p_entry_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  UPDATE public.journal_entries
  SET attachment_url = NULL
  WHERE id = p_entry_id;
END;
$$;


ALTER FUNCTION "public"."reset_journal_entry_attachment"("p_entry_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."seed_chart_of_accounts"("p_company" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare n int;
begin
  if exists (select 1 from public.chart_of_accounts where company_id = p_company) then
    return 0;
  end if;
  insert into public.chart_of_accounts
    (company_id, account_number, account_name, name_ar, account_type,
     is_postable, is_active, account_role)
  values
    (p_company,'1000','Assets','الأصول','asset',false,true,null),
    (p_company,'1100','Current Assets','الأصول المتداولة','asset',false,true,null),
    (p_company,'1110','Cash','النقدية بالخزنة','asset',true,true,'cash'),
    (p_company,'1120','Bank','البنك','asset',true,true,'bank'),
    (p_company,'1130','Card Clearing','شبكة الدفع المستحقة','asset',true,true,'card_clearing'),
    (p_company,'1140','Receivables','العملاء والذمم المدينة','asset',true,true,'receivables'),
    (p_company,'1150','Inventory','المخزون','asset',true,true,'inventory'),
    (p_company,'1160','VAT Input','ضريبة القيمة المضافة المدخلات','asset',true,true,'vat_input'),
    (p_company,'1170','Prepaid','مصروفات مدفوعة مقدماً','asset',true,true,'prepaid'),
    (p_company,'1200','Fixed Assets','الأصول الثابتة','asset',false,true,null),
    (p_company,'1210','Equipment','المعدات والتجهيزات','asset',true,true,'fixed_assets'),
    (p_company,'1220','Accumulated Depreciation','مجمع الإهلاك','asset',true,true,'accumulated_depreciation'),
    (p_company,'2000','Liabilities','الخصوم','liability',false,true,null),
    (p_company,'2100','Current Liabilities','الخصوم المتداولة','liability',false,true,null),
    (p_company,'2110','Payables','الموردون والذمم الدائنة','liability',true,true,'payables'),
    (p_company,'2120','Salaries Payable','رواتب مستحقة','liability',true,true,'salaries_payable'),
    (p_company,'2130','VAT Payable','ضريبة القيمة المضافة المستحقة','liability',true,true,'vat_payable'),
    (p_company,'2140','GOSI Payable','تأمينات اجتماعية مستحقة','liability',true,true,'gosi_payable'),
    (p_company,'2150','Zakat Payable','زكاة مستحقة','liability',true,true,'zakat_payable'),
    (p_company,'2160','End of Service','مخصص مكافأة نهاية الخدمة','liability',true,true,'eos_payable'),
    (p_company,'2170','GRNI','بضاعة مستلمة غير مفوترة','liability',true,true,'grni'),
    (p_company,'2180','Deductions Payable','خصومات واستقطاعات مستحقة','liability',true,true,'deductions_payable'),
    (p_company,'3000','Equity','حقوق الملكية','equity',false,true,null),
    (p_company,'3100','Capital','رأس المال','equity',true,true,'capital'),
    (p_company,'3200','Retained Earnings','الأرباح المحتجزة','equity',true,true,'retained_earnings'),
    (p_company,'3300','Owner Drawings','مسحوبات المالك','equity',true,true,'owner_drawings'),
    (p_company,'4000','Revenue','الإيرادات','revenue',false,true,null),
    (p_company,'4100','Service Revenue','إيرادات الخدمات','revenue',true,true,'service_revenue'),
    (p_company,'4200','Sales Revenue','إيرادات المبيعات','revenue',true,true,'sales_revenue'),
    (p_company,'4300','Other Income','إيرادات أخرى','revenue',true,true,'other_income'),
    (p_company,'4350','Gain on Disposal','أرباح استبعاد أصول','revenue',true,true,'gain_disposal'),
    (p_company,'5000','Expenses','المصروفات','expense',false,true,null),
    (p_company,'5100','Cost of Sales','تكلفة المبيعات','expense',true,true,'cogs'),
    (p_company,'5150','Purchase Expense','مصروفات مشتريات','expense',true,true,'purchase_expense'),
    (p_company,'5190','Inventory Adjustment','تسوية الجرد','expense',true,true,'inventory_adjustment'),
    (p_company,'5200','Salaries','الرواتب والأجور','expense',true,true,'salaries_expense'),
    (p_company,'5210','Commissions','العمولات','expense',true,true,null),
    (p_company,'5220','GOSI Expense','مصروف التأمينات الاجتماعية','expense',true,true,'gosi_expense'),
    (p_company,'5300','Rent','الإيجار','expense',true,true,null),
    (p_company,'5400','Utilities','المرافق والاتصالات','expense',true,true,null),
    (p_company,'5500','Consumables','مستهلكات التشغيل','expense',true,true,null),
    (p_company,'5600','Marketing','التسويق','expense',true,true,null),
    (p_company,'5700','Depreciation','مصروف الإهلاك','expense',true,true,'depreciation_expense'),
    (p_company,'5800','Government Fees','رسوم حكومية','expense',true,true,null),
    (p_company,'5900','Other Expenses','مصروفات أخرى','expense',true,true,'other_expense'),
    (p_company,'5950','Loss on Disposal','خسائر استبعاد أصول','expense',true,true,'loss_disposal');
  get diagnostics n = row_count;
  update public.chart_of_accounts c set parent_account_id = p.id
  from public.chart_of_accounts p
  where c.company_id = p_company and p.company_id = p_company
    and p.account_number = case
      when c.account_number in ('1100','1200') then '1000'
      when c.account_number like '11%' and c.account_number <> '1100' then '1100'
      when c.account_number like '12%' and c.account_number <> '1200' then '1200'
      when c.account_number = '2100' then '2000'
      when c.account_number like '21%' and c.account_number <> '2100' then '2100'
      when c.account_number like '3%' and c.account_number <> '3000' then '3000'
      when c.account_number like '4%' and c.account_number <> '4000' then '4000'
      when c.account_number like '5%' and c.account_number <> '5000' then '5000'
      else null end;
  return n;
end $$;


ALTER FUNCTION "public"."seed_chart_of_accounts"("p_company" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_journal_entry_defaults"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.created_by IS NULL THEN NEW.created_by := auth.uid(); END IF;
  IF NEW.company_id IS NULL THEN
    NEW.company_id := COALESCE(public.get_default_company(auth.uid()),
                               (SELECT company_id FROM public.users_companies WHERE user_id = auth.uid() LIMIT 1));
  END IF;
  IF NEW.status IS NULL THEN NEW.status := 'draft'; END IF;
  IF NEW.currency IS NULL THEN NEW.currency := 'SAR'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END; $$;


ALTER FUNCTION "public"."set_journal_entry_defaults"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."setup_new_employee"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  PERFORM public.create_employee_accounts(NEW.id, NEW.name);
  
  INSERT INTO public.employee_performance (
    employee_id, evaluation_period, performance_score,
    goals_achieved, total_goals, attendance_rate
  ) VALUES (
    NEW.id, 'تقييم أولي', 75, 0, 0, 100
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."setup_new_employee"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_user uuid := auth.uid(); v_company uuid; v_plan uuid; v_agr uuid;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_tenant_type not in ('company', 'salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'company name required'; end if;
  if exists (select 1 from public.companies
             where created_by = v_user and source = 'trial_signup') then
    raise exception 'trial already used';
  end if;
  if (select count(*) from public.companies
      where created_by = v_user and created_at >= current_date) >= 3 then
    raise exception 'daily creation limit';
  end if;
  perform set_config('app.provisioning', 'on', true);
  select id into v_plan from public.subscription_plans
   where is_active order by sort_order limit 1;
  insert into public.companies (name, tenant_type, created_by, source)
  values (trim(p_name), p_tenant_type, v_user, 'trial_signup')
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, current_date + 14, 'active',
          'تجربة مجانية 14 يوماً؛ بعدها قراءة وتصدير فقط حتى الترقية أو موافقة مالك النظام')
  returning id into v_agr;
  if v_plan is not null then
    insert into public.company_subscriptions
      (company_id, plan_id, status, trial_ends_at,
       current_period_start, current_period_end, created_by)
    values (v_company, v_plan, 'trial', now() + interval '14 days',
            current_date, current_date + 14, v_user);
  end if;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then p_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (v_user, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'tenant_type', p_tenant_type));
  return v_company;
end $$;


ALTER FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text" DEFAULT NULL::"text", "p_cr_city" "text" DEFAULT NULL::"text", "p_cr_expiry" "date" DEFAULT NULL::"date") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_user uuid := auth.uid(); v_company uuid; v_plan uuid; v_agr uuid;
  v_tenant_type text := case
    when coalesce(p_activity, '') ~* 'صالون|حلاقة|حلاق|barber|salon'
    then 'salon' else 'company' end;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_legal_form not in ('sole_establishment', 'llc', 'jsc', 'sjsc',
      'general_partnership', 'limited_partnership', 'professional') then
    raise exception 'legal_form not in Saudi companies law forms';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'company name required'; end if;
  if length(trim(coalesce(p_activity, ''))) < 2 then raise exception 'activity required'; end if;
  if exists (select 1 from public.companies
             where created_by = v_user and source = 'trial_signup') then
    raise exception 'trial already used';
  end if;
  if (select count(*) from public.companies
      where created_by = v_user and created_at >= current_date) >= 3 then
    raise exception 'daily creation limit';
  end if;
  perform set_config('app.provisioning', 'on', true);
  select id into v_plan from public.subscription_plans
   where is_active order by sort_order limit 1;
  insert into public.companies
    (name, tenant_type, legal_form, activity,
     cr_number, cr_city, cr_expiry, created_by, source)
  values (trim(p_name), v_tenant_type, p_legal_form,
          left(trim(p_activity), 120),
          nullif(left(trim(coalesce(p_cr_number, '')), 20), ''),
          nullif(left(trim(coalesce(p_cr_city, '')), 80), ''),
          p_cr_expiry, v_user, 'trial_signup')
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, current_date + 14, 'active',
          'تجربة مجانية 14 يوماً؛ بعدها قراءة وتصدير فقط حتى الترقية أو موافقة مالك النظام')
  returning id into v_agr;
  if v_plan is not null then
    insert into public.company_subscriptions
      (company_id, plan_id, status, trial_ends_at,
       current_period_start, current_period_end, created_by)
    values (v_company, v_plan, 'trial', now() + interval '14 days',
            current_date, current_date + 14, v_user);
  end if;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then v_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (v_user, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'legal_form', p_legal_form,
                             'activity', left(trim(p_activity), 120)));
  return v_company;
end $$;


ALTER FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."stock_movements_guard_phase4"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_balance numeric;
  v_note public.invoices%rowtype;
  v_sold numeric;
  v_returned numeric;
begin
  perform pg_advisory_xact_lock(
    hashtext('stock-balance:' || new.product_id::text || ':' || new.warehouse_id::text));
  if new.kind in ('out', 'transfer_out') then
    select coalesce(sum(case
      when kind in ('in', 'transfer_in') then quantity
      when kind in ('out', 'transfer_out') then -quantity
      else quantity end), 0) into v_balance
    from public.stock_movements
    where product_id = new.product_id and warehouse_id = new.warehouse_id
      and (company_id is not distinct from new.company_id);
    if new.quantity > v_balance + 0.0005 then
      raise exception 'الكمية تتجاوز رصيد المستودع؛ المتاح %', round(v_balance, 3);
    end if;
  end if;
  if new.kind = 'in' and new.source_id is not null then
    select * into v_note from public.invoices where id = new.source_id;
    if found and v_note.document_type = 'credit_note'
       and v_note.original_invoice_id is not null then
      select coalesce(sum(quantity), 0) into v_sold
      from public.stock_movements
      where source_id = v_note.original_invoice_id and kind = 'out'
        and product_id = new.product_id and warehouse_id = new.warehouse_id;
      select coalesce(sum(m.quantity), 0) into v_returned
      from public.stock_movements m
      join public.invoices x on x.id = m.source_id
      where m.kind = 'in' and m.product_id = new.product_id
        and m.warehouse_id = new.warehouse_id
        and x.document_type = 'credit_note'
        and x.original_invoice_id = v_note.original_invoice_id
        and x.status <> 'cancelled';
      if v_returned + new.quantity > v_sold + 0.0005 then
        raise exception 'عودة المخزون تتجاوز المباع أصلاً؛ المتبقي %',
          round(v_sold - v_returned, 3);
      end if;
    end if;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."stock_movements_guard_phase4"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."stock_movements_sync_type"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
      begin
        if new.kind is null and new.movement_type is not null then
          new.kind := new.movement_type::text;
        end if;
        if new.kind is not null then
          new.movement_type := new.kind::text;
        end if;
        return new;
      end $$;


ALTER FUNCTION "public"."stock_movements_sync_type"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") RETURNS "text"
    LANGUAGE "sql" STABLE
    AS $$
  select case
    when p_status = 'trial' and p_trial_ends_at is not null
         and p_trial_ends_at < now() then 'expired'
    when p_status in ('active', 'past_due') and p_period_end < current_date
      then 'expired'
    else p_status end
$$;


ALTER FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."subscription_usage"("p_company_id" "uuid") RETURNS TABLE("plan_code" "text", "status" "text", "effective_status" "text", "max_users" integer, "max_employees" integer, "max_invoices_per_period" integer, "users_count" bigint, "employees_count" bigint, "invoices_count" bigint, "trial_ends_at" timestamp with time zone, "current_period_end" "date")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select p.code, s.status,
         public.subscription_effective_status(s.status, s.trial_ends_at,
                                              s.current_period_end),
         p.max_users, p.max_employees, p.max_invoices_per_period,
         (select count(*) from public.users_companies
           where company_id = p_company_id and status = 'active'),
         (select count(*) from public.employees where company_id = p_company_id),
         (select count(*) from public.invoices
           where company_id = p_company_id
             and issue_date >= s.current_period_start
             and issue_date <= s.current_period_end),
         s.trial_ends_at, s.current_period_end
  from public.company_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.company_id = p_company_id
    and s.status in ('trial', 'active', 'past_due', 'suspended')
    and (not public.is_investor_user()
         and p_company_id in (select public.my_company_ids()))
  order by s.created_at desc limit 1
$$;


ALTER FUNCTION "public"."subscription_usage"("p_company_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sync_journal_item_account_number"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  SELECT account_number INTO NEW.account_number FROM public.chart_of_accounts WHERE id = NEW.account_id;
  RETURN NEW;
END; $$;


ALTER FUNCTION "public"."sync_journal_item_account_number"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."tenant_fill_company_id"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare v_count int; v_company uuid;
begin
  if new.company_id is not null then return new; end if;
  if auth.uid() is null then return new; end if;
  select count(*), min(company_id::text)::uuid into v_count, v_company
  from public.users_companies
  where user_id = auth.uid() and status = 'active';
  if v_count = 1 then
    new.company_id := v_company;
  elsif v_count > 1 then
    raise exception
      'company_id صريح مطلوب: للمستخدم عضويات نشطة في أكثر من شركة';
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."tenant_fill_company_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_seed_chart"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin perform public.seed_chart_of_accounts(new.id); return new; end $$;


ALTER FUNCTION "public"."trg_seed_chart"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_leave_balance_update"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    IF NEW.status = 'approved' AND (OLD.status IS NULL OR OLD.status != 'approved') THEN
        -- خصم من رصيد الإجازات
        INSERT INTO public.employee_leave_balances (employee_id, leave_type, year, total_days, used_days, company_id)
        VALUES (NEW.employee_id, NEW.leave_type, EXTRACT(YEAR FROM NEW.start_date), 30, NEW.days_count, NEW.company_id)
        ON CONFLICT (employee_id, leave_type, year) 
        DO UPDATE SET 
            used_days = employee_leave_balances.used_days + NEW.days_count,
            updated_at = now();
        
        -- تسجيل المزامنة
        INSERT INTO public.data_sync_log (source_module, source_table, record_id, action, synced_to_modules, changes, status)
        VALUES ('hr', 'leaves', NEW.id, 'UPDATE', ARRAY['leave_balances'], 
                jsonb_build_object('days_deducted', NEW.days_count, 'leave_type', NEW.leave_type), 'synced');
    END IF;
    
    -- إعادة الرصيد عند إلغاء الإجازة
    IF NEW.status = 'cancelled' AND OLD.status = 'approved' THEN
        UPDATE public.employee_leave_balances
        SET used_days = GREATEST(0, used_days - OLD.days_count), updated_at = now()
        WHERE employee_id = OLD.employee_id 
          AND leave_type = OLD.leave_type 
          AND year = EXTRACT(YEAR FROM OLD.start_date);
    END IF;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_leave_balance_update"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_payroll_to_finance"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
    v_journal_id UUID;
    v_emp_name TEXT;
    v_cycle_name TEXT;
BEGIN
    IF NEW.status = 'approved' AND (OLD.status IS NULL OR OLD.status != 'approved') THEN
        -- جلب بيانات الموظف والدورة
        SELECT name INTO v_emp_name FROM public.employees WHERE id = NEW.employee_id;
        SELECT name INTO v_cycle_name FROM public.payroll_cycles WHERE id = NEW.payroll_cycle_id;
        
        -- إنشاء قيد محاسبي
        INSERT INTO public.journal_entries (
            description, entry_date, total_debit, total_credit,
            reference_number, status, entry_type, company_id
        ) VALUES (
            'راتب ' || COALESCE(v_emp_name, 'موظف') || ' - ' || COALESCE(v_cycle_name, 'دورة'),
            COALESCE(NEW.updated_at::date, CURRENT_DATE),
            NEW.gross_pay + COALESCE(NEW.gosi_company, 0),
            NEW.gross_pay + COALESCE(NEW.gosi_company, 0),
            'PAY-' || LEFT(NEW.id::text, 8),
            'posted',
            'payroll',
            NEW.company_id
        ) RETURNING id INTO v_journal_id;
        
        -- تسجيل المزامنة
        INSERT INTO public.data_sync_log (source_module, source_table, record_id, action, synced_to_modules, changes, status)
        VALUES ('payroll', 'employee_salaries', NEW.id, 'UPDATE', ARRAY['finance'], 
                jsonb_build_object('journal_entry_id', v_journal_id, 'amount', NEW.gross_pay), 'synced');
    END IF;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_payroll_to_finance"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_update_employee_salary"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    IF OLD.salary IS DISTINCT FROM NEW.salary 
       OR OLD.base_salary IS DISTINCT FROM NEW.base_salary
       OR OLD.housing_allowance IS DISTINCT FROM NEW.housing_allowance
       OR OLD.transportation_allowance IS DISTINCT FROM NEW.transportation_allowance THEN
        
        -- تحديث الرواتب في الدورات غير المقفلة
        UPDATE public.employee_salaries es
        SET 
            base_salary = COALESCE(NEW.base_salary, NEW.salary, 0),
            housing_allowance = COALESCE(NEW.housing_allowance, 0),
            transportation_allowance = COALESCE(NEW.transportation_allowance, 0),
            gross_pay = COALESCE(NEW.base_salary, NEW.salary, 0) + COALESCE(NEW.housing_allowance, 0) + COALESCE(NEW.transportation_allowance, 0),
            net_pay = COALESCE(NEW.base_salary, NEW.salary, 0) + COALESCE(NEW.housing_allowance, 0) + COALESCE(NEW.transportation_allowance, 0) - COALESCE(NEW.employee_gosi_contribution, 0),
            updated_at = now()
        FROM public.payroll_cycles pc
        WHERE es.payroll_cycle_id = pc.id
          AND es.employee_id = NEW.id
          AND es.status = 'draft'
          AND pc.is_locked = false;
        
        -- تسجيل المزامنة
        INSERT INTO public.data_sync_log (source_module, source_table, record_id, action, synced_to_modules, changes, status)
        VALUES ('hr', 'employees', NEW.id, 'UPDATE', ARRAY['payroll'], 
                jsonb_build_object('old_salary', OLD.salary, 'new_salary', NEW.salary), 'synced');
    END IF;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_update_employee_salary"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_api_integrations_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_api_integrations_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_company_information"("p_company_id" "uuid", "p_unified_national_number" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  UPDATE public.company_info
  SET "Unified National Number" = p_unified_national_number
  WHERE id = p_company_id;
END;
$$;


ALTER FUNCTION "public"."update_company_information"("p_company_id" "uuid", "p_unified_national_number" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_company_name"("p_company_id" "uuid", "p_new_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  UPDATE public.company_info
  SET name = p_new_name
  WHERE id = p_company_id;
END;
$$;


ALTER FUNCTION "public"."update_company_name"("p_company_id" "uuid", "p_new_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_integration_sync"("integration_id" "uuid", "sync_time" timestamp with time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE public.api_integrations 
  SET last_sync = sync_time 
  WHERE id = integration_id;
END;
$$;


ALTER FUNCTION "public"."update_integration_sync"("integration_id" "uuid", "sync_time" timestamp with time zone) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_journal_entry_attachment"("p_entry_id" "uuid", "p_attachment_url" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
BEGIN
  UPDATE public.journal_entries
  SET attachment_url = p_attachment_url
  WHERE id = p_entry_id;
END;
$$;


ALTER FUNCTION "public"."update_journal_entry_attachment"("p_entry_id" "uuid", "p_attachment_url" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."validate_journal_entry_balance"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
    v_total_debit DECIMAL(15,2);
    v_total_credit DECIMAL(15,2);
BEGIN
    -- حساب المجاميع
    SELECT 
        COALESCE(SUM(debit), 0),
        COALESCE(SUM(credit), 0)
    INTO v_total_debit, v_total_credit
    FROM public.journal_entry_items
    WHERE journal_entry_id = NEW.journal_entry_id;
    
    -- تحديث المجاميع في القيد الرئيسي
    UPDATE public.journal_entries
    SET 
        total_debit = v_total_debit,
        total_credit = v_total_credit,
        updated_at = now()
    WHERE id = NEW.journal_entry_id;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."validate_journal_entry_balance"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."validate_journal_entry_on_item_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_total_debit numeric;
  v_total_credit numeric;
  v_entry_id uuid;
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;

  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO v_total_debit, v_total_credit
  FROM public.journal_entry_items
  WHERE journal_entry_id = v_entry_id;

  UPDATE public.journal_entries
     SET total_debit = v_total_debit,
         total_credit = v_total_credit,
         updated_at = now()
   WHERE id = v_entry_id;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END; $$;


ALTER FUNCTION "public"."validate_journal_entry_on_item_change"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."Pro-1.1" (
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."Pro-1.1" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."absence_cases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid",
    "employee_name" "text",
    "absence_date" "date" NOT NULL,
    "status" "text" DEFAULT 'detected'::"text" NOT NULL,
    "channel" "text" DEFAULT 'in_app'::"text",
    "excuse_text" "text",
    "excuse_proof" "text",
    "decision_by" "uuid",
    "decision_note" "text",
    "deduction_days" numeric(6,2) DEFAULT 0,
    "deduction_amount" numeric(14,2) DEFAULT 0,
    "penalty_note" "text",
    "reference_code" "text",
    "outbox_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "absence_cases_status_check" CHECK (("status" = ANY (ARRAY['detected'::"text", 'notified'::"text", 'excuse_submitted'::"text", 'excused'::"text", 'unexcused'::"text", 'penalty_approved'::"text", 'closed'::"text"])))
);


ALTER TABLE "public"."absence_cases" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."accounting_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "source_type" "text" NOT NULL,
    "source_id" "uuid" NOT NULL,
    "accounting_event" "text" NOT NULL,
    "idempotency_key" "uuid" NOT NULL,
    "request_hash" "text" NOT NULL,
    "requested_by" "uuid" NOT NULL,
    "status" "text" NOT NULL,
    "journal_entry_id" "uuid",
    "failure_code" "text",
    "failure_detail" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    CONSTRAINT "accounting_events_status_check" CHECK (("status" = ANY (ARRAY['processing'::"text", 'draft'::"text", 'posted'::"text", 'failed'::"text", 'reversed'::"text"])))
);


ALTER TABLE "public"."accounting_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."accounting_periods" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "locked_by" "uuid",
    "locked_at" timestamp with time zone,
    "reopened_by" "uuid",
    "reopened_at" timestamp with time zone,
    "reopen_reason" "text",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "accounting_periods_check" CHECK (("end_date" >= "start_date")),
    CONSTRAINT "accounting_periods_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'locked'::"text"])))
);


ALTER TABLE "public"."accounting_periods" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."accounting_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "transaction_date" "date" NOT NULL,
    "reference_type" "text" NOT NULL,
    "reference_id" "uuid" NOT NULL,
    "account_id" "uuid",
    "debit_amount" numeric DEFAULT 0,
    "credit_amount" numeric DEFAULT 0,
    "description" "text",
    "journal_entry_id" "uuid",
    "auto_generated" boolean DEFAULT true,
    "status" "text" DEFAULT 'pending'::"text"
);


ALTER TABLE "public"."accounting_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."agreement_change_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "agreement_id" "uuid",
    "requested_max_login_users" integer,
    "requested_max_active_employees" integer,
    "requested_max_branches" integer,
    "reason" "text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "requested_by" "uuid",
    "submitted_at" timestamp with time zone,
    "decided_by" "uuid",
    "decided_at" timestamp with time zone,
    "decision_reason" "text",
    "effective_from" "date",
    "requested_entitlements" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "agreement_change_requests_check" CHECK ((("status" <> 'rejected'::"text") OR (("decision_reason" IS NOT NULL) AND ("length"(TRIM(BOTH FROM "decision_reason")) > 0)))),
    CONSTRAINT "agreement_change_requests_check1" CHECK ((("status" <> 'approved'::"text") OR ("decided_at" IS NOT NULL))),
    CONSTRAINT "agreement_change_requests_reason_check" CHECK (("length"(TRIM(BOTH FROM "reason")) > 0)),
    CONSTRAINT "agreement_change_requests_requested_entitlements_check" CHECK (("jsonb_typeof"("requested_entitlements") = 'array'::"text")),
    CONSTRAINT "agreement_change_requests_requested_max_active_employees_check" CHECK ((("requested_max_active_employees" IS NULL) OR ("requested_max_active_employees" > 0))),
    CONSTRAINT "agreement_change_requests_requested_max_branches_check" CHECK ((("requested_max_branches" IS NULL) OR ("requested_max_branches" > 0))),
    CONSTRAINT "agreement_change_requests_requested_max_login_users_check" CHECK ((("requested_max_login_users" IS NULL) OR ("requested_max_login_users" > 0))),
    CONSTRAINT "agreement_change_requests_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text", 'approved'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."agreement_change_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."alert_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "alert_type" "text" NOT NULL,
    "reference_type" "text" NOT NULL,
    "reference_id" "uuid" NOT NULL,
    "message" "text" NOT NULL,
    "sent_via" "text"[],
    "status" "text" DEFAULT 'pending'::"text",
    "scheduled_for" timestamp with time zone,
    "sent_at" timestamp with time zone
);


ALTER TABLE "public"."alert_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."allowance_types" (
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."allowance_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."api_integrations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "type" "text" NOT NULL,
    "endpoint" "text" NOT NULL,
    "api_key_encrypted" "text",
    "headers" "jsonb" DEFAULT '{}'::"jsonb",
    "is_active" boolean DEFAULT true,
    "events" "text"[] DEFAULT '{}'::"text"[],
    "configuration" "jsonb" DEFAULT '{}'::"jsonb",
    "last_sync" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "api_integrations_type_check" CHECK (("type" = ANY (ARRAY['webhook'::"text", 'rest_api'::"text", 'n8n'::"text", 'zapier'::"text", 'custom'::"text"])))
);


ALTER TABLE "public"."api_integrations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."asset_disposals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "asset_id" "uuid" NOT NULL,
    "disposal_type" "text" NOT NULL,
    "disposal_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "proceeds" numeric(14,2) DEFAULT 0 NOT NULL,
    "accumulated_at_disposal" numeric(14,2) DEFAULT 0 NOT NULL,
    "book_value" numeric(14,2) DEFAULT 0 NOT NULL,
    "gain_loss" numeric(14,2) DEFAULT 0 NOT NULL,
    "buyer_name" "text",
    "reason" "text",
    "cash_account_id" "uuid",
    "gain_account_id" "uuid",
    "loss_account_id" "uuid",
    "journal_entry_id" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "asset_disposals_check" CHECK ((("disposal_type" = 'sale'::"text") OR ("proceeds" = (0)::numeric))),
    CONSTRAINT "asset_disposals_disposal_type_check" CHECK (("disposal_type" = ANY (ARRAY['sale'::"text", 'scrap'::"text"]))),
    CONSTRAINT "asset_disposals_proceeds_check" CHECK (("proceeds" >= (0)::numeric))
);


ALTER TABLE "public"."asset_disposals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."attendance_automation_settings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "late_threshold_minutes" integer DEFAULT 15 NOT NULL,
    "late_alert_enabled" boolean DEFAULT true NOT NULL,
    "absence_day1_enabled" boolean DEFAULT true NOT NULL,
    "absence_day2_enabled" boolean DEFAULT true NOT NULL,
    "absence_day3_enabled" boolean DEFAULT true NOT NULL,
    "channels" "text"[] DEFAULT ARRAY['email'::"text", 'in_app'::"text"] NOT NULL,
    "late_template" "text" DEFAULT 'مرحباً {name}، لاحظنا تأخرك اليوم. نتمنى أن يكون كل شيء على ما يرام. يرجى إعلامنا بالسبب.'::"text" NOT NULL,
    "absence_day1_template" "text" DEFAULT 'مرحباً {name}، لاحظنا غيابك اليوم. نأمل أن تكون بخير. يرجى التواصل معنا.'::"text" NOT NULL,
    "absence_day2_template" "text" DEFAULT 'إشعار رسمي: غياب اليوم الثاني للموظف {name}. يرجى تقديم مبرر رسمي.'::"text" NOT NULL,
    "absence_day3_template" "text" DEFAULT 'إنذار: غياب لـ 3 أيام متتالية. يجب تعبئة نموذج الغياب فوراً.'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."attendance_automation_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."attendance_files" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "file_name" "text" NOT NULL,
    "file_url" "text" NOT NULL,
    "upload_date" "date" DEFAULT CURRENT_DATE,
    "processed" boolean DEFAULT false,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."attendance_files" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."attendance_monthly_summaries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "schedule_id" "uuid",
    "period_year" integer NOT NULL,
    "period_month" integer NOT NULL,
    "work_days" integer DEFAULT 0 NOT NULL,
    "present_days" integer DEFAULT 0 NOT NULL,
    "absent_days" numeric(6,2) DEFAULT 0 NOT NULL,
    "leave_days" integer DEFAULT 0 NOT NULL,
    "holiday_days" integer DEFAULT 0 NOT NULL,
    "incomplete_days" integer DEFAULT 0 NOT NULL,
    "late_minutes" integer DEFAULT 0 NOT NULL,
    "overtime_minutes" integer DEFAULT 0 NOT NULL,
    "overtime_hours" numeric(8,2) DEFAULT 0 NOT NULL,
    "worked_minutes" integer DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "payroll_run_id" "uuid",
    "generated_by" "uuid",
    "generated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "locked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "attendance_monthly_summaries_period_month_check" CHECK ((("period_month" >= 1) AND ("period_month" <= 12))),
    CONSTRAINT "attendance_monthly_summaries_period_year_check" CHECK ((("period_year" >= 2000) AND ("period_year" <= 2100))),
    CONSTRAINT "attendance_monthly_summaries_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'locked'::"text"])))
);


ALTER TABLE "public"."attendance_monthly_summaries" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."attendance_qr_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "valid_from" timestamp with time zone DEFAULT "now"() NOT NULL,
    "valid_until" timestamp with time zone,
    "is_active" boolean DEFAULT true NOT NULL,
    "last_used_at" timestamp with time zone,
    "use_count" integer DEFAULT 0 NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "attendance_qr_tokens_use_count_check" CHECK (("use_count" >= 0))
);


ALTER TABLE "public"."attendance_qr_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."attendance_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "date" "date",
    "check_in" time without time zone,
    "check_out" time without time zone,
    "status" "text" DEFAULT 'present'::"text" NOT NULL,
    "late_minutes" integer DEFAULT 0,
    "overtime_minutes" integer DEFAULT 0,
    "notes" "text",
    "approved_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid",
    "company_id" "uuid",
    "schedule_id" "uuid",
    "work_date" "date",
    "source" "text" DEFAULT 'manual'::"text",
    "worked_minutes" integer DEFAULT 0,
    "early_leave_minutes" integer DEFAULT 0,
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."attendance_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "actor_id" "uuid",
    "actor_label" "text",
    "module" "text" NOT NULL,
    "entity" "text" NOT NULL,
    "entity_id" "text",
    "action" "text" NOT NULL,
    "before_data" "jsonb",
    "after_data" "jsonb",
    "reason" "text",
    "source" "text" DEFAULT 'web'::"text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."audit_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_trail" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "user_id" "uuid",
    "table_name" "text" NOT NULL,
    "record_id" "text",
    "action" "text" NOT NULL,
    "old_data" "jsonb",
    "new_data" "jsonb",
    "ip_address" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "audit_trail_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text", 'VIEW'::"text", 'EXPORT'::"text"])))
);


ALTER TABLE "public"."audit_trail" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."auto_saves" (
    "user_id" "uuid" NOT NULL,
    "form_type" "text" NOT NULL,
    "form_data" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."auto_saves" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bank_accounts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "bank_name" "text" NOT NULL,
    "account_number" "text" NOT NULL,
    "iban" "text",
    "currency" "text" DEFAULT 'SAR'::"text",
    "account_type" "text" DEFAULT 'current'::"text",
    "gl_account_id" "uuid",
    "opening_balance" numeric(15,2) DEFAULT 0,
    "current_balance" numeric(15,2) DEFAULT 0,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "name" "text",
    "account_id" "uuid"
);


ALTER TABLE "public"."bank_accounts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bank_integration" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "bank_name" "text" NOT NULL,
    "account_number" "text" NOT NULL,
    "iban" "text" NOT NULL,
    "api_credentials_encrypted" "text",
    "last_sync" timestamp with time zone,
    "status" "text" DEFAULT 'inactive'::"text",
    "sync_settings" "jsonb" DEFAULT '{}'::"jsonb"
);


ALTER TABLE "public"."bank_integration" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bank_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "bank_account_id" "uuid" NOT NULL,
    "transaction_date" "date" NOT NULL,
    "value_date" "date",
    "amount" numeric(15,2) NOT NULL,
    "description" "text",
    "reference" "text",
    "transaction_type" "text",
    "status" "public"."match_status" DEFAULT 'pending'::"public"."match_status",
    "matched_journal_entry_id" "uuid",
    "import_batch_id" "uuid",
    "raw_data" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "txn_date" "date",
    "reconciled" boolean DEFAULT false NOT NULL,
    "reconciled_at" timestamp with time zone,
    "invoice_payment_id" "uuid"
);


ALTER TABLE "public"."bank_transactions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."branches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" DEFAULT ''::"text" NOT NULL,
    "code" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."branches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."business_goals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "target_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "current_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "deadline" "date",
    "category" "text" DEFAULT 'other'::"text" NOT NULL,
    "created_by" "uuid",
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "business_goals_category_check" CHECK (("category" = ANY (ARRAY['sales'::"text", 'profit'::"text", 'expansion'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."business_goals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."capital" (
    "id" integer NOT NULL,
    "amount" numeric NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."capital" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."capital_history" (
    "transaction_type" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "previous_capital" numeric NOT NULL,
    "new_capital" numeric NOT NULL,
    "approval_date" "date",
    "effective_date" "date",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "company_id" "uuid",
    CONSTRAINT "capital_history_transaction_type_check" CHECK (("transaction_type" = ANY (ARRAY['increase'::"text", 'decrease'::"text"])))
);


ALTER TABLE "public"."capital_history" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."capital_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."capital_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."capital_id_seq" OWNED BY "public"."capital"."id";



CREATE TABLE IF NOT EXISTS "public"."capital_management" (
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "total_capital" numeric(15,2) NOT NULL,
    "available_capital" numeric(15,2) NOT NULL,
    "reserved_capital" numeric(15,2) NOT NULL,
    "turnover_rate" numeric(5,2),
    "last_updated" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "fiscal_year" integer NOT NULL,
    "notes" "text",
    "start_date" "date" DEFAULT CURRENT_DATE,
    "last_movement_date" "date" DEFAULT CURRENT_DATE,
    "company_id" "uuid"
);


ALTER TABLE "public"."capital_management" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."capital_movements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "movement_type" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "movement_date" "date" DEFAULT CURRENT_DATE,
    "reason" "text" NOT NULL,
    "description" "text",
    "approved_by" "uuid",
    "documents" "jsonb" DEFAULT '[]'::"jsonb",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."capital_movements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."cash_flow" (
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "type" "text" NOT NULL,
    "amount" numeric(15,2) NOT NULL,
    "category" "text" NOT NULL,
    "transaction_date" "date" NOT NULL,
    "description" "text",
    "reference_id" "uuid",
    "reference_type" "text",
    "company_id" "uuid",
    CONSTRAINT "cash_flow_type_check" CHECK (("type" = ANY (ARRAY['inflow'::"text", 'outflow'::"text"])))
);


ALTER TABLE "public"."cash_flow" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."chart_of_accounts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "account_number" character varying(20) NOT NULL,
    "account_name" "text" NOT NULL,
    "account_type" "text" NOT NULL,
    "parent_account_id" "uuid",
    "level" integer DEFAULT 1 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "balance_type" "text" DEFAULT 'debit'::"text" NOT NULL,
    "company_id" "uuid",
    "name_ar" "text",
    "is_postable" boolean DEFAULT true NOT NULL,
    "account_role" "text",
    CONSTRAINT "chart_of_accounts_account_role_check" CHECK ((("account_role" IS NULL) OR ("account_role" = ANY (ARRAY['cash'::"text", 'bank'::"text", 'card_clearing'::"text", 'receivables'::"text", 'inventory'::"text", 'vat_input'::"text", 'prepaid'::"text", 'fixed_assets'::"text", 'accumulated_depreciation'::"text", 'payables'::"text", 'grni'::"text", 'vat_payable'::"text", 'salaries_payable'::"text", 'gosi_payable'::"text", 'deductions_payable'::"text", 'eos_payable'::"text", 'zakat_payable'::"text", 'capital'::"text", 'retained_earnings'::"text", 'owner_drawings'::"text", 'service_revenue'::"text", 'sales_revenue'::"text", 'other_income'::"text", 'gain_disposal'::"text", 'cogs'::"text", 'purchase_expense'::"text", 'salaries_expense'::"text", 'gosi_expense'::"text", 'depreciation_expense'::"text", 'inventory_adjustment'::"text", 'loss_disposal'::"text", 'other_expense'::"text"])))),
    CONSTRAINT "valid_account_type" CHECK (("account_type" = ANY (ARRAY['asset'::"text", 'liability'::"text", 'equity'::"text", 'revenue'::"text", 'expense'::"text"])))
);


ALTER TABLE "public"."chart_of_accounts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."client_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."clients" (
    "name" "text" NOT NULL,
    "type" "text" NOT NULL,
    "cr_number" "text",
    "vat_number" "text",
    "contact_person" "text",
    "email" "text",
    "phone" "text",
    "address" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "category_id" "uuid",
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "clients_type_check" CHECK (("type" = ANY (ARRAY['company'::"text", 'individual'::"text"])))
);


ALTER TABLE "public"."clients" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."commission_rules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "rule_type" "text" NOT NULL,
    "calculation_type" "text" NOT NULL,
    "fixed_percent" numeric(5,2),
    "fixed_amount" numeric(15,2),
    "tiers" "jsonb" DEFAULT '[]'::"jsonb",
    "applies_to_role" "text",
    "applies_to_employee_id" "uuid",
    "trigger_event" "text" DEFAULT 'payment_collected'::"text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "commission_rules_calculation_type_check" CHECK (("calculation_type" = ANY (ARRAY['fixed_percent'::"text", 'tiered'::"text", 'fixed_amount'::"text"]))),
    CONSTRAINT "commission_rules_rule_type_check" CHECK (("rule_type" = ANY (ARRAY['sales'::"text", 'collection'::"text", 'project'::"text"]))),
    CONSTRAINT "commission_rules_trigger_event_check" CHECK (("trigger_event" = ANY (ARRAY['payment_collected'::"text", 'project_completed'::"text", 'sale_closed'::"text"])))
);


ALTER TABLE "public"."commission_rules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."commissions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "commission_rule_id" "uuid",
    "rule_type" "text" NOT NULL,
    "reference_type" "text" NOT NULL,
    "reference_id" "uuid" NOT NULL,
    "base_amount" numeric(15,2) NOT NULL,
    "commission_amount" numeric(15,2) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "triggered_by_event" "text",
    "collection_date" "date",
    "approval_date" "date",
    "paid_date" "date",
    "approved_by" "uuid",
    "journal_entry_id" "uuid",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "commissions_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."commissions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."communication_settings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "absence_channel" "text" DEFAULT 'in_app'::"text" NOT NULL,
    "grace_minutes" integer DEFAULT 60 NOT NULL,
    "auto_notify" boolean DEFAULT true NOT NULL,
    "require_manager_approval" boolean DEFAULT true NOT NULL,
    "sender_email" "text",
    "whatsapp_number" "text",
    "channel_approved" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "communication_settings_absence_channel_check" CHECK (("absence_channel" = ANY (ARRAY['email'::"text", 'whatsapp'::"text", 'in_app'::"text"])))
);


ALTER TABLE "public"."communication_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."companies" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "name_en" "text",
    "tax_number" "text",
    "cr_number" "text",
    "address" "jsonb" DEFAULT '{}'::"jsonb",
    "contact" "jsonb" DEFAULT '{}'::"jsonb",
    "settings" "jsonb" DEFAULT '{"currency": "SAR", "fiscal_year_start": "01-01"}'::"jsonb",
    "logo_url" "text",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "tenant_type" "text" DEFAULT 'company'::"text" NOT NULL,
    "created_by" "uuid",
    "source" "text",
    "legal_form" "text",
    "activity" "text",
    "cr_city" "text",
    "cr_expiry" "date",
    "trade_name" "text",
    "phone" "text",
    "email" "text",
    "website" "text",
    "fiscal_year_start_month" integer DEFAULT 1 NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "registered_capital" numeric(14,2),
    "vat_registered" boolean DEFAULT false NOT NULL,
    "vat_number" "text",
    "activity_code" "text",
    "district" "text",
    "building_no" "text",
    "additional_no" "text",
    "unit_no" "text",
    "postal_code" "text",
    "region" "text",
    "branch_count" integer DEFAULT 1 NOT NULL,
    "onboarding_skipped" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "companies_branch_count_check" CHECK (("branch_count" >= 1)),
    CONSTRAINT "companies_fiscal_year_start_month_check" CHECK ((("fiscal_year_start_month" >= 1) AND ("fiscal_year_start_month" <= 12))),
    CONSTRAINT "companies_tenant_type_check" CHECK (("tenant_type" = ANY (ARRAY['company'::"text", 'salon'::"text"])))
);


ALTER TABLE "public"."companies" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."company_Info" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_name" "text" NOT NULL,
    "company_type" "text" NOT NULL,
    "establishment_date" "text" NOT NULL,
    "commercial_registration" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "Unified National Number" numeric NOT NULL,
    "social_insurance_number" "text",
    "hrsd_number" "text",
    "bank_name" "text",
    "bank_iban" "text",
    "nitaqat_activity" "text",
    "economic_activity" "text",
    "tax_number" "text",
    "address" "jsonb" DEFAULT '{}'::"jsonb",
    "license_expiry_date" "date",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb"
);


ALTER TABLE "public"."company_Info" OWNER TO "postgres";


COMMENT ON COLUMN "public"."company_Info"."Unified National Number" IS 'non';



CREATE TABLE IF NOT EXISTS "public"."company_agreements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "max_login_users" integer,
    "max_active_employees" integer,
    "max_branches" integer,
    "effective_from" "date" DEFAULT CURRENT_DATE NOT NULL,
    "effective_to" "date",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "notes" "text",
    "full_access" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "company_agreements_check" CHECK ((("effective_to" IS NULL) OR ("effective_to" >= "effective_from"))),
    CONSTRAINT "company_agreements_max_active_employees_check" CHECK ((("max_active_employees" IS NULL) OR ("max_active_employees" > 0))),
    CONSTRAINT "company_agreements_max_branches_check" CHECK ((("max_branches" IS NULL) OR ("max_branches" > 0))),
    CONSTRAINT "company_agreements_max_login_users_check" CHECK ((("max_login_users" IS NULL) OR ("max_login_users" > 0))),
    CONSTRAINT "company_agreements_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'active'::"text", 'suspended'::"text", 'expired'::"text", 'superseded'::"text"])))
);


ALTER TABLE "public"."company_agreements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."company_documents" (
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "number" "text",
    "issue_date" "date" NOT NULL,
    "expiry_date" "date" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "reminder_days" integer[] DEFAULT '{30,14,7}'::integer[],
    "document_url" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "deleted_at" timestamp with time zone,
    CONSTRAINT "company_documents_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'expired'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."company_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."company_entitlements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "agreement_id" "uuid",
    "module_key" "text" NOT NULL,
    "feature_key" "text",
    "enabled" boolean DEFAULT true NOT NULL,
    "effective_from" "date" DEFAULT CURRENT_DATE NOT NULL,
    "effective_to" "date",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "company_entitlements_check" CHECK ((("effective_to" IS NULL) OR ("effective_to" >= "effective_from"))),
    CONSTRAINT "company_entitlements_module_key_check" CHECK (("module_key" = ANY (ARRAY['dashboard'::"text", 'assistant'::"text", 'accounting'::"text", 'financial_reports'::"text", 'zakat_tax'::"text", 'fixed_assets'::"text", 'period_closing'::"text", 'partners'::"text", 'clients'::"text", 'crm'::"text", 'projects'::"text", 'inventory'::"text", 'purchasing'::"text", 'salon'::"text", 'hr'::"text", 'payroll'::"text", 'attendance'::"text", 'documents'::"text", 'investor_portal'::"text", 'billing'::"text", 'governance'::"text", 'settings'::"text"])))
);


ALTER TABLE "public"."company_entitlements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."company_partners" (
    "name" "text" NOT NULL,
    "ownership_percentage" numeric NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "partner_type" "text" DEFAULT 'individual'::"text",
    "share_value" numeric DEFAULT 0,
    "contact_info" "jsonb" DEFAULT '{}'::"jsonb",
    "documents" "jsonb" DEFAULT '[]'::"jsonb",
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "company_partners_ownership_percentage_check" CHECK ((("ownership_percentage" >= (0)::numeric) AND ("ownership_percentage" <= (100)::numeric)))
);


ALTER TABLE "public"."company_partners" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."company_subscriptions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "plan_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'trial'::"text" NOT NULL,
    "trial_ends_at" timestamp with time zone,
    "current_period_start" "date" DEFAULT CURRENT_DATE NOT NULL,
    "current_period_end" "date" NOT NULL,
    "cancel_at_period_end" boolean DEFAULT false NOT NULL,
    "cancelled_at" timestamp with time zone,
    "payment_provider" "text" DEFAULT 'manual_no_gateway'::"text" NOT NULL,
    "gateway_status" "text" DEFAULT 'not_connected'::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "company_subscriptions_check" CHECK (("current_period_end" > "current_period_start")),
    CONSTRAINT "company_subscriptions_check1" CHECK ((("status" <> 'trial'::"text") OR ("trial_ends_at" IS NOT NULL))),
    CONSTRAINT "company_subscriptions_gateway_status_check" CHECK (("gateway_status" = 'not_connected'::"text")),
    CONSTRAINT "company_subscriptions_payment_provider_check" CHECK (("payment_provider" = 'manual_no_gateway'::"text")),
    CONSTRAINT "company_subscriptions_status_check" CHECK (("status" = ANY (ARRAY['trial'::"text", 'active'::"text", 'past_due'::"text", 'cancelled'::"text", 'expired'::"text", 'suspended'::"text"])))
);


ALTER TABLE "public"."company_subscriptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."crm_activities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "kind" "text" DEFAULT 'follow_up'::"text" NOT NULL,
    "title" "text" NOT NULL,
    "opportunity_id" "uuid",
    "client_id" "uuid",
    "client_name" "text" DEFAULT ''::"text" NOT NULL,
    "due_date" "date",
    "due_time" time without time zone,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "notes" "text",
    "completed_at" timestamp with time zone,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "crm_activities_kind_check" CHECK (("kind" = ANY (ARRAY['follow_up'::"text", 'task'::"text", 'call'::"text", 'meeting'::"text", 'email'::"text"]))),
    CONSTRAINT "crm_activities_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text"]))),
    CONSTRAINT "crm_activities_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'done'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."crm_activities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."crm_opportunities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "title" "text" NOT NULL,
    "client_id" "uuid",
    "client_name" "text" DEFAULT ''::"text" NOT NULL,
    "stage" "text" DEFAULT 'lead'::"text" NOT NULL,
    "value" numeric(14,2) DEFAULT 0 NOT NULL,
    "probability" integer DEFAULT 10 NOT NULL,
    "expected_close_date" "date",
    "source" "text",
    "lost_reason" "text",
    "notes" "text",
    "owner_id" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "crm_opportunities_probability_check" CHECK ((("probability" >= 0) AND ("probability" <= 100))),
    CONSTRAINT "crm_opportunities_stage_check" CHECK (("stage" = ANY (ARRAY['lead'::"text", 'qualified'::"text", 'proposal'::"text", 'negotiation'::"text", 'won'::"text", 'lost'::"text"]))),
    CONSTRAINT "crm_opportunities_value_check" CHECK (("value" >= (0)::numeric))
);


ALTER TABLE "public"."crm_opportunities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."crm_quote_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "quote_id" "uuid" NOT NULL,
    "description" "text" NOT NULL,
    "quantity" numeric(14,3) DEFAULT 1 NOT NULL,
    "unit_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount_percent" numeric(5,2) DEFAULT 0 NOT NULL,
    "vat_rate" numeric(5,2) DEFAULT 15 NOT NULL,
    "line_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "crm_quote_lines_discount_percent_check" CHECK ((("discount_percent" >= (0)::numeric) AND ("discount_percent" <= (100)::numeric))),
    CONSTRAINT "crm_quote_lines_quantity_check" CHECK (("quantity" > (0)::numeric)),
    CONSTRAINT "crm_quote_lines_unit_price_check" CHECK (("unit_price" >= (0)::numeric)),
    CONSTRAINT "crm_quote_lines_vat_rate_check" CHECK ((("vat_rate" >= (0)::numeric) AND ("vat_rate" <= (100)::numeric)))
);


ALTER TABLE "public"."crm_quote_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."crm_quotes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "number" "text" NOT NULL,
    "opportunity_id" "uuid",
    "client_id" "uuid",
    "client_name" "text" DEFAULT ''::"text" NOT NULL,
    "issue_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "valid_until" "date",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "subtotal" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "taxable" numeric(14,2) DEFAULT 0 NOT NULL,
    "vat" numeric(14,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "converted_invoice_id" "uuid",
    "converted_project_id" "uuid",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "crm_quotes_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'sent'::"text", 'accepted'::"text", 'rejected'::"text", 'expired'::"text", 'converted'::"text"]))),
    CONSTRAINT "crm_quotes_total_check" CHECK (("total" >= (0)::numeric))
);


ALTER TABLE "public"."crm_quotes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."custom_permissions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "permission_type" "text" NOT NULL,
    "resource_id" "uuid",
    "granted_by" "uuid",
    "granted_at" timestamp with time zone DEFAULT "now"(),
    "expires_at" timestamp with time zone,
    "is_active" boolean DEFAULT true
);


ALTER TABLE "public"."custom_permissions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."data_export_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "exported_by" "uuid",
    "format" "text" NOT NULL,
    "total_records" integer DEFAULT 0 NOT NULL,
    "fingerprint" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "data_export_log_format_check" CHECK (("format" = ANY (ARRAY['json'::"text", 'csv'::"text"]))),
    CONSTRAINT "data_export_log_total_records_check" CHECK (("total_records" >= 0))
);


ALTER TABLE "public"."data_export_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."data_sync_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "source_module" "text" NOT NULL,
    "source_table" "text" NOT NULL,
    "record_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "synced_to_modules" "text"[] DEFAULT '{}'::"text"[],
    "changes" "jsonb",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "error_message" "text",
    "company_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    CONSTRAINT "data_sync_log_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"]))),
    CONSTRAINT "data_sync_log_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'synced'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."data_sync_log" OWNER TO "postgres";


COMMENT ON TABLE "public"."data_sync_log" IS 'سجل مزامنة البيانات بين الوحدات - يتتبع كل تغيير وانعكاسه';



CREATE TABLE IF NOT EXISTS "public"."departments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "name_en" "text",
    "parent_department_id" "uuid",
    "budget_code" "text",
    "cost_center" "text",
    "manager_id" "uuid",
    "company_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid"
);


ALTER TABLE "public"."departments" OWNER TO "postgres";


COMMENT ON TABLE "public"."departments" IS 'الأقسام التنظيمية للشركة - مصدر واحد للحقيقة لبيانات الأقسام';



CREATE TABLE IF NOT EXISTS "public"."depreciation_entries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "asset_id" "uuid" NOT NULL,
    "period_year" integer NOT NULL,
    "period_month" integer NOT NULL,
    "amount" numeric(14,2) NOT NULL,
    "accumulated_after" numeric(14,2) DEFAULT 0 NOT NULL,
    "book_value_after" numeric(14,2) DEFAULT 0 NOT NULL,
    "journal_entry_id" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "depreciation_entries_amount_check" CHECK (("amount" > (0)::numeric)),
    CONSTRAINT "depreciation_entries_period_month_check" CHECK ((("period_month" >= 1) AND ("period_month" <= 12))),
    CONSTRAINT "depreciation_entries_period_year_check" CHECK ((("period_year" >= 2000) AND ("period_year" <= 2100)))
);


ALTER TABLE "public"."depreciation_entries" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."email_settings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "email_type" "text" NOT NULL,
    "email_address" "text" NOT NULL,
    "smtp_server" "text",
    "smtp_port" integer,
    "smtp_username" "text",
    "smtp_password_encrypted" "text",
    "is_active" boolean DEFAULT true,
    "configuration" "jsonb" DEFAULT '{}'::"jsonb"
);


ALTER TABLE "public"."email_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_accounts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "account_number" "text" NOT NULL,
    "account_name" "text" NOT NULL,
    "account_type" "text" NOT NULL,
    "balance" numeric DEFAULT 0,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    CONSTRAINT "employee_accounts_account_type_check" CHECK (("account_type" = ANY (ARRAY['expense'::"text", 'liability'::"text", 'asset'::"text"])))
);


ALTER TABLE "public"."employee_accounts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_benefits" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "benefit_type" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "date" "date" NOT NULL,
    "status" "text" DEFAULT 'active'::"text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."employee_benefits" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_component_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "component_id" "uuid" NOT NULL,
    "amount" numeric(14,2),
    "percent" numeric(6,3),
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "employee_component_assignments_amount_check" CHECK ((("amount" IS NULL) OR ("amount" >= (0)::numeric))),
    CONSTRAINT "employee_component_assignments_percent_check" CHECK ((("percent" IS NULL) OR (("percent" >= (0)::numeric) AND ("percent" <= (100)::numeric))))
);


ALTER TABLE "public"."employee_component_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "doc_type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "storage_path" "text",
    "issued_date" "date",
    "expiry_date" "date",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    "deleted_at" timestamp with time zone,
    CONSTRAINT "employee_documents_doc_type_check" CHECK (("doc_type" = ANY (ARRAY['identity'::"text", 'iqama'::"text", 'contract'::"text", 'certificate'::"text", 'license'::"text", 'medical_insurance'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."employee_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_incentives" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "incentive_type" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "calculation_basis" "jsonb" DEFAULT '{}'::"jsonb",
    "awarded_for" "text",
    "award_date" "date" DEFAULT CURRENT_DATE,
    "status" "text" DEFAULT 'pending'::"text",
    "approved_by" "uuid",
    "journal_entry_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "created_by" "uuid",
    CONSTRAINT "employee_incentives_incentive_type_check" CHECK (("incentive_type" = ANY (ARRAY['performance_bonus'::"text", 'project_bonus'::"text", 'annual_bonus'::"text", 'overtime_pay'::"text", 'commission'::"text"]))),
    CONSTRAINT "employee_incentives_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."employee_incentives" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_leave_balances" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "leave_type" "text" NOT NULL,
    "year" integer NOT NULL,
    "total_days" numeric(5,1) DEFAULT 0 NOT NULL,
    "used_days" numeric(5,1) DEFAULT 0 NOT NULL,
    "remaining_days" numeric(5,1) GENERATED ALWAYS AS (("total_days" - "used_days")) STORED,
    "company_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."employee_leave_balances" OWNER TO "postgres";


COMMENT ON TABLE "public"."employee_leave_balances" IS 'أرصدة الإجازات - يتم خصمها تلقائياً عند اعتماد الإجازة';



CREATE TABLE IF NOT EXISTS "public"."employee_performance" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "evaluation_period" "text" NOT NULL,
    "performance_score" numeric,
    "kpi_metrics" "jsonb" DEFAULT '[]'::"jsonb",
    "goals_achieved" integer DEFAULT 0,
    "total_goals" integer DEFAULT 0,
    "projects_completed" integer DEFAULT 0,
    "tasks_completed" integer DEFAULT 0,
    "attendance_rate" numeric DEFAULT 100,
    "overtime_hours" numeric DEFAULT 0,
    "evaluated_by" "uuid",
    "evaluation_date" "date" DEFAULT CURRENT_DATE,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    CONSTRAINT "employee_performance_performance_score_check" CHECK ((("performance_score" >= (0)::numeric) AND ("performance_score" <= (100)::numeric)))
);


ALTER TABLE "public"."employee_performance" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_salaries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "payroll_cycle_id" "uuid" NOT NULL,
    "base_salary" numeric(15,2) DEFAULT 0 NOT NULL,
    "housing_allowance" numeric(15,2) DEFAULT 0,
    "transportation_allowance" numeric(15,2) DEFAULT 0,
    "allowances_total" numeric(15,2) DEFAULT 0,
    "deductions_total" numeric(15,2) DEFAULT 0,
    "gosi_employee" numeric(15,2) DEFAULT 0,
    "gosi_company" numeric(15,2) DEFAULT 0,
    "gross_pay" numeric(15,2) DEFAULT 0 NOT NULL,
    "net_pay" numeric(15,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "payment_method" "text" DEFAULT 'bank_transfer'::"text",
    "notes" "text",
    "company_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid",
    CONSTRAINT "employee_salaries_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'calculated'::"text", 'approved'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."employee_salaries" OWNER TO "postgres";


COMMENT ON TABLE "public"."employee_salaries" IS 'راتب كل موظف في كل دورة - يُحسب تلقائياً من salary_components';



CREATE TABLE IF NOT EXISTS "public"."employee_salary_structures" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "effective_from" "date" DEFAULT CURRENT_DATE NOT NULL,
    "is_saudi" boolean DEFAULT true NOT NULL,
    "basic_salary" numeric(14,2) DEFAULT 0 NOT NULL,
    "housing_allowance" numeric(14,2) DEFAULT 0 NOT NULL,
    "transportation_allowance" numeric(14,2) DEFAULT 0 NOT NULL,
    "other_allowances" numeric(14,2) DEFAULT 0 NOT NULL,
    "iban" "text",
    "bank_name" "text",
    "gosi_number" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "gosi_new_system" boolean DEFAULT false NOT NULL,
    CONSTRAINT "employee_salary_structures_basic_salary_check" CHECK (("basic_salary" >= (0)::numeric)),
    CONSTRAINT "employee_salary_structures_housing_allowance_check" CHECK (("housing_allowance" >= (0)::numeric)),
    CONSTRAINT "employee_salary_structures_other_allowances_check" CHECK (("other_allowances" >= (0)::numeric)),
    CONSTRAINT "employee_salary_structures_transportation_allowance_check" CHECK (("transportation_allowance" >= (0)::numeric))
);


ALTER TABLE "public"."employee_salary_structures" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_schedules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "schedule_id" "uuid" NOT NULL,
    "effective_from" "date" DEFAULT CURRENT_DATE NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."employee_schedules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employee_violations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "type" "text" NOT NULL,
    "description" "text" NOT NULL,
    "date" "date" NOT NULL,
    "severity" "text" DEFAULT 'medium'::"text",
    "status" "text" DEFAULT 'active'::"text",
    "auto_generated" boolean DEFAULT false,
    "action_taken" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."employee_violations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."employees" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "identity_number" "text" NOT NULL,
    "birth_date" "date" NOT NULL,
    "nationality" "text" NOT NULL,
    "position" "text" NOT NULL,
    "department" "text" NOT NULL,
    "salary" numeric(15,2) NOT NULL,
    "joining_date" "date" NOT NULL,
    "contract_type" "text" NOT NULL,
    "email" "text" NOT NULL,
    "phone" "text" NOT NULL,
    "photo_url" "text",
    "documents" "jsonb" DEFAULT '[]'::"jsonb",
    "base_salary" numeric DEFAULT 0,
    "housing_allowance" numeric DEFAULT 0,
    "transportation_allowance" numeric DEFAULT 0,
    "other_allowances" "jsonb" DEFAULT '[]'::"jsonb",
    "gosi_subscription" numeric DEFAULT 0,
    "employment_number" "text",
    "branch" "text",
    "employee_type" "text" DEFAULT 'saudi'::"text",
    "cost_breakdown" "jsonb" DEFAULT '{}'::"jsonb",
    "documents_expiry" "jsonb" DEFAULT '[]'::"jsonb",
    "employee_gosi_contribution" numeric DEFAULT 0,
    "company_gosi_contribution" numeric DEFAULT 0,
    "medical_insurance_cost" numeric DEFAULT 0,
    "visa_fees" numeric DEFAULT 0,
    "transfer_fees" numeric DEFAULT 0,
    "labor_fees" numeric DEFAULT 0,
    "gosi_details" "jsonb" DEFAULT '{"subscription_date": null, "total_subscription": 0, "company_contribution": 0, "employee_contribution": 0}'::"jsonb",
    "company_id" "uuid",
    "department_id" "uuid",
    "job_title_id" "uuid",
    "manager_id" "uuid",
    "employee_code" "text",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "iqama_number" "text",
    "iqama_expiry" "date",
    "passport_number" "text",
    "passport_expiry" "date",
    "manager_name" "text",
    "work_location" "text",
    "contract_end_date" "date",
    "probation_end_date" "date",
    "iban" "text",
    "bank_name" "text",
    "emergency_name" "text",
    "emergency_phone" "text",
    "preferred_channel" "text" DEFAULT 'in_app'::"text",
    "deleted_at" timestamp with time zone,
    "gosi_new_system" boolean DEFAULT false NOT NULL,
    "other_allowances_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    CONSTRAINT "employees_contract_type_check" CHECK (("contract_type" = ANY (ARRAY['full-time'::"text", 'part-time'::"text", 'contract'::"text"]))),
    CONSTRAINT "employees_employee_type_check" CHECK (("employee_type" = ANY (ARRAY['saudi'::"text", 'expat'::"text", 'contractor'::"text"])))
);


ALTER TABLE "public"."employees" OWNER TO "postgres";


COMMENT ON COLUMN "public"."employees"."department_id" IS 'FK → departments.id - القسم الفعلي (يحل محل حقل department النصي)';



COMMENT ON COLUMN "public"."employees"."job_title_id" IS 'FK → job_titles.id - المسمى الوظيفي المرتبط بنطاق الراتب';



CREATE TABLE IF NOT EXISTS "public"."end_of_service_calculations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "employee_id" "uuid" NOT NULL,
    "employee_name" "text" NOT NULL,
    "joining_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "reason" "text" NOT NULL,
    "last_monthly_wage" numeric(14,2) NOT NULL,
    "service_years" numeric(8,4) DEFAULT 0 NOT NULL,
    "full_award" numeric(14,2) DEFAULT 0 NOT NULL,
    "factor" numeric(6,4) DEFAULT 1 NOT NULL,
    "payable" numeric(14,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "accrual_journal_entry_id" "uuid",
    "payment_journal_entry_id" "uuid",
    "bank_account_id" "uuid",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "paid_at" timestamp with time zone,
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "end_of_service_calculations_check" CHECK (("end_date" >= "joining_date")),
    CONSTRAINT "end_of_service_calculations_last_monthly_wage_check" CHECK (("last_monthly_wage" >= (0)::numeric)),
    CONSTRAINT "end_of_service_calculations_reason_check" CHECK (("reason" = ANY (ARRAY['resignation'::"text", 'termination'::"text", 'contract_end'::"text", 'retirement'::"text", 'death'::"text", 'other'::"text"]))),
    CONSTRAINT "end_of_service_calculations_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'approved'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."end_of_service_calculations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."establishment_conversions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "from_legal_form" "text",
    "to_legal_form" "text" NOT NULL,
    "new_cr_number" "text",
    "new_cr_city" "text",
    "new_cr_expiry" "date",
    "snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'prepared'::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "completed_at" timestamp with time zone,
    CONSTRAINT "establishment_conversions_status_check" CHECK (("status" = ANY (ARRAY['prepared'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."establishment_conversions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."example_table" (
    "id" bigint NOT NULL,
    "data" "text"
);


ALTER TABLE "public"."example_table" OWNER TO "postgres";


ALTER TABLE "public"."example_table" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."example_table_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."financials" (
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "type" "text" NOT NULL,
    "amount" numeric(15,2) NOT NULL,
    "due_date" "date",
    "paid_date" "date",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "description" "text",
    "reference_type" "text",
    "reference_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "transaction_type" "text",
    "category" "text",
    "recurring" boolean DEFAULT false,
    "company_id" "uuid",
    CONSTRAINT "financials_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'overdue'::"text"]))),
    CONSTRAINT "financials_transaction_type_check" CHECK (("transaction_type" = ANY (ARRAY['operational'::"text", 'investment'::"text", 'financing'::"text"]))),
    CONSTRAINT "financials_type_check" CHECK (("type" = ANY (ARRAY['capital'::"text", 'expense'::"text", 'revenue'::"text", 'salary'::"text", 'project_payment'::"text"])))
);


ALTER TABLE "public"."financials" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."fixed_assets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "asset_code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "category" "text" DEFAULT ''::"text" NOT NULL,
    "location" "text",
    "supplier_name" "text",
    "acquisition_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "in_service_date" "date",
    "cost" numeric(14,2) NOT NULL,
    "vat_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "salvage_value" numeric(14,2) DEFAULT 0 NOT NULL,
    "useful_life_years" numeric(6,2) NOT NULL,
    "depreciation_method" "text" DEFAULT 'straight_line'::"text" NOT NULL,
    "declining_rate_percent" numeric(5,2),
    "accumulated_depreciation" numeric(14,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "asset_account_id" "uuid",
    "accumulated_account_id" "uuid",
    "expense_account_id" "uuid",
    "payable_account_id" "uuid",
    "purchase_journal_entry_id" "uuid",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "fixed_assets_accumulated_depreciation_check" CHECK (("accumulated_depreciation" >= (0)::numeric)),
    CONSTRAINT "fixed_assets_check" CHECK (("salvage_value" < "cost")),
    CONSTRAINT "fixed_assets_check1" CHECK (("accumulated_depreciation" <= "cost")),
    CONSTRAINT "fixed_assets_cost_check" CHECK (("cost" > (0)::numeric)),
    CONSTRAINT "fixed_assets_declining_rate_percent_check" CHECK ((("declining_rate_percent" IS NULL) OR (("declining_rate_percent" > (0)::numeric) AND ("declining_rate_percent" <= (100)::numeric)))),
    CONSTRAINT "fixed_assets_depreciation_method_check" CHECK (("depreciation_method" = ANY (ARRAY['straight_line'::"text", 'declining_balance'::"text"]))),
    CONSTRAINT "fixed_assets_salvage_value_check" CHECK (("salvage_value" >= (0)::numeric)),
    CONSTRAINT "fixed_assets_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'disposed'::"text", 'scrapped'::"text", 'fully_depreciated'::"text"]))),
    CONSTRAINT "fixed_assets_useful_life_years_check" CHECK (("useful_life_years" > (0)::numeric)),
    CONSTRAINT "fixed_assets_vat_amount_check" CHECK (("vat_amount" >= (0)::numeric))
);


ALTER TABLE "public"."fixed_assets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."goods_receipt_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "goods_receipt_id" "uuid" NOT NULL,
    "purchase_order_line_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "quantity_received" numeric(14,3) NOT NULL,
    "unit_cost" numeric(14,4) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "goods_receipt_lines_quantity_received_check" CHECK (("quantity_received" > (0)::numeric)),
    CONSTRAINT "goods_receipt_lines_unit_cost_check" CHECK (("unit_cost" >= (0)::numeric))
);


ALTER TABLE "public"."goods_receipt_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."goods_receipts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "number" "text" NOT NULL,
    "purchase_order_id" "uuid" NOT NULL,
    "warehouse_id" "uuid",
    "receipt_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "status" "text" DEFAULT 'posted'::"text" NOT NULL,
    "journal_entry_id" "uuid",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "idempotency_key" "text",
    CONSTRAINT "goods_receipts_status_check" CHECK (("status" = ANY (ARRAY['posted'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."goods_receipts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."gosi_integration" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "gosi_number" "text",
    "subscription_date" "date",
    "last_sync" timestamp with time zone,
    "sync_status" "text" DEFAULT 'pending'::"text",
    "api_response" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."gosi_integration" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."government_fees" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "type" "text" NOT NULL,
    "category" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "description" "text",
    "effective_date" "date" NOT NULL,
    "status" "text" DEFAULT 'active'::"text",
    "company_id" "uuid"
);


ALTER TABLE "public"."government_fees" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."government_integration" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "system_type" "text" NOT NULL,
    "api_endpoint" "text" NOT NULL,
    "api_key_encrypted" "text",
    "status" "text" DEFAULT 'inactive'::"text" NOT NULL,
    "last_sync" timestamp with time zone,
    "sync_frequency" "text" DEFAULT 'daily'::"text",
    "configuration" "jsonb" DEFAULT '{}'::"jsonb",
    "error_log" "jsonb" DEFAULT '[]'::"jsonb"
);


ALTER TABLE "public"."government_integration" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."hr_regulations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category" "text" NOT NULL,
    "rules" "jsonb" DEFAULT '[]'::"jsonb",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_by" "uuid",
    "last_updated" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "description" "text"
);


ALTER TABLE "public"."hr_regulations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."import_batches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "bank_account_id" "uuid",
    "file_name" "text" NOT NULL,
    "file_type" "text",
    "total_records" integer DEFAULT 0,
    "matched_records" integer DEFAULT 0,
    "pending_records" integer DEFAULT 0,
    "status" "text" DEFAULT 'processing'::"text",
    "imported_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "completed_at" timestamp with time zone
);


ALTER TABLE "public"."import_batches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."integration_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "integration_id" "uuid" NOT NULL,
    "event" "text" NOT NULL,
    "status" "text" NOT NULL,
    "payload" "jsonb",
    "response" "jsonb",
    "error_message" "text",
    "execution_time_ms" integer,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "integration_logs_status_check" CHECK (("status" = ANY (ARRAY['success'::"text", 'error'::"text", 'pending'::"text"])))
);


ALTER TABLE "public"."integration_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."internal_partner_distributions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "internal_partner_id" "uuid" NOT NULL,
    "period_label" "text" NOT NULL,
    "profit_amount" numeric(14,2) NOT NULL,
    "share_percent" numeric(7,3) NOT NULL,
    "amount" numeric(14,2) NOT NULL,
    "paid_date" "date",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "internal_partner_distributions_share_percent_check" CHECK ((("share_percent" >= (0)::numeric) AND ("share_percent" <= (100)::numeric)))
);


ALTER TABLE "public"."internal_partner_distributions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."internal_partner_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "internal_partner_id" "uuid" NOT NULL,
    "amount" numeric(14,2) NOT NULL,
    "paid_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "method" "text",
    "notes" "text",
    "document_name" "text",
    "document_path" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "internal_partner_payments_amount_check" CHECK (("amount" <> (0)::numeric))
);


ALTER TABLE "public"."internal_partner_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."internal_partner_share_changes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "internal_partner_id" "uuid" NOT NULL,
    "old_percent" numeric(7,3) NOT NULL,
    "new_percent" numeric(7,3) NOT NULL,
    "effective_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "reason" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "internal_partner_share_changes_new_percent_check" CHECK ((("new_percent" >= (0)::numeric) AND ("new_percent" <= (100)::numeric)))
);


ALTER TABLE "public"."internal_partner_share_changes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."internal_partners" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "share_percent" numeric(7,3) DEFAULT 0 NOT NULL,
    "paid_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "paid_date" "date",
    "notes" "text",
    "document_name" "text",
    "document_path" "text",
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "deleted_at" timestamp with time zone,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "exit_date" "date",
    "exit_reason" "text",
    "exit_settlement" numeric(14,2),
    CONSTRAINT "internal_partners_name_check" CHECK (("length"(TRIM(BOTH FROM "name")) >= 2)),
    CONSTRAINT "internal_partners_paid_amount_check" CHECK (("paid_amount" >= (0)::numeric)),
    CONSTRAINT "internal_partners_share_percent_check" CHECK ((("share_percent" >= (0)::numeric) AND ("share_percent" <= (100)::numeric))),
    CONSTRAINT "internal_partners_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'ended'::"text"])))
);


ALTER TABLE "public"."internal_partners" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."investor_links" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "partner_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "text" DEFAULT 'investor'::"text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "invited_email" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "investor_links_role_check" CHECK (("role" = 'investor'::"text")),
    CONSTRAINT "investor_links_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'revoked'::"text"])))
);


ALTER TABLE "public"."investor_links" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."invoice_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "invoice_id" "uuid" NOT NULL,
    "description" "text" NOT NULL,
    "quantity" numeric(14,3) DEFAULT 1 NOT NULL,
    "unit_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount_percent" numeric(5,2) DEFAULT 0 NOT NULL,
    "vat_rate" numeric(5,2) DEFAULT 15 NOT NULL,
    "line_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "product_id" "uuid",
    "warehouse_id" "uuid",
    "purchase_order_line_id" "uuid",
    CONSTRAINT "invoice_lines_discount_percent_check" CHECK ((("discount_percent" >= (0)::numeric) AND ("discount_percent" <= (100)::numeric))),
    CONSTRAINT "invoice_lines_quantity_check" CHECK (("quantity" > (0)::numeric)),
    CONSTRAINT "invoice_lines_unit_price_check" CHECK (("unit_price" >= (0)::numeric)),
    CONSTRAINT "invoice_lines_vat_rate_check" CHECK ((("vat_rate" >= (0)::numeric) AND ("vat_rate" <= (100)::numeric)))
);


ALTER TABLE "public"."invoice_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."invoice_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "invoice_id" "uuid" NOT NULL,
    "bank_account_id" "uuid",
    "amount" numeric(14,2) NOT NULL,
    "payment_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "method" "text" DEFAULT 'bank_transfer'::"text" NOT NULL,
    "reference" "text",
    "journal_entry_id" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "idempotency_key" "text",
    CONSTRAINT "invoice_payments_amount_check" CHECK (("amount" > (0)::numeric))
);


ALTER TABLE "public"."invoice_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."invoices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "kind" "text" NOT NULL,
    "number" "text" NOT NULL,
    "client_id" "uuid",
    "partner_name" "text" DEFAULT ''::"text" NOT NULL,
    "partner_vat_number" "text",
    "partner_cr_number" "text",
    "partner_address" "text",
    "project_id" "uuid",
    "issue_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "due_date" "date",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "subtotal" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "taxable" numeric(14,2) DEFAULT 0 NOT NULL,
    "vat" numeric(14,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "receivable_payable_account_id" "uuid",
    "revenue_expense_account_id" "uuid",
    "vat_account_id" "uuid",
    "journal_entry_id" "uuid",
    "zatca_qr" "text",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "issued_at" timestamp with time zone,
    "stock_journal_entry_id" "uuid",
    "stock_posted_at" timestamp with time zone,
    "supplier_id" "uuid",
    "purchase_order_id" "uuid",
    "match_status" "text",
    "matched_at" timestamp with time zone,
    "document_type" "text" DEFAULT 'simplified'::"text" NOT NULL,
    "supply_date" "date",
    "issue_time" time without time zone,
    "original_invoice_id" "uuid",
    "note_reason" "text",
    "original_number" "text",
    "document_uuid" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "idempotency_key" "text",
    CONSTRAINT "invoices_document_type_check" CHECK (("document_type" = ANY (ARRAY['simplified'::"text", 'standard'::"text", 'credit_note'::"text", 'debit_note'::"text"]))),
    CONSTRAINT "invoices_kind_check" CHECK (("kind" = ANY (ARRAY['sales'::"text", 'purchase'::"text"]))),
    CONSTRAINT "invoices_match_status_check" CHECK ((("match_status" IS NULL) OR ("match_status" = ANY (ARRAY['matched'::"text", 'qty_variance'::"text", 'price_variance'::"text", 'qty_and_price_variance'::"text", 'not_applicable'::"text"])))),
    CONSTRAINT "invoices_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'issued'::"text", 'partially_paid'::"text", 'paid'::"text", 'overdue'::"text", 'cancelled'::"text"]))),
    CONSTRAINT "invoices_total_check" CHECK (("total" >= (0)::numeric))
);


ALTER TABLE "public"."invoices" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."job_titles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "title_en" "text",
    "level" integer DEFAULT 1,
    "min_salary" numeric(15,2) DEFAULT 0,
    "max_salary" numeric(15,2) DEFAULT 0,
    "department_id" "uuid",
    "company_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid"
);


ALTER TABLE "public"."job_titles" OWNER TO "postgres";


COMMENT ON TABLE "public"."job_titles" IS 'المسميات الوظيفية مع نطاقات الرواتب - مرتبطة بالأقسام';



CREATE TABLE IF NOT EXISTS "public"."journal_entries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "entry_date" "date" NOT NULL,
    "description" "text" NOT NULL,
    "reference_number" "text",
    "status" "text" DEFAULT 'draft'::"text",
    "total_debit" numeric DEFAULT 0,
    "total_credit" numeric DEFAULT 0,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "posted_at" timestamp with time zone,
    "posted_by" "uuid",
    "financial_statement_section" "text",
    "entry_name" "text",
    "amount" numeric DEFAULT 0,
    "entry_type" "text" DEFAULT 'income'::"text",
    "attachment_url" "text",
    "currency" "text" DEFAULT 'SAR'::"text",
    "exchange_rate" numeric DEFAULT 1.0,
    "is_recurring" boolean DEFAULT false,
    "recurrence_pattern" "jsonb",
    "tags" "text"[],
    "is_approved" boolean DEFAULT false,
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "company_id" "uuid",
    "source_type" "text",
    "source_id" "uuid",
    "accounting_event" "text",
    "idempotency_key" "uuid",
    "reversal_of_journal_entry_id" "uuid"
);


ALTER TABLE "public"."journal_entries" OWNER TO "postgres";


COMMENT ON COLUMN "public"."journal_entries"."total_debit" IS 'إجمالي المدين في القيد المحاسبي';



COMMENT ON COLUMN "public"."journal_entries"."total_credit" IS 'إجمالي الدائن في القيد المحاسبي';



COMMENT ON COLUMN "public"."journal_entries"."financial_statement_section" IS 'القسم في القوائم المالية حيث يظهر هذا القيد';



COMMENT ON COLUMN "public"."journal_entries"."entry_type" IS 'نوع القيد (إيراد أو مصروف)';



CREATE SEQUENCE IF NOT EXISTS "public"."journal_entry_v2_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."journal_entry_v2_seq" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."journal_entries_v2" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "entry_no" bigint DEFAULT "nextval"('"public"."journal_entry_v2_seq"'::"regclass") NOT NULL,
    "entry_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "description" "text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "document_ref" "text",
    "reversal_of" "uuid",
    "reversed_by" "uuid",
    "posted_at" timestamp with time zone,
    "posted_by" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    "idempotency_key" "text",
    CONSTRAINT "journal_entries_v2_check" CHECK ((("status" <> 'posted'::"text") OR ("posted_at" IS NOT NULL))),
    CONSTRAINT "journal_entries_v2_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'posted'::"text", 'reversed'::"text"])))
);


ALTER TABLE "public"."journal_entries_v2" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."journal_entry_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "journal_entry_id" "uuid",
    "account_id" "uuid" NOT NULL,
    "debit" numeric DEFAULT 0,
    "credit" numeric DEFAULT 0,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "account_number" character varying(20),
    "currency" "text" DEFAULT 'SAR'::"text",
    "exchange_rate" numeric DEFAULT 1.0,
    "tax_amount" numeric DEFAULT 0,
    "tax_code" "text",
    "dimension1" "text",
    "dimension2" "text",
    "is_cleared" boolean DEFAULT false,
    "company_id" "uuid"
);


ALTER TABLE "public"."journal_entry_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."journal_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "entry_id" "uuid" NOT NULL,
    "account_id" "uuid" NOT NULL,
    "debit" numeric(14,2) DEFAULT 0 NOT NULL,
    "credit" numeric(14,2) DEFAULT 0 NOT NULL,
    "cost_center" "text",
    "project_id" "uuid",
    "line_description" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "journal_lines_check" CHECK (((("debit" > (0)::numeric) AND ("credit" = (0)::numeric)) OR (("credit" > (0)::numeric) AND ("debit" = (0)::numeric)))),
    CONSTRAINT "journal_lines_credit_check" CHECK (("credit" >= (0)::numeric)),
    CONSTRAINT "journal_lines_debit_check" CHECK (("debit" >= (0)::numeric))
);


ALTER TABLE "public"."journal_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."leave_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "leave_type" "text" DEFAULT 'annual'::"text" NOT NULL,
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "days" numeric(6,2) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "reason" "text",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "leave_requests_check" CHECK (("end_date" >= "start_date")),
    CONSTRAINT "leave_requests_check1" CHECK ((("status" = 'pending'::"text") OR ("approved_at" IS NOT NULL))),
    CONSTRAINT "leave_requests_days_check" CHECK (("days" > (0)::numeric)),
    CONSTRAINT "leave_requests_leave_type_check" CHECK (("leave_type" = ANY (ARRAY['annual'::"text", 'sick'::"text", 'marriage'::"text", 'birth'::"text", 'bereavement'::"text", 'hajj'::"text", 'unpaid'::"text", 'other'::"text"]))),
    CONSTRAINT "leave_requests_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."leave_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."leaves" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "leave_type" "text" DEFAULT 'annual'::"text" NOT NULL,
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "days_count" integer NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "reason" "text",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "rejection_reason" "text",
    "company_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid",
    CONSTRAINT "leaves_leave_type_check" CHECK (("leave_type" = ANY (ARRAY['annual'::"text", 'sick'::"text", 'unpaid'::"text", 'maternity'::"text", 'paternity'::"text", 'emergency'::"text", 'hajj'::"text", 'other'::"text"]))),
    CONSTRAINT "leaves_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'rejected'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."leaves" OWNER TO "postgres";


COMMENT ON TABLE "public"."leaves" IS 'طلبات الإجازات مع سير العمل (طلب→اعتماد→خصم من الرصيد)';



CREATE TABLE IF NOT EXISTS "public"."notification_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "recipient_user_id" "uuid",
    "recipient_employee_id" "uuid",
    "recipient_email" "text",
    "recipient_phone" "text",
    "channel" "text" NOT NULL,
    "notification_type" "text" NOT NULL,
    "subject" "text",
    "body" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "error_message" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "reference_type" "text",
    "reference_id" "uuid",
    "sent_at" timestamp with time zone,
    "read_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "notification_logs_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'whatsapp'::"text", 'sms'::"text", 'in_app'::"text"]))),
    CONSTRAINT "notification_logs_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'sent'::"text", 'failed'::"text", 'delivered'::"text", 'read'::"text"])))
);


ALTER TABLE "public"."notification_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."notification_outbox" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "channel" "text" NOT NULL,
    "recipient_label" "text",
    "recipient_address" "text",
    "template_code" "text",
    "subject" "text",
    "body" "text" NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    "related_entity" "text",
    "related_id" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "notification_outbox_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'whatsapp'::"text", 'in_app'::"text"]))),
    CONSTRAINT "notification_outbox_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'awaiting_channel'::"text", 'approved'::"text", 'sent'::"text", 'failed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."notification_outbox" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text" NOT NULL,
    "priority" "text" NOT NULL,
    "status" "text" DEFAULT 'unread'::"text" NOT NULL,
    "due_date" "date",
    "reference_type" "text" NOT NULL,
    "reference_id" "uuid" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "company_id" "uuid",
    CONSTRAINT "notifications_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text"]))),
    CONSTRAINT "notifications_status_check" CHECK (("status" = ANY (ARRAY['read'::"text", 'unread'::"text"])))
);


ALTER TABLE "public"."notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."onboarding_tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "responsible" "text" DEFAULT 'hr'::"text" NOT NULL,
    "due_date" "date",
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "done_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "onboarding_tasks_responsible_check" CHECK (("responsible" = ANY (ARRAY['owner'::"text", 'hr'::"text", 'manager'::"text", 'employee'::"text"]))),
    CONSTRAINT "onboarding_tasks_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'done'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."onboarding_tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ownership_event_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "partner_id" "uuid" NOT NULL,
    "shares_delta" numeric(18,4) NOT NULL,
    "price_per_share" numeric(16,4),
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "ownership_event_lines_price_per_share_check" CHECK ((("price_per_share" IS NULL) OR ("price_per_share" >= (0)::numeric))),
    CONSTRAINT "ownership_event_lines_shares_delta_check" CHECK (("shares_delta" <> (0)::numeric))
);


ALTER TABLE "public"."ownership_event_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ownership_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_type" "text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "effective_date" "date" NOT NULL,
    "share_class_id" "uuid",
    "valuation" numeric(16,2),
    "amount_paid" numeric(16,2),
    "payment_method" "text",
    "reason" "text",
    "documents" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "corrects_event_id" "uuid",
    "created_by" "uuid",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "ownership_events_amount_paid_check" CHECK ((("amount_paid" IS NULL) OR ("amount_paid" >= (0)::numeric))),
    CONSTRAINT "ownership_events_check" CHECK ((("status" <> 'approved'::"text") OR ("approved_at" IS NOT NULL))),
    CONSTRAINT "ownership_events_check1" CHECK ((("event_type" <> 'correction'::"text") OR ("corrects_event_id" IS NOT NULL))),
    CONSTRAINT "ownership_events_documents_check" CHECK (("jsonb_typeof"("documents") = 'array'::"text")),
    CONSTRAINT "ownership_events_event_type_check" CHECK (("event_type" = ANY (ARRAY['founding'::"text", 'partner_entry'::"text", 'capital_increase'::"text", 'transfer'::"text", 'partner_exit'::"text", 'correction'::"text"]))),
    CONSTRAINT "ownership_events_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'approved'::"text", 'cancelled'::"text"]))),
    CONSTRAINT "ownership_events_valuation_check" CHECK ((("valuation" IS NULL) OR ("valuation" >= (0)::numeric)))
);


ALTER TABLE "public"."ownership_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."partner_capital_distribution" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "partner_name" "text" NOT NULL,
    "ownership_percentage" numeric NOT NULL,
    "capital_amount" numeric NOT NULL,
    "share_count" integer DEFAULT 1,
    "calculation_date" "date" DEFAULT CURRENT_DATE,
    "fiscal_year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."partner_capital_distribution" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payroll_cycles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "period_start" "date" NOT NULL,
    "period_end" "date" NOT NULL,
    "payment_date" "date",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "is_locked" boolean DEFAULT false,
    "total_gross" numeric(15,2) DEFAULT 0,
    "total_net" numeric(15,2) DEFAULT 0,
    "total_deductions" numeric(15,2) DEFAULT 0,
    "employees_count" integer DEFAULT 0,
    "company_id" "uuid",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid",
    CONSTRAINT "payroll_cycles_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'processing'::"text", 'approved'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."payroll_cycles" OWNER TO "postgres";


COMMENT ON TABLE "public"."payroll_cycles" IS 'دورات الرواتب الشهرية - تتحكم في حالة المعالجة والاعتماد';



CREATE TABLE IF NOT EXISTS "public"."payroll_journal_entries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "journal_entry_id" "uuid",
    "salary_record_id" "uuid",
    "gross_salary" numeric NOT NULL,
    "net_salary" numeric NOT NULL,
    "total_deductions" numeric DEFAULT 0,
    "total_allowances" numeric DEFAULT 0,
    "gosi_employee" numeric DEFAULT 0,
    "gosi_company" numeric DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."payroll_journal_entries" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payroll_line_components" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "payroll_line_id" "uuid" NOT NULL,
    "component_id" "uuid",
    "name" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "payroll_line_components_kind_check" CHECK (("kind" = ANY (ARRAY['earning'::"text", 'deduction'::"text"])))
);


ALTER TABLE "public"."payroll_line_components" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payroll_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "payroll_run_id" "uuid" NOT NULL,
    "employee_id" "uuid" NOT NULL,
    "employee_name" "text" NOT NULL,
    "identity_number" "text",
    "is_saudi" boolean DEFAULT true NOT NULL,
    "iban" "text",
    "bank_name" "text",
    "basic_salary" numeric(14,2) DEFAULT 0 NOT NULL,
    "housing_allowance" numeric(14,2) DEFAULT 0 NOT NULL,
    "transportation_allowance" numeric(14,2) DEFAULT 0 NOT NULL,
    "other_allowances" numeric(14,2) DEFAULT 0 NOT NULL,
    "allowances_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "overtime_hours" numeric(8,2) DEFAULT 0 NOT NULL,
    "overtime_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "gross" numeric(14,2) DEFAULT 0 NOT NULL,
    "gosi_wage" numeric(14,2) DEFAULT 0 NOT NULL,
    "gosi_employee" numeric(14,2) DEFAULT 0 NOT NULL,
    "gosi_employer" numeric(14,2) DEFAULT 0 NOT NULL,
    "absence_days" numeric(6,2) DEFAULT 0 NOT NULL,
    "absence_deduction" numeric(14,2) DEFAULT 0 NOT NULL,
    "late_minutes" integer DEFAULT 0 NOT NULL,
    "late_deduction" numeric(14,2) DEFAULT 0 NOT NULL,
    "other_deductions" numeric(14,2) DEFAULT 0 NOT NULL,
    "deductions_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "net" numeric(14,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "attendance_summary_id" "uuid",
    "gosi_new_system" boolean DEFAULT false NOT NULL,
    CONSTRAINT "payroll_lines_absence_days_check" CHECK (("absence_days" >= (0)::numeric)),
    CONSTRAINT "payroll_lines_late_minutes_check" CHECK (("late_minutes" >= 0)),
    CONSTRAINT "payroll_lines_overtime_hours_check" CHECK (("overtime_hours" >= (0)::numeric))
);


ALTER TABLE "public"."payroll_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payroll_runs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "number" "text" NOT NULL,
    "period_year" integer NOT NULL,
    "period_month" integer NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "total_gross" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_deductions" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_gosi_employee" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_gosi_employer" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_net" numeric(14,2) DEFAULT 0 NOT NULL,
    "employee_count" integer DEFAULT 0 NOT NULL,
    "expense_account_id" "uuid",
    "payable_account_id" "uuid",
    "gosi_payable_account_id" "uuid",
    "deductions_payable_account_id" "uuid",
    "bank_account_id" "uuid",
    "accrual_journal_entry_id" "uuid",
    "payment_journal_entry_id" "uuid",
    "gosi_payment_journal_entry_id" "uuid",
    "submitted_by" "uuid",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "rejection_reason" "text",
    "paid_at" timestamp with time zone,
    "gosi_paid_at" timestamp with time zone,
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "payroll_runs_period_month_check" CHECK ((("period_month" >= 1) AND ("period_month" <= 12))),
    CONSTRAINT "payroll_runs_period_year_check" CHECK ((("period_year" >= 2000) AND ("period_year" <= 2100))),
    CONSTRAINT "payroll_runs_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'pending_approval'::"text", 'approved'::"text", 'rejected'::"text", 'paid'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."payroll_runs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payroll_settings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "saudi_employee_rate" numeric(6,3) DEFAULT 9.75 NOT NULL,
    "saudi_employer_rate" numeric(6,3) DEFAULT 11.75 NOT NULL,
    "non_saudi_employee_rate" numeric(6,3) DEFAULT 0 NOT NULL,
    "non_saudi_employer_rate" numeric(6,3) DEFAULT 2 NOT NULL,
    "gosi_wage_floor" numeric(14,2) DEFAULT 1500 NOT NULL,
    "gosi_wage_ceiling" numeric(14,2) DEFAULT 45000 NOT NULL,
    "overtime_multiplier" numeric(5,2) DEFAULT 1.5 NOT NULL,
    "daily_hours" numeric(5,2) DEFAULT 8 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "saudi_new_employee_rate" numeric(6,3) DEFAULT 10.75 NOT NULL,
    "saudi_new_employer_rate" numeric(6,3) DEFAULT 12.75 NOT NULL,
    CONSTRAINT "payroll_settings_check" CHECK (("gosi_wage_ceiling" >= "gosi_wage_floor")),
    CONSTRAINT "payroll_settings_daily_hours_check" CHECK (("daily_hours" > (0)::numeric)),
    CONSTRAINT "payroll_settings_gosi_wage_floor_check" CHECK (("gosi_wage_floor" >= (0)::numeric)),
    CONSTRAINT "payroll_settings_non_saudi_employee_rate_check" CHECK ((("non_saudi_employee_rate" >= (0)::numeric) AND ("non_saudi_employee_rate" <= (100)::numeric))),
    CONSTRAINT "payroll_settings_non_saudi_employer_rate_check" CHECK ((("non_saudi_employer_rate" >= (0)::numeric) AND ("non_saudi_employer_rate" <= (100)::numeric))),
    CONSTRAINT "payroll_settings_overtime_multiplier_check" CHECK (("overtime_multiplier" >= (0)::numeric)),
    CONSTRAINT "payroll_settings_saudi_employee_rate_check" CHECK ((("saudi_employee_rate" >= (0)::numeric) AND ("saudi_employee_rate" <= (100)::numeric))),
    CONSTRAINT "payroll_settings_saudi_employer_rate_check" CHECK ((("saudi_employer_rate" >= (0)::numeric) AND ("saudi_employer_rate" <= (100)::numeric)))
);


ALTER TABLE "public"."payroll_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."period_closings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "closing_type" "text" DEFAULT 'annual'::"text" NOT NULL,
    "fiscal_year" integer NOT NULL,
    "period_id" "uuid",
    "revenue_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "expense_total" numeric(14,2) DEFAULT 0 NOT NULL,
    "net_profit" numeric(14,2) DEFAULT 0 NOT NULL,
    "retained_earnings_account_id" "uuid",
    "journal_entry_id" "uuid",
    "closed_by" "uuid",
    "closed_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "period_closings_closing_type_check" CHECK (("closing_type" = 'annual'::"text")),
    CONSTRAINT "period_closings_fiscal_year_check" CHECK ((("fiscal_year" >= 2000) AND ("fiscal_year" <= 2100)))
);


ALTER TABLE "public"."period_closings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."permission_grants" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "user_id" "uuid" NOT NULL,
    "module" "text" NOT NULL,
    "action" "text" NOT NULL,
    "reason" "text" NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "granted_by" "uuid",
    "revoked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."permission_grants" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."platform_audit_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "actor_user_id" "uuid",
    "company_id" "uuid",
    "action" "text" NOT NULL,
    "detail" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."platform_audit_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."platform_owners" (
    "user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."platform_owners" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."policy_references" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "code" "text" NOT NULL,
    "title" "text" NOT NULL,
    "category" "text" NOT NULL,
    "article" "text",
    "summary" "text",
    "source_name" "text",
    "source_url" "text",
    "verified_at" "date",
    "company_policy" "text",
    "status" "text" DEFAULT 'reference'::"text" NOT NULL,
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "policy_references_status_check" CHECK (("status" = ANY (ARRAY['reference'::"text", 'company_approved'::"text", 'needs_review'::"text"])))
);


ALTER TABLE "public"."policy_references" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."products" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text",
    "sku" "text",
    "barcode" "text",
    "category" "text",
    "unit" "text" DEFAULT 'piece'::"text" NOT NULL,
    "cost_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "sale_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "stock_quantity" numeric(14,2) DEFAULT 0 NOT NULL,
    "min_stock" numeric(14,2) DEFAULT 0 NOT NULL,
    "warehouse_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "name_ar" "text",
    "name_en" "text",
    "purchase_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "is_stock_tracked" boolean DEFAULT true NOT NULL,
    "inventory_account_id" "uuid",
    "cogs_account_id" "uuid"
);


ALTER TABLE "public"."products" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."project_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_employee_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid",
    "employee_id" "uuid",
    "role_in_project" "text" NOT NULL,
    "hourly_rate" numeric,
    "assignment_date" "date" DEFAULT CURRENT_DATE,
    "end_date" "date",
    "total_hours" numeric DEFAULT 0,
    "total_cost" numeric DEFAULT 0,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."project_employee_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_expenses" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid",
    "amount" numeric NOT NULL,
    "description" "text",
    "date" "date" NOT NULL,
    "category" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid" NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."project_expenses" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_invoices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid",
    "invoice_number" "text" NOT NULL,
    "amount" numeric NOT NULL,
    "issue_date" "date" NOT NULL,
    "due_date" "date",
    "status" "text" DEFAULT 'pending'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."project_invoices" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "project_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "title" "text" NOT NULL,
    "detail" "text",
    "owner" "text",
    "due_date" "date",
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "amount" numeric(14,2) DEFAULT 0,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "project_records_kind_check" CHECK (("kind" = ANY (ARRAY['risk'::"text", 'issue'::"text", 'decision'::"text", 'meeting'::"text", 'note'::"text", 'change_order'::"text", 'document'::"text", 'payment_milestone'::"text"])))
);


ALTER TABLE "public"."project_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid",
    "project_id" "uuid",
    "title" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'todo'::"text" NOT NULL,
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "assignee_id" "uuid",
    "due_date" "date",
    "completed_at" timestamp with time zone,
    "attachments" "jsonb" DEFAULT '[]'::"jsonb",
    "company_id" "uuid",
    "phase" "text",
    "assignee" "text",
    "start_date" "date",
    "progress" integer DEFAULT 0 NOT NULL,
    "is_milestone" boolean DEFAULT false NOT NULL,
    "depends_on" "uuid",
    "estimated_hours" numeric(10,2) DEFAULT 0,
    "actual_hours" numeric(10,2) DEFAULT 0,
    "estimated_cost" numeric(14,2) DEFAULT 0,
    "actual_cost" numeric(14,2) DEFAULT 0,
    "notes" "text",
    "deleted_at" timestamp with time zone,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "project_tasks_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text"]))),
    CONSTRAINT "project_tasks_status_check" CHECK (("status" = ANY (ARRAY['todo'::"text", 'in_progress'::"text", 'done'::"text"])))
);


ALTER TABLE "public"."project_tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "start_date" "date" NOT NULL,
    "end_date" "date",
    "status" "text" DEFAULT 'planned'::"text" NOT NULL,
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "budget" numeric(15,2),
    "progress" integer DEFAULT 0,
    "total_tasks" integer DEFAULT 0,
    "completed_tasks" integer DEFAULT 0,
    "manager_id" "uuid",
    "team_members" "jsonb" DEFAULT '[]'::"jsonb",
    "stakeholders" "jsonb" DEFAULT '[]'::"jsonb",
    "tags" "text"[] DEFAULT ARRAY[]::"text"[],
    "attachments" "jsonb" DEFAULT '[]'::"jsonb",
    "notes" "text",
    "client_id" "uuid",
    "estimated_hours" integer,
    "actual_hours" integer DEFAULT 0,
    "estimated_cost" numeric DEFAULT 0,
    "actual_cost" numeric DEFAULT 0,
    "revenue" numeric DEFAULT 0,
    "profit" numeric DEFAULT 0,
    "category_id" "uuid",
    "company_id" "uuid",
    "client_name" "text",
    "contract_no" "text",
    "contract_value" numeric(16,2) DEFAULT 0,
    "currency" "text" DEFAULT 'SAR'::"text",
    "manager_name" "text",
    "team" "text",
    "risk_level" "text" DEFAULT 'medium'::"text",
    "scope" "text",
    "objectives" "text",
    "deliverables" "text",
    "assumptions" "text",
    "planned_budget" numeric(16,2) DEFAULT 0,
    "invoiced_amount" numeric(16,2) DEFAULT 0,
    "collected_amount" numeric(16,2) DEFAULT 0,
    "health" "text" DEFAULT 'on_track'::"text",
    "is_template" boolean DEFAULT false,
    "archived_at" timestamp with time zone,
    "deleted_at" timestamp with time zone,
    "delete_reason" "text",
    CONSTRAINT "projects_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text"]))),
    CONSTRAINT "projects_progress_check" CHECK ((("progress" >= 0) AND ("progress" <= 100))),
    CONSTRAINT "projects_status_check" CHECK (("status" = ANY (ARRAY['planned'::"text", 'in_progress'::"text", 'completed'::"text", 'on_hold'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."projects" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_order_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "purchase_order_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "description" "text" NOT NULL,
    "quantity" numeric(14,2) DEFAULT 1 NOT NULL,
    "unit_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "tax_rate" numeric(6,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."purchase_order_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_order_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "purchase_order_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "description" "text" NOT NULL,
    "quantity" numeric(14,3) NOT NULL,
    "unit_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount_percent" numeric(5,2) DEFAULT 0 NOT NULL,
    "vat_rate" numeric(5,2) DEFAULT 15 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "purchase_order_lines_discount_percent_check" CHECK ((("discount_percent" >= (0)::numeric) AND ("discount_percent" <= (100)::numeric))),
    CONSTRAINT "purchase_order_lines_quantity_check" CHECK (("quantity" > (0)::numeric)),
    CONSTRAINT "purchase_order_lines_unit_price_check" CHECK (("unit_price" >= (0)::numeric)),
    CONSTRAINT "purchase_order_lines_vat_rate_check" CHECK ((("vat_rate" >= (0)::numeric) AND ("vat_rate" <= (100)::numeric)))
);


ALTER TABLE "public"."purchase_order_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_orders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "supplier_id" "uuid",
    "order_number" "text",
    "order_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "expected_date" "date",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "subtotal" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "tax" numeric(14,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "paid_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "number" "text",
    "warehouse_id" "uuid",
    "project_id" "uuid",
    "taxable" numeric(14,2) DEFAULT 0 NOT NULL,
    "vat" numeric(14,2) DEFAULT 0 NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "submitted_by" "uuid",
    "approved_by" "uuid",
    "approved_at" timestamp with time zone,
    "rejection_reason" "text",
    "purchase_request_id" "uuid",
    CONSTRAINT "purchase_orders_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'pending_approval'::"text", 'approved'::"text", 'rejected'::"text", 'partially_received'::"text", 'received'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."purchase_orders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_request_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "request_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "description" "text" NOT NULL,
    "quantity" numeric(14,3) DEFAULT 1 NOT NULL,
    "estimated_price" numeric(14,2) DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."purchase_request_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."purchase_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "number" "text",
    "title" "text" NOT NULL,
    "justification" "text",
    "project_id" "uuid",
    "needed_by" "date",
    "estimated_total" numeric(14,2) DEFAULT 0,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "requested_by" "uuid",
    "approved_by" "uuid",
    "approval_note" "text",
    "converted_po_id" "uuid",
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "purchase_requests_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text", 'approved'::"text", 'rejected'::"text", 'converted'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."purchase_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."role_permissions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "role" "text" NOT NULL,
    "module" "text" NOT NULL,
    "action" "text" NOT NULL,
    "allowed" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."role_permissions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salary_components" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text",
    "name_en" "text",
    "type" "text",
    "calculation_method" "text" DEFAULT 'fixed'::"text",
    "default_amount" numeric(15,2) DEFAULT 0,
    "percentage_of" "text",
    "is_taxable" boolean DEFAULT false,
    "is_gosi_applicable" boolean DEFAULT false,
    "account_id" "uuid",
    "company_id" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid",
    "code" "text",
    "name_ar" "text",
    "kind" "text",
    "calc_type" "text" DEFAULT 'fixed'::"text",
    "default_percent" numeric DEFAULT 0,
    "is_gosi_subject" boolean DEFAULT false,
    "absence_case_id" "uuid",
    CONSTRAINT "salary_components_calculation_method_check" CHECK (("calculation_method" = ANY (ARRAY['fixed'::"text", 'percentage'::"text", 'formula'::"text"]))),
    CONSTRAINT "salary_components_type_check" CHECK (("type" = ANY (ARRAY['earning'::"text", 'deduction'::"text"])))
);


ALTER TABLE "public"."salary_components" OWNER TO "postgres";


COMMENT ON TABLE "public"."salary_components" IS 'مكونات الراتب (بدلات/خصومات) مع طريقة الحساب والربط المحاسبي';



CREATE TABLE IF NOT EXISTS "public"."salary_deductions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "amount" numeric NOT NULL,
    "reason" "text" NOT NULL,
    "date" "date" NOT NULL,
    "auto_generated" boolean DEFAULT false,
    "status" "text" DEFAULT 'active'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."salary_deductions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salary_details" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_salary_id" "uuid" NOT NULL,
    "component_id" "uuid" NOT NULL,
    "amount" numeric(15,2) DEFAULT 0 NOT NULL,
    "calculation_note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."salary_details" OWNER TO "postgres";


COMMENT ON TABLE "public"."salary_details" IS 'تفصيل مكونات الراتب لكل موظف في كل دورة';



CREATE TABLE IF NOT EXISTS "public"."salary_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "base_salary" numeric NOT NULL,
    "housing_allowance" numeric DEFAULT 0,
    "transportation_allowance" numeric DEFAULT 0,
    "other_allowances" "jsonb" DEFAULT '[]'::"jsonb",
    "deductions" "jsonb" DEFAULT '[]'::"jsonb",
    "gosi_subscription" numeric DEFAULT 0,
    "total_salary" numeric NOT NULL,
    "payment_date" "date" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "allowances" "jsonb" DEFAULT '[]'::"jsonb",
    "tax_amount" numeric DEFAULT 0,
    "net_salary" numeric DEFAULT 0,
    "payslip_url" "text",
    "company_id" "uuid"
);


ALTER TABLE "public"."salary_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_appointments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "branch_id" "uuid",
    "customer_id" "uuid",
    "employee_id" "uuid",
    "service_id" "uuid",
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone,
    "status" "text" DEFAULT 'scheduled'::"text" NOT NULL,
    "notes" "text",
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_appointments_check" CHECK ((("ends_at" IS NULL) OR ("ends_at" > "starts_at"))),
    CONSTRAINT "salon_appointments_status_check" CHECK (("status" = ANY (ARRAY['scheduled'::"text", 'confirmed'::"text", 'in_progress'::"text", 'completed'::"text", 'cancelled'::"text", 'no_show'::"text"])))
);


ALTER TABLE "public"."salon_appointments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_branches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "code" "text",
    "city" "text",
    "address" "text",
    "phone" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone
);


ALTER TABLE "public"."salon_branches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_customers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "full_name" "text" NOT NULL,
    "phone" "text",
    "email" "text",
    "notes" "text",
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone
);


ALTER TABLE "public"."salon_customers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_employees" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "branch_id" "uuid",
    "user_id" "uuid",
    "full_name" "text" NOT NULL,
    "role" "text" DEFAULT 'barber'::"text" NOT NULL,
    "phone" "text",
    "commission_rate" numeric(5,2) DEFAULT 0 NOT NULL,
    "salary" numeric(14,2) DEFAULT 0 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_employees_commission_rate_check" CHECK ((("commission_rate" >= (0)::numeric) AND ("commission_rate" <= (100)::numeric))),
    CONSTRAINT "salon_employees_role_check" CHECK (("role" = ANY (ARRAY['cashier'::"text", 'barber'::"text", 'branch_manager'::"text", 'admin'::"text", 'owner'::"text"]))),
    CONSTRAINT "salon_employees_salary_check" CHECK (("salary" >= (0)::numeric))
);


ALTER TABLE "public"."salon_employees" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_invoice_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "invoice_id" "uuid" NOT NULL,
    "service_id" "uuid",
    "employee_id" "uuid",
    "description" "text" NOT NULL,
    "quantity" numeric(10,2) DEFAULT 1 NOT NULL,
    "unit_price" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "commission_rate" numeric(5,2),
    "commission_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_invoice_items_commission_amount_check" CHECK (("commission_amount" >= (0)::numeric)),
    CONSTRAINT "salon_invoice_items_commission_rate_check" CHECK ((("commission_rate" IS NULL) OR (("commission_rate" >= (0)::numeric) AND ("commission_rate" <= (100)::numeric)))),
    CONSTRAINT "salon_invoice_items_discount_check" CHECK (("discount" >= (0)::numeric)),
    CONSTRAINT "salon_invoice_items_quantity_check" CHECK (("quantity" > (0)::numeric)),
    CONSTRAINT "salon_invoice_items_total_check" CHECK (("total" >= (0)::numeric)),
    CONSTRAINT "salon_invoice_items_unit_price_check" CHECK (("unit_price" >= (0)::numeric))
);


ALTER TABLE "public"."salon_invoice_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_invoices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "branch_id" "uuid",
    "customer_id" "uuid",
    "employee_id" "uuid",
    "appointment_id" "uuid",
    "invoice_number" "text",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "subtotal" numeric(14,2) DEFAULT 0 NOT NULL,
    "discount" numeric(14,2) DEFAULT 0 NOT NULL,
    "tax" numeric(14,2) DEFAULT 0 NOT NULL,
    "total" numeric(14,2) DEFAULT 0 NOT NULL,
    "paid_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "payment_method" "text",
    "issued_at" timestamp with time zone,
    "paid_at" timestamp with time zone,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_invoices_discount_check" CHECK (("discount" >= (0)::numeric)),
    CONSTRAINT "salon_invoices_paid_amount_check" CHECK (("paid_amount" >= (0)::numeric)),
    CONSTRAINT "salon_invoices_payment_method_check" CHECK ((("payment_method" IS NULL) OR ("payment_method" = ANY (ARRAY['cash'::"text", 'card'::"text", 'transfer'::"text", 'mixed'::"text", 'other'::"text"])))),
    CONSTRAINT "salon_invoices_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'issued'::"text", 'paid'::"text", 'partially_paid'::"text", 'void'::"text", 'refunded'::"text"]))),
    CONSTRAINT "salon_invoices_subtotal_check" CHECK (("subtotal" >= (0)::numeric)),
    CONSTRAINT "salon_invoices_tax_check" CHECK (("tax" >= (0)::numeric)),
    CONSTRAINT "salon_invoices_total_check" CHECK (("total" >= (0)::numeric))
);


ALTER TABLE "public"."salon_invoices" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "invoice_id" "uuid" NOT NULL,
    "amount" numeric(14,2) NOT NULL,
    "method" "text" DEFAULT 'cash'::"text" NOT NULL,
    "reference" "text",
    "paid_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_payments_amount_check" CHECK (("amount" > (0)::numeric)),
    CONSTRAINT "salon_payments_method_check" CHECK (("method" = ANY (ARRAY['cash'::"text", 'card'::"text", 'transfer'::"text", 'mixed'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."salon_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."salon_services" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "category" "text",
    "price" numeric(14,2) DEFAULT 0 NOT NULL,
    "duration_minutes" integer DEFAULT 30 NOT NULL,
    "commission_rate" numeric(5,2),
    "is_active" boolean DEFAULT true NOT NULL,
    "is_simulation" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "deleted_at" timestamp with time zone,
    CONSTRAINT "salon_services_commission_rate_check" CHECK ((("commission_rate" IS NULL) OR (("commission_rate" >= (0)::numeric) AND ("commission_rate" <= (100)::numeric)))),
    CONSTRAINT "salon_services_duration_minutes_check" CHECK (("duration_minutes" > 0)),
    CONSTRAINT "salon_services_price_check" CHECK (("price" >= (0)::numeric))
);


ALTER TABLE "public"."salon_services" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."security_audit_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text",
    "record_id" "uuid",
    "old_values" "jsonb",
    "new_values" "jsonb",
    "ip_address" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."security_audit_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."share_classes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "par_value" numeric(14,2) DEFAULT 10 NOT NULL,
    "voting_rights" "text",
    "distribution_priority" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "company_id" "uuid",
    CONSTRAINT "share_classes_par_value_check" CHECK (("par_value" >= (0)::numeric))
);


ALTER TABLE "public"."share_classes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sponsorship_transfer_fees" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "transfer_count" integer NOT NULL,
    "fee_amount" numeric NOT NULL,
    "effective_date" "date" NOT NULL,
    "company_id" "uuid"
);


ALTER TABLE "public"."sponsorship_transfer_fees" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stock_movements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "product_id" "uuid" NOT NULL,
    "warehouse_id" "uuid",
    "movement_type" "text",
    "quantity" numeric(14,2) NOT NULL,
    "unit_cost" numeric(14,2) DEFAULT 0 NOT NULL,
    "reference" "text",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "kind" "text",
    "movement_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "source_type" "text" DEFAULT 'manual'::"text" NOT NULL,
    "source_id" "uuid",
    "transfer_group_id" "uuid",
    "journal_entry_id" "uuid",
    "idempotency_key" "text",
    CONSTRAINT "stock_movements_kind_check" CHECK ((("kind" IS NULL) OR ("kind" = ANY (ARRAY['in'::"text", 'out'::"text", 'transfer_out'::"text", 'transfer_in'::"text", 'adjustment'::"text"])))),
    CONSTRAINT "stock_movements_movement_type_check" CHECK (("movement_type" = ANY (ARRAY['in'::"text", 'out'::"text", 'adjustment'::"text", 'transfer'::"text"]))),
    CONSTRAINT "stock_movements_source_type_check" CHECK (("source_type" = ANY (ARRAY['manual'::"text", 'sales_invoice'::"text", 'purchase_invoice'::"text", 'goods_receipt'::"text", 'opening'::"text"])))
);


ALTER TABLE "public"."stock_movements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subscription_invoices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "subscription_id" "uuid" NOT NULL,
    "number" "text" NOT NULL,
    "period_start" "date" NOT NULL,
    "period_end" "date" NOT NULL,
    "subtotal" numeric(14,2) NOT NULL,
    "vat_rate" numeric(5,2) DEFAULT 15 NOT NULL,
    "vat_amount" numeric(14,2) NOT NULL,
    "total" numeric(14,2) NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "status" "text" DEFAULT 'issued'::"text" NOT NULL,
    "issued_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "due_date" "date",
    "paid_at" timestamp with time zone,
    "payment_method" "text",
    "gateway_status" "text" DEFAULT 'not_connected'::"text" NOT NULL,
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "subscription_invoices_check" CHECK (("period_end" > "period_start")),
    CONSTRAINT "subscription_invoices_check1" CHECK ((("status" <> 'paid'::"text") OR ("paid_at" IS NOT NULL))),
    CONSTRAINT "subscription_invoices_gateway_status_check" CHECK (("gateway_status" = 'not_connected'::"text")),
    CONSTRAINT "subscription_invoices_payment_method_check" CHECK (("payment_method" = ANY (ARRAY['manual'::"text", 'bank_transfer'::"text", 'cash'::"text"]))),
    CONSTRAINT "subscription_invoices_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'issued'::"text", 'paid'::"text", 'overdue'::"text", 'void'::"text"]))),
    CONSTRAINT "subscription_invoices_subtotal_check" CHECK (("subtotal" >= (0)::numeric)),
    CONSTRAINT "subscription_invoices_total_check" CHECK (("total" >= (0)::numeric)),
    CONSTRAINT "subscription_invoices_vat_amount_check" CHECK (("vat_amount" >= (0)::numeric)),
    CONSTRAINT "subscription_invoices_vat_rate_check" CHECK ((("vat_rate" >= (0)::numeric) AND ("vat_rate" <= (100)::numeric)))
);


ALTER TABLE "public"."subscription_invoices" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subscription_plans" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "code" "text" NOT NULL,
    "name_ar" "text" NOT NULL,
    "name_en" "text" NOT NULL,
    "annual_price" numeric(14,2) NOT NULL,
    "currency" "text" DEFAULT 'SAR'::"text" NOT NULL,
    "trial_days" integer DEFAULT 14 NOT NULL,
    "max_users" integer NOT NULL,
    "max_employees" integer NOT NULL,
    "max_invoices_per_period" integer NOT NULL,
    "features" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "subscription_plans_annual_price_check" CHECK (("annual_price" >= (0)::numeric)),
    CONSTRAINT "subscription_plans_code_check" CHECK (("code" = ANY (ARRAY['starter'::"text", 'growth'::"text", 'professional'::"text"]))),
    CONSTRAINT "subscription_plans_features_check" CHECK (("jsonb_typeof"("features") = 'array'::"text")),
    CONSTRAINT "subscription_plans_max_employees_check" CHECK (("max_employees" > 0)),
    CONSTRAINT "subscription_plans_max_invoices_per_period_check" CHECK (("max_invoices_per_period" > 0)),
    CONSTRAINT "subscription_plans_max_users_check" CHECK (("max_users" > 0)),
    CONSTRAINT "subscription_plans_trial_days_check" CHECK ((("trial_days" >= 0) AND ("trial_days" <= 90)))
);


ALTER TABLE "public"."subscription_plans" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subscription_renewal_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid" NOT NULL,
    "requested_months" integer NOT NULL,
    "note" "text",
    "status" "text" DEFAULT 'submitted'::"text" NOT NULL,
    "requested_by" "uuid",
    "decided_by" "uuid",
    "decided_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "subscription_renewal_requests_requested_months_check" CHECK ((("requested_months" >= 1) AND ("requested_months" <= 60))),
    CONSTRAINT "subscription_renewal_requests_status_check" CHECK (("status" = ANY (ARRAY['submitted'::"text", 'approved'::"text", 'rejected'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."subscription_renewal_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."supplier_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "supplier_id" "uuid" NOT NULL,
    "purchase_order_id" "uuid",
    "amount" numeric(14,2) NOT NULL,
    "payment_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "method" "text" DEFAULT 'cash'::"text" NOT NULL,
    "reference" "text",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "supplier_payments_amount_check" CHECK (("amount" > (0)::numeric))
);


ALTER TABLE "public"."supplier_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."suppliers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "contact_name" "text",
    "phone" "text",
    "email" "text",
    "address" "text",
    "tax_number" "text",
    "balance" numeric(14,2) DEFAULT 0 NOT NULL,
    "notes" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "code" "text",
    "vat_number" "text",
    "cr_number" "text",
    "payment_terms_days" integer DEFAULT 30 NOT NULL
);


ALTER TABLE "public"."suppliers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."system_activity" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "resource_type" "text",
    "resource_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "ip_address" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."system_activity" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."system_preferences" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "preferences" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."system_preferences" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tender_activities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tender_id" "uuid" NOT NULL,
    "activity_type" "text" NOT NULL,
    "from_stage" "public"."tender_stage",
    "to_stage" "public"."tender_stage",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."tender_activities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tenders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "tender_number" "text" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "client_id" "uuid",
    "client_name" "text",
    "stage" "public"."tender_stage" DEFAULT 'lead'::"public"."tender_stage" NOT NULL,
    "estimated_value" numeric(15,2) DEFAULT 0,
    "contract_value" numeric(15,2),
    "currency" "text" DEFAULT 'SAR'::"text",
    "submission_deadline" "date",
    "submission_date" "date",
    "award_date" "date",
    "proposed_pm_id" "uuid",
    "assigned_to" "uuid",
    "win_probability" integer DEFAULT 50,
    "go_decision" boolean,
    "go_decision_notes" "text",
    "rejection_reason" "text",
    "project_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "created_by" "uuid",
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "tenders_win_probability_check" CHECK ((("win_probability" >= 0) AND ("win_probability" <= 100)))
);


ALTER TABLE "public"."tenders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_roles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "company_id" "uuid",
    "role" "public"."app_role" DEFAULT 'viewer'::"public"."app_role" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_roles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."users_companies" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "company_id" "uuid" NOT NULL,
    "is_default" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "role" "text" DEFAULT 'member'::"text",
    "status" "text" DEFAULT 'active'::"text",
    "invited_email" "text",
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "users_companies_role_check" CHECK ((("role" IS NULL) OR ("role" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'member'::"text", 'hr'::"text", 'accountant'::"text", 'project_manager'::"text", 'employee'::"text", 'viewer'::"text", 'cashier'::"text", 'barber'::"text", 'branch_manager'::"text"]))))
);


ALTER TABLE "public"."users_companies" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vacation_balance" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "annual_days_total" numeric DEFAULT 21,
    "annual_days_used" numeric DEFAULT 0,
    "annual_days_remaining" numeric DEFAULT 21,
    "sick_days_total" numeric DEFAULT 30,
    "sick_days_used" numeric DEFAULT 0,
    "sick_days_remaining" numeric DEFAULT 30,
    "emergency_days_total" numeric DEFAULT 5,
    "emergency_days_used" numeric DEFAULT 0,
    "emergency_days_remaining" numeric DEFAULT 5,
    "last_calculation_date" "date" DEFAULT CURRENT_DATE,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."vacation_balance" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vacation_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "employee_id" "uuid",
    "vacation_type" "text" NOT NULL,
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "days_count" integer NOT NULL,
    "reason" "text",
    "status" "text" DEFAULT 'pending'::"text",
    "approved_by" "uuid",
    "approved_date" timestamp with time zone,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."vacation_requests" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."violation_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category" "text" NOT NULL,
    "violation_name" "text" NOT NULL,
    "severity_level" integer DEFAULT 1,
    "first_violation_penalty" "text",
    "second_violation_penalty" "text",
    "third_violation_penalty" "text",
    "deduction_percentage" numeric DEFAULT 0,
    "legal_reference" "text",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"())
);


ALTER TABLE "public"."violation_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."warehouses" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "location" "text",
    "is_default" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "code" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."warehouses" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."work_schedules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "name" "text" NOT NULL,
    "work_days" integer[] DEFAULT ARRAY[0, 1, 2, 3, 4] NOT NULL,
    "start_time" time without time zone DEFAULT '08:00:00'::time without time zone NOT NULL,
    "end_time" time without time zone DEFAULT '17:00:00'::time without time zone NOT NULL,
    "break_minutes" integer DEFAULT 60 NOT NULL,
    "grace_minutes" integer DEFAULT 15 NOT NULL,
    "overtime_multiplier" numeric(5,2) DEFAULT 1.5 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "work_schedules_break_minutes_check" CHECK (("break_minutes" >= 0)),
    CONSTRAINT "work_schedules_grace_minutes_check" CHECK (("grace_minutes" >= 0)),
    CONSTRAINT "work_schedules_overtime_multiplier_check" CHECK (("overtime_multiplier" >= (0)::numeric))
);


ALTER TABLE "public"."work_schedules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."wps_exports" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "company_id" "uuid",
    "payroll_run_id" "uuid" NOT NULL,
    "format" "text" NOT NULL,
    "file_name" "text" NOT NULL,
    "employee_count" integer DEFAULT 0 NOT NULL,
    "total_net" numeric(14,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'exported_not_submitted'::"text" NOT NULL,
    "submission_reference" "text",
    "exported_by" "uuid",
    "exported_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "notes" "text",
    CONSTRAINT "wps_exports_format_check" CHECK (("format" = ANY (ARRAY['csv'::"text", 'sif'::"text"]))),
    CONSTRAINT "wps_exports_status_check" CHECK (("status" = ANY (ARRAY['exported_not_submitted'::"text", 'submitted_manually'::"text", 'accepted'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."wps_exports" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."zakat_calculations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "year" integer NOT NULL,
    "capital_amount" numeric(15,2) NOT NULL,
    "annual_profits" numeric(15,2) NOT NULL,
    "zakat_amount" numeric(15,2) NOT NULL,
    "tax_amount" numeric(15,2) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "payment_date" "date",
    "notes" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "user_id" "uuid" DEFAULT "auth"."uid"() NOT NULL,
    "company_id" "uuid",
    "record_status" "text" DEFAULT 'draft'::"text",
    "correction_of" "uuid",
    "correction_reason" "text",
    "deleted_at" timestamp with time zone,
    "additions_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "deductions_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "hawl_start" "date",
    "hawl_end" "date",
    "rate_percent" numeric(8,4),
    "payment_journal_entry_id" "uuid",
    CONSTRAINT "zakat_adjustments_nonneg" CHECK ((("additions_amount" >= (0)::numeric) AND ("deductions_amount" >= (0)::numeric))),
    CONSTRAINT "zakat_calculations_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'overdue'::"text"]))),
    CONSTRAINT "zakat_hawl_order" CHECK ((("hawl_start" IS NULL) OR ("hawl_end" IS NULL) OR ("hawl_end" >= "hawl_start")))
);


ALTER TABLE "public"."zakat_calculations" OWNER TO "postgres";


ALTER TABLE ONLY "public"."capital" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."capital_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."company_Info"
    ADD CONSTRAINT "Company_Info_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."Pro-1.1"
    ADD CONSTRAINT "Pro-1.1_pkey" PRIMARY KEY ("created_at");



ALTER TABLE ONLY "public"."absence_cases"
    ADD CONSTRAINT "absence_cases_company_id_employee_id_absence_date_key" UNIQUE ("company_id", "employee_id", "absence_date");



ALTER TABLE ONLY "public"."absence_cases"
    ADD CONSTRAINT "absence_cases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_company_id_idempotency_key_key" UNIQUE ("company_id", "idempotency_key");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_company_id_source_type_source_id_accounti_key" UNIQUE ("company_id", "source_type", "source_id", "accounting_event");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_journal_entry_id_key" UNIQUE ("journal_entry_id");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_company_id_start_date_end_date_key" UNIQUE ("company_id", "start_date", "end_date");



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."accounting_transactions"
    ADD CONSTRAINT "accounting_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."agreement_change_requests"
    ADD CONSTRAINT "agreement_change_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."alert_logs"
    ADD CONSTRAINT "alert_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."allowance_types"
    ADD CONSTRAINT "allowance_types_pkey" PRIMARY KEY ("name");



ALTER TABLE ONLY "public"."api_integrations"
    ADD CONSTRAINT "api_integrations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."attendance_automation_settings"
    ADD CONSTRAINT "attendance_automation_settings_company_id_key" UNIQUE ("company_id");



ALTER TABLE ONLY "public"."attendance_automation_settings"
    ADD CONSTRAINT "attendance_automation_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."attendance_files"
    ADD CONSTRAINT "attendance_files_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_employee_id_period_year_period_key" UNIQUE ("employee_id", "period_year", "period_month");



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."attendance_qr_tokens"
    ADD CONSTRAINT "attendance_qr_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."attendance_qr_tokens"
    ADD CONSTRAINT "attendance_qr_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."attendance_records"
    ADD CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."audit_log"
    ADD CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."audit_trail"
    ADD CONSTRAINT "audit_trail_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."auto_saves"
    ADD CONSTRAINT "auto_saves_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."bank_accounts"
    ADD CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."bank_integration"
    ADD CONSTRAINT "bank_integration_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."bank_transactions"
    ADD CONSTRAINT "bank_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."branches"
    ADD CONSTRAINT "branches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."business_goals"
    ADD CONSTRAINT "business_goals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."capital_history"
    ADD CONSTRAINT "capital_history_pkey" PRIMARY KEY ("transaction_type");



ALTER TABLE ONLY "public"."capital_management"
    ADD CONSTRAINT "capital_management_pkey" PRIMARY KEY ("created_at", "total_capital");



ALTER TABLE ONLY "public"."capital_movements"
    ADD CONSTRAINT "capital_movements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."capital"
    ADD CONSTRAINT "capital_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."cash_flow"
    ADD CONSTRAINT "cash_flow_pkey" PRIMARY KEY ("created_at");



ALTER TABLE ONLY "public"."chart_of_accounts"
    ADD CONSTRAINT "chart_of_accounts_account_number_key" UNIQUE ("company_id", "account_number");



ALTER TABLE ONLY "public"."chart_of_accounts"
    ADD CONSTRAINT "chart_of_accounts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_categories"
    ADD CONSTRAINT "client_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."commission_rules"
    ADD CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."commissions"
    ADD CONSTRAINT "commissions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."communication_settings"
    ADD CONSTRAINT "communication_settings_company_id_key" UNIQUE ("company_id");



ALTER TABLE ONLY "public"."communication_settings"
    ADD CONSTRAINT "communication_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."companies"
    ADD CONSTRAINT "companies_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."company_agreements"
    ADD CONSTRAINT "company_agreements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."company_documents"
    ADD CONSTRAINT "company_documents_pkey" PRIMARY KEY ("created_at");



ALTER TABLE ONLY "public"."company_entitlements"
    ADD CONSTRAINT "company_entitlements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."company_partners"
    ADD CONSTRAINT "company_partners_pkey" PRIMARY KEY ("name");



ALTER TABLE ONLY "public"."company_subscriptions"
    ADD CONSTRAINT "company_subscriptions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_activities"
    ADD CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_opportunities"
    ADD CONSTRAINT "crm_opportunities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_quote_lines"
    ADD CONSTRAINT "crm_quote_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_company_id_number_key" UNIQUE ("company_id", "number");



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."custom_permissions"
    ADD CONSTRAINT "custom_permissions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."data_export_log"
    ADD CONSTRAINT "data_export_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."data_sync_log"
    ADD CONSTRAINT "data_sync_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."departments"
    ADD CONSTRAINT "departments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_asset_id_period_year_period_month_key" UNIQUE ("asset_id", "period_year", "period_month");



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."email_settings"
    ADD CONSTRAINT "email_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "email_unique" UNIQUE ("email");



ALTER TABLE ONLY "public"."employee_accounts"
    ADD CONSTRAINT "employee_accounts_account_number_key" UNIQUE ("account_number");



ALTER TABLE ONLY "public"."employee_accounts"
    ADD CONSTRAINT "employee_accounts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_benefits"
    ADD CONSTRAINT "employee_benefits_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_component_assignments"
    ADD CONSTRAINT "employee_component_assignments_employee_id_component_id_key" UNIQUE ("employee_id", "component_id");



ALTER TABLE ONLY "public"."employee_component_assignments"
    ADD CONSTRAINT "employee_component_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_documents"
    ADD CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_incentives"
    ADD CONSTRAINT "employee_incentives_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_leave_balances"
    ADD CONSTRAINT "employee_leave_balances_employee_id_leave_type_year_key" UNIQUE ("employee_id", "leave_type", "year");



ALTER TABLE ONLY "public"."employee_leave_balances"
    ADD CONSTRAINT "employee_leave_balances_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_performance"
    ADD CONSTRAINT "employee_performance_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_salaries"
    ADD CONSTRAINT "employee_salaries_employee_id_payroll_cycle_id_key" UNIQUE ("employee_id", "payroll_cycle_id");



ALTER TABLE ONLY "public"."employee_salaries"
    ADD CONSTRAINT "employee_salaries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_salary_structures"
    ADD CONSTRAINT "employee_salary_structures_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_schedules"
    ADD CONSTRAINT "employee_schedules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employee_violations"
    ADD CONSTRAINT "employee_violations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_employee_code_key" UNIQUE ("employee_code");



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."establishment_conversions"
    ADD CONSTRAINT "establishment_conversions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."example_table"
    ADD CONSTRAINT "example_table_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."financials"
    ADD CONSTRAINT "financials_pkey" PRIMARY KEY ("created_at");



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_company_id_asset_code_key" UNIQUE ("company_id", "asset_code");



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."goods_receipt_lines"
    ADD CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_company_id_number_key" UNIQUE ("company_id", "number");



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."gosi_integration"
    ADD CONSTRAINT "gosi_integration_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."government_fees"
    ADD CONSTRAINT "government_fees_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."government_integration"
    ADD CONSTRAINT "government_integration_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."hr_regulations"
    ADD CONSTRAINT "hr_regulations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."integration_logs"
    ADD CONSTRAINT "integration_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."internal_partner_distributions"
    ADD CONSTRAINT "internal_partner_distributions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."internal_partner_payments"
    ADD CONSTRAINT "internal_partner_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."internal_partner_share_changes"
    ADD CONSTRAINT "internal_partner_share_changes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."internal_partners"
    ADD CONSTRAINT "internal_partners_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_company_id_user_id_key" UNIQUE ("company_id", "user_id");



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_company_id_kind_number_key" UNIQUE ("company_id", "kind", "number");



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."job_titles"
    ADD CONSTRAINT "job_titles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journal_entries"
    ADD CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_entry_no_key" UNIQUE ("entry_no");



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."journal_entry_items"
    ADD CONSTRAINT "journal_entry_items_pkey" PRIMARY KEY ("id");



ALTER TABLE "public"."journal_entry_items"
    ADD CONSTRAINT "journal_item_one_sided_positive_chk" CHECK ((((COALESCE("debit", (0)::numeric) > (0)::numeric) AND (COALESCE("credit", (0)::numeric) = (0)::numeric)) OR ((COALESCE("credit", (0)::numeric) > (0)::numeric) AND (COALESCE("debit", (0)::numeric) = (0)::numeric)))) NOT VALID;



ALTER TABLE ONLY "public"."journal_lines"
    ADD CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."leave_requests"
    ADD CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."leaves"
    ADD CONSTRAINT "leaves_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notification_logs"
    ADD CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notification_outbox"
    ADD CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."onboarding_tasks"
    ADD CONSTRAINT "onboarding_tasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ownership_event_lines"
    ADD CONSTRAINT "ownership_event_lines_event_id_partner_id_key" UNIQUE ("event_id", "partner_id");



ALTER TABLE ONLY "public"."ownership_event_lines"
    ADD CONSTRAINT "ownership_event_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."partner_capital_distribution"
    ADD CONSTRAINT "partner_capital_distribution_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_cycles"
    ADD CONSTRAINT "payroll_cycles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_journal_entries"
    ADD CONSTRAINT "payroll_journal_entries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_line_components"
    ADD CONSTRAINT "payroll_line_components_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_payroll_run_id_employee_id_key" UNIQUE ("payroll_run_id", "employee_id");



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_company_id_number_key" UNIQUE ("company_id", "number");



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payroll_settings"
    ADD CONSTRAINT "payroll_settings_company_id_key" UNIQUE ("company_id");



ALTER TABLE ONLY "public"."payroll_settings"
    ADD CONSTRAINT "payroll_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_company_id_closing_type_fiscal_year_key" UNIQUE ("company_id", "closing_type", "fiscal_year");



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."permission_grants"
    ADD CONSTRAINT "permission_grants_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."platform_audit_log"
    ADD CONSTRAINT "platform_audit_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."platform_owners"
    ADD CONSTRAINT "platform_owners_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."policy_references"
    ADD CONSTRAINT "policy_references_company_id_code_key" UNIQUE ("company_id", "code");



ALTER TABLE ONLY "public"."policy_references"
    ADD CONSTRAINT "policy_references_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_categories"
    ADD CONSTRAINT "project_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_employee_assignments"
    ADD CONSTRAINT "project_employee_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_employee_assignments"
    ADD CONSTRAINT "project_employee_assignments_project_id_employee_id_key" UNIQUE ("project_id", "employee_id");



ALTER TABLE ONLY "public"."project_expenses"
    ADD CONSTRAINT "project_expenses_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_invoices"
    ADD CONSTRAINT "project_invoices_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_records"
    ADD CONSTRAINT "project_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_tasks"
    ADD CONSTRAINT "project_tasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_order_items"
    ADD CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_order_lines"
    ADD CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_request_lines"
    ADD CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."role_permissions"
    ADD CONSTRAINT "role_permissions_company_id_role_module_action_key" UNIQUE ("company_id", "role", "module", "action");



ALTER TABLE ONLY "public"."role_permissions"
    ADD CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salary_components"
    ADD CONSTRAINT "salary_components_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salary_deductions"
    ADD CONSTRAINT "salary_deductions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salary_details"
    ADD CONSTRAINT "salary_details_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salary_records"
    ADD CONSTRAINT "salary_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_appointments"
    ADD CONSTRAINT "salon_appointments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_branches"
    ADD CONSTRAINT "salon_branches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_customers"
    ADD CONSTRAINT "salon_customers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_employees"
    ADD CONSTRAINT "salon_employees_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_invoice_items"
    ADD CONSTRAINT "salon_invoice_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_invoices"
    ADD CONSTRAINT "salon_invoices_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_payments"
    ADD CONSTRAINT "salon_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."salon_services"
    ADD CONSTRAINT "salon_services_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."security_audit_log"
    ADD CONSTRAINT "security_audit_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."share_classes"
    ADD CONSTRAINT "share_classes_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."share_classes"
    ADD CONSTRAINT "share_classes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sponsorship_transfer_fees"
    ADD CONSTRAINT "sponsorship_transfer_fees_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stock_movements"
    ADD CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subscription_invoices"
    ADD CONSTRAINT "subscription_invoices_company_id_number_key" UNIQUE ("company_id", "number");



ALTER TABLE ONLY "public"."subscription_invoices"
    ADD CONSTRAINT "subscription_invoices_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subscription_plans"
    ADD CONSTRAINT "subscription_plans_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."subscription_plans"
    ADD CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subscription_renewal_requests"
    ADD CONSTRAINT "subscription_renewal_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."supplier_payments"
    ADD CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."suppliers"
    ADD CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."system_activity"
    ADD CONSTRAINT "system_activity_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."system_preferences"
    ADD CONSTRAINT "system_preferences_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tender_activities"
    ADD CONSTRAINT "tender_activities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tenders"
    ADD CONSTRAINT "tenders_company_id_tender_number_key" UNIQUE ("company_id", "tender_number");



ALTER TABLE ONLY "public"."tenders"
    ADD CONSTRAINT "tenders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_user_id_company_id_role_key" UNIQUE ("user_id", "company_id", "role");



ALTER TABLE ONLY "public"."users_companies"
    ADD CONSTRAINT "users_companies_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users_companies"
    ADD CONSTRAINT "users_companies_user_id_company_id_key" UNIQUE ("user_id", "company_id");



ALTER TABLE ONLY "public"."vacation_balance"
    ADD CONSTRAINT "vacation_balance_employee_id_key" UNIQUE ("employee_id");



ALTER TABLE ONLY "public"."vacation_balance"
    ADD CONSTRAINT "vacation_balance_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."vacation_requests"
    ADD CONSTRAINT "vacation_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."violation_types"
    ADD CONSTRAINT "violation_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."warehouses"
    ADD CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."work_schedules"
    ADD CONSTRAINT "work_schedules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."wps_exports"
    ADD CONSTRAINT "wps_exports_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."zakat_calculations"
    ADD CONSTRAINT "zakat_calculations_pkey" PRIMARY KEY ("id");



CREATE INDEX "accounting_events_company_status_idx" ON "public"."accounting_events" USING "btree" ("company_id", "status", "created_at" DESC);



CREATE INDEX "accounting_periods_company_dates_idx" ON "public"."accounting_periods" USING "btree" ("company_id", "start_date", "end_date", "status");



CREATE INDEX "accounting_periods_company_idx" ON "public"."accounting_periods" USING "btree" ("company_id");



CREATE INDEX "agreement_change_requests_company_idx" ON "public"."agreement_change_requests" USING "btree" ("company_id", "status", "created_at" DESC);



CREATE INDEX "allowance_types_company_idx" ON "public"."allowance_types" USING "btree" ("company_id");



CREATE INDEX "asset_disposals_asset_idx" ON "public"."asset_disposals" USING "btree" ("asset_id", "disposal_date");



CREATE INDEX "asset_disposals_company_idx" ON "public"."asset_disposals" USING "btree" ("company_id");



CREATE INDEX "attendance_monthly_summaries_company_idx" ON "public"."attendance_monthly_summaries" USING "btree" ("company_id");



CREATE INDEX "attendance_qr_tokens_company_idx" ON "public"."attendance_qr_tokens" USING "btree" ("company_id");



CREATE INDEX "attendance_qr_tokens_emp_idx" ON "public"."attendance_qr_tokens" USING "btree" ("employee_id", "is_active");



CREATE INDEX "attendance_records_company_idx" ON "public"."attendance_records" USING "btree" ("company_id");



CREATE INDEX "attendance_records_date_idx" ON "public"."attendance_records" USING "btree" ("company_id", "work_date", "status");



CREATE INDEX "attendance_records_emp_idx" ON "public"."attendance_records" USING "btree" ("employee_id", "work_date");



CREATE INDEX "attendance_summaries_period_idx" ON "public"."attendance_monthly_summaries" USING "btree" ("company_id", "period_year", "period_month", "status");



CREATE INDEX "auto_saves_user_form_idx" ON "public"."auto_saves" USING "btree" ("user_id", "form_type");



CREATE INDEX "bank_accounts_company_idx" ON "public"."bank_accounts" USING "btree" ("company_id");



CREATE INDEX "bank_transactions_account_idx" ON "public"."bank_transactions" USING "btree" ("bank_account_id", "txn_date");



CREATE INDEX "bank_transactions_company_idx" ON "public"."bank_transactions" USING "btree" ("company_id");



CREATE UNIQUE INDEX "bank_transactions_payment_uidx" ON "public"."bank_transactions" USING "btree" ("invoice_payment_id") WHERE ("invoice_payment_id" IS NOT NULL);



CREATE INDEX "business_goals_company_idx" ON "public"."business_goals" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "capital_company_idx" ON "public"."capital" USING "btree" ("company_id");



CREATE INDEX "capital_history_company_idx" ON "public"."capital_history" USING "btree" ("company_id");



CREATE INDEX "capital_management_company_idx" ON "public"."capital_management" USING "btree" ("company_id");



CREATE INDEX "cash_flow_company_idx" ON "public"."cash_flow" USING "btree" ("company_id");



CREATE INDEX "chart_of_accounts_account_number_idx" ON "public"."chart_of_accounts" USING "btree" ("account_number");



CREATE INDEX "chart_of_accounts_company_idx" ON "public"."chart_of_accounts" USING "btree" ("company_id");



CREATE UNIQUE INDEX "chart_of_accounts_company_role_uidx" ON "public"."chart_of_accounts" USING "btree" ("company_id", "account_role") WHERE (("account_role" IS NOT NULL) AND ("company_id" IS NOT NULL));



CREATE UNIQUE INDEX "chart_of_accounts_legacy_role_uidx" ON "public"."chart_of_accounts" USING "btree" ("account_role") WHERE (("account_role" IS NOT NULL) AND ("company_id" IS NULL));



CREATE INDEX "chart_of_accounts_parent_id_idx" ON "public"."chart_of_accounts" USING "btree" ("parent_account_id");



CREATE INDEX "client_categories_company_idx" ON "public"."client_categories" USING "btree" ("company_id");



CREATE INDEX "clients_company_idx" ON "public"."clients" USING "btree" ("company_id");



CREATE INDEX "company_agreements_company_idx" ON "public"."company_agreements" USING "btree" ("company_id", "status", "effective_from" DESC);



CREATE INDEX "company_documents_alive_idx" ON "public"."company_documents" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "company_documents_company_idx" ON "public"."company_documents" USING "btree" ("company_id");



CREATE INDEX "company_entitlements_company_idx" ON "public"."company_entitlements" USING "btree" ("company_id", "module_key", "effective_from" DESC);



CREATE UNIQUE INDEX "company_entitlements_unique_idx" ON "public"."company_entitlements" USING "btree" ("company_id", "module_key", COALESCE("feature_key", ''::"text"), "effective_from");



CREATE INDEX "company_partners_company_idx" ON "public"."company_partners" USING "btree" ("company_id");



CREATE UNIQUE INDEX "company_partners_id_unique_idx" ON "public"."company_partners" USING "btree" ("id");



CREATE INDEX "company_subscriptions_company_idx" ON "public"."company_subscriptions" USING "btree" ("company_id", "status", "current_period_end");



CREATE UNIQUE INDEX "company_subscriptions_live_idx" ON "public"."company_subscriptions" USING "btree" ("company_id") WHERE ("status" = ANY (ARRAY['trial'::"text", 'active'::"text", 'past_due'::"text", 'suspended'::"text"]));



CREATE INDEX "crm_activities_company_idx" ON "public"."crm_activities" USING "btree" ("company_id");



CREATE INDEX "crm_activities_due_idx" ON "public"."crm_activities" USING "btree" ("company_id", "status", "due_date");



CREATE INDEX "crm_opportunities_company_idx" ON "public"."crm_opportunities" USING "btree" ("company_id");



CREATE INDEX "crm_opportunities_company_stage_idx" ON "public"."crm_opportunities" USING "btree" ("company_id", "stage", "expected_close_date");



CREATE INDEX "crm_quote_lines_company_idx" ON "public"."crm_quote_lines" USING "btree" ("company_id");



CREATE INDEX "crm_quote_lines_quote_idx" ON "public"."crm_quote_lines" USING "btree" ("quote_id");



CREATE INDEX "crm_quotes_company_idx" ON "public"."crm_quotes" USING "btree" ("company_id");



CREATE INDEX "crm_quotes_company_status_idx" ON "public"."crm_quotes" USING "btree" ("company_id", "status", "valid_until");



CREATE INDEX "data_export_log_company_idx" ON "public"."data_export_log" USING "btree" ("company_id", "created_at" DESC);



CREATE INDEX "depreciation_entries_asset_idx" ON "public"."depreciation_entries" USING "btree" ("asset_id", "period_year", "period_month");



CREATE INDEX "depreciation_entries_company_idx" ON "public"."depreciation_entries" USING "btree" ("company_id");



CREATE INDEX "depreciation_entries_period_idx" ON "public"."depreciation_entries" USING "btree" ("company_id", "period_year", "period_month");



CREATE INDEX "employee_component_assignments_company_idx" ON "public"."employee_component_assignments" USING "btree" ("company_id");



CREATE INDEX "employee_component_assignments_emp_idx" ON "public"."employee_component_assignments" USING "btree" ("employee_id", "is_active");



CREATE INDEX "employee_documents_alive_idx" ON "public"."employee_documents" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "employee_documents_company_idx" ON "public"."employee_documents" USING "btree" ("company_id");



CREATE INDEX "employee_documents_employee_idx" ON "public"."employee_documents" USING "btree" ("employee_id");



CREATE INDEX "employee_documents_expiry_idx" ON "public"."employee_documents" USING "btree" ("expiry_date");



CREATE INDEX "employee_salary_structures_company_idx" ON "public"."employee_salary_structures" USING "btree" ("company_id");



CREATE INDEX "employee_salary_structures_emp_idx" ON "public"."employee_salary_structures" USING "btree" ("employee_id", "is_active", "effective_from");



CREATE INDEX "employee_schedules_company_idx" ON "public"."employee_schedules" USING "btree" ("company_id");



CREATE INDEX "employee_schedules_emp_idx" ON "public"."employee_schedules" USING "btree" ("employee_id", "is_active", "effective_from");



CREATE INDEX "employees_company_idx" ON "public"."employees" USING "btree" ("company_id");



CREATE INDEX "end_of_service_calculations_company_idx" ON "public"."end_of_service_calculations" USING "btree" ("company_id");



CREATE INDEX "eos_employee_idx" ON "public"."end_of_service_calculations" USING "btree" ("employee_id", "status");



CREATE INDEX "financials_company_idx" ON "public"."financials" USING "btree" ("company_id");



CREATE INDEX "fixed_assets_company_idx" ON "public"."fixed_assets" USING "btree" ("company_id");



CREATE INDEX "fixed_assets_company_status_idx" ON "public"."fixed_assets" USING "btree" ("company_id", "status", "category");



CREATE INDEX "goods_receipt_lines_po_line_idx" ON "public"."goods_receipt_lines" USING "btree" ("purchase_order_line_id");



CREATE INDEX "goods_receipt_lines_receipt_idx" ON "public"."goods_receipt_lines" USING "btree" ("goods_receipt_id");



CREATE UNIQUE INDEX "goods_receipts_company_key_uidx" ON "public"."goods_receipts" USING "btree" ("company_id", "idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE UNIQUE INDEX "goods_receipts_company_number_uidx" ON "public"."goods_receipts" USING "btree" ("company_id", "number");



CREATE INDEX "goods_receipts_po_idx" ON "public"."goods_receipts" USING "btree" ("purchase_order_id");



CREATE INDEX "government_fees_company_idx" ON "public"."government_fees" USING "btree" ("company_id");



CREATE INDEX "idx_accounting_transactions_account_id" ON "public"."accounting_transactions" USING "btree" ("account_id");



CREATE INDEX "idx_accounting_transactions_date" ON "public"."accounting_transactions" USING "btree" ("transaction_date");



CREATE INDEX "idx_accounting_transactions_journal_entry_id" ON "public"."accounting_transactions" USING "btree" ("journal_entry_id");



CREATE INDEX "idx_accounting_transactions_reference" ON "public"."accounting_transactions" USING "btree" ("reference_type", "reference_id");



CREATE INDEX "idx_alert_logs_reference" ON "public"."alert_logs" USING "btree" ("reference_type", "reference_id");



CREATE INDEX "idx_alert_logs_status" ON "public"."alert_logs" USING "btree" ("status");



CREATE INDEX "idx_api_integrations_active" ON "public"."api_integrations" USING "btree" ("is_active");



CREATE INDEX "idx_api_integrations_type" ON "public"."api_integrations" USING "btree" ("type");



CREATE INDEX "idx_attendance_files_employee_id" ON "public"."attendance_files" USING "btree" ("employee_id");



CREATE INDEX "idx_attendance_records_date" ON "public"."attendance_records" USING "btree" ("date");



CREATE INDEX "idx_attendance_records_employee" ON "public"."attendance_records" USING "btree" ("employee_id");



CREATE INDEX "idx_audit_trail_company" ON "public"."audit_trail" USING "btree" ("company_id");



CREATE INDEX "idx_audit_trail_company_id" ON "public"."audit_trail" USING "btree" ("company_id");



CREATE INDEX "idx_audit_trail_created" ON "public"."audit_trail" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_audit_trail_user_id" ON "public"."audit_trail" USING "btree" ("user_id");



CREATE INDEX "idx_bank_accounts_company_id" ON "public"."bank_accounts" USING "btree" ("company_id");



CREATE INDEX "idx_bank_accounts_company_id_2" ON "public"."bank_accounts" USING "btree" ("company_id");



CREATE INDEX "idx_bank_accounts_gl_account_id" ON "public"."bank_accounts" USING "btree" ("gl_account_id");



CREATE INDEX "idx_bank_transactions_bank_account_id" ON "public"."bank_transactions" USING "btree" ("bank_account_id");



CREATE INDEX "idx_bank_transactions_company" ON "public"."bank_transactions" USING "btree" ("company_id");



CREATE INDEX "idx_bank_transactions_company_id" ON "public"."bank_transactions" USING "btree" ("company_id");



CREATE INDEX "idx_bank_transactions_date" ON "public"."bank_transactions" USING "btree" ("transaction_date" DESC);



CREATE INDEX "idx_bank_transactions_matched_journal_entry_id" ON "public"."bank_transactions" USING "btree" ("matched_journal_entry_id");



CREATE INDEX "idx_bank_transactions_status" ON "public"."bank_transactions" USING "btree" ("status");



CREATE INDEX "idx_cash_flow_date" ON "public"."cash_flow" USING "btree" ("transaction_date");



CREATE INDEX "idx_chart_of_accounts_company_id" ON "public"."chart_of_accounts" USING "btree" ("company_id");



CREATE INDEX "idx_clients_category_id" ON "public"."clients" USING "btree" ("category_id");



CREATE INDEX "idx_clients_company_id" ON "public"."clients" USING "btree" ("company_id");



CREATE INDEX "idx_commissions_employee" ON "public"."commissions" USING "btree" ("employee_id");



CREATE INDEX "idx_commissions_reference" ON "public"."commissions" USING "btree" ("reference_type", "reference_id");



CREATE INDEX "idx_commissions_status" ON "public"."commissions" USING "btree" ("status");



CREATE INDEX "idx_custom_permissions_granted_by" ON "public"."custom_permissions" USING "btree" ("granted_by");



CREATE INDEX "idx_custom_permissions_user_id" ON "public"."custom_permissions" USING "btree" ("user_id");



CREATE INDEX "idx_data_sync_log_record" ON "public"."data_sync_log" USING "btree" ("source_table", "record_id");



CREATE INDEX "idx_departments_company_id" ON "public"."departments" USING "btree" ("company_id");



CREATE INDEX "idx_employee_accounts_employee_id" ON "public"."employee_accounts" USING "btree" ("employee_id");



CREATE INDEX "idx_employee_benefits_employee" ON "public"."employee_benefits" USING "btree" ("employee_id");



CREATE INDEX "idx_employee_incentives_employee_id" ON "public"."employee_incentives" USING "btree" ("employee_id");



CREATE INDEX "idx_employee_incentives_journal_entry_id" ON "public"."employee_incentives" USING "btree" ("journal_entry_id");



CREATE INDEX "idx_employee_performance_employee_id" ON "public"."employee_performance" USING "btree" ("employee_id");



CREATE INDEX "idx_employee_salaries_cycle_id" ON "public"."employee_salaries" USING "btree" ("payroll_cycle_id");



CREATE INDEX "idx_employee_salaries_employee_id" ON "public"."employee_salaries" USING "btree" ("employee_id");



CREATE INDEX "idx_employee_salaries_status" ON "public"."employee_salaries" USING "btree" ("status");



CREATE INDEX "idx_employee_violations_employee" ON "public"."employee_violations" USING "btree" ("employee_id");



CREATE INDEX "idx_employees_company_id" ON "public"."employees" USING "btree" ("company_id");



CREATE INDEX "idx_employees_department_id" ON "public"."employees" USING "btree" ("department_id");



CREATE INDEX "idx_employees_gosi" ON "public"."employees" USING "btree" ((("gosi_details" ->> 'subscription_date'::"text")));



CREATE INDEX "idx_employees_job_title_id" ON "public"."employees" USING "btree" ("job_title_id");



CREATE INDEX "idx_employees_status" ON "public"."employees" USING "btree" ("status");



CREATE INDEX "idx_employees_type" ON "public"."employees" USING "btree" ("employee_type");



CREATE INDEX "idx_financials_date" ON "public"."financials" USING "btree" ("due_date");



CREATE INDEX "idx_gosi_integration_employee_id" ON "public"."gosi_integration" USING "btree" ("employee_id");



CREATE INDEX "idx_government_integration_type" ON "public"."government_integration" USING "btree" ("system_type");



CREATE INDEX "idx_import_batches_bank_account_id" ON "public"."import_batches" USING "btree" ("bank_account_id");



CREATE INDEX "idx_import_batches_company_id" ON "public"."import_batches" USING "btree" ("company_id");



CREATE INDEX "idx_import_batches_imported_by" ON "public"."import_batches" USING "btree" ("imported_by");



CREATE INDEX "idx_integration_logs_created_at" ON "public"."integration_logs" USING "btree" ("created_at");



CREATE INDEX "idx_integration_logs_event" ON "public"."integration_logs" USING "btree" ("event");



CREATE INDEX "idx_integration_logs_integration_id" ON "public"."integration_logs" USING "btree" ("integration_id");



CREATE INDEX "idx_integration_logs_status" ON "public"."integration_logs" USING "btree" ("status");



CREATE INDEX "idx_job_titles_department_id" ON "public"."job_titles" USING "btree" ("department_id");



CREATE INDEX "idx_journal_entries_company_id" ON "public"."journal_entries" USING "btree" ("company_id");



CREATE INDEX "idx_journal_entries_created_by" ON "public"."journal_entries" USING "btree" ("created_by");



CREATE INDEX "idx_journal_entries_date" ON "public"."journal_entries" USING "btree" ("entry_date");



CREATE INDEX "idx_journal_entries_posted_by" ON "public"."journal_entries" USING "btree" ("posted_by");



CREATE INDEX "idx_journal_entry_items_journal_entry_id" ON "public"."journal_entry_items" USING "btree" ("journal_entry_id");



CREATE INDEX "idx_leaves_employee_id" ON "public"."leaves" USING "btree" ("employee_id");



CREATE INDEX "idx_leaves_status" ON "public"."leaves" USING "btree" ("status");



CREATE INDEX "idx_notif_logs_created" ON "public"."notification_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_notif_logs_recipient" ON "public"."notification_logs" USING "btree" ("recipient_user_id");



CREATE INDEX "idx_notif_logs_status" ON "public"."notification_logs" USING "btree" ("status");



CREATE INDEX "idx_notifications_status" ON "public"."notifications" USING "btree" ("status");



CREATE INDEX "idx_payroll_cycles_company_id" ON "public"."payroll_cycles" USING "btree" ("company_id");



CREATE INDEX "idx_payroll_cycles_status" ON "public"."payroll_cycles" USING "btree" ("status");



CREATE INDEX "idx_payroll_journal_entries_employee_id" ON "public"."payroll_journal_entries" USING "btree" ("employee_id");



CREATE INDEX "idx_payroll_journal_entries_journal_entry_id" ON "public"."payroll_journal_entries" USING "btree" ("journal_entry_id");



CREATE INDEX "idx_payroll_journal_entries_salary_record_id" ON "public"."payroll_journal_entries" USING "btree" ("salary_record_id");



CREATE INDEX "idx_project_employee_assignments_employee_id" ON "public"."project_employee_assignments" USING "btree" ("employee_id");



CREATE INDEX "idx_project_expenses_project_id" ON "public"."project_expenses" USING "btree" ("project_id");



CREATE INDEX "idx_project_invoices_project_id" ON "public"."project_invoices" USING "btree" ("project_id");



CREATE INDEX "idx_project_tasks_project_id" ON "public"."project_tasks" USING "btree" ("project_id");



CREATE INDEX "idx_projects_category_id" ON "public"."projects" USING "btree" ("category_id");



CREATE INDEX "idx_salary_deductions_employee" ON "public"."salary_deductions" USING "btree" ("employee_id");



CREATE INDEX "idx_salary_details_salary_id" ON "public"."salary_details" USING "btree" ("employee_salary_id");



CREATE INDEX "idx_salary_records_employee_id" ON "public"."salary_records" USING "btree" ("employee_id");



CREATE INDEX "idx_security_audit_log_created_at" ON "public"."security_audit_log" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_security_audit_log_user_id" ON "public"."security_audit_log" USING "btree" ("user_id");



CREATE INDEX "idx_system_activity_user_id" ON "public"."system_activity" USING "btree" ("user_id");



CREATE INDEX "idx_system_preferences_user_id" ON "public"."system_preferences" USING "btree" ("user_id");



CREATE INDEX "idx_tender_activities_tender" ON "public"."tender_activities" USING "btree" ("tender_id");



CREATE INDEX "idx_tenders_company" ON "public"."tenders" USING "btree" ("company_id");



CREATE INDEX "idx_tenders_deadline" ON "public"."tenders" USING "btree" ("submission_deadline");



CREATE INDEX "idx_tenders_stage" ON "public"."tenders" USING "btree" ("stage");



CREATE INDEX "idx_user_roles_company" ON "public"."user_roles" USING "btree" ("company_id");



CREATE INDEX "idx_user_roles_company_id" ON "public"."user_roles" USING "btree" ("company_id");



CREATE INDEX "idx_user_roles_user" ON "public"."user_roles" USING "btree" ("user_id");



CREATE INDEX "idx_user_roles_user_id" ON "public"."user_roles" USING "btree" ("user_id");



CREATE INDEX "idx_users_companies_company" ON "public"."users_companies" USING "btree" ("company_id");



CREATE INDEX "idx_users_companies_company_id" ON "public"."users_companies" USING "btree" ("company_id");



CREATE INDEX "idx_users_companies_user" ON "public"."users_companies" USING "btree" ("user_id");



CREATE INDEX "idx_users_companies_user_id" ON "public"."users_companies" USING "btree" ("user_id");



CREATE INDEX "internal_partner_distributions_company_idx" ON "public"."internal_partner_distributions" USING "btree" ("company_id", "created_at" DESC);



CREATE INDEX "internal_partner_payments_company_idx" ON "public"."internal_partner_payments" USING "btree" ("company_id", "internal_partner_id", "paid_date");



CREATE INDEX "internal_partner_share_changes_company_idx" ON "public"."internal_partner_share_changes" USING "btree" ("company_id", "internal_partner_id", "effective_date");



CREATE INDEX "internal_partners_company_idx" ON "public"."internal_partners" USING "btree" ("company_id", "status", "created_at");



CREATE UNIQUE INDEX "investor_links_active_partner_idx" ON "public"."investor_links" USING "btree" ("company_id", "partner_id") WHERE ("status" = 'active'::"text");



CREATE INDEX "investor_links_user_idx" ON "public"."investor_links" USING "btree" ("user_id", "status");



CREATE INDEX "invoice_lines_company_idx" ON "public"."invoice_lines" USING "btree" ("company_id");



CREATE INDEX "invoice_lines_invoice_idx" ON "public"."invoice_lines" USING "btree" ("invoice_id");



CREATE INDEX "invoice_payments_company_idx" ON "public"."invoice_payments" USING "btree" ("company_id");



CREATE UNIQUE INDEX "invoice_payments_company_key_uidx" ON "public"."invoice_payments" USING "btree" ("company_id", "idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE INDEX "invoice_payments_invoice_idx" ON "public"."invoice_payments" USING "btree" ("invoice_id");



CREATE INDEX "invoices_company_idx" ON "public"."invoices" USING "btree" ("company_id");



CREATE UNIQUE INDEX "invoices_company_key_uidx" ON "public"."invoices" USING "btree" ("company_id", "idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE INDEX "invoices_company_kind_status_idx" ON "public"."invoices" USING "btree" ("company_id", "kind", "status", "due_date");



CREATE UNIQUE INDEX "invoices_document_uuid_uidx" ON "public"."invoices" USING "btree" ("document_uuid");



CREATE INDEX "journal_entries_company_idx" ON "public"."journal_entries" USING "btree" ("company_id");



CREATE INDEX "journal_entries_company_status_date_idx" ON "public"."journal_entries" USING "btree" ("company_id", "status", "entry_date" DESC);



CREATE UNIQUE INDEX "journal_entries_source_event_unique" ON "public"."journal_entries" USING "btree" ("company_id", "source_type", "source_id", "accounting_event") WHERE (("source_type" IS NOT NULL) AND ("source_id" IS NOT NULL) AND ("accounting_event" IS NOT NULL));



CREATE INDEX "journal_entries_v2_company_idx" ON "public"."journal_entries_v2" USING "btree" ("company_id");



CREATE UNIQUE INDEX "journal_entries_v2_company_key_uidx" ON "public"."journal_entries_v2" USING "btree" ("company_id", "idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE INDEX "journal_entries_v2_status_idx" ON "public"."journal_entries_v2" USING "btree" ("status", "entry_date");



CREATE INDEX "journal_entry_items_company_idx" ON "public"."journal_entry_items" USING "btree" ("company_id");



CREATE INDEX "journal_lines_account_idx" ON "public"."journal_lines" USING "btree" ("account_id");



CREATE INDEX "journal_lines_company_idx" ON "public"."journal_lines" USING "btree" ("company_id");



CREATE INDEX "journal_lines_entry_idx" ON "public"."journal_lines" USING "btree" ("entry_id");



CREATE INDEX "leave_requests_company_idx" ON "public"."leave_requests" USING "btree" ("company_id");



CREATE INDEX "leave_requests_employee_idx" ON "public"."leave_requests" USING "btree" ("employee_id");



CREATE INDEX "leave_requests_status_idx" ON "public"."leave_requests" USING "btree" ("status", "start_date");



CREATE INDEX "notifications_company_idx" ON "public"."notifications" USING "btree" ("company_id");



CREATE INDEX "onboarding_tasks_company_idx" ON "public"."onboarding_tasks" USING "btree" ("company_id");



CREATE INDEX "onboarding_tasks_employee_idx" ON "public"."onboarding_tasks" USING "btree" ("employee_id");



CREATE INDEX "onboarding_tasks_status_idx" ON "public"."onboarding_tasks" USING "btree" ("status", "due_date");



CREATE INDEX "ownership_event_lines_company_idx" ON "public"."ownership_event_lines" USING "btree" ("company_id");



CREATE INDEX "ownership_event_lines_event_idx" ON "public"."ownership_event_lines" USING "btree" ("event_id");



CREATE INDEX "ownership_event_lines_partner_idx" ON "public"."ownership_event_lines" USING "btree" ("partner_id");



CREATE INDEX "ownership_events_company_idx" ON "public"."ownership_events" USING "btree" ("company_id", "status", "effective_date");



CREATE INDEX "ownership_events_effective_date_idx" ON "public"."ownership_events" USING "btree" ("effective_date", "created_at");



CREATE INDEX "ownership_events_status_idx" ON "public"."ownership_events" USING "btree" ("status");



CREATE INDEX "payroll_line_components_company_idx" ON "public"."payroll_line_components" USING "btree" ("company_id");



CREATE UNIQUE INDEX "payroll_line_components_line_component_uidx" ON "public"."payroll_line_components" USING "btree" ("payroll_line_id", "component_id") WHERE ("component_id" IS NOT NULL);



CREATE INDEX "payroll_line_components_line_idx" ON "public"."payroll_line_components" USING "btree" ("payroll_line_id");



CREATE INDEX "payroll_lines_company_idx" ON "public"."payroll_lines" USING "btree" ("company_id");



CREATE UNIQUE INDEX "payroll_lines_run_employee_uidx" ON "public"."payroll_lines" USING "btree" ("payroll_run_id", "employee_id");



CREATE INDEX "payroll_lines_run_idx" ON "public"."payroll_lines" USING "btree" ("payroll_run_id");



CREATE INDEX "payroll_runs_company_idx" ON "public"."payroll_runs" USING "btree" ("company_id");



CREATE INDEX "payroll_runs_company_period_idx" ON "public"."payroll_runs" USING "btree" ("company_id", "period_year", "period_month", "status");



CREATE UNIQUE INDEX "payroll_runs_period_active_uidx" ON "public"."payroll_runs" USING "btree" ("company_id", "period_year", "period_month") WHERE ("status" <> 'cancelled'::"text");



CREATE UNIQUE INDEX "payroll_runs_period_unique" ON "public"."payroll_runs" USING "btree" ("company_id", "period_year", "period_month") WHERE ("status" <> 'cancelled'::"text");



CREATE INDEX "payroll_settings_company_idx" ON "public"."payroll_settings" USING "btree" ("company_id");



CREATE INDEX "period_closings_company_idx" ON "public"."period_closings" USING "btree" ("company_id");



CREATE INDEX "period_closings_year_idx" ON "public"."period_closings" USING "btree" ("company_id", "fiscal_year");



CREATE INDEX "products_company_idx" ON "public"."products" USING "btree" ("company_id");



CREATE UNIQUE INDEX "products_company_sku_uidx" ON "public"."products" USING "btree" ("company_id", "sku") WHERE ("sku" IS NOT NULL);



CREATE INDEX "project_categories_company_idx" ON "public"."project_categories" USING "btree" ("company_id");



CREATE INDEX "project_expenses_company_idx" ON "public"."project_expenses" USING "btree" ("company_id");



CREATE INDEX "project_invoices_company_idx" ON "public"."project_invoices" USING "btree" ("company_id");



CREATE INDEX "project_tasks_company_idx" ON "public"."project_tasks" USING "btree" ("company_id");



CREATE INDEX "projects_company_idx" ON "public"."projects" USING "btree" ("company_id");



CREATE INDEX "purchase_order_items_order_idx" ON "public"."purchase_order_items" USING "btree" ("purchase_order_id");



CREATE INDEX "purchase_order_lines_po_idx" ON "public"."purchase_order_lines" USING "btree" ("purchase_order_id");



CREATE INDEX "purchase_orders_company_idx" ON "public"."purchase_orders" USING "btree" ("company_id");



CREATE UNIQUE INDEX "purchase_orders_company_number_uidx" ON "public"."purchase_orders" USING "btree" ("company_id", "number");



CREATE INDEX "purchase_orders_company_status_idx" ON "public"."purchase_orders" USING "btree" ("company_id", "status", "order_date");



CREATE UNIQUE INDEX "purchase_orders_request_uidx" ON "public"."purchase_orders" USING "btree" ("purchase_request_id") WHERE ("purchase_request_id" IS NOT NULL);



CREATE INDEX "purchase_orders_supplier_idx" ON "public"."purchase_orders" USING "btree" ("supplier_id");



CREATE UNIQUE INDEX "salary_components_absence_case_uidx" ON "public"."salary_components" USING "btree" ("company_id", "absence_case_id") WHERE ("absence_case_id" IS NOT NULL);



CREATE INDEX "salary_components_company_idx" ON "public"."salary_components" USING "btree" ("company_id", "is_active");



CREATE INDEX "salary_records_company_idx" ON "public"."salary_records" USING "btree" ("company_id");



CREATE INDEX "salon_appointments_company_starts_idx" ON "public"."salon_appointments" USING "btree" ("company_id", "starts_at") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_appointments_employee_starts_idx" ON "public"."salon_appointments" USING "btree" ("employee_id", "starts_at") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_branches_company_idx" ON "public"."salon_branches" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_customers_company_phone_idx" ON "public"."salon_customers" USING "btree" ("company_id", "phone") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_employees_company_branch_idx" ON "public"."salon_employees" USING "btree" ("company_id", "branch_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_invoice_items_company_idx" ON "public"."salon_invoice_items" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_invoice_items_invoice_idx" ON "public"."salon_invoice_items" USING "btree" ("invoice_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_invoices_company_issued_idx" ON "public"."salon_invoices" USING "btree" ("company_id", "issued_at") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_invoices_company_status_idx" ON "public"."salon_invoices" USING "btree" ("company_id", "status") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_payments_company_paid_idx" ON "public"."salon_payments" USING "btree" ("company_id", "paid_at") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_payments_invoice_idx" ON "public"."salon_payments" USING "btree" ("invoice_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "salon_services_company_idx" ON "public"."salon_services" USING "btree" ("company_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "share_classes_company_idx" ON "public"."share_classes" USING "btree" ("company_id");



CREATE INDEX "sponsorship_transfer_fees_company_idx" ON "public"."sponsorship_transfer_fees" USING "btree" ("company_id");



CREATE INDEX "stock_movements_company_idx" ON "public"."stock_movements" USING "btree" ("company_id");



CREATE INDEX "stock_movements_company_key_idx" ON "public"."stock_movements" USING "btree" ("company_id", "idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE INDEX "stock_movements_product_idx" ON "public"."stock_movements" USING "btree" ("product_id", "created_at" DESC);



CREATE INDEX "stock_movements_source_idx" ON "public"."stock_movements" USING "btree" ("source_type", "source_id");



CREATE INDEX "stock_movements_warehouse_idx" ON "public"."stock_movements" USING "btree" ("warehouse_id", "product_id");



CREATE INDEX "subscription_invoices_company_idx" ON "public"."subscription_invoices" USING "btree" ("company_id", "status", "issued_at" DESC);



CREATE INDEX "subscription_renewal_requests_company_idx" ON "public"."subscription_renewal_requests" USING "btree" ("company_id", "created_at" DESC);



CREATE INDEX "supplier_payments_company_idx" ON "public"."supplier_payments" USING "btree" ("company_id");



CREATE INDEX "supplier_payments_supplier_idx" ON "public"."supplier_payments" USING "btree" ("supplier_id");



CREATE UNIQUE INDEX "suppliers_company_code_uidx" ON "public"."suppliers" USING "btree" ("company_id", "code");



CREATE INDEX "suppliers_company_idx" ON "public"."suppliers" USING "btree" ("company_id");



CREATE INDEX "users_companies_company_idx" ON "public"."users_companies" USING "btree" ("company_id", "status", "role");



CREATE UNIQUE INDEX "users_companies_user_company_idx" ON "public"."users_companies" USING "btree" ("user_id", "company_id");



CREATE UNIQUE INDEX "warehouses_company_code_uidx" ON "public"."warehouses" USING "btree" ("company_id", "code");



CREATE INDEX "warehouses_company_idx" ON "public"."warehouses" USING "btree" ("company_id");



CREATE INDEX "work_schedules_company_idx" ON "public"."work_schedules" USING "btree" ("company_id", "is_active");



CREATE INDEX "wps_exports_company_idx" ON "public"."wps_exports" USING "btree" ("company_id");



CREATE INDEX "wps_exports_run_idx" ON "public"."wps_exports" USING "btree" ("payroll_run_id", "exported_at");



CREATE INDEX "zakat_calculations_company_idx" ON "public"."zakat_calculations" USING "btree" ("company_id");



CREATE OR REPLACE TRIGGER "absence_cases_tenant_fill" BEFORE INSERT ON "public"."absence_cases" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "absence_cases_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."absence_cases" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "accounting_events_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."accounting_events" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "accounting_periods_tenant_fill" BEFORE INSERT ON "public"."accounting_periods" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "accounting_periods_zz_guard" BEFORE INSERT OR DELETE OR UPDATE ON "public"."accounting_periods" FOR EACH ROW EXECUTE FUNCTION "public"."guard_accounting_period"();



CREATE OR REPLACE TRIGGER "accounting_periods_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."accounting_periods" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "allowance_types_tenant_fill" BEFORE INSERT ON "public"."allowance_types" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "allowance_types_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."allowance_types" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "asset_disposals_tenant_fill" BEFORE INSERT ON "public"."asset_disposals" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "asset_disposals_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."asset_disposals" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "attendance_automation_settings_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."attendance_automation_settings" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "attendance_monthly_summaries_tenant_fill" BEFORE INSERT ON "public"."attendance_monthly_summaries" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "attendance_monthly_summaries_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."attendance_monthly_summaries" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "attendance_qr_tokens_tenant_fill" BEFORE INSERT ON "public"."attendance_qr_tokens" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "attendance_qr_tokens_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."attendance_qr_tokens" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "attendance_records_tenant_fill" BEFORE INSERT ON "public"."attendance_records" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "attendance_records_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."attendance_records" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "audit_bank_transactions" AFTER INSERT OR DELETE OR UPDATE ON "public"."bank_transactions" FOR EACH ROW EXECUTE FUNCTION "public"."log_audit_trail"();



CREATE OR REPLACE TRIGGER "audit_chart_of_accounts" AFTER INSERT OR DELETE OR UPDATE ON "public"."chart_of_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."audit_chart_of_accounts_changes"();



CREATE OR REPLACE TRIGGER "audit_employees" AFTER INSERT OR DELETE OR UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."audit_trigger"();



CREATE OR REPLACE TRIGGER "audit_journal_entries" AFTER INSERT OR DELETE OR UPDATE ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."audit_journal_entries_changes"();



CREATE OR REPLACE TRIGGER "audit_log_tenant_fill" BEFORE INSERT ON "public"."audit_log" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "audit_trail_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."audit_trail" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "bank_accounts_tenant_fill" BEFORE INSERT ON "public"."bank_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "bank_accounts_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."bank_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "bank_transactions_tenant_fill" BEFORE INSERT ON "public"."bank_transactions" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "bank_transactions_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."bank_transactions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "branches_tenant_fill" BEFORE INSERT ON "public"."branches" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "branches_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."branches" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "capital_history_tenant_fill" BEFORE INSERT ON "public"."capital_history" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "capital_history_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."capital_history" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "capital_management_tenant_fill" BEFORE INSERT ON "public"."capital_management" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "capital_management_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."capital_management" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "capital_tenant_fill" BEFORE INSERT ON "public"."capital" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "capital_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."capital" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "cash_flow_tenant_fill" BEFORE INSERT ON "public"."cash_flow" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "cash_flow_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."cash_flow" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "chart_of_accounts_tenant_fill" BEFORE INSERT ON "public"."chart_of_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "chart_of_accounts_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."chart_of_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "client_categories_tenant_fill" BEFORE INSERT ON "public"."client_categories" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "client_categories_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."client_categories" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "clients_tenant_fill" BEFORE INSERT ON "public"."clients" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "clients_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."clients" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "commission_rules_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."commission_rules" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "commissions_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."commissions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "communication_settings_tenant_fill" BEFORE INSERT ON "public"."communication_settings" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "communication_settings_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."communication_settings" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "companies_seed_chart" AFTER INSERT ON "public"."companies" FOR EACH ROW EXECUTE FUNCTION "public"."trg_seed_chart"();



CREATE OR REPLACE TRIGGER "companies_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_row_writable"();



CREATE OR REPLACE TRIGGER "company_documents_tenant_fill" BEFORE INSERT ON "public"."company_documents" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "company_documents_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."company_documents" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "company_partners_tenant_fill" BEFORE INSERT ON "public"."company_partners" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "company_partners_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."company_partners" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "crm_activities_tenant_fill" BEFORE INSERT ON "public"."crm_activities" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "crm_activities_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."crm_activities" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "crm_opportunities_tenant_fill" BEFORE INSERT ON "public"."crm_opportunities" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "crm_opportunities_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."crm_opportunities" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "crm_quote_lines_tenant_fill" BEFORE INSERT ON "public"."crm_quote_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "crm_quote_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."crm_quote_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "crm_quotes_tenant_fill" BEFORE INSERT ON "public"."crm_quotes" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "crm_quotes_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."crm_quotes" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "data_sync_log_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."data_sync_log" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "departments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."departments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "depreciation_entries_tenant_fill" BEFORE INSERT ON "public"."depreciation_entries" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "depreciation_entries_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."depreciation_entries" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_component_assignments_tenant_fill" BEFORE INSERT ON "public"."employee_component_assignments" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "employee_component_assignments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_component_assignments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_documents_tenant_fill" BEFORE INSERT ON "public"."employee_documents" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "employee_documents_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_documents" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_leave_balances_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_leave_balances" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_salaries_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_salaries" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_salary_structures_tenant_fill" BEFORE INSERT ON "public"."employee_salary_structures" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "employee_salary_structures_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_salary_structures" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employee_schedules_tenant_fill" BEFORE INSERT ON "public"."employee_schedules" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "employee_schedules_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employee_schedules" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "employees_subscription_limit" BEFORE INSERT ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_subscription_limit"('employees');



CREATE OR REPLACE TRIGGER "employees_tenant_fill" BEFORE INSERT ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "employees_zz_agreement_limit" BEFORE INSERT OR UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_agreement_limit"('employees');



CREATE OR REPLACE TRIGGER "employees_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "end_of_service_calculations_tenant_fill" BEFORE INSERT ON "public"."end_of_service_calculations" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "end_of_service_calculations_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."end_of_service_calculations" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "establishment_conversions_tenant_fill" BEFORE INSERT ON "public"."establishment_conversions" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "establishment_conversions_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."establishment_conversions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "financials_tenant_fill" BEFORE INSERT ON "public"."financials" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "financials_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."financials" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "fixed_assets_tenant_fill" BEFORE INSERT ON "public"."fixed_assets" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "fixed_assets_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."fixed_assets" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "goods_receipt_lines_tenant_fill" BEFORE INSERT ON "public"."goods_receipt_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "goods_receipt_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."goods_receipt_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "goods_receipts_tenant_fill" BEFORE INSERT ON "public"."goods_receipts" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "goods_receipts_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."goods_receipts" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "government_fees_tenant_fill" BEFORE INSERT ON "public"."government_fees" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "government_fees_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."government_fees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "import_batches_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."import_batches" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "internal_partner_distributions_tenant_fill" BEFORE INSERT ON "public"."internal_partner_distributions" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "internal_partner_distributions_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."internal_partner_distributions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "internal_partner_payments_tenant_fill" BEFORE INSERT ON "public"."internal_partner_payments" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "internal_partner_payments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."internal_partner_payments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "internal_partner_share_changes_tenant_fill" BEFORE INSERT ON "public"."internal_partner_share_changes" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "internal_partner_share_changes_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."internal_partner_share_changes" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "internal_partners_tenant_fill" BEFORE INSERT ON "public"."internal_partners" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "internal_partners_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."internal_partners" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "investor_links_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."investor_links" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "invoice_lines_tenant_fill" BEFORE INSERT ON "public"."invoice_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "invoice_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."invoice_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "invoice_payments_tenant_fill" BEFORE INSERT ON "public"."invoice_payments" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "invoice_payments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."invoice_payments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "invoices_guard_phase4" BEFORE INSERT OR UPDATE ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."invoices_guard_phase4"();



CREATE OR REPLACE TRIGGER "invoices_subscription_limit" BEFORE INSERT ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."guard_subscription_limit"('invoices');



CREATE OR REPLACE TRIGGER "invoices_tenant_fill" BEFORE INSERT ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "invoices_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "job_titles_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."job_titles" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "journal_entries_tenant_fill" BEFORE INSERT ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "journal_entries_v2_tenant_fill" BEFORE INSERT ON "public"."journal_entries_v2" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "journal_entries_v2_zz_guard" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entries_v2" FOR EACH ROW EXECUTE FUNCTION "public"."guard_journal_entry_v2"();



CREATE OR REPLACE TRIGGER "journal_entries_v2_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entries_v2" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "journal_entries_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "journal_entry_items_tenant_fill" BEFORE INSERT ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "journal_entry_items_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "journal_lines_tenant_fill" BEFORE INSERT ON "public"."journal_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "journal_lines_zz_guard" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_journal_line"();



CREATE OR REPLACE TRIGGER "journal_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "leave_requests_tenant_fill" BEFORE INSERT ON "public"."leave_requests" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "leave_requests_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."leave_requests" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "leaves_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "log_employees_activity" AFTER INSERT OR DELETE OR UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."log_system_activity"();



CREATE OR REPLACE TRIGGER "new_employee_setup" AFTER INSERT ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."setup_new_employee"();



CREATE OR REPLACE TRIGGER "notification_logs_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."notification_logs" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "notification_outbox_tenant_fill" BEFORE INSERT ON "public"."notification_outbox" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "notification_outbox_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."notification_outbox" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "notifications_tenant_fill" BEFORE INSERT ON "public"."notifications" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "notifications_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."notifications" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "on_employee_salary_change" AFTER UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_update_employee_salary"();



CREATE OR REPLACE TRIGGER "on_leave_status_change" AFTER UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_leave_balance_update"();



CREATE OR REPLACE TRIGGER "on_salary_approval" AFTER UPDATE ON "public"."employee_salaries" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_payroll_to_finance"();



CREATE OR REPLACE TRIGGER "onboarding_tasks_tenant_fill" BEFORE INSERT ON "public"."onboarding_tasks" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "onboarding_tasks_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."onboarding_tasks" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "ownership_event_lines_tenant_fill" BEFORE INSERT ON "public"."ownership_event_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "ownership_event_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."ownership_event_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "ownership_events_tenant_fill" BEFORE INSERT ON "public"."ownership_events" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "ownership_events_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."ownership_events" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "payroll_absence_once_guard" BEFORE INSERT ON "public"."payroll_line_components" FOR EACH ROW EXECUTE FUNCTION "public"."payroll_absence_once_guard"();



CREATE OR REPLACE TRIGGER "payroll_cycles_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."payroll_cycles" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "payroll_line_components_tenant_fill" BEFORE INSERT ON "public"."payroll_line_components" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "payroll_line_components_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."payroll_line_components" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "payroll_lines_tenant_fill" BEFORE INSERT ON "public"."payroll_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "payroll_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."payroll_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "payroll_runs_tenant_fill" BEFORE INSERT ON "public"."payroll_runs" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "payroll_runs_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."payroll_runs" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "payroll_settings_tenant_fill" BEFORE INSERT ON "public"."payroll_settings" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "payroll_settings_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."payroll_settings" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "period_closings_tenant_fill" BEFORE INSERT ON "public"."period_closings" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "period_closings_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."period_closings" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "permission_grants_tenant_fill" BEFORE INSERT ON "public"."permission_grants" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "permission_grants_zz_guard" BEFORE INSERT OR UPDATE ON "public"."permission_grants" FOR EACH ROW EXECUTE FUNCTION "public"."guard_permission_grant"();



CREATE OR REPLACE TRIGGER "permission_grants_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."permission_grants" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "policy_references_tenant_fill" BEFORE INSERT ON "public"."policy_references" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "policy_references_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."policy_references" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "products_sync_name" BEFORE INSERT OR UPDATE ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."products_sync_name"();



CREATE OR REPLACE TRIGGER "products_tenant_fill" BEFORE INSERT ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "products_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "project_categories_tenant_fill" BEFORE INSERT ON "public"."project_categories" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "project_categories_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."project_categories" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "project_expenses_tenant_fill" BEFORE INSERT ON "public"."project_expenses" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "project_expenses_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."project_expenses" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "project_invoices_tenant_fill" BEFORE INSERT ON "public"."project_invoices" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "project_invoices_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."project_invoices" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "project_records_tenant_fill" BEFORE INSERT ON "public"."project_records" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "project_records_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."project_records" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "project_tasks_tenant_fill" BEFORE INSERT ON "public"."project_tasks" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "project_tasks_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."project_tasks" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "projects_tenant_fill" BEFORE INSERT ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "projects_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "purchase_order_items_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."purchase_order_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "purchase_order_lines_tenant_fill" BEFORE INSERT ON "public"."purchase_order_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "purchase_order_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."purchase_order_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "purchase_orders_tenant_fill" BEFORE INSERT ON "public"."purchase_orders" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "purchase_orders_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."purchase_orders" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "purchase_request_lines_tenant_fill" BEFORE INSERT ON "public"."purchase_request_lines" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "purchase_request_lines_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."purchase_request_lines" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "purchase_requests_tenant_fill" BEFORE INSERT ON "public"."purchase_requests" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "purchase_requests_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."purchase_requests" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "role_permissions_tenant_fill" BEFORE INSERT ON "public"."role_permissions" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "role_permissions_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."role_permissions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salary_components_tenant_fill" BEFORE INSERT ON "public"."salary_components" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salary_components_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salary_components" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salary_record_processing" AFTER INSERT OR UPDATE ON "public"."salary_records" FOR EACH ROW EXECUTE FUNCTION "public"."process_salary_record"();



CREATE OR REPLACE TRIGGER "salary_records_tenant_fill" BEFORE INSERT ON "public"."salary_records" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salary_records_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salary_records" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_appointments_tenant_fill" BEFORE INSERT ON "public"."salon_appointments" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_appointments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_appointments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_branches_tenant_fill" BEFORE INSERT ON "public"."salon_branches" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_branches_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_branches" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_customers_tenant_fill" BEFORE INSERT ON "public"."salon_customers" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_customers_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_customers" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_employees_tenant_fill" BEFORE INSERT ON "public"."salon_employees" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_employees_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_employees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_invoice_items_tenant_fill" BEFORE INSERT ON "public"."salon_invoice_items" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_invoice_items_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_invoice_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_invoices_tenant_fill" BEFORE INSERT ON "public"."salon_invoices" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_invoices_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_invoices" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_payments_tenant_fill" BEFORE INSERT ON "public"."salon_payments" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_payments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_payments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "salon_services_tenant_fill" BEFORE INSERT ON "public"."salon_services" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "salon_services_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."salon_services" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."departments" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."employee_leave_balances" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."employee_salaries" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."job_titles" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."payroll_cycles" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "set_updated_at" BEFORE UPDATE ON "public"."salary_components" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "share_classes_tenant_fill" BEFORE INSERT ON "public"."share_classes" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "share_classes_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."share_classes" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "sponsorship_transfer_fees_tenant_fill" BEFORE INSERT ON "public"."sponsorship_transfer_fees" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "sponsorship_transfer_fees_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."sponsorship_transfer_fees" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "stock_movements_guard_phase4" BEFORE INSERT ON "public"."stock_movements" FOR EACH ROW EXECUTE FUNCTION "public"."stock_movements_guard_phase4"();



CREATE OR REPLACE TRIGGER "stock_movements_sync_type" BEFORE INSERT OR UPDATE ON "public"."stock_movements" FOR EACH ROW EXECUTE FUNCTION "public"."stock_movements_sync_type"();



CREATE OR REPLACE TRIGGER "stock_movements_tenant_fill" BEFORE INSERT ON "public"."stock_movements" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "stock_movements_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."stock_movements" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "supplier_payments_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."supplier_payments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "suppliers_tenant_fill" BEFORE INSERT ON "public"."suppliers" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "suppliers_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."suppliers" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "tenders_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."tenders" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "trg_assert_journal_item_account_scope" BEFORE INSERT OR UPDATE OF "journal_entry_id", "account_id" ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."assert_journal_item_account_scope"();



CREATE OR REPLACE TRIGGER "trg_att_auto_updated" BEFORE UPDATE ON "public"."attendance_automation_settings" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_audit_journal_entries" AFTER INSERT OR DELETE OR UPDATE ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."audit_journal_entries_changes"();



CREATE OR REPLACE TRIGGER "trg_bank_accounts_updated_at" BEFORE UPDATE ON "public"."bank_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_chart_of_accounts_updated_at" BEFORE UPDATE ON "public"."chart_of_accounts" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_commission_rules_updated" BEFORE UPDATE ON "public"."commission_rules" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_commissions_updated" BEFORE UPDATE ON "public"."commissions" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_companies_updated_at" BEFORE UPDATE ON "public"."companies" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_je_balance_on_post" BEFORE INSERT OR UPDATE OF "status" ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."enforce_posted_entry_balance"();



CREATE OR REPLACE TRIGGER "trg_je_defaults" BEFORE INSERT ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."set_journal_entry_defaults"();



CREATE OR REPLACE TRIGGER "trg_je_protect" BEFORE DELETE OR UPDATE ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."protect_posted_journal_entries"();



CREATE OR REPLACE TRIGGER "trg_jei_account_number" BEFORE INSERT OR UPDATE OF "account_id" ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."sync_journal_item_account_number"();



CREATE OR REPLACE TRIGGER "trg_jei_protect" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."protect_posted_journal_items"();



CREATE OR REPLACE TRIGGER "trg_jei_recalc_totals" AFTER INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."validate_journal_entry_on_item_change"();



CREATE OR REPLACE TRIGGER "trg_job_titles_updated_at" BEFORE UPDATE ON "public"."job_titles" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_leave_balance" AFTER UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_leave_balance_update"();



CREATE OR REPLACE TRIGGER "trg_leaves_updated_at" BEFORE UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_payroll_cycles_updated_at" BEFORE UPDATE ON "public"."payroll_cycles" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_protect_posted_journal_entries" BEFORE DELETE OR UPDATE ON "public"."journal_entries" FOR EACH ROW EXECUTE FUNCTION "public"."protect_posted_journal_entry"();



CREATE OR REPLACE TRIGGER "trg_protect_posted_journal_items" BEFORE INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."protect_posted_journal_item"();



CREATE OR REPLACE TRIGGER "trg_salary_record_process" AFTER UPDATE ON "public"."salary_records" FOR EACH ROW EXECUTE FUNCTION "public"."process_salary_record"();



CREATE OR REPLACE TRIGGER "trg_tender_stage" BEFORE UPDATE ON "public"."tenders" FOR EACH ROW EXECUTE FUNCTION "public"."handle_tender_stage_change"();



CREATE OR REPLACE TRIGGER "trg_tender_stage_change" BEFORE UPDATE ON "public"."tenders" FOR EACH ROW EXECUTE FUNCTION "public"."handle_tender_stage_change"();



CREATE OR REPLACE TRIGGER "trg_tenders_updated" BEFORE UPDATE ON "public"."tenders" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_tenders_updated_at" BEFORE UPDATE ON "public"."tenders" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_set_updated_at"();



CREATE OR REPLACE TRIGGER "trigger_leave_balance" AFTER INSERT OR UPDATE ON "public"."leaves" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_leave_balance_update"();



CREATE OR REPLACE TRIGGER "trigger_update_api_integrations_updated_at" BEFORE UPDATE ON "public"."api_integrations" FOR EACH ROW EXECUTE FUNCTION "public"."update_api_integrations_updated_at"();



CREATE OR REPLACE TRIGGER "update_entry_totals" AFTER INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."validate_journal_entry_balance"();



CREATE OR REPLACE TRIGGER "update_journal_entry_totals" AFTER INSERT OR DELETE OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."validate_journal_entry_on_item_change"();



CREATE OR REPLACE TRIGGER "user_roles_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."user_roles" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "users_companies_not_investor" BEFORE INSERT OR UPDATE ON "public"."users_companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_membership_not_investor"();



CREATE OR REPLACE TRIGGER "users_companies_subscription_limit" BEFORE INSERT ON "public"."users_companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_subscription_limit"('users');



CREATE OR REPLACE TRIGGER "users_companies_zz_agreement_limit" BEFORE INSERT OR UPDATE ON "public"."users_companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_agreement_limit"('login_users');



CREATE OR REPLACE TRIGGER "users_companies_zz_roles_guard" BEFORE INSERT OR DELETE OR UPDATE ON "public"."users_companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_membership_roles"();



CREATE OR REPLACE TRIGGER "users_companies_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."users_companies" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "validate_entry_balance" AFTER INSERT OR UPDATE ON "public"."journal_entry_items" FOR EACH ROW EXECUTE FUNCTION "public"."validate_journal_entry_balance"();



CREATE OR REPLACE TRIGGER "warehouses_tenant_fill" BEFORE INSERT ON "public"."warehouses" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "warehouses_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."warehouses" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "work_schedules_tenant_fill" BEFORE INSERT ON "public"."work_schedules" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "work_schedules_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."work_schedules" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "wps_exports_tenant_fill" BEFORE INSERT ON "public"."wps_exports" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "wps_exports_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."wps_exports" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



CREATE OR REPLACE TRIGGER "zakat_calculations_tenant_fill" BEFORE INSERT ON "public"."zakat_calculations" FOR EACH ROW EXECUTE FUNCTION "public"."tenant_fill_company_id"();



CREATE OR REPLACE TRIGGER "zakat_calculations_zz_subscription_lock" BEFORE INSERT OR DELETE OR UPDATE ON "public"."zakat_calculations" FOR EACH ROW EXECUTE FUNCTION "public"."guard_company_writable"();



ALTER TABLE ONLY "public"."absence_cases"
    ADD CONSTRAINT "absence_cases_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."absence_cases"
    ADD CONSTRAINT "absence_cases_outbox_id_fkey" FOREIGN KEY ("outbox_id") REFERENCES "public"."notification_outbox"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."accounting_events"
    ADD CONSTRAINT "accounting_events_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_locked_by_fkey" FOREIGN KEY ("locked_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."accounting_periods"
    ADD CONSTRAINT "accounting_periods_reopened_by_fkey" FOREIGN KEY ("reopened_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."accounting_transactions"
    ADD CONSTRAINT "accounting_transactions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."chart_of_accounts"("id");



ALTER TABLE ONLY "public"."accounting_transactions"
    ADD CONSTRAINT "accounting_transactions_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."agreement_change_requests"
    ADD CONSTRAINT "agreement_change_requests_agreement_fk" FOREIGN KEY ("agreement_id") REFERENCES "public"."company_agreements"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."agreement_change_requests"
    ADD CONSTRAINT "agreement_change_requests_company_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."allowance_types"
    ADD CONSTRAINT "allowance_types_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "public"."fixed_assets"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_cash_account_id_fkey" FOREIGN KEY ("cash_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_gain_account_id_fkey" FOREIGN KEY ("gain_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."asset_disposals"
    ADD CONSTRAINT "asset_disposals_loss_account_id_fkey" FOREIGN KEY ("loss_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_automation_settings"
    ADD CONSTRAINT "attendance_automation_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."attendance_files"
    ADD CONSTRAINT "attendance_files_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_generated_by_fkey" FOREIGN KEY ("generated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_monthly_summaries"
    ADD CONSTRAINT "attendance_monthly_summaries_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "public"."work_schedules"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_qr_tokens"
    ADD CONSTRAINT "attendance_qr_tokens_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_qr_tokens"
    ADD CONSTRAINT "attendance_qr_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."attendance_qr_tokens"
    ADD CONSTRAINT "attendance_qr_tokens_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."attendance_records"
    ADD CONSTRAINT "attendance_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."audit_log"
    ADD CONSTRAINT "audit_log_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."audit_trail"
    ADD CONSTRAINT "audit_trail_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."audit_trail"
    ADD CONSTRAINT "audit_trail_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."bank_accounts"
    ADD CONSTRAINT "bank_accounts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."chart_of_accounts"("id");



ALTER TABLE ONLY "public"."bank_accounts"
    ADD CONSTRAINT "bank_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."bank_accounts"
    ADD CONSTRAINT "bank_accounts_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "public"."chart_of_accounts"("id");



ALTER TABLE ONLY "public"."bank_transactions"
    ADD CONSTRAINT "bank_transactions_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."bank_transactions"
    ADD CONSTRAINT "bank_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."bank_transactions"
    ADD CONSTRAINT "bank_transactions_matched_journal_entry_id_fkey" FOREIGN KEY ("matched_journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."business_goals"
    ADD CONSTRAINT "business_goals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."capital"
    ADD CONSTRAINT "capital_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."capital_history"
    ADD CONSTRAINT "capital_history_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."capital_management"
    ADD CONSTRAINT "capital_management_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."cash_flow"
    ADD CONSTRAINT "cash_flow_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."chart_of_accounts"
    ADD CONSTRAINT "chart_of_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."chart_of_accounts"
    ADD CONSTRAINT "chart_of_accounts_parent_account_id_fkey" FOREIGN KEY ("parent_account_id") REFERENCES "public"."chart_of_accounts"("id");



ALTER TABLE ONLY "public"."client_categories"
    ADD CONSTRAINT "client_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."client_categories"("id");



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."commission_rules"
    ADD CONSTRAINT "commission_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."commissions"
    ADD CONSTRAINT "commissions_commission_rule_id_fkey" FOREIGN KEY ("commission_rule_id") REFERENCES "public"."commission_rules"("id");



ALTER TABLE ONLY "public"."commissions"
    ADD CONSTRAINT "commissions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."communication_settings"
    ADD CONSTRAINT "communication_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_agreements"
    ADD CONSTRAINT "company_agreements_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."company_agreements"
    ADD CONSTRAINT "company_agreements_company_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_documents"
    ADD CONSTRAINT "company_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_entitlements"
    ADD CONSTRAINT "company_entitlements_agreement_fk" FOREIGN KEY ("agreement_id") REFERENCES "public"."company_agreements"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_entitlements"
    ADD CONSTRAINT "company_entitlements_company_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_subscriptions"
    ADD CONSTRAINT "company_subscriptions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."company_subscriptions"
    ADD CONSTRAINT "company_subscriptions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."company_subscriptions"
    ADD CONSTRAINT "company_subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_activities"
    ADD CONSTRAINT "crm_activities_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_activities"
    ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_activities"
    ADD CONSTRAINT "crm_activities_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."crm_activities"
    ADD CONSTRAINT "crm_activities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "public"."crm_opportunities"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_opportunities"
    ADD CONSTRAINT "crm_opportunities_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_opportunities"
    ADD CONSTRAINT "crm_opportunities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_opportunities"
    ADD CONSTRAINT "crm_opportunities_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."crm_opportunities"
    ADD CONSTRAINT "crm_opportunities_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."crm_quote_lines"
    ADD CONSTRAINT "crm_quote_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quote_lines"
    ADD CONSTRAINT "crm_quote_lines_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "public"."crm_quotes"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_converted_invoice_id_fkey" FOREIGN KEY ("converted_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_converted_project_id_fkey" FOREIGN KEY ("converted_project_id") REFERENCES "public"."projects"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."crm_quotes"
    ADD CONSTRAINT "crm_quotes_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "public"."crm_opportunities"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."custom_permissions"
    ADD CONSTRAINT "custom_permissions_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."custom_permissions"
    ADD CONSTRAINT "custom_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."data_export_log"
    ADD CONSTRAINT "data_export_log_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."data_sync_log"
    ADD CONSTRAINT "data_sync_log_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."departments"
    ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."departments"
    ADD CONSTRAINT "departments_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "public"."employees"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."departments"
    ADD CONSTRAINT "departments_parent_department_id_fkey" FOREIGN KEY ("parent_department_id") REFERENCES "public"."departments"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "public"."fixed_assets"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."depreciation_entries"
    ADD CONSTRAINT "depreciation_entries_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_accounts"
    ADD CONSTRAINT "employee_accounts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_benefits"
    ADD CONSTRAINT "employee_benefits_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_component_assignments"
    ADD CONSTRAINT "employee_component_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_component_assignments"
    ADD CONSTRAINT "employee_component_assignments_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "public"."salary_components"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_component_assignments"
    ADD CONSTRAINT "employee_component_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_documents"
    ADD CONSTRAINT "employee_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_documents"
    ADD CONSTRAINT "employee_documents_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_incentives"
    ADD CONSTRAINT "employee_incentives_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_incentives"
    ADD CONSTRAINT "employee_incentives_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."employee_leave_balances"
    ADD CONSTRAINT "employee_leave_balances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_leave_balances"
    ADD CONSTRAINT "employee_leave_balances_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_performance"
    ADD CONSTRAINT "employee_performance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employee_salaries"
    ADD CONSTRAINT "employee_salaries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_salaries"
    ADD CONSTRAINT "employee_salaries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_salaries"
    ADD CONSTRAINT "employee_salaries_payroll_cycle_id_fkey" FOREIGN KEY ("payroll_cycle_id") REFERENCES "public"."payroll_cycles"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_salary_structures"
    ADD CONSTRAINT "employee_salary_structures_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_salary_structures"
    ADD CONSTRAINT "employee_salary_structures_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."employee_salary_structures"
    ADD CONSTRAINT "employee_salary_structures_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_schedules"
    ADD CONSTRAINT "employee_schedules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_schedules"
    ADD CONSTRAINT "employee_schedules_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_schedules"
    ADD CONSTRAINT "employee_schedules_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "public"."work_schedules"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employee_violations"
    ADD CONSTRAINT "employee_violations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_job_title_id_fkey" FOREIGN KEY ("job_title_id") REFERENCES "public"."job_titles"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "public"."employees"("id") ON UPDATE CASCADE ON DELETE SET NULL;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_accrual_journal_entry_id_fkey" FOREIGN KEY ("accrual_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."end_of_service_calculations"
    ADD CONSTRAINT "end_of_service_calculations_payment_journal_entry_id_fkey" FOREIGN KEY ("payment_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."establishment_conversions"
    ADD CONSTRAINT "establishment_conversions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."financials"
    ADD CONSTRAINT "financials_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_accumulated_account_id_fkey" FOREIGN KEY ("accumulated_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_asset_account_id_fkey" FOREIGN KEY ("asset_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_payable_account_id_fkey" FOREIGN KEY ("payable_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."fixed_assets"
    ADD CONSTRAINT "fixed_assets_purchase_journal_entry_id_fkey" FOREIGN KEY ("purchase_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipt_lines"
    ADD CONSTRAINT "goods_receipt_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipt_lines"
    ADD CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "public"."goods_receipts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."goods_receipt_lines"
    ADD CONSTRAINT "goods_receipt_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipt_lines"
    ADD CONSTRAINT "goods_receipt_lines_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "public"."purchase_order_lines"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."goods_receipts"
    ADD CONSTRAINT "goods_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."gosi_integration"
    ADD CONSTRAINT "gosi_integration_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."government_fees"
    ADD CONSTRAINT "government_fees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id");



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_imported_by_fkey" FOREIGN KEY ("imported_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."integration_logs"
    ADD CONSTRAINT "integration_logs_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "public"."api_integrations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."internal_partner_distributions"
    ADD CONSTRAINT "internal_partner_distributions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."internal_partner_distributions"
    ADD CONSTRAINT "internal_partner_distributions_internal_partner_id_fkey" FOREIGN KEY ("internal_partner_id") REFERENCES "public"."internal_partners"("id");



ALTER TABLE ONLY "public"."internal_partner_payments"
    ADD CONSTRAINT "internal_partner_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."internal_partner_payments"
    ADD CONSTRAINT "internal_partner_payments_internal_partner_id_fkey" FOREIGN KEY ("internal_partner_id") REFERENCES "public"."internal_partners"("id");



ALTER TABLE ONLY "public"."internal_partner_share_changes"
    ADD CONSTRAINT "internal_partner_share_changes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."internal_partner_share_changes"
    ADD CONSTRAINT "internal_partner_share_changes_internal_partner_id_fkey" FOREIGN KEY ("internal_partner_id") REFERENCES "public"."internal_partners"("id");



ALTER TABLE ONLY "public"."internal_partners"
    ADD CONSTRAINT "internal_partners_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."company_partners"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."investor_links"
    ADD CONSTRAINT "investor_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "public"."purchase_order_lines"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_lines"
    ADD CONSTRAINT "invoice_lines_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_payments"
    ADD CONSTRAINT "invoice_payments_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_original_invoice_id_fkey" FOREIGN KEY ("original_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_receivable_payable_account_id_fkey" FOREIGN KEY ("receivable_payable_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_revenue_expense_account_id_fkey" FOREIGN KEY ("revenue_expense_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_stock_journal_entry_id_fkey" FOREIGN KEY ("stock_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_vat_account_id_fkey" FOREIGN KEY ("vat_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."job_titles"
    ADD CONSTRAINT "job_titles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."job_titles"
    ADD CONSTRAINT "job_titles_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entries"
    ADD CONSTRAINT "journal_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."journal_entries"
    ADD CONSTRAINT "journal_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."journal_entries"
    ADD CONSTRAINT "journal_entries_posted_by_fkey" FOREIGN KEY ("posted_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."journal_entries"
    ADD CONSTRAINT "journal_entries_reversal_of_journal_entry_id_fkey" FOREIGN KEY ("reversal_of_journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_posted_by_fkey" FOREIGN KEY ("posted_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_reversal_of_fkey" FOREIGN KEY ("reversal_of") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entries_v2"
    ADD CONSTRAINT "journal_entries_v2_reversed_by_fkey" FOREIGN KEY ("reversed_by") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entry_items"
    ADD CONSTRAINT "journal_entry_items_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entry_items"
    ADD CONSTRAINT "journal_entry_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_entry_items"
    ADD CONSTRAINT "journal_entry_items_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."journal_lines"
    ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_lines"
    ADD CONSTRAINT "journal_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."journal_lines"
    ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."leave_requests"
    ADD CONSTRAINT "leave_requests_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."leave_requests"
    ADD CONSTRAINT "leave_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."leave_requests"
    ADD CONSTRAINT "leave_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."leaves"
    ADD CONSTRAINT "leaves_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."leaves"
    ADD CONSTRAINT "leaves_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."notification_outbox"
    ADD CONSTRAINT "notification_outbox_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."onboarding_tasks"
    ADD CONSTRAINT "onboarding_tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."onboarding_tasks"
    ADD CONSTRAINT "onboarding_tasks_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ownership_event_lines"
    ADD CONSTRAINT "ownership_event_lines_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ownership_events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ownership_event_lines"
    ADD CONSTRAINT "ownership_event_lines_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."company_partners"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_corrects_event_id_fkey" FOREIGN KEY ("corrects_event_id") REFERENCES "public"."ownership_events"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ownership_events"
    ADD CONSTRAINT "ownership_events_share_class_id_fkey" FOREIGN KEY ("share_class_id") REFERENCES "public"."share_classes"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_cycles"
    ADD CONSTRAINT "payroll_cycles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_journal_entries"
    ADD CONSTRAINT "payroll_journal_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payroll_journal_entries"
    ADD CONSTRAINT "payroll_journal_entries_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id");



ALTER TABLE ONLY "public"."payroll_journal_entries"
    ADD CONSTRAINT "payroll_journal_entries_salary_record_id_fkey" FOREIGN KEY ("salary_record_id") REFERENCES "public"."salary_records"("id");



ALTER TABLE ONLY "public"."payroll_line_components"
    ADD CONSTRAINT "payroll_line_components_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_line_components"
    ADD CONSTRAINT "payroll_line_components_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "public"."salary_components"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_line_components"
    ADD CONSTRAINT "payroll_line_components_payroll_line_id_fkey" FOREIGN KEY ("payroll_line_id") REFERENCES "public"."payroll_lines"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_attendance_summary_id_fkey" FOREIGN KEY ("attendance_summary_id") REFERENCES "public"."attendance_monthly_summaries"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_lines"
    ADD CONSTRAINT "payroll_lines_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_accrual_journal_entry_id_fkey" FOREIGN KEY ("accrual_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_deductions_payable_account_id_fkey" FOREIGN KEY ("deductions_payable_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_gosi_payable_account_id_fkey" FOREIGN KEY ("gosi_payable_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_gosi_payment_journal_entry_id_fkey" FOREIGN KEY ("gosi_payment_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_payable_account_id_fkey" FOREIGN KEY ("payable_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_payment_journal_entry_id_fkey" FOREIGN KEY ("payment_journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."payroll_runs"
    ADD CONSTRAINT "payroll_runs_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payroll_settings"
    ADD CONSTRAINT "payroll_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "public"."accounting_periods"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."period_closings"
    ADD CONSTRAINT "period_closings_retained_earnings_account_id_fkey" FOREIGN KEY ("retained_earnings_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."permission_grants"
    ADD CONSTRAINT "permission_grants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."platform_audit_log"
    ADD CONSTRAINT "platform_audit_log_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."platform_owners"
    ADD CONSTRAINT "platform_owners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."policy_references"
    ADD CONSTRAINT "policy_references_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_cogs_account_id_fkey" FOREIGN KEY ("cogs_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_inventory_account_id_fkey" FOREIGN KEY ("inventory_account_id") REFERENCES "public"."chart_of_accounts"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."project_categories"
    ADD CONSTRAINT "project_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."project_employee_assignments"
    ADD CONSTRAINT "project_employee_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_employee_assignments"
    ADD CONSTRAINT "project_employee_assignments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_expenses"
    ADD CONSTRAINT "project_expenses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."project_expenses"
    ADD CONSTRAINT "project_expenses_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_invoices"
    ADD CONSTRAINT "project_invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."project_invoices"
    ADD CONSTRAINT "project_invoices_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_records"
    ADD CONSTRAINT "project_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."project_records"
    ADD CONSTRAINT "project_records_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_tasks"
    ADD CONSTRAINT "project_tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."project_tasks"
    ADD CONSTRAINT "project_tasks_depends_on_fkey" FOREIGN KEY ("depends_on") REFERENCES "public"."project_tasks"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."project_tasks"
    ADD CONSTRAINT "project_tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."project_categories"("id");



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_order_items"
    ADD CONSTRAINT "purchase_order_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_order_items"
    ADD CONSTRAINT "purchase_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."purchase_order_items"
    ADD CONSTRAINT "purchase_order_items_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_order_lines"
    ADD CONSTRAINT "purchase_order_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_order_lines"
    ADD CONSTRAINT "purchase_order_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_order_lines"
    ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "public"."purchase_requests"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."purchase_orders"
    ADD CONSTRAINT "purchase_orders_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_request_lines"
    ADD CONSTRAINT "purchase_request_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_request_lines"
    ADD CONSTRAINT "purchase_request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."purchase_requests"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."purchase_requests"
    ADD CONSTRAINT "purchase_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."role_permissions"
    ADD CONSTRAINT "role_permissions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_components"
    ADD CONSTRAINT "salary_components_absence_case_id_fkey" FOREIGN KEY ("absence_case_id") REFERENCES "public"."absence_cases"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_components"
    ADD CONSTRAINT "salary_components_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."chart_of_accounts"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_components"
    ADD CONSTRAINT "salary_components_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_deductions"
    ADD CONSTRAINT "salary_deductions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."salary_details"
    ADD CONSTRAINT "salary_details_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "public"."salary_components"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_details"
    ADD CONSTRAINT "salary_details_employee_salary_id_fkey" FOREIGN KEY ("employee_salary_id") REFERENCES "public"."employee_salaries"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."salary_records"
    ADD CONSTRAINT "salary_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."salary_records"
    ADD CONSTRAINT "salary_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."salon_appointments"
    ADD CONSTRAINT "salon_appointments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "public"."salon_branches"("id");



ALTER TABLE ONLY "public"."salon_appointments"
    ADD CONSTRAINT "salon_appointments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."salon_customers"("id");



ALTER TABLE ONLY "public"."salon_appointments"
    ADD CONSTRAINT "salon_appointments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."salon_employees"("id");



ALTER TABLE ONLY "public"."salon_appointments"
    ADD CONSTRAINT "salon_appointments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "public"."salon_services"("id");



ALTER TABLE ONLY "public"."salon_employees"
    ADD CONSTRAINT "salon_employees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "public"."salon_branches"("id");



ALTER TABLE ONLY "public"."salon_invoice_items"
    ADD CONSTRAINT "salon_invoice_items_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."salon_employees"("id");



ALTER TABLE ONLY "public"."salon_invoice_items"
    ADD CONSTRAINT "salon_invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "public"."salon_invoices"("id");



ALTER TABLE ONLY "public"."salon_invoice_items"
    ADD CONSTRAINT "salon_invoice_items_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "public"."salon_services"("id");



ALTER TABLE ONLY "public"."salon_invoices"
    ADD CONSTRAINT "salon_invoices_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "public"."salon_appointments"("id");



ALTER TABLE ONLY "public"."salon_invoices"
    ADD CONSTRAINT "salon_invoices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "public"."salon_branches"("id");



ALTER TABLE ONLY "public"."salon_invoices"
    ADD CONSTRAINT "salon_invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."salon_customers"("id");



ALTER TABLE ONLY "public"."salon_invoices"
    ADD CONSTRAINT "salon_invoices_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."salon_employees"("id");



ALTER TABLE ONLY "public"."salon_payments"
    ADD CONSTRAINT "salon_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "public"."salon_invoices"("id");



ALTER TABLE ONLY "public"."security_audit_log"
    ADD CONSTRAINT "security_audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."share_classes"
    ADD CONSTRAINT "share_classes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."sponsorship_transfer_fees"
    ADD CONSTRAINT "sponsorship_transfer_fees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_movements"
    ADD CONSTRAINT "stock_movements_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries_v2"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."stock_movements"
    ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stock_movements"
    ADD CONSTRAINT "stock_movements_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."subscription_invoices"
    ADD CONSTRAINT "subscription_invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."subscription_invoices"
    ADD CONSTRAINT "subscription_invoices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."subscription_invoices"
    ADD CONSTRAINT "subscription_invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."subscription_renewal_requests"
    ADD CONSTRAINT "subscription_renewal_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");



ALTER TABLE ONLY "public"."supplier_payments"
    ADD CONSTRAINT "supplier_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."supplier_payments"
    ADD CONSTRAINT "supplier_payments_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."supplier_payments"
    ADD CONSTRAINT "supplier_payments_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."suppliers"
    ADD CONSTRAINT "suppliers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."system_activity"
    ADD CONSTRAINT "system_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."system_preferences"
    ADD CONSTRAINT "system_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tender_activities"
    ADD CONSTRAINT "tender_activities_tender_id_fkey" FOREIGN KEY ("tender_id") REFERENCES "public"."tenders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tenders"
    ADD CONSTRAINT "tenders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_roles"
    ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."users_companies"
    ADD CONSTRAINT "users_companies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."users_companies"
    ADD CONSTRAINT "users_companies_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vacation_balance"
    ADD CONSTRAINT "vacation_balance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vacation_requests"
    ADD CONSTRAINT "vacation_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."work_schedules"
    ADD CONSTRAINT "work_schedules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."wps_exports"
    ADD CONSTRAINT "wps_exports_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."wps_exports"
    ADD CONSTRAINT "wps_exports_exported_by_fkey" FOREIGN KEY ("exported_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."wps_exports"
    ADD CONSTRAINT "wps_exports_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."zakat_calculations"
    ADD CONSTRAINT "zakat_calculations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."zakat_calculations"
    ADD CONSTRAINT "zakat_calculations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id");



CREATE POLICY "Accountants can manage import batches" ON "public"."import_batches" TO "authenticated" USING ("public"."has_any_company_role"("auth"."uid"(), "company_id", ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role", 'accountant'::"public"."app_role"]));



CREATE POLICY "Admins can manage API integrations" ON "public"."api_integrations" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can manage accounting transactions" ON "public"."accounting_transactions" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can manage alerts" ON "public"."alert_logs" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles"
  WHERE (("user_roles"."user_id" = "auth"."uid"()) AND ("user_roles"."role" = ANY (ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role", 'hr_manager'::"public"."app_role"]))))));



CREATE POLICY "Admins can manage benefits" ON "public"."employee_benefits" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles"
  WHERE (("user_roles"."user_id" = "auth"."uid"()) AND ("user_roles"."role" = ANY (ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role", 'hr_manager'::"public"."app_role"]))))));



CREATE POLICY "Admins can manage custom permissions" ON "public"."custom_permissions" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can manage partner capital" ON "public"."partner_capital_distribution" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can manage payroll entries" ON "public"."payroll_journal_entries" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can manage roles" ON "public"."user_roles" TO "authenticated" USING ("public"."has_any_company_role"("auth"."uid"(), "company_id", ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role"]));



CREATE POLICY "Admins can manage salaries" ON "public"."employee_salaries" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles"
  WHERE (("user_roles"."user_id" = "auth"."uid"()) AND ("user_roles"."role" = ANY (ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role", 'hr_manager'::"public"."app_role"]))))));



CREATE POLICY "Admins can manage violations" ON "public"."employee_violations" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."user_roles"
  WHERE (("user_roles"."user_id" = "auth"."uid"()) AND ("user_roles"."role" = ANY (ARRAY['admin'::"public"."app_role", 'owner'::"public"."app_role", 'hr_manager'::"public"."app_role"]))))));



CREATE POLICY "Admins can view integration logs" ON "public"."integration_logs" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Admins can view security logs" ON "public"."security_audit_log" FOR SELECT TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text"]));



CREATE POLICY "Admins can view system activity" ON "public"."system_activity" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Employees can view own vacation balance" ON "public"."vacation_balance" FOR SELECT TO "authenticated" USING (("employee_id" IN ( SELECT "employees"."id"
   FROM "public"."employees"
  WHERE ("employees"."created_by" = "auth"."uid"()))));



CREATE POLICY "Employees can view own vacation requests" ON "public"."vacation_requests" FOR SELECT TO "authenticated" USING (("employee_id" IN ( SELECT "employees"."id"
   FROM "public"."employees"
  WHERE ("employees"."created_by" = "auth"."uid"()))));



CREATE POLICY "Finance staff can view partner capital" ON "public"."partner_capital_distribution" FOR SELECT TO "authenticated" USING (("public"."is_admin_owner"() OR "public"."is_finance_staff"()));



CREATE POLICY "Financial staff can view accounting transactions" ON "public"."accounting_transactions" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('view_financials'::"text")));



CREATE POLICY "HR and Finance can view payroll entries" ON "public"."payroll_journal_entries" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text") OR "public"."has_role"('finance_manager'::"text")));



CREATE POLICY "HR and finance manage payroll cycles" ON "public"."payroll_cycles" TO "authenticated" USING (("public"."is_admin_owner"() OR "public"."is_hr_or_finance"())) WITH CHECK (("public"."is_admin_owner"() OR "public"."is_hr_or_finance"()));



CREATE POLICY "HR staff can insert employee violations" ON "public"."employee_violations" FOR INSERT TO "authenticated" WITH CHECK (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text")));



CREATE POLICY "HR staff can manage employee benefits" ON "public"."employee_benefits" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text")));



CREATE POLICY "HR staff can manage salary deductions" ON "public"."salary_deductions" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text")));



CREATE POLICY "HR staff can manage vacation balance" ON "public"."vacation_balance" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



CREATE POLICY "HR staff can manage vacation requests" ON "public"."vacation_requests" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



CREATE POLICY "HR staff can update employee violations" ON "public"."employee_violations" FOR UPDATE TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text")));



CREATE POLICY "HR staff can view employee violations" ON "public"."employee_violations" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text") OR "public"."has_role"('hr_manager'::"text")));



CREATE POLICY "HR staff manage leave balances" ON "public"."employee_leave_balances" TO "authenticated" USING (("public"."is_admin_owner"() OR "public"."is_hr_staff"())) WITH CHECK (("public"."is_admin_owner"() OR "public"."is_hr_staff"()));



CREATE POLICY "Only admins can manage HR regulations" ON "public"."hr_regulations" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Only admins can manage bank integration" ON "public"."bank_integration" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Only admins can manage email settings" ON "public"."email_settings" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Only admins can manage government integration" ON "public"."government_integration" TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Only admins can view audit logs" ON "public"."security_audit_log" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



ALTER TABLE "public"."Pro-1.1" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "System can insert alert logs" ON "public"."alert_logs" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "System can insert integration logs" ON "public"."integration_logs" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "System can insert security logs" ON "public"."security_audit_log" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "System can log activity" ON "public"."system_activity" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "Users can manage their own preferences" ON "public"."system_preferences" TO "authenticated" USING (("auth"."uid"() = "user_id")) WITH CHECK (("auth"."uid"() = "user_id"));



CREATE POLICY "Users can read own role" ON "public"."user_roles" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "Users can view audit in their companies" ON "public"."audit_trail" FOR SELECT TO "authenticated" USING (("company_id" IN ( SELECT "public"."get_user_companies"("auth"."uid"()) AS "get_user_companies")));



CREATE POLICY "Users can view import batches in their companies" ON "public"."import_batches" FOR SELECT TO "authenticated" USING (("company_id" IN ( SELECT "public"."get_user_companies"("auth"."uid"()) AS "get_user_companies")));



CREATE POLICY "Users can view relevant alert logs" ON "public"."alert_logs" FOR SELECT TO "authenticated" USING (("public"."has_role"('admin'::"text") OR "public"."has_role"('owner'::"text")));



CREATE POLICY "Users can view roles in their companies" ON "public"."user_roles" FOR SELECT TO "authenticated" USING (("company_id" IN ( SELECT "public"."get_user_companies"("auth"."uid"()) AS "get_user_companies")));



CREATE POLICY "Users can view their own leave balances" ON "public"."employee_leave_balances" FOR SELECT TO "authenticated" USING (("public"."is_admin_owner"() OR "public"."is_hr_staff"() OR ("employee_id" IN ( SELECT "e"."id"
   FROM "public"."employees" "e"
  WHERE ("e"."created_by" = "auth"."uid"())))));



ALTER TABLE "public"."absence_cases" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "absence_cases_role_insert" ON "public"."absence_cases" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "absence_cases_role_select" ON "public"."absence_cases" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "absence_cases_role_update" ON "public"."absence_cases" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."accounting_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "accounting_events_select_finance" ON "public"."accounting_events" FOR SELECT TO "authenticated" USING ("public"."can_access_company_finance"("company_id"));



ALTER TABLE "public"."accounting_periods" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "accounting_periods_role_insert" ON "public"."accounting_periods" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "accounting_periods_role_select" ON "public"."accounting_periods" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "accounting_periods_role_update" ON "public"."accounting_periods" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."accounting_transactions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."agreement_change_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "agreement_change_requests_member_insert" ON "public"."agreement_change_requests" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND "public"."is_company_member"("company_id") AND ("requested_by" = "auth"."uid"()) AND ("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text"])) AND ("decided_by" IS NULL) AND ("decided_at" IS NULL)));



CREATE POLICY "agreement_change_requests_member_update" ON "public"."agreement_change_requests" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id") AND ("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text"])))) WITH CHECK (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND "public"."is_company_member"("company_id") AND ("requested_by" = "auth"."uid"()) AND ("status" = ANY (ARRAY['draft'::"text", 'submitted'::"text"])) AND ("decided_by" IS NULL) AND ("decided_at" IS NULL)));



CREATE POLICY "agreement_change_requests_tenant_select" ON "public"."agreement_change_requests" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



ALTER TABLE "public"."alert_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."allowance_types" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "allowance_types_role_insert" ON "public"."allowance_types" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "allowance_types_role_select" ON "public"."allowance_types" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "allowance_types_role_update" ON "public"."allowance_types" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."api_integrations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."asset_disposals" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "asset_disposals_role_insert" ON "public"."asset_disposals" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "asset_disposals_role_select" ON "public"."asset_disposals" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "asset_disposals_role_update" ON "public"."asset_disposals" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "att_auto_admin" ON "public"."attendance_automation_settings" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



CREATE POLICY "att_auto_select_staff" ON "public"."attendance_automation_settings" FOR SELECT TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



ALTER TABLE "public"."attendance_automation_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."attendance_files" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "attendance_files_delete" ON "public"."attendance_files" FOR DELETE TO "authenticated" USING ((("created_by" = "auth"."uid"()) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])));



CREATE POLICY "attendance_files_insert" ON "public"."attendance_files" FOR INSERT TO "authenticated" WITH CHECK (("created_by" = "auth"."uid"()));



CREATE POLICY "attendance_files_select_staff" ON "public"."attendance_files" FOR SELECT TO "authenticated" USING ((("created_by" = "auth"."uid"()) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])));



CREATE POLICY "attendance_files_update" ON "public"."attendance_files" FOR UPDATE TO "authenticated" USING ((("created_by" = "auth"."uid"()) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]))) WITH CHECK ((("created_by" = "auth"."uid"()) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])));



ALTER TABLE "public"."attendance_monthly_summaries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "attendance_monthly_summaries_role_insert" ON "public"."attendance_monthly_summaries" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "attendance_monthly_summaries_role_select" ON "public"."attendance_monthly_summaries" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "attendance_monthly_summaries_role_update" ON "public"."attendance_monthly_summaries" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."attendance_qr_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "attendance_qr_tokens_role_insert" ON "public"."attendance_qr_tokens" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "attendance_qr_tokens_role_select" ON "public"."attendance_qr_tokens" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "attendance_qr_tokens_role_update" ON "public"."attendance_qr_tokens" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."attendance_records" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "attendance_records_role_insert" ON "public"."attendance_records" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "attendance_records_role_select" ON "public"."attendance_records" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "attendance_records_role_update" ON "public"."attendance_records" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."audit_log" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_log_admin_select" ON "public"."audit_log" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "audit_log_member_insert" ON "public"."audit_log" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id") AND ("actor_id" = "auth"."uid"())));



ALTER TABLE "public"."audit_trail" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "auth_insert_sync_log" ON "public"."data_sync_log" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "auth_select_departments" ON "public"."departments" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "auth_select_job_titles" ON "public"."job_titles" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."auto_saves" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "auto_saves_own_delete" ON "public"."auto_saves" FOR DELETE TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "auto_saves_own_insert" ON "public"."auto_saves" FOR INSERT TO "authenticated" WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "auto_saves_own_select" ON "public"."auto_saves" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));



CREATE POLICY "auto_saves_own_update" ON "public"."auto_saves" FOR UPDATE TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."bank_accounts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "bank_accounts_role_insert" ON "public"."bank_accounts" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "bank_accounts_role_select" ON "public"."bank_accounts" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "bank_accounts_role_update" ON "public"."bank_accounts" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."bank_integration" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."bank_transactions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "bank_transactions_role_insert" ON "public"."bank_transactions" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "bank_transactions_role_select" ON "public"."bank_transactions" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "bank_transactions_role_update" ON "public"."bank_transactions" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."branches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "branches_role_insert" ON "public"."branches" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "branches_role_select" ON "public"."branches" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "branches_role_update" ON "public"."branches" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."business_goals" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "business_goals_insert" ON "public"."business_goals" FOR INSERT TO "authenticated" WITH CHECK ("public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'project_manager'::"text"]));



CREATE POLICY "business_goals_select" ON "public"."business_goals" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "business_goals_update" ON "public"."business_goals" FOR UPDATE TO "authenticated" USING ("public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'project_manager'::"text"])) WITH CHECK ("public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'project_manager'::"text"]));



ALTER TABLE "public"."capital" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."capital_history" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "capital_history_role_insert" ON "public"."capital_history" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "capital_history_role_select" ON "public"."capital_history" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "capital_history_role_update" ON "public"."capital_history" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."capital_management" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "capital_management_role_insert" ON "public"."capital_management" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "capital_management_role_select" ON "public"."capital_management" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "capital_management_role_update" ON "public"."capital_management" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."capital_movements" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "capital_movements_finance_select" ON "public"."capital_movements" FOR SELECT TO "authenticated" USING ("public"."is_finance_staff"());



CREATE POLICY "capital_movements_manage" ON "public"."capital_movements" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'accountant'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'accountant'::"text"]));



CREATE POLICY "capital_role_insert" ON "public"."capital" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "capital_role_select" ON "public"."capital" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "capital_role_update" ON "public"."capital" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."cash_flow" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "cash_flow_role_insert" ON "public"."cash_flow" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "cash_flow_role_select" ON "public"."cash_flow" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "cash_flow_role_update" ON "public"."cash_flow" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."chart_of_accounts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "chart_of_accounts_role_insert" ON "public"."chart_of_accounts" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "chart_of_accounts_role_select" ON "public"."chart_of_accounts" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "chart_of_accounts_role_update" ON "public"."chart_of_accounts" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."client_categories" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "client_categories_tenant_insert" ON "public"."client_categories" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



CREATE POLICY "client_categories_tenant_select" ON "public"."client_categories" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



CREATE POLICY "client_categories_tenant_update" ON "public"."client_categories" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids")))) WITH CHECK (((NOT "public"."is_investor_user"()) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



ALTER TABLE "public"."clients" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "clients_role_delete" ON "public"."clients" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "clients_role_insert" ON "public"."clients" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,member}'::"text"[])));



CREATE POLICY "clients_role_select" ON "public"."clients" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "clients_role_update" ON "public"."clients" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,member}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,member}'::"text"[])));



ALTER TABLE "public"."commission_rules" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "commission_rules_admin" ON "public"."commission_rules" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'finance_manager'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'finance_manager'::"text"]));



CREATE POLICY "commission_rules_select" ON "public"."commission_rules" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."commissions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "commissions_employee_view_own" ON "public"."commissions" FOR SELECT TO "authenticated" USING ((("employee_id" IN ( SELECT "employees"."id"
   FROM "public"."employees"
  WHERE ("employees"."created_by" = "auth"."uid"()))) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'finance_manager'::"text", 'hr_manager'::"text"])));



CREATE POLICY "commissions_finance_all" ON "public"."commissions" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'finance_manager'::"text", 'hr_manager'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'finance_manager'::"text", 'hr_manager'::"text"]));



ALTER TABLE "public"."communication_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "communication_settings_role_insert" ON "public"."communication_settings" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "communication_settings_role_select" ON "public"."communication_settings" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "communication_settings_role_update" ON "public"."communication_settings" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."companies" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "companies_admin_update" ON "public"."companies" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("id")));



CREATE POLICY "companies_role_select" ON "public"."companies" FOR SELECT TO "authenticated" USING ((((NOT "public"."is_investor_user"()) AND ("id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))) OR ("id" IN ( SELECT "public"."investor_company_ids"() AS "investor_company_ids"))));



ALTER TABLE "public"."company_Info" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."company_agreements" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "company_agreements_tenant_select" ON "public"."company_agreements" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



ALTER TABLE "public"."company_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "company_documents_role_delete" ON "public"."company_documents" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "company_documents_role_insert" ON "public"."company_documents" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[])));



CREATE POLICY "company_documents_role_select" ON "public"."company_documents" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "company_documents_role_update" ON "public"."company_documents" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[])));



ALTER TABLE "public"."company_entitlements" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "company_entitlements_tenant_select" ON "public"."company_entitlements" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



CREATE POLICY "company_info_admin_manage" ON "public"."company_Info" TO "authenticated" USING ("public"."is_admin_owner"()) WITH CHECK ("public"."is_admin_owner"());



CREATE POLICY "company_info_staff_select" ON "public"."company_Info" FOR SELECT TO "authenticated" USING ("public"."is_finance_staff"());



ALTER TABLE "public"."company_partners" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "company_partners_owner_delete" ON "public"."company_partners" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_owner"("company_id")));



CREATE POLICY "company_partners_role_insert" ON "public"."company_partners" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "company_partners_role_select" ON "public"."company_partners" FOR SELECT TO "authenticated" USING ((((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'accountant'::"text"])) OR ("id" IN ( SELECT "public"."investor_partner_ids"() AS "investor_partner_ids"))));



CREATE POLICY "company_partners_role_update" ON "public"."company_partners" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



ALTER TABLE "public"."company_subscriptions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "company_subscriptions_tenant_select" ON "public"."company_subscriptions" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



ALTER TABLE "public"."crm_activities" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_activities_role_insert" ON "public"."crm_activities" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "crm_activities_role_select" ON "public"."crm_activities" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



CREATE POLICY "crm_activities_role_update" ON "public"."crm_activities" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."crm_opportunities" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_opportunities_role_insert" ON "public"."crm_opportunities" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "crm_opportunities_role_select" ON "public"."crm_opportunities" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



CREATE POLICY "crm_opportunities_role_update" ON "public"."crm_opportunities" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."crm_quote_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_quote_lines_role_insert" ON "public"."crm_quote_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "crm_quote_lines_role_select" ON "public"."crm_quote_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



CREATE POLICY "crm_quote_lines_role_update" ON "public"."crm_quote_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."crm_quotes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_quotes_role_insert" ON "public"."crm_quotes" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "crm_quotes_role_select" ON "public"."crm_quotes" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



CREATE POLICY "crm_quotes_role_update" ON "public"."crm_quotes" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."custom_permissions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."data_export_log" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "data_export_log_member_select" ON "public"."data_export_log" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."users_companies" "uc"
  WHERE (("uc"."user_id" = "auth"."uid"()) AND ("uc"."company_id" = "data_export_log"."company_id") AND ("uc"."status" = 'active'::"text")))));



CREATE POLICY "data_export_log_owner_insert" ON "public"."data_export_log" FOR INSERT TO "authenticated" WITH CHECK ((("exported_by" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."users_companies" "uc"
  WHERE (("uc"."user_id" = "auth"."uid"()) AND ("uc"."company_id" = "data_export_log"."company_id") AND ("uc"."status" = 'active'::"text") AND ("uc"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));



ALTER TABLE "public"."data_sync_log" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."departments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "departments_manage" ON "public"."departments" TO "authenticated" USING ("public"."is_hr_staff"()) WITH CHECK ("public"."is_hr_staff"());



ALTER TABLE "public"."depreciation_entries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "depreciation_entries_role_insert" ON "public"."depreciation_entries" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "depreciation_entries_role_select" ON "public"."depreciation_entries" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "depreciation_entries_role_update" ON "public"."depreciation_entries" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."email_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."employee_accounts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_accounts_staff" ON "public"."employee_accounts" TO "authenticated" USING ("public"."is_hr_or_finance"()) WITH CHECK ("public"."is_hr_or_finance"());



ALTER TABLE "public"."employee_benefits" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."employee_component_assignments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_component_assignments_role_insert" ON "public"."employee_component_assignments" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_component_assignments_role_select" ON "public"."employee_component_assignments" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "employee_component_assignments_role_update" ON "public"."employee_component_assignments" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."employee_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_documents_role_insert" ON "public"."employee_documents" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_documents_role_select" ON "public"."employee_documents" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_documents_role_update" ON "public"."employee_documents" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."employee_incentives" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_incentives_staff" ON "public"."employee_incentives" TO "authenticated" USING ("public"."is_hr_or_finance"()) WITH CHECK ("public"."is_hr_or_finance"());



ALTER TABLE "public"."employee_leave_balances" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."employee_performance" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_performance_staff" ON "public"."employee_performance" TO "authenticated" USING ("public"."is_hr_staff"()) WITH CHECK ("public"."is_hr_staff"());



ALTER TABLE "public"."employee_salaries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_salaries_staff" ON "public"."employee_salaries" TO "authenticated" USING ("public"."is_hr_or_finance"()) WITH CHECK ("public"."is_hr_or_finance"());



ALTER TABLE "public"."employee_salary_structures" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_salary_structures_role_insert" ON "public"."employee_salary_structures" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_salary_structures_role_select" ON "public"."employee_salary_structures" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "employee_salary_structures_role_update" ON "public"."employee_salary_structures" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."employee_schedules" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employee_schedules_role_insert" ON "public"."employee_schedules" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_schedules_role_select" ON "public"."employee_schedules" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employee_schedules_role_update" ON "public"."employee_schedules" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."employee_violations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."employees" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "employees_role_delete" ON "public"."employees" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "employees_role_insert" ON "public"."employees" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "employees_role_select" ON "public"."employees" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "employees_role_update" ON "public"."employees" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."end_of_service_calculations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "end_of_service_calculations_role_insert" ON "public"."end_of_service_calculations" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "end_of_service_calculations_role_select" ON "public"."end_of_service_calculations" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "end_of_service_calculations_role_update" ON "public"."end_of_service_calculations" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."establishment_conversions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "establishment_conversions_role_insert" ON "public"."establishment_conversions" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "establishment_conversions_role_select" ON "public"."establishment_conversions" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "establishment_conversions_role_update" ON "public"."establishment_conversions" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."example_table" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "example_table_admin" ON "public"."example_table" TO "authenticated" USING ("public"."is_admin_owner"()) WITH CHECK ("public"."is_admin_owner"());



ALTER TABLE "public"."financials" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "financials_role_insert" ON "public"."financials" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "financials_role_select" ON "public"."financials" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "financials_role_update" ON "public"."financials" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."fixed_assets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "fixed_assets_role_insert" ON "public"."fixed_assets" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "fixed_assets_role_select" ON "public"."fixed_assets" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "fixed_assets_role_update" ON "public"."fixed_assets" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."goods_receipt_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "goods_receipt_lines_role_insert" ON "public"."goods_receipt_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "goods_receipt_lines_role_select" ON "public"."goods_receipt_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "goods_receipt_lines_role_update" ON "public"."goods_receipt_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."goods_receipts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "goods_receipts_role_insert" ON "public"."goods_receipts" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "goods_receipts_role_select" ON "public"."goods_receipts" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "goods_receipts_role_update" ON "public"."goods_receipts" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."gosi_integration" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "gosi_owner_only" ON "public"."gosi_integration" TO "authenticated" USING ((( SELECT "auth"."uid"() AS "uid") = "employee_id")) WITH CHECK ((( SELECT "auth"."uid"() AS "uid") = "employee_id"));



ALTER TABLE "public"."government_fees" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "government_fees_role_insert" ON "public"."government_fees" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "government_fees_role_select" ON "public"."government_fees" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "government_fees_role_update" ON "public"."government_fees" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."government_integration" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."hr_regulations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."import_batches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."integration_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."internal_partner_distributions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "internal_partner_distributions_role_insert" ON "public"."internal_partner_distributions" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "internal_partner_distributions_role_select" ON "public"."internal_partner_distributions" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "internal_partner_distributions_role_update" ON "public"."internal_partner_distributions" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."internal_partner_payments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "internal_partner_payments_role_insert" ON "public"."internal_partner_payments" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "internal_partner_payments_role_select" ON "public"."internal_partner_payments" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "internal_partner_payments_role_update" ON "public"."internal_partner_payments" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."internal_partner_share_changes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "internal_partner_share_changes_role_insert" ON "public"."internal_partner_share_changes" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "internal_partner_share_changes_role_select" ON "public"."internal_partner_share_changes" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "internal_partner_share_changes_role_update" ON "public"."internal_partner_share_changes" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."internal_partners" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "internal_partners_role_insert" ON "public"."internal_partners" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "internal_partners_role_select" ON "public"."internal_partners" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "internal_partners_role_update" ON "public"."internal_partners" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."investor_links" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "investor_links_admin_insert" ON "public"."investor_links" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "investor_links_admin_update" ON "public"."investor_links" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "investor_links_role_select" ON "public"."investor_links" FOR SELECT TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR ((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))));



ALTER TABLE "public"."invoice_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "invoice_lines_role_insert" ON "public"."invoice_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



CREATE POLICY "invoice_lines_role_select" ON "public"."invoice_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager,member}'::"text"[])));



CREATE POLICY "invoice_lines_role_update" ON "public"."invoice_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



ALTER TABLE "public"."invoice_payments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "invoice_payments_role_insert" ON "public"."invoice_payments" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



CREATE POLICY "invoice_payments_role_select" ON "public"."invoice_payments" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



CREATE POLICY "invoice_payments_role_update" ON "public"."invoice_payments" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



ALTER TABLE "public"."invoices" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "invoices_role_insert" ON "public"."invoices" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



CREATE POLICY "invoices_role_select" ON "public"."invoices" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager,member}'::"text"[])));



CREATE POLICY "invoices_role_update" ON "public"."invoices" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,member}'::"text"[])));



ALTER TABLE "public"."job_titles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "job_titles_manage" ON "public"."job_titles" TO "authenticated" USING ("public"."is_hr_staff"()) WITH CHECK ("public"."is_hr_staff"());



ALTER TABLE "public"."journal_entries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journal_entries_role_delete" ON "public"."journal_entries" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "journal_entries_role_insert" ON "public"."journal_entries" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "journal_entries_role_select" ON "public"."journal_entries" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "journal_entries_role_update" ON "public"."journal_entries" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."journal_entries_v2" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journal_entries_v2_role_insert" ON "public"."journal_entries_v2" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



CREATE POLICY "journal_entries_v2_role_select" ON "public"."journal_entries_v2" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



CREATE POLICY "journal_entries_v2_role_update" ON "public"."journal_entries_v2" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



ALTER TABLE "public"."journal_entry_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journal_entry_items_role_insert" ON "public"."journal_entry_items" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "journal_entry_items_role_select" ON "public"."journal_entry_items" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "journal_entry_items_role_update" ON "public"."journal_entry_items" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."journal_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "journal_lines_role_insert" ON "public"."journal_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



CREATE POLICY "journal_lines_role_select" ON "public"."journal_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



CREATE POLICY "journal_lines_role_update" ON "public"."journal_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,hr,project_manager}'::"text"[])));



ALTER TABLE "public"."leave_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "leave_requests_role_insert" ON "public"."leave_requests" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "leave_requests_role_select" ON "public"."leave_requests" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "leave_requests_role_update" ON "public"."leave_requests" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."leaves" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "leaves_delete_hr" ON "public"."leaves" FOR DELETE TO "authenticated" USING ("public"."is_hr_staff"());



CREATE POLICY "leaves_insert" ON "public"."leaves" FOR INSERT TO "authenticated" WITH CHECK (("auth"."uid"() IS NOT NULL));



CREATE POLICY "leaves_select" ON "public"."leaves" FOR SELECT TO "authenticated" USING (("public"."is_hr_staff"() OR ("created_by" = "auth"."uid"())));



CREATE POLICY "leaves_update_hr" ON "public"."leaves" FOR UPDATE TO "authenticated" USING ("public"."is_hr_staff"()) WITH CHECK ("public"."is_hr_staff"());



CREATE POLICY "notif_logs_insert_system" ON "public"."notification_logs" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "notif_logs_select_own" ON "public"."notification_logs" FOR SELECT TO "authenticated" USING ((("recipient_user_id" = "auth"."uid"()) OR "public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])));



CREATE POLICY "notif_logs_update_admin" ON "public"."notification_logs" FOR UPDATE TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



ALTER TABLE "public"."notification_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notification_outbox" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "notification_outbox_role_insert" ON "public"."notification_outbox" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "notification_outbox_role_select" ON "public"."notification_outbox" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "notification_outbox_role_update" ON "public"."notification_outbox" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "notifications_role_insert" ON "public"."notifications" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[])));



CREATE POLICY "notifications_role_select" ON "public"."notifications" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "notifications_role_update" ON "public"."notifications" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant,project_manager}'::"text"[])));



ALTER TABLE "public"."onboarding_tasks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "onboarding_tasks_role_insert" ON "public"."onboarding_tasks" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "onboarding_tasks_role_select" ON "public"."onboarding_tasks" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "onboarding_tasks_role_update" ON "public"."onboarding_tasks" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."ownership_event_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ownership_event_lines_role_insert" ON "public"."ownership_event_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "ownership_event_lines_role_select" ON "public"."ownership_event_lines" FOR SELECT TO "authenticated" USING ((((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'accountant'::"text"])) OR ("partner_id" IN ( SELECT "public"."investor_partner_ids"() AS "investor_partner_ids"))));



CREATE POLICY "ownership_event_lines_role_update" ON "public"."ownership_event_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



ALTER TABLE "public"."ownership_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ownership_events_role_insert" ON "public"."ownership_events" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "ownership_events_role_select" ON "public"."ownership_events" FOR SELECT TO "authenticated" USING ((((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'accountant'::"text"])) OR (EXISTS ( SELECT 1
   FROM "public"."ownership_event_lines" "l"
  WHERE (("l"."event_id" = "ownership_events"."id") AND ("l"."partner_id" IN ( SELECT "public"."investor_partner_ids"() AS "investor_partner_ids")))))));



CREATE POLICY "ownership_events_role_update" ON "public"."ownership_events" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



ALTER TABLE "public"."partner_capital_distribution" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payroll_cycles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payroll_je_manage" ON "public"."payroll_journal_entries" TO "authenticated" USING ("public"."is_hr_or_finance"()) WITH CHECK ("public"."is_hr_or_finance"());



ALTER TABLE "public"."payroll_journal_entries" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payroll_line_components" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payroll_line_components_role_insert" ON "public"."payroll_line_components" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "payroll_line_components_role_select" ON "public"."payroll_line_components" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "payroll_line_components_role_update" ON "public"."payroll_line_components" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."payroll_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payroll_lines_role_insert" ON "public"."payroll_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "payroll_lines_role_select" ON "public"."payroll_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "payroll_lines_role_update" ON "public"."payroll_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."payroll_runs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payroll_runs_role_insert" ON "public"."payroll_runs" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "payroll_runs_role_select" ON "public"."payroll_runs" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "payroll_runs_role_update" ON "public"."payroll_runs" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."payroll_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payroll_settings_role_insert" ON "public"."payroll_settings" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "payroll_settings_role_select" ON "public"."payroll_settings" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "payroll_settings_role_update" ON "public"."payroll_settings" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "pea_manage" ON "public"."project_employee_assignments" TO "authenticated" USING ("public"."is_hr_staff"()) WITH CHECK ("public"."is_hr_staff"());



CREATE POLICY "pea_select" ON "public"."project_employee_assignments" FOR SELECT TO "authenticated" USING (("auth"."uid"() IS NOT NULL));



ALTER TABLE "public"."period_closings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "period_closings_role_insert" ON "public"."period_closings" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "period_closings_role_select" ON "public"."period_closings" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "period_closings_role_update" ON "public"."period_closings" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."permission_grants" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "permission_grants_role_insert" ON "public"."permission_grants" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "permission_grants_role_select" ON "public"."permission_grants" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "permission_grants_role_update" ON "public"."permission_grants" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."platform_audit_log" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."platform_owners" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."policy_references" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "policy_references_role_insert" ON "public"."policy_references" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "policy_references_role_select" ON "public"."policy_references" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "policy_references_role_update" ON "public"."policy_references" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "pro11_admin" ON "public"."Pro-1.1" TO "authenticated" USING ("public"."is_admin_owner"()) WITH CHECK ("public"."is_admin_owner"());



ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "products_role_insert" ON "public"."products" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "products_role_select" ON "public"."products" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "products_role_update" ON "public"."products" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



ALTER TABLE "public"."project_categories" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_categories_role_insert" ON "public"."project_categories" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "project_categories_role_select" ON "public"."project_categories" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "project_categories_role_update" ON "public"."project_categories" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."project_employee_assignments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."project_expenses" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_expenses_role_insert" ON "public"."project_expenses" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "project_expenses_role_select" ON "public"."project_expenses" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "project_expenses_role_update" ON "public"."project_expenses" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



ALTER TABLE "public"."project_invoices" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_invoices_role_insert" ON "public"."project_invoices" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "project_invoices_role_select" ON "public"."project_invoices" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "project_invoices_role_update" ON "public"."project_invoices" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



ALTER TABLE "public"."project_records" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_records_role_insert" ON "public"."project_records" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "project_records_role_select" ON "public"."project_records" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "project_records_role_update" ON "public"."project_records" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."project_tasks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_tasks_role_insert" ON "public"."project_tasks" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "project_tasks_role_select" ON "public"."project_tasks" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "project_tasks_role_update" ON "public"."project_tasks" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."projects" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projects_role_delete" ON "public"."projects" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "projects_role_insert" ON "public"."projects" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



CREATE POLICY "projects_role_select" ON "public"."projects" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "projects_role_update" ON "public"."projects" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager}'::"text"[])));



ALTER TABLE "public"."purchase_order_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "purchase_order_items_all" ON "public"."purchase_order_items" TO "authenticated" USING (true) WITH CHECK (true);



ALTER TABLE "public"."purchase_order_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "purchase_order_lines_role_insert" ON "public"."purchase_order_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "purchase_order_lines_role_select" ON "public"."purchase_order_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_order_lines_role_update" ON "public"."purchase_order_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."purchase_orders" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "purchase_orders_role_insert" ON "public"."purchase_orders" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "purchase_orders_role_select" ON "public"."purchase_orders" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_orders_role_update" ON "public"."purchase_orders" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."purchase_request_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "purchase_request_lines_role_insert" ON "public"."purchase_request_lines" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_request_lines_role_select" ON "public"."purchase_request_lines" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_request_lines_role_update" ON "public"."purchase_request_lines" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



ALTER TABLE "public"."purchase_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "purchase_requests_role_insert" ON "public"."purchase_requests" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_requests_role_select" ON "public"."purchase_requests" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant,project_manager}'::"text"[])));



CREATE POLICY "purchase_requests_role_update" ON "public"."purchase_requests" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."role_permissions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "role_permissions_role_delete" ON "public"."role_permissions" FOR DELETE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "role_permissions_role_insert" ON "public"."role_permissions" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "role_permissions_role_select" ON "public"."role_permissions" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



CREATE POLICY "role_permissions_role_update" ON "public"."role_permissions" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin}'::"text"[])));



ALTER TABLE "public"."salary_components" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salary_components_role_insert" ON "public"."salary_components" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "salary_components_role_select" ON "public"."salary_components" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "salary_components_role_update" ON "public"."salary_components" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."salary_deductions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."salary_details" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salary_details_staff" ON "public"."salary_details" TO "authenticated" USING ("public"."is_hr_or_finance"()) WITH CHECK ("public"."is_hr_or_finance"());



ALTER TABLE "public"."salary_records" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salary_records_role_insert" ON "public"."salary_records" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "salary_records_role_select" ON "public"."salary_records" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "salary_records_role_update" ON "public"."salary_records" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."salon_appointments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_appointments_insert_company" ON "public"."salon_appointments" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_appointments_select_company" ON "public"."salon_appointments" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_appointments_update_company" ON "public"."salon_appointments" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_branches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_branches_insert_company" ON "public"."salon_branches" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_branches_select_company" ON "public"."salon_branches" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_branches_update_company" ON "public"."salon_branches" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_customers" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_customers_insert_company" ON "public"."salon_customers" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_customers_select_company" ON "public"."salon_customers" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_customers_update_company" ON "public"."salon_customers" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_employees" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_employees_insert_company" ON "public"."salon_employees" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_employees_select_company" ON "public"."salon_employees" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_employees_update_company" ON "public"."salon_employees" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_invoice_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_invoice_items_insert_company" ON "public"."salon_invoice_items" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_invoice_items_select_company" ON "public"."salon_invoice_items" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_invoice_items_update_company" ON "public"."salon_invoice_items" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_invoices" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_invoices_insert_company" ON "public"."salon_invoices" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_invoices_select_company" ON "public"."salon_invoices" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_invoices_update_company" ON "public"."salon_invoices" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_payments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_payments_insert_company" ON "public"."salon_payments" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_payments_select_company" ON "public"."salon_payments" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_payments_update_company" ON "public"."salon_payments" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."salon_services" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "salon_services_insert_company" ON "public"."salon_services" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_services_select_company" ON "public"."salon_services" FOR SELECT TO "authenticated" USING ("public"."is_company_member"("company_id"));



CREATE POLICY "salon_services_update_company" ON "public"."salon_services" FOR UPDATE TO "authenticated" USING ("public"."is_company_member"("company_id")) WITH CHECK ("public"."is_company_member"("company_id"));



ALTER TABLE "public"."security_audit_log" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."share_classes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "share_classes_role_insert" ON "public"."share_classes" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "share_classes_role_select" ON "public"."share_classes" FOR SELECT TO "authenticated" USING ((((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", ARRAY['owner'::"text", 'admin'::"text", 'accountant'::"text"])) OR ("company_id" IN ( SELECT "public"."investor_company_ids"() AS "investor_company_ids"))));



CREATE POLICY "share_classes_role_update" ON "public"."share_classes" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



ALTER TABLE "public"."sponsorship_transfer_fees" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "sponsorship_transfer_fees_role_insert" ON "public"."sponsorship_transfer_fees" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "sponsorship_transfer_fees_role_select" ON "public"."sponsorship_transfer_fees" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "sponsorship_transfer_fees_role_update" ON "public"."sponsorship_transfer_fees" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



ALTER TABLE "public"."stock_movements" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stock_movements_role_insert" ON "public"."stock_movements" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



CREATE POLICY "stock_movements_role_select" ON "public"."stock_movements" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "stock_movements_role_update" ON "public"."stock_movements" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant,member}'::"text"[])));



ALTER TABLE "public"."subscription_invoices" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "subscription_invoices_tenant_select" ON "public"."subscription_invoices" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND ("company_id" IS NOT NULL) AND ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids"))));



ALTER TABLE "public"."subscription_plans" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "subscription_plans_select" ON "public"."subscription_plans" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "is_active"));



ALTER TABLE "public"."subscription_renewal_requests" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "subscription_renewal_requests_member_select" ON "public"."subscription_renewal_requests" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."users_companies" "uc"
  WHERE (("uc"."user_id" = "auth"."uid"()) AND ("uc"."company_id" = "subscription_renewal_requests"."company_id") AND ("uc"."status" = 'active'::"text")))));



CREATE POLICY "subscription_renewal_requests_owner_insert" ON "public"."subscription_renewal_requests" FOR INSERT TO "authenticated" WITH CHECK ((("status" = 'submitted'::"text") AND ("requested_by" = "auth"."uid"()) AND ("decided_by" IS NULL) AND ("decided_at" IS NULL) AND (EXISTS ( SELECT 1
   FROM "public"."users_companies" "uc"
  WHERE (("uc"."user_id" = "auth"."uid"()) AND ("uc"."company_id" = "subscription_renewal_requests"."company_id") AND ("uc"."status" = 'active'::"text") AND ("uc"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));



ALTER TABLE "public"."supplier_payments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "supplier_payments_all" ON "public"."supplier_payments" TO "authenticated" USING (true) WITH CHECK (true);



ALTER TABLE "public"."suppliers" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "suppliers_role_insert" ON "public"."suppliers" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "suppliers_role_select" ON "public"."suppliers" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "suppliers_role_update" ON "public"."suppliers" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "sync_log_select_admin" ON "public"."data_sync_log" FOR SELECT TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text"]));



ALTER TABLE "public"."system_activity" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."system_preferences" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."tender_activities" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tender_activities_insert" ON "public"."tender_activities" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "tender_activities_select" ON "public"."tender_activities" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."tenders" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tenders_admin_all" ON "public"."tenders" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'sales_manager'::"text", 'project_manager'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'sales_manager'::"text", 'project_manager'::"text"]));



CREATE POLICY "tenders_select_staff" ON "public"."tenders" FOR SELECT TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'sales_manager'::"text", 'project_manager'::"text", 'accountant'::"text"]));



ALTER TABLE "public"."user_roles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."users_companies" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "users_companies_admin_insert" ON "public"."users_companies" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id") AND ("user_id" <> "auth"."uid"())));



CREATE POLICY "users_companies_admin_update" ON "public"."users_companies" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id"))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."is_company_admin"("company_id")));



CREATE POLICY "users_companies_role_select" ON "public"."users_companies" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND (("user_id" = "auth"."uid"()) OR ("company_id" IN ( SELECT "public"."my_company_ids"() AS "my_company_ids")))));



ALTER TABLE "public"."vacation_balance" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."vacation_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."violation_types" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "violation_types_manage" ON "public"."violation_types" TO "authenticated" USING ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"])) WITH CHECK ("public"."has_any_role"("auth"."uid"(), ARRAY['admin'::"text", 'owner'::"text", 'hr_manager'::"text"]));



CREATE POLICY "violation_types_select" ON "public"."violation_types" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."warehouses" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "warehouses_role_insert" ON "public"."warehouses" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



CREATE POLICY "warehouses_role_select" ON "public"."warehouses" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "warehouses_role_update" ON "public"."warehouses" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,project_manager,accountant}'::"text"[])));



ALTER TABLE "public"."work_schedules" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "work_schedules_role_insert" ON "public"."work_schedules" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "work_schedules_role_select" ON "public"."work_schedules" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."is_company_member"("company_id")));



CREATE POLICY "work_schedules_role_update" ON "public"."work_schedules" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."wps_exports" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "wps_exports_role_insert" ON "public"."wps_exports" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



CREATE POLICY "wps_exports_role_select" ON "public"."wps_exports" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr,accountant}'::"text"[])));



CREATE POLICY "wps_exports_role_update" ON "public"."wps_exports" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,hr}'::"text"[])));



ALTER TABLE "public"."zakat_calculations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "zakat_calculations_role_insert" ON "public"."zakat_calculations" FOR INSERT TO "authenticated" WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "zakat_calculations_role_select" ON "public"."zakat_calculations" FOR SELECT TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));



CREATE POLICY "zakat_calculations_role_update" ON "public"."zakat_calculations" FOR UPDATE TO "authenticated" USING (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[]))) WITH CHECK (((NOT "public"."is_investor_user"()) AND "public"."has_company_role"("company_id", '{owner,admin,accountant}'::"text"[])));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."Pro-1.1";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."attendance_records";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."auto_saves";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."company_Info";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."company_partners";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."data_sync_log";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."employee_salaries";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."employees";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."journal_entries";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."payroll_cycles";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."salary_records";






GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";













































































































































































































































































































































REVOKE ALL ON FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agreement_count_active_employees"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agreement_count_login_users"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."agreement_row_is_inactive"("p_row" "jsonb", "p_kind" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."approve_agreement_change_request"("p_request_id" "uuid", "p_approver" "uuid", "p_decision_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."approve_agreement_change_request"("p_request_id" "uuid", "p_approver" "uuid", "p_decision_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."approve_payroll_run_atomic"("p_run_id" "uuid", "p_journal_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb", "p_expense_account_id" "uuid", "p_payable_account_id" "uuid", "p_gosi_payable_account_id" "uuid", "p_deductions_payable_account_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."approve_payroll_run_atomic"("p_run_id" "uuid", "p_journal_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb", "p_expense_account_id" "uuid", "p_payable_account_id" "uuid", "p_gosi_payable_account_id" "uuid", "p_deductions_payable_account_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."approve_payroll_run_atomic"("p_run_id" "uuid", "p_journal_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb", "p_expense_account_id" "uuid", "p_payable_account_id" "uuid", "p_gosi_payable_account_id" "uuid", "p_deductions_payable_account_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."approve_request"("p_type" "text", "p_id" "uuid", "p_action" "text", "p_notes" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."approve_request"("p_type" "text", "p_id" "uuid", "p_action" "text", "p_notes" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."approve_request"("p_type" "text", "p_id" "uuid", "p_action" "text", "p_notes" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."assert_company_writer"("p_company_id" "uuid", "p_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assert_company_writer"("p_company_id" "uuid", "p_roles" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."assert_journal_item_account_scope"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assert_journal_item_account_scope"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."assert_journal_item_account_scope"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."audit_chart_of_accounts_changes"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."audit_chart_of_accounts_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."audit_chart_of_accounts_changes"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."audit_journal_entries_changes"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."audit_journal_entries_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."audit_journal_entries_changes"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."audit_trigger"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."audit_trigger"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."audit_trigger"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."calculate_cash_flow"("start_date" "date", "end_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."calculate_cash_flow"("start_date" "date", "end_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."calculate_cash_flow"("start_date" "date", "end_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."calculate_employee_kpi"("emp_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."calculate_employee_kpi"("emp_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."calculate_employee_kpi"("emp_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."can_access_company_finance"("_company" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."can_access_company_finance"("_company" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_access_company_finance"("_company" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_journal_entry_balance"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_journal_entry_balance"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_journal_entry_balance"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_access_state"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_access_state"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."company_access_state"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_access_state"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_creator_owner"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_creator_owner"() TO "anon";
GRANT ALL ON FUNCTION "public"."company_creator_owner"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_creator_owner"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_feature_enabled"("p_company_id" "uuid", "p_module_key" "text", "p_feature_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_module_enabled"("p_company_id" "uuid", "p_module_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_role"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_role"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."company_role"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_role"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."company_writable"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."company_writable"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."company_writable"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."company_writable"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."count_journal_entries"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."count_journal_entries"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."count_journal_entries"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_accounting_event"("p_company_id" "uuid", "p_source_type" "text", "p_source_id" "uuid", "p_accounting_event" "text", "p_entry_date" "date", "p_description" "text", "p_currency" "text", "p_idempotency_key" "uuid", "p_lines" "jsonb", "p_auto_post" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_accounting_event"("p_company_id" "uuid", "p_source_type" "text", "p_source_id" "uuid", "p_accounting_event" "text", "p_entry_date" "date", "p_description" "text", "p_currency" "text", "p_idempotency_key" "uuid", "p_lines" "jsonb", "p_auto_post" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_accounting_event"("p_company_id" "uuid", "p_source_type" "text", "p_source_id" "uuid", "p_accounting_event" "text", "p_entry_date" "date", "p_description" "text", "p_currency" "text", "p_idempotency_key" "uuid", "p_lines" "jsonb", "p_auto_post" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_api_integration"("integration_name" "text", "integration_type" "text", "integration_endpoint" "text", "integration_api_key" "text", "integration_headers" "text", "integration_events" "text"[], "integration_active" boolean, "integration_config" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_api_integration"("integration_name" "text", "integration_type" "text", "integration_endpoint" "text", "integration_api_key" "text", "integration_headers" "text", "integration_events" "text"[], "integration_active" boolean, "integration_config" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."create_api_integration"("integration_name" "text", "integration_type" "text", "integration_endpoint" "text", "integration_api_key" "text", "integration_headers" "text", "integration_events" "text"[], "integration_active" boolean, "integration_config" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_company_with_owner"("p_name" "text", "p_tax_number" "text", "p_phone" "text", "p_owner_user_id" "uuid", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_employee_accounts"("emp_id" "uuid", "emp_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_employee_accounts"("emp_id" "uuid", "emp_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_employee_accounts"("emp_id" "uuid", "emp_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_salary_journal_entry"("emp_id" "uuid", "salary_record_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_salary_journal_entry"("emp_id" "uuid", "salary_record_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_salary_journal_entry"("emp_id" "uuid", "salary_record_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_salon_invoice_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_client_id" "uuid", "p_service_id" "uuid", "p_issue_date" "date", "p_issue_time" "text", "p_subtotal" numeric, "p_taxable" numeric, "p_vat" numeric, "p_total" numeric, "p_vat_rate" numeric, "p_cash" numeric, "p_card" numeric, "p_journal_lines" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_salon_invoice_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_client_id" "uuid", "p_service_id" "uuid", "p_issue_date" "date", "p_issue_time" "text", "p_subtotal" numeric, "p_taxable" numeric, "p_vat" numeric, "p_total" numeric, "p_vat_rate" numeric, "p_cash" numeric, "p_card" numeric, "p_journal_lines" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_salon_invoice_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_client_id" "uuid", "p_service_id" "uuid", "p_issue_date" "date", "p_issue_time" "text", "p_subtotal" numeric, "p_taxable" numeric, "p_vat" numeric, "p_total" numeric, "p_vat_rate" numeric, "p_cash" numeric, "p_card" numeric, "p_journal_lines" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."delete_journal_entry"("p_entry_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."delete_journal_entry"("p_entry_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."delete_journal_entry"("p_entry_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."enforce_posted_entry_balance"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."enforce_posted_entry_balance"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."enforce_posted_entry_balance"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ensure_user_setup"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ensure_user_setup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."ensure_user_setup"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."generate_payroll_run_atomic"("p_company_id" "uuid", "p_number" "text", "p_period_year" integer, "p_period_month" integer, "p_totals" "jsonb", "p_lines" "jsonb", "p_penalty_assignment_ids" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."generate_payroll_run_atomic"("p_company_id" "uuid", "p_number" "text", "p_period_year" integer, "p_period_month" integer, "p_totals" "jsonb", "p_lines" "jsonb", "p_penalty_assignment_ids" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."generate_payroll_run_atomic"("p_company_id" "uuid", "p_number" "text", "p_period_year" integer, "p_period_month" integer, "p_totals" "jsonb", "p_lines" "jsonb", "p_penalty_assignment_ids" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_account_path"("account_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_account_path"("account_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_account_path"("account_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_all_companies"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_all_companies"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_all_companies"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_all_journal_entries"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_all_journal_entries"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_all_journal_entries"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_api_integrations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_api_integrations"() TO "service_role";
GRANT ALL ON FUNCTION "public"."get_api_integrations"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_current_user_role"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_current_user_role"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_current_user_role"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_default_company"("_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_default_company"("_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_default_company"("_user_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_integration_stats"("integration_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_integration_stats"("integration_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_integration_stats"("integration_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_journal_entry_attachment"("p_entry_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_journal_entry_attachment"("p_entry_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_journal_entry_attachment"("p_entry_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_or_create_account"("p_company" "uuid", "p_number" "text", "p_name" "text", "p_type" "text", "p_balance_type" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_or_create_account"("p_company" "uuid", "p_number" "text", "p_name" "text", "p_type" "text", "p_balance_type" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_or_create_account"("p_company" "uuid", "p_number" "text", "p_name" "text", "p_type" "text", "p_balance_type" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_unified_national_number"("company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_unified_national_number"("company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_unified_national_number"("company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_user_companies"("_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_user_companies"("_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_companies"("_user_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_accounting_period"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_accounting_period"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_accounting_period"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_accounting_period"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_agreement_limit"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_agreement_limit"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_agreement_limit"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_agreement_limit"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_company_row_writable"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_company_row_writable"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_company_row_writable"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_company_row_writable"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_company_writable"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_company_writable"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_company_writable"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_company_writable"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_journal_entry_v2"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_journal_entry_v2"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_journal_entry_v2"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_journal_entry_v2"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_journal_line"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_journal_line"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_journal_line"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_journal_line"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_membership_not_investor"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_membership_not_investor"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_membership_not_investor"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_membership_not_investor"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_membership_roles"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_membership_roles"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_membership_roles"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_membership_roles"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_permission_grant"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_permission_grant"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_permission_grant"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_permission_grant"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_subscription_limit"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_subscription_limit"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_subscription_limit"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_subscription_limit"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."handle_new_user_setup"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."handle_new_user_setup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user_setup"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."handle_tender_stage_change"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."handle_tender_stage_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_tender_stage_change"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_any_company_role"("_user_id" "uuid", "_company_id" "uuid", "_roles" "public"."app_role"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_any_company_role"("_user_id" "uuid", "_company_id" "uuid", "_roles" "public"."app_role"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_any_company_role"("_user_id" "uuid", "_company_id" "uuid", "_roles" "public"."app_role"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_any_role"("_user_id" "uuid", "_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_any_role"("_user_id" "uuid", "_roles" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_any_role"("_user_id" "uuid", "_roles" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_company_role"("p_company_id" "uuid", "p_roles" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_company_role"("_user_id" "uuid", "_company_id" "uuid", "_role" "public"."app_role") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_company_role"("_user_id" "uuid", "_company_id" "uuid", "_role" "public"."app_role") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_company_role"("_user_id" "uuid", "_company_id" "uuid", "_role" "public"."app_role") TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_permission"("_user_id" "uuid", "_permission" "text", "_resource_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_permission"("_user_id" "uuid", "_permission" "text", "_resource_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_permission"("_user_id" "uuid", "_permission" "text", "_resource_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_role"("_role" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_role"("_role" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_role"("_role" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."has_role"("_user_id" "uuid", "_role" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_role"("_user_id" "uuid", "_role" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_role"("_user_id" "uuid", "_role" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."insert_stock_movements_internal"("p_company_id" "uuid", "p_key" "text", "p_movements" "jsonb", "p_source_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."insert_stock_movements_internal"("p_company_id" "uuid", "p_key" "text", "p_movements" "jsonb", "p_source_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."investor_company_ids"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."investor_company_ids"() TO "anon";
GRANT ALL ON FUNCTION "public"."investor_company_ids"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."investor_company_ids"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."investor_company_report"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."investor_company_report"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."investor_company_report"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."investor_company_report"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."investor_my_history"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."investor_my_history"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."investor_my_history"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."investor_my_history"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."investor_my_portal"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."investor_my_portal"() TO "anon";
GRANT ALL ON FUNCTION "public"."investor_my_portal"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."investor_my_portal"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."investor_partner_ids"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."investor_partner_ids"() TO "anon";
GRANT ALL ON FUNCTION "public"."investor_partner_ids"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."investor_partner_ids"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."invoices_guard_phase4"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invoices_guard_phase4"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_admin_owner"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_admin_owner"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_admin_owner"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_company_admin"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_company_admin"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_company_admin"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_company_admin"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_company_member"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_company_member"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_company_member"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_company_member"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_company_owner"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_company_owner"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_company_owner"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_company_owner"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_finance_staff"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_finance_staff"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_finance_staff"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_hr_or_finance"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_hr_or_finance"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_hr_or_finance"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_hr_staff"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_hr_staff"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_hr_staff"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_investor_user"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_investor_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_investor_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_investor_user"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_platform_owner"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_platform_owner"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_platform_owner"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_platform_owner"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."issue_invoice_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb", "p_stock_movements" "jsonb", "p_stock_journal_description" "text", "p_stock_journal_lines" "jsonb", "p_zatca_qr" "text", "p_issue_time" "text", "p_match_status" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."issue_invoice_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb", "p_stock_movements" "jsonb", "p_stock_journal_description" "text", "p_stock_journal_lines" "jsonb", "p_zatca_qr" "text", "p_issue_time" "text", "p_match_status" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."issue_invoice_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb", "p_stock_movements" "jsonb", "p_stock_journal_description" "text", "p_stock_journal_lines" "jsonb", "p_zatca_qr" "text", "p_issue_time" "text", "p_match_status" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."log_audit_trail"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."log_audit_trail"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_audit_trail"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."log_integration_error"("integration_id" "uuid", "event_name" "text", "error_msg" "text", "payload_data" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."log_integration_error"("integration_id" "uuid", "event_name" "text", "error_msg" "text", "payload_data" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_integration_error"("integration_id" "uuid", "event_name" "text", "error_msg" "text", "payload_data" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."log_system_activity"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."log_system_activity"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_system_activity"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."my_company_ids"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_company_ids"() TO "anon";
GRANT ALL ON FUNCTION "public"."my_company_ids"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."my_company_ids"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."my_primary_company_id"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."my_primary_company_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."my_primary_company_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."my_primary_company_id"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."pay_payroll_run_atomic"("p_run_id" "uuid", "p_kind" "text", "p_amount" numeric, "p_bank_account_id" "uuid", "p_payment_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pay_payroll_run_atomic"("p_run_id" "uuid", "p_kind" "text", "p_amount" numeric, "p_bank_account_id" "uuid", "p_payment_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pay_payroll_run_atomic"("p_run_id" "uuid", "p_kind" "text", "p_amount" numeric, "p_bank_account_id" "uuid", "p_payment_date" "date", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."payroll_absence_once_guard"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."payroll_absence_once_guard"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."period_locked_for"("p_company_id" "uuid", "p_date" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."platform_clients"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."platform_clients"() TO "anon";
GRANT ALL ON FUNCTION "public"."platform_clients"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."platform_clients"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."platform_module_keys"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."platform_module_keys"() TO "anon";
GRANT ALL ON FUNCTION "public"."platform_module_keys"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."platform_module_keys"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."platform_subscription_action"("p_company_id" "uuid", "p_action" "text", "p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."platform_trial_companies"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."platform_trial_companies"() TO "anon";
GRANT ALL ON FUNCTION "public"."platform_trial_companies"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."platform_trial_companies"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."platform_update_client"("p_company_id" "uuid", "p_months" integer, "p_max_login" integer, "p_max_employees" integer, "p_max_branches" integer, "p_full_access" boolean, "p_modules" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."post_goods_receipt_atomic"("p_purchase_order_id" "uuid", "p_idempotency_key" "text", "p_number" "text", "p_receipt_date" "date", "p_lines" "jsonb", "p_stock_movements" "jsonb", "p_journal_description" "text", "p_journal_lines" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_goods_receipt_atomic"("p_purchase_order_id" "uuid", "p_idempotency_key" "text", "p_number" "text", "p_receipt_date" "date", "p_lines" "jsonb", "p_stock_movements" "jsonb", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."post_goods_receipt_atomic"("p_purchase_order_id" "uuid", "p_idempotency_key" "text", "p_number" "text", "p_receipt_date" "date", "p_lines" "jsonb", "p_stock_movements" "jsonb", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."post_journal_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_entry_date" "date", "p_description" "text", "p_document_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_journal_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_entry_date" "date", "p_description" "text", "p_document_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."post_journal_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_entry_date" "date", "p_description" "text", "p_document_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."post_journal_internal"("p_company_id" "uuid", "p_key" "text", "p_date" "date", "p_description" "text", "p_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."post_journal_internal"("p_company_id" "uuid", "p_key" "text", "p_date" "date", "p_description" "text", "p_ref" "text", "p_lines" "jsonb", "p_reversal_of" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."process_salary_record"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."process_salary_record"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."process_salary_record"() TO "service_role";



GRANT ALL ON FUNCTION "public"."products_sync_name"() TO "anon";
GRANT ALL ON FUNCTION "public"."products_sync_name"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."products_sync_name"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."protect_posted_journal_entries"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."protect_posted_journal_entries"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_posted_journal_entries"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."protect_posted_journal_entry"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."protect_posted_journal_entry"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_posted_journal_entry"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."protect_posted_journal_item"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."protect_posted_journal_item"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_posted_journal_item"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."protect_posted_journal_items"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."protect_posted_journal_items"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."protect_posted_journal_items"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."provision_tenant"("p_name" "text", "p_tenant_type" "text", "p_owner_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."provision_tenant"("p_name" "text", "p_tenant_type" "text", "p_owner_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."provision_tenant"("p_name" "text", "p_tenant_type" "text", "p_owner_user_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_invoice_payment_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_amount" numeric, "p_payment_date" "date", "p_bank_account_id" "uuid", "p_journal_description" "text", "p_journal_lines" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_invoice_payment_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_amount" numeric, "p_payment_date" "date", "p_bank_account_id" "uuid", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."record_invoice_payment_atomic"("p_invoice_id" "uuid", "p_idempotency_key" "text", "p_amount" numeric, "p_payment_date" "date", "p_bank_account_id" "uuid", "p_journal_description" "text", "p_journal_lines" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_stock_movements_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_movements" "jsonb", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_stock_movements_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_movements" "jsonb", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."record_stock_movements_atomic"("p_company_id" "uuid", "p_idempotency_key" "text", "p_movements" "jsonb", "p_journal_description" "text", "p_journal_date" "date", "p_journal_lines" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reject_agreement_change_request"("p_request_id" "uuid", "p_decider" "uuid", "p_decision_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reject_agreement_change_request"("p_request_id" "uuid", "p_decider" "uuid", "p_decision_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."request_upgrade"("p_company_id" "uuid", "p_note" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reset_journal_entry_attachment"("p_entry_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reset_journal_entry_attachment"("p_entry_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."reset_journal_entry_attachment"("p_entry_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."seed_chart_of_accounts"("p_company" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."seed_chart_of_accounts"("p_company" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_journal_entry_defaults"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_journal_entry_defaults"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_journal_entry_defaults"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."setup_new_employee"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."setup_new_employee"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."setup_new_employee"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_tenant_type" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."start_trial_tenant"("p_name" "text", "p_legal_form" "text", "p_activity" "text", "p_cr_number" "text", "p_cr_city" "text", "p_cr_expiry" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."stock_movements_guard_phase4"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."stock_movements_guard_phase4"() TO "service_role";



GRANT ALL ON FUNCTION "public"."stock_movements_sync_type"() TO "anon";
GRANT ALL ON FUNCTION "public"."stock_movements_sync_type"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."stock_movements_sync_type"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") TO "anon";
GRANT ALL ON FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."subscription_effective_status"("p_status" "text", "p_trial_ends_at" timestamp with time zone, "p_period_end" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."subscription_usage"("p_company_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."subscription_usage"("p_company_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."subscription_usage"("p_company_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."subscription_usage"("p_company_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."sync_journal_item_account_number"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."sync_journal_item_account_number"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."sync_journal_item_account_number"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."tenant_fill_company_id"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."tenant_fill_company_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."tenant_fill_company_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."tenant_fill_company_id"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_seed_chart"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_seed_chart"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_seed_chart"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_leave_balance_update"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_leave_balance_update"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_leave_balance_update"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_payroll_to_finance"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_payroll_to_finance"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_payroll_to_finance"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_set_updated_at"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_set_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_update_employee_salary"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_update_employee_salary"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_update_employee_salary"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_api_integrations_updated_at"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_api_integrations_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_api_integrations_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_company_information"("p_company_id" "uuid", "p_unified_national_number" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_company_information"("p_company_id" "uuid", "p_unified_national_number" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_company_information"("p_company_id" "uuid", "p_unified_national_number" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_company_name"("p_company_id" "uuid", "p_new_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_company_name"("p_company_id" "uuid", "p_new_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_company_name"("p_company_id" "uuid", "p_new_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_integration_sync"("integration_id" "uuid", "sync_time" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_integration_sync"("integration_id" "uuid", "sync_time" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_integration_sync"("integration_id" "uuid", "sync_time" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."update_journal_entry_attachment"("p_entry_id" "uuid", "p_attachment_url" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_journal_entry_attachment"("p_entry_id" "uuid", "p_attachment_url" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_journal_entry_attachment"("p_entry_id" "uuid", "p_attachment_url" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."validate_journal_entry_balance"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."validate_journal_entry_balance"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_journal_entry_balance"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."validate_journal_entry_on_item_change"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."validate_journal_entry_on_item_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_journal_entry_on_item_change"() TO "service_role";




































GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."Pro-1.1" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."Pro-1.1" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."Pro-1.1" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."absence_cases" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."absence_cases" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_events" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_events" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_events" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_periods" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_periods" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_transactions" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_transactions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."accounting_transactions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."agreement_change_requests" TO "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."agreement_change_requests" TO "authenticated";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."alert_logs" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."alert_logs" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."alert_logs" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."allowance_types" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."allowance_types" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."api_integrations" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."api_integrations" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."api_integrations" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."asset_disposals" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."asset_disposals" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_automation_settings" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_automation_settings" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_automation_settings" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_files" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_files" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_files" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_monthly_summaries" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_monthly_summaries" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_qr_tokens" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_qr_tokens" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_records" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."attendance_records" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."audit_log" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."audit_log" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."audit_trail" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."audit_trail" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."audit_trail" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."auto_saves" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."auto_saves" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."auto_saves" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_accounts" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_accounts" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_integration" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_integration" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_integration" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_transactions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."bank_transactions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."branches" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."branches" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."business_goals" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."business_goals" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_history" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_history" TO "service_role";



GRANT ALL ON SEQUENCE "public"."capital_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."capital_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."capital_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_management" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_management" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_movements" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_movements" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."capital_movements" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."cash_flow" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."cash_flow" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."chart_of_accounts" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."chart_of_accounts" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."client_categories" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."client_categories" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."client_categories" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."clients" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."clients" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commission_rules" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commission_rules" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commission_rules" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commissions" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commissions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."commissions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."communication_settings" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."communication_settings" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."companies" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."companies" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."companies" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_Info" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_Info" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_Info" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_agreements" TO "service_role";
GRANT SELECT ON TABLE "public"."company_agreements" TO "authenticated";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_documents" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_documents" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_entitlements" TO "service_role";
GRANT SELECT ON TABLE "public"."company_entitlements" TO "authenticated";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_partners" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_partners" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."company_subscriptions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."company_subscriptions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_activities" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_activities" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_opportunities" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_opportunities" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_quote_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_quote_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_quotes" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."crm_quotes" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."custom_permissions" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."custom_permissions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."custom_permissions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."data_export_log" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."data_export_log" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."data_export_log" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."data_sync_log" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."data_sync_log" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."data_sync_log" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."departments" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."departments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."departments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."depreciation_entries" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."depreciation_entries" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."email_settings" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."email_settings" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."email_settings" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_accounts" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_accounts" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_accounts" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_benefits" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_benefits" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_benefits" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_component_assignments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_component_assignments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_documents" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_documents" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_incentives" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_incentives" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_incentives" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_leave_balances" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_leave_balances" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_leave_balances" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_performance" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_performance" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_performance" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_salaries" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_salaries" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_salaries" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_salary_structures" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_salary_structures" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_schedules" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_schedules" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_violations" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_violations" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employee_violations" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employees" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."employees" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."end_of_service_calculations" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."end_of_service_calculations" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."establishment_conversions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."establishment_conversions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."example_table" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."example_table" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."example_table" TO "service_role";



GRANT ALL ON SEQUENCE "public"."example_table_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."example_table_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."example_table_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."financials" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."financials" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."fixed_assets" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."fixed_assets" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."goods_receipt_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."goods_receipt_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."goods_receipts" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."goods_receipts" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."gosi_integration" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."gosi_integration" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."gosi_integration" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."government_fees" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."government_fees" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."government_integration" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."government_integration" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."government_integration" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."hr_regulations" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."hr_regulations" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."hr_regulations" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."import_batches" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."import_batches" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."import_batches" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."integration_logs" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."integration_logs" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."integration_logs" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_distributions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_distributions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_payments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_payments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_share_changes" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partner_share_changes" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partners" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."internal_partners" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."investor_links" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."investor_links" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."investor_links" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoice_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoice_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoice_payments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoice_payments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoices" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."invoices" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."job_titles" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."job_titles" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."job_titles" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entries" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entries" TO "service_role";



GRANT ALL ON SEQUENCE "public"."journal_entry_v2_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."journal_entry_v2_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."journal_entry_v2_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entries_v2" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entries_v2" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entry_items" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_entry_items" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."journal_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."leave_requests" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."leave_requests" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."leaves" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."leaves" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."leaves" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notification_logs" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notification_logs" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notification_logs" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notification_outbox" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notification_outbox" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notifications" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."notifications" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."onboarding_tasks" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."onboarding_tasks" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."ownership_event_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."ownership_event_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."ownership_events" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."ownership_events" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."partner_capital_distribution" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."partner_capital_distribution" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."partner_capital_distribution" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_cycles" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_cycles" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_cycles" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_journal_entries" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_journal_entries" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_journal_entries" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_line_components" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_line_components" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_runs" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_runs" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_settings" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."payroll_settings" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."period_closings" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."period_closings" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."permission_grants" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."permission_grants" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_audit_log" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_audit_log" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_audit_log" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_owners" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_owners" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."platform_owners" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."policy_references" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."policy_references" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."products" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."products" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_categories" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_categories" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_employee_assignments" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_employee_assignments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_employee_assignments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_expenses" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_expenses" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_invoices" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_invoices" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_records" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_records" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_tasks" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."project_tasks" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."projects" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."projects" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_order_items" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_order_items" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_order_items" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_order_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_order_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_orders" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_orders" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_request_lines" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_request_lines" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_requests" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."purchase_requests" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."role_permissions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."role_permissions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_components" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_components" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_deductions" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_deductions" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_deductions" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_details" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_details" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_details" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_records" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salary_records" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_appointments" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_appointments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_appointments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_branches" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_branches" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_branches" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_customers" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_customers" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_customers" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_employees" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_employees" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_employees" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoice_items" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoice_items" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoice_items" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoices" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoices" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_invoices" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_payments" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_payments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_payments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_services" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_services" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."salon_services" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."security_audit_log" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."security_audit_log" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."security_audit_log" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."share_classes" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."share_classes" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."sponsorship_transfer_fees" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."sponsorship_transfer_fees" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."stock_movements" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."stock_movements" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."subscription_invoices" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."subscription_invoices" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."subscription_plans" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."subscription_plans" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."subscription_renewal_requests" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE ON TABLE "public"."subscription_renewal_requests" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."subscription_renewal_requests" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."supplier_payments" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."supplier_payments" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."supplier_payments" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."suppliers" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."suppliers" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_activity" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_activity" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_activity" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_preferences" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_preferences" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."system_preferences" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tender_activities" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tender_activities" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tender_activities" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tenders" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tenders" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."tenders" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."user_roles" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."user_roles" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."user_roles" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."users_companies" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."users_companies" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_balance" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_balance" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_balance" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_requests" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_requests" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."vacation_requests" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."violation_types" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."violation_types" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."violation_types" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."warehouses" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."warehouses" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."work_schedules" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."work_schedules" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."wps_exports" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."wps_exports" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."zakat_calculations" TO "authenticated";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLE "public"."zakat_calculations" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,UPDATE ON TABLES TO "service_role";
































-- Storage bucket configuration (private buckets; configuration only, no objects/data).
insert into storage.buckets(id,name,public) values('documents','documents',false),('employee-documents','employee-documents',false),('employee-files','employee-files',false),('employee-photos','employee-photos',false),('pro2_private_docs','pro2_private_docs',false) on conflict(id) do update set public=false;
