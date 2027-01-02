-- إصلاح ملاحظات مراجعة PR #11 (مكدّسة فوق 20270102020000).
-- قابلة لإعادة التشغيل والتحقق: كل كائن create or replace / drop trigger
-- if exists، ولا حذف بيانات. على staging طُبقت الهجرات السابقة يدوياً عبر
-- SQL Editor لا أداة هجرات، ولذلك سجل supabase_migrations فارغ هناك؛
-- التحقق يكون بفحص pg_proc/pg_trigger أو public.invoice_guard_status()
-- قبل التطبيق وبعده، لا بافتراض سجل الهجرات. لا تُطبق على الإنتاج إلا
-- بقرار تركي بعد الأدلة.

-- ===== 1) مورد أمر الشراء إلزامي ومطابق، والشركة على الطرفين =====
create or replace function public.guard_invoice_references()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_po_supplier uuid; v_po_company uuid;
begin
  if new.company_id is null then
    raise exception 'فاتورة بلا شركة لا تقبل مراجع';
  end if;
  perform public.assert_invoice_ref_company(new.company_id,new.client_id,'clients','العميل');
  perform public.assert_invoice_ref_company(new.company_id,new.project_id,'projects','المشروع');
  perform public.assert_invoice_ref_company(new.company_id,new.supplier_id,'suppliers','المورد');
  perform public.assert_invoice_ref_company(new.company_id,new.purchase_order_id,'purchase_orders','أمر الشراء');
  perform public.assert_invoice_ref_company(new.company_id,new.original_invoice_id,'invoices','الفاتورة الأصلية');
  perform public.assert_invoice_ref_company(new.company_id,new.receivable_payable_account_id,'chart_of_accounts','حساب الذمم',true);
  perform public.assert_invoice_ref_company(new.company_id,new.revenue_expense_account_id,'chart_of_accounts','حساب الإيراد أو المصروف',true);
  perform public.assert_invoice_ref_company(new.company_id,new.vat_account_id,'chart_of_accounts','حساب الضريبة',true);
  perform public.assert_invoice_ref_company(new.company_id,new.journal_entry_id,'journal_entries_v2','قيد الفاتورة');
  perform public.assert_invoice_ref_company(new.company_id,new.stock_journal_entry_id,'journal_entries_v2','قيد المخزون');
  if new.purchase_order_id is not null then
    if new.supplier_id is null then
      raise exception 'فاتورة مرتبطة بأمر شراء بلا مورد؛ المورد إلزامي ومطابق لمورد أمر الشراء';
    end if;
    select supplier_id, company_id into v_po_supplier, v_po_company
    from public.purchase_orders where id = new.purchase_order_id;
    if v_po_company is distinct from new.company_id then
      raise exception 'مرجع الفاتورة من شركة أخرى: أمر الشراء';
    end if;
    if v_po_supplier is distinct from new.supplier_id then
      raise exception 'مورد الفاتورة لا يطابق مورد أمر الشراء';
    end if;
  end if;
  if new.original_invoice_id is not null and new.original_invoice_id = new.id then
    raise exception 'الفاتورة لا تكون مرجعاً لنفسها';
  end if;
  return new;
end $$;
drop trigger if exists invoices_references_company_guard on public.invoices;
create trigger invoices_references_company_guard
  before insert or update of company_id,client_id,project_id,supplier_id,
    purchase_order_id,original_invoice_id,receivable_payable_account_id,
    revenue_expense_account_id,vat_account_id,journal_entry_id,stock_journal_entry_id
  on public.invoices for each row execute function public.guard_invoice_references();
revoke all on function public.guard_invoice_references()
  from public, anon, authenticated;

-- ===== 2) بنود الفاتورة المصدرة غير قابلة للتعديل إطلاقاً =====
-- الوصف والمنتج والكمية والسعر والمستودع وبند أمر الشراء مقفلة بعد
-- الإصدار ولو بقي الإجمالي صحيحاً؛ التصحيح بإشعار/قيد عكسي. استثناء
-- واحد ضيق: إدراج بند فاتورة أُنشئت مصدرة في المعاملة نفسها (مسار
-- الصالون الذري يدرج الرأس مصدراً ثم البند)، ويُثبت بـ xmin المعاملة.
create or replace function public.guard_issued_invoice_line_immutable()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text; v_xmin xid;
begin
  if tg_op = 'INSERT' then
    select status, xmin into v_status, v_xmin
    from public.invoices where id = new.invoice_id;
    if v_status in ('issued','partially_paid','paid','overdue')
       and v_xmin::text <> pg_current_xact_id()::text then
      raise exception 'بنود الفاتورة المصدرة غير قابلة للإضافة أو التعديل؛ صححها بإشعار أو قيد عكسي';
    end if;
    return new;
  end if;
  select status into v_status from public.invoices where id = old.invoice_id;
  if v_status in ('issued','partially_paid','paid','overdue') then
    raise exception 'بنود الفاتورة المصدرة غير قابلة للتعديل أو الحذف؛ صححها بإشعار أو قيد عكسي';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists invoice_lines_issued_immutable_guard on public.invoice_lines;
create trigger invoice_lines_issued_immutable_guard
  before insert or update or delete on public.invoice_lines
  for each row execute function public.guard_issued_invoice_line_immutable();
revoke all on function public.guard_issued_invoice_line_immutable()
  from public, anon, authenticated;

-- ===== 3) إلغاء المرحلة بلا عكس مرفوض؛ والمدفوعة لا تُلغى قبل رد الدفع =====
create or replace function public.guard_issued_invoice_immutable()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('issued','partially_paid','paid','overdue') then
    if new.company_id is distinct from old.company_id
       or new.kind is distinct from old.kind
       or new.number is distinct from old.number
       or new.document_type is distinct from old.document_type
       or new.client_id is distinct from old.client_id
       or new.partner_name is distinct from old.partner_name
       or new.project_id is distinct from old.project_id
       or new.supplier_id is distinct from old.supplier_id
       or new.purchase_order_id is distinct from old.purchase_order_id
       or new.original_invoice_id is distinct from old.original_invoice_id
       or new.issue_date is distinct from old.issue_date
       or new.due_date is distinct from old.due_date
       or new.subtotal is distinct from old.subtotal
       or new.discount is distinct from old.discount
       or new.taxable is distinct from old.taxable
       or new.vat is distinct from old.vat
       or new.total is distinct from old.total
       or new.receivable_payable_account_id is distinct from old.receivable_payable_account_id
       or new.revenue_expense_account_id is distinct from old.revenue_expense_account_id
       or new.vat_account_id is distinct from old.vat_account_id then
      raise exception 'الفاتورة المصدرة غير قابلة للتعديل؛ صححها بإشعار أو قيد عكسي';
    end if;
    if new.status not in ('issued','partially_paid','paid','overdue','cancelled') then
      raise exception 'انتقال حالة غير مسموح لفاتورة مصدرة: %', new.status;
    end if;
    if new.status = 'cancelled' and old.status <> 'cancelled' then
      if old.status in ('partially_paid','paid') then
        raise exception 'فاتورة عليها دفع لا تُلغى؛ رد الدفع بقيد عكسي أولاً';
      end if;
      if old.journal_entry_id is not null and not exists (
        select 1 from public.journal_entries_v2 r
        where r.reversal_of = old.journal_entry_id
          and r.status = 'posted'
          and r.company_id is not distinct from old.company_id) then
        raise exception 'إلغاء فاتورة مرحلة بلا قيد عكسي مرحل مرتبط بها ومن نفس الشركة مرفوض؛ استخدم cancel_invoice_atomic';
      end if;
      if old.stock_journal_entry_id is not null and not exists (
        select 1 from public.journal_entries_v2 r
        where r.reversal_of = old.stock_journal_entry_id
          and r.status = 'posted'
          and r.company_id is not distinct from old.company_id) then
        raise exception 'إلغاء فاتورة مرحلة بلا قيد عكسي مرحل لقيد المخزون ومن نفس الشركة مرفوض؛ استخدم cancel_invoice_atomic';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists invoices_issued_immutable_guard on public.invoices;
create trigger invoices_issued_immutable_guard
  before update on public.invoices
  for each row execute function public.guard_issued_invoice_immutable();
revoke all on function public.guard_issued_invoice_immutable()
  from public, anon, authenticated;

-- ===== 4) إلغاء ذري: قيد عكسي مرحل مرتبط ثم إلغاء، أو لا شيء =====
create or replace function public.cancel_invoice_atomic(
  p_invoice_id uuid, p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_journal uuid;
  v_reversal uuid;
  v_reversals uuid[] := '{}';
  v_debit numeric; v_credit numeric; v_lines int;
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
    select r.id into v_reversal from public.journal_entries_v2 r
    where r.reversal_of = v_journal and r.status = 'posted'
      and r.company_id is not distinct from v_inv.company_id
    limit 1;
    if v_reversal is null then
      select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*)
        into v_debit, v_credit, v_lines
      from public.journal_lines where entry_id = v_journal;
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
      from public.journal_lines where entry_id = v_journal;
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
  'pro-2 PR11: atomic invoice cancel with posted same-company reversal journal(s)';

-- ===== 5) تحقق قابل للاستعلام من حالة الحراس والتواقيع =====
create or replace function public.invoice_guard_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'migration', '20270102030000_pr11_review_fixes',
    'rpc_signatures', coalesce((select jsonb_agg(
        p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
        order by p.proname)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in
        ('create_invoice_atomic','issue_invoice_atomic','cancel_invoice_atomic')), '[]'::jsonb),
    'triggers', coalesce((select jsonb_agg(t.tgname order by t.tgname)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal
        and c.relname in ('invoices','invoice_lines')), '[]'::jsonb));
$$;
revoke all on function public.invoice_guard_status() from public, anon;
grant execute on function public.invoice_guard_status() to authenticated;

notify pgrst, 'reload schema';
