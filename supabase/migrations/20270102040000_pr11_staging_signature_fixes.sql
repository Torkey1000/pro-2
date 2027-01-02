-- إصلاح عيوب نسخة PR #11 المكتشفة على staging (مكدّسة فوق 20270102030000):
-- 1) invoice_guard_status كان يبحث عن issue_invoice_atomic(uuid,uuid)
--    وهو توقيع غير موجود؛ الصحيح 11 وسيطاً آخرها p_match_status text.
-- 2) cancel_invoice_atomic كان يستدعي reverse_journal_entry_v2 غير
--    الموجودة، وassert_company_writer بوسيط واحد بينما الفعلية وسيطان
--    (uuid, text[]). العكس هنا داخلي ذري، بلا اعتماد على دالة غائبة.
-- قابلة لإعادة التشغيل، ولا حذف بيانات. staging فقط حتى قرار تركي.

-- تحقق صريح قبل أي استبدال: لا نخمّن حالة القاعدة.
do $$
begin
  if to_regprocedure('public.assert_company_writer(uuid,text[])') is null then
    raise exception 'assert_company_writer(uuid,text[]) غير موجودة؛ طبّق هجرات المحاسبة الذرية أولاً';
  end if;
  if to_regprocedure('public.issue_invoice_atomic(uuid,text,text,date,jsonb,jsonb,text,jsonb,text,text,text)') is null then
    raise exception 'issue_invoice_atomic بالتوقيع ذي 11 وسيطاً غير موجودة؛ طبّق 20270102020000 أولاً';
  end if;
  if to_regprocedure('public.create_invoice_atomic(jsonb,jsonb)') is null then
    raise exception 'create_invoice_atomic(jsonb,jsonb) غير موجودة؛ طبّق 20270102020000 أولاً';
  end if;
end $$;

-- ===== إلغاء ذري مصحح: assert بوسيطين وعكس داخلي بلا دالة غائبة =====
create or replace function public.cancel_invoice_atomic(
  p_invoice_id uuid, p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_journal uuid;
  v_reversal uuid;
  v_reversals uuid[] := '{}';
  v_debit numeric; v_credit numeric; v_lines int;
  v_journal_company uuid; v_journal_status text;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  perform public.assert_company_writer(v_inv.company_id,
    array['owner','admin','accountant']);
  if v_inv.status = 'cancelled' then
    return jsonb_build_object('invoice_id', v_inv.id, 'already', true,
      'status', 'cancelled');
  end if;
  if v_inv.status in ('partially_paid','paid') then
    raise exception 'فاتورة عليها دفع لا تُلغى؛ رد الدفع بقيد عكسي أولاً';
  end if;
  if v_inv.status not in ('draft','issued','overdue') then
    raise exception 'حالة فاتورة لا تقبل الإلغاء: %', v_inv.status;
  end if;
  foreach v_journal in array array[v_inv.journal_entry_id, v_inv.stock_journal_entry_id]
  loop
    if v_journal is null then continue; end if;
    select company_id, status into v_journal_company, v_journal_status
    from public.journal_entries_v2 where id = v_journal;
    if not found or v_journal_company is distinct from v_inv.company_id then
      raise exception 'قيد الفاتورة غير موجود أو من شركة أخرى؛ الإلغاء الذري توقف ولم يُكتب شيء';
    end if;
    select r.id into v_reversal from public.journal_entries_v2 r
    where r.reversal_of = v_journal and r.status = 'posted'
      and r.company_id is not distinct from v_inv.company_id
    limit 1;
    if v_reversal is null then
      if v_journal_status <> 'posted' then
        raise exception 'قيد الفاتورة غير مرحل؛ الإلغاء الذري توقف ولم يُكتب شيء';
      end if;
      select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*)
        into v_debit, v_credit, v_lines
      from public.journal_lines
      where entry_id = v_journal
        and company_id is not distinct from v_inv.company_id;
      if v_lines < 2 or v_debit <> v_credit or v_debit = 0 then
        raise exception 'قيد الفاتورة غير متوازن أو بلا بنود؛ الإلغاء الذري توقف ولم يُكتب شيء';
      end if;
      insert into public.journal_entries_v2 (
        company_id, entry_date, description, status, document_ref,
        reversal_of, idempotency_key, created_by)
      select v_inv.company_id, current_date,
        'قيد عكسي لإلغاء فاتورة ' || coalesce(v_inv.number,''),
        'draft', coalesce(v_inv.number,''), v_journal,
        case when p_idempotency_key is null then null
             else p_idempotency_key || ':' || v_journal::text end,
        auth.uid()
      returning id into v_reversal;
      insert into public.journal_lines (
        entry_id, account_id, debit, credit, cost_center, project_id,
        line_description, company_id)
      select v_reversal, account_id, credit, debit, cost_center, project_id,
        line_description, company_id
      from public.journal_lines
      where entry_id = v_journal
        and company_id is not distinct from v_inv.company_id;
      update public.journal_entries_v2
      set status = 'posted', posted_at = now(), posted_by = auth.uid()
      where id = v_reversal;
      update public.journal_entries_v2
      set status = 'reversed', reversed_by = v_reversal
      where id = v_journal and status = 'posted';
    end if;
    v_reversals := v_reversals || v_reversal;
  end loop;
  update public.invoices set status = 'cancelled' where id = v_inv.id;
  return jsonb_build_object('invoice_id', v_inv.id, 'already', false,
    'status', 'cancelled', 'reversal_journal_ids', to_jsonb(v_reversals));
end $$;
revoke all on function public.cancel_invoice_atomic(uuid,text) from public, anon;
grant execute on function public.cancel_invoice_atomic(uuid,text) to authenticated;
comment on function public.cancel_invoice_atomic(uuid,text) is
  'pro-2 PR11 staging fix: assert_company_writer(uuid,text[]), inline atomic reversal, no reverse_journal_entry_v2';

-- ===== حالة الحراس بتواقيع صريحة صحيحة لا تخمين بالأسماء =====
create or replace function public.invoice_guard_status()
returns jsonb language sql stable security definer set search_path = public as $$
  with sig as (
    select
      to_regprocedure('public.create_invoice_atomic(jsonb,jsonb)') as create_oid,
      to_regprocedure('public.issue_invoice_atomic(uuid,text,text,date,jsonb,jsonb,text,jsonb,text,text,text)') as issue_oid,
      to_regprocedure('public.cancel_invoice_atomic(uuid,text)') as cancel_oid,
      to_regprocedure('public.assert_company_writer(uuid,text[])') as writer_oid
  )
  select jsonb_build_object(
    'migration', '20270102040000_pr11_staging_signature_fixes',
    'rpc_signatures', jsonb_build_object(
      'create_invoice_atomic', case when create_oid is null then null
        else 'create_invoice_atomic(' || pg_get_function_identity_arguments(create_oid) || ')' end,
      'issue_invoice_atomic', case when issue_oid is null then null
        else 'issue_invoice_atomic(' || pg_get_function_identity_arguments(issue_oid) || ')' end,
      'cancel_invoice_atomic', case when cancel_oid is null then null
        else 'cancel_invoice_atomic(' || pg_get_function_identity_arguments(cancel_oid) || ')' end,
      'assert_company_writer', case when writer_oid is null then null
        else 'assert_company_writer(' || pg_get_function_identity_arguments(writer_oid) || ')' end),
    'rpc_present', jsonb_build_object(
      'create_invoice_atomic', create_oid is not null,
      'issue_invoice_atomic', issue_oid is not null,
      'cancel_invoice_atomic', cancel_oid is not null,
      'assert_company_writer', writer_oid is not null),
    'triggers', coalesce((select jsonb_agg(t.tgname order by t.tgname)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal
        and c.relname in ('invoices','invoice_lines')), '[]'::jsonb))
  from sig;
$$;
revoke all on function public.invoice_guard_status() from public, anon;
grant execute on function public.invoice_guard_status() to authenticated;

notify pgrst, 'reload schema';
