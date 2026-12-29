-- إصلاحات مراجعة 2026-12-29: عزل ملفات الموظفين وتقارير المستثمرين،
-- تحقق محاسبي على الخادم، وتجميع كميات الاستلام، وإتاحة أيام الإجازة المعتمدة
-- لملخص الحضور دون كشف أسبابها. لا حذف لبيانات أو جداول.

-- ===== ملفات الموظفين: owner/admin/hr فقط، وبقية مستندات الشركة للأعضاء =====
do $$
declare pol record;
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'storage' and table_name = 'objects')
     and to_regprocedure('public.is_company_member(uuid)') is not null
     and to_regprocedure('public.has_company_role(uuid,text[])') is not null then
    for pol in
      select policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname like 'pro2_private_docs_%'
    loop
      execute format('drop policy if exists %I on storage.objects', pol.policyname);
    end loop;
    execute $p$
      create policy pro2_private_docs_select on storage.objects
        for select to authenticated
        using (
          (bucket_id = 'documents' and public.is_company_member(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end))
          or
          (bucket_id = 'employee-files' and public.has_company_role(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end,
            array['owner','admin','hr']))
        )$p$;
    execute $p$
      create policy pro2_private_docs_insert on storage.objects
        for insert to authenticated
        with check (
          (bucket_id = 'documents' and public.is_company_member(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end))
          or
          (bucket_id = 'employee-files' and public.has_company_role(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end,
            array['owner','admin','hr']))
        )$p$;
    execute $p$
      create policy pro2_private_docs_update on storage.objects
        for update to authenticated
        using (
          (bucket_id = 'documents' and public.is_company_member(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end))
          or
          (bucket_id = 'employee-files' and public.has_company_role(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end,
            array['owner','admin','hr']))
        )
        with check (
          (bucket_id = 'documents' and public.is_company_member(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end))
          or
          (bucket_id = 'employee-files' and public.has_company_role(
            case when (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then ((storage.foldername(name))[1])::uuid end,
            array['owner','admin','hr']))
        )$p$;
    -- لا سياسة حذف؛ الملفات تبقى بلا حذف صلب من الواجهة.
  end if;
end $$;

-- ===== المستثمر يرى بيانات الشركة المرتبطة فقط (الصفوف غير المنسوبة مستثناة) =====
create or replace function public.investor_company_report(p_company_id uuid)
returns table (
  sales_total numeric, sales_count bigint, purchase_total numeric,
  receivables numeric, projects_count bigint, opportunities_weighted numeric
) language sql stable security definer set search_path = public as $$
  select
    coalesce((select sum(total) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and company_id = p_company_id), 0),
    (select count(*) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and company_id = p_company_id),
    coalesce((select sum(total) from public.invoices
      where kind = 'purchase' and status not in ('draft', 'cancelled')
        and company_id = p_company_id), 0),
    coalesce((select sum(i.total - coalesce(p.paid, 0))
      from public.invoices i
      left join lateral (
        select sum(amount) as paid from public.invoice_payments
        where invoice_id = i.id and company_id = p_company_id) p on true
      where i.kind = 'sales' and i.status in ('issued', 'partially_paid', 'overdue')
        and i.company_id = p_company_id
        and i.total - coalesce(p.paid, 0) > 0), 0),
    (select count(*) from public.projects where company_id = p_company_id),
    coalesce((select sum(value * probability / 100.0) from public.crm_opportunities
      where stage not in ('won', 'lost') and company_id = p_company_id), 0)
  where exists (
    select 1 from public.investor_links
    where user_id = auth.uid() and status = 'active' and company_id = p_company_id)
$$;
revoke all on function public.investor_company_report(uuid) from public;
grant execute on function public.investor_company_report(uuid) to authenticated;

-- ===== أدوات تحقق داخلية للفواتير والقيود =====
create or replace function public.assert_invoice_issue_payload(
  p_invoice_id uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_line_count bigint; v_subtotal numeric; v_discount numeric;
  v_taxable numeric; v_vat numeric; v_total numeric;
  v_debit numeric; v_credit numeric;
  v_expected_debit numeric; v_expected_credit numeric;
  v_rec_debit numeric; v_rec_credit numeric;
  v_main_debit numeric; v_main_credit numeric;
  v_vat_debit numeric; v_vat_credit numeric;
  v_account_type text;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 2 then
    raise exception 'قيد الفاتورة يحتاج بندين على الأقل';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where nullif(l->>'account_id','') is null
       or coalesce((l->>'debit')::numeric,0) < 0
       or coalesce((l->>'credit')::numeric,0) < 0
       or (coalesce((l->>'debit')::numeric,0) > 0
           and coalesce((l->>'credit')::numeric,0) > 0)
       or (coalesce((l->>'debit')::numeric,0) = 0
           and coalesce((l->>'credit')::numeric,0) = 0)
  ) then raise exception 'بند القيد يحتوي حساباً أو مبلغاً غير صالح'; end if;

  if exists (select 1 from public.invoice_lines il
             where il.invoice_id = v_inv.id
               and il.company_id is distinct from v_inv.company_id) then
    raise exception 'بند فاتورة بلا منشأة أو مرتبط بمنشأة أخرى';
  end if;
  select count(*), coalesce(sum(x.gross),0), coalesce(sum(x.discount),0),
         coalesce(sum(x.taxable),0), coalesce(sum(x.vat),0),
         coalesce(sum(x.taxable + x.vat),0)
    into v_line_count, v_subtotal, v_discount, v_taxable, v_vat, v_total
  from (
    select round(il.quantity * il.unit_price, 2) as gross,
           round(round(il.quantity * il.unit_price, 2)
             * coalesce(il.discount_percent,0) / 100, 2) as discount,
           round(il.quantity * il.unit_price, 2)
             - round(round(il.quantity * il.unit_price, 2)
               * coalesce(il.discount_percent,0) / 100, 2) as taxable,
           round((round(il.quantity * il.unit_price, 2)
             - round(round(il.quantity * il.unit_price, 2)
               * coalesce(il.discount_percent,0) / 100, 2))
             * coalesce(il.vat_rate,15) / 100, 2) as vat
    from public.invoice_lines il where il.invoice_id = v_inv.id
  ) x;
  if v_line_count = 0 or v_inv.total <= 0 then
    raise exception 'لا يمكن إصدار فاتورة بلا بنود أو بإجمالي صفري';
  end if;
  if round(v_inv.subtotal,2) is distinct from round(v_subtotal,2)
     or round(v_inv.discount,2) is distinct from round(v_discount,2)
     or round(v_inv.taxable,2) is distinct from round(v_taxable,2)
     or round(v_inv.vat,2) is distinct from round(v_vat,2)
     or round(v_inv.total,2) is distinct from round(v_total,2) then
    raise exception 'بنود الفاتورة لا تطابق إجمالياتها المحفوظة؛ أعد احتسابها قبل الإصدار';
  end if;

  select coalesce(sum(coalesce((l->>'debit')::numeric,0)),0),
         coalesce(sum(coalesce((l->>'credit')::numeric,0)),0)
    into v_debit, v_credit from jsonb_array_elements(p_lines) l;
  if round(v_debit,2) is distinct from round(v_inv.total,2)
     or round(v_credit,2) is distinct from round(v_inv.total,2) then
    raise exception 'إجمالي قيد الإصدار لا يساوي إجمالي الفاتورة';
  end if;
  if v_inv.receivable_payable_account_id is null
     or v_inv.revenue_expense_account_id is null
     or (v_inv.vat > 0 and v_inv.vat_account_id is null) then
    raise exception 'الفاتورة تحتاج حسابات ذمم وإيراد/مصروف وضريبة صحيحة';
  end if;
  if v_inv.receivable_payable_account_id = v_inv.revenue_expense_account_id
     or (v_inv.vat > 0 and (v_inv.vat_account_id = v_inv.receivable_payable_account_id
       or v_inv.vat_account_id = v_inv.revenue_expense_account_id)) then
    raise exception 'لا يجوز استخدام الحساب نفسه لأدوار محاسبية مختلفة';
  end if;

  if v_inv.kind = 'sales' then
    if not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.receivable_payable_account_id and a.account_type = 'asset'
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id))
       or not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.revenue_expense_account_id and a.account_type = 'revenue'
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id)) then
      raise exception 'حسابات ذمم أو إيراد المبيعات غير مناسبة للترحيل';
    end if;
    if v_inv.vat > 0 and not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.vat_account_id and a.account_type = 'liability'
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id)) then
      raise exception 'حساب ضريبة المبيعات غير مناسب للترحيل';
    end if;
    select
      coalesce(sum((l->>'debit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.receivable_payable_account_id),0),
      coalesce(sum((l->>'credit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.revenue_expense_account_id),0),
      coalesce(sum((l->>'credit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.vat_account_id),0)
      into v_rec_debit, v_main_credit, v_vat_credit
    from jsonb_array_elements(p_lines) l;
    if exists (select 1 from jsonb_array_elements(p_lines) l
      where (coalesce((l->>'debit')::numeric,0) > 0
             and (l->>'account_id')::uuid <> v_inv.receivable_payable_account_id)
         or (coalesce((l->>'credit')::numeric,0) > 0
             and (l->>'account_id')::uuid <> v_inv.revenue_expense_account_id
             and (v_inv.vat_account_id is null
                  or (l->>'account_id')::uuid <> v_inv.vat_account_id))) then
      raise exception 'حسابات قيد المبيعات لا تطابق الذمم والإيراد والضريبة المحددة';
    end if;
    if round(v_rec_debit,2) is distinct from round(v_inv.total,2)
       or round(v_main_credit,2) is distinct from round(v_inv.taxable,2)
       or round(v_vat_credit,2) is distinct from round(v_inv.vat,2) then
      raise exception 'مبالغ قيد المبيعات لا تطابق صافي الفاتورة وضريبتها';
    end if;
  else
    if not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.receivable_payable_account_id and a.account_type = 'liability'
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id)) then
      raise exception 'حساب الموردين غير مناسب للترحيل';
    end if;
    if v_inv.vat > 0 and not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.vat_account_id and a.account_type = 'asset'
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id)) then
      raise exception 'حساب ضريبة المدخلات غير مناسب للترحيل';
    end if;
    if not exists (select 1 from public.chart_of_accounts a
      where a.id = v_inv.revenue_expense_account_id
        and a.is_postable and a.is_active
        and (a.company_id is null or a.company_id = v_inv.company_id)
        and (a.account_type = 'expense' or a.account_role in ('inventory','grni'))) then
      raise exception 'حساب المصروف أو الاستلام غير مناسب للترحيل';
    end if;
    select
      coalesce(sum((l->>'credit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.receivable_payable_account_id),0),
      coalesce(sum((l->>'debit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.vat_account_id),0),
      coalesce(sum((l->>'debit')::numeric) filter (where v_inv.vat_account_id is null or (l->>'account_id')::uuid <> v_inv.vat_account_id),0)
      into v_rec_credit, v_vat_debit, v_main_debit
    from jsonb_array_elements(p_lines) l;
    if exists (select 1 from jsonb_array_elements(p_lines) l
      where coalesce((l->>'credit')::numeric,0) > 0
        and (l->>'account_id')::uuid <> v_inv.receivable_payable_account_id) then
      raise exception 'دائن قيد المشتريات يجب أن يطابق حساب الموردين';
    end if;
    if exists (select 1
      from jsonb_array_elements(p_lines) l
      join public.chart_of_accounts a on a.id = (l->>'account_id')::uuid
      where coalesce((l->>'debit')::numeric,0) > 0
        and (v_inv.vat_account_id is null or a.id <> v_inv.vat_account_id)
        and a.id <> v_inv.revenue_expense_account_id
        ) then
      raise exception 'مدين قيد المشتريات يجب أن يطابق حساب المصروف أو المخزون';
    end if;
    if round(v_rec_credit,2) is distinct from round(v_inv.total,2)
       or round(v_vat_debit,2) is distinct from round(v_inv.vat,2)
       or round(v_main_debit,2) is distinct from round(v_inv.taxable,2) then
      raise exception 'مبالغ قيد المشتريات لا تطابق صافي الفاتورة وضريبتها';
    end if;
  end if;
end $$;
revoke all on function public.assert_invoice_issue_payload(uuid,jsonb)
  from public, anon, authenticated;

create or replace function public.assert_invoice_issue_entry(
  p_invoice_id uuid, p_journal_entry_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_company uuid; v_entry_company uuid; v_status text; v_lines jsonb;
begin
  select company_id into v_company from public.invoices where id = p_invoice_id;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  select company_id, status::text into v_entry_company, v_status
  from public.journal_entries_v2 where id = p_journal_entry_id;
  if not found or v_status <> 'posted' or v_entry_company is distinct from v_company then
    raise exception 'قيد إصدار الفاتورة غير مرحّل أو تابع لمنشأة أخرى';
  end if;
  select jsonb_agg(jsonb_build_object('account_id', account_id,
      'debit', debit, 'credit', credit)) into v_lines
  from public.journal_lines where entry_id = p_journal_entry_id;
  perform public.assert_invoice_issue_payload(p_invoice_id, v_lines);
end $$;
revoke all on function public.assert_invoice_issue_entry(uuid,uuid)
  from public, anon, authenticated;

create or replace function public.assert_invoice_payment_payload(
  p_invoice_id uuid, p_amount numeric, p_bank_account_id uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_bank_company uuid; v_bank_ledger uuid; v_bank_role text; v_bank_type text;
  v_line_count bigint; v_distinct_accounts bigint;
  v_bank_debit numeric; v_bank_credit numeric;
  v_rp_debit numeric; v_rp_credit numeric;
  v_debit numeric; v_credit numeric;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if v_inv.status in ('draft','cancelled') then
    raise exception 'لا دفعة على فاتورة مسودة أو ملغاة';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then
    raise exception 'مبلغ الدفعة يجب أن يكون موجباً ومقرباً إلى هللتين';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) <> 2 then
    raise exception 'قيد الدفعة يجب أن يتكون من بندي بنك وذمم فقط';
  end if;
  if v_inv.receivable_payable_account_id is null then
    raise exception 'الفاتورة بلا حساب ذمم مرتبط';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
    where nullif(l->>'account_id','') is null
       or coalesce((l->>'debit')::numeric,0) < 0
       or coalesce((l->>'credit')::numeric,0) < 0
       or (coalesce((l->>'debit')::numeric,0) > 0
           and coalesce((l->>'credit')::numeric,0) > 0)
       or (coalesce((l->>'debit')::numeric,0) = 0
           and coalesce((l->>'credit')::numeric,0) = 0)) then
    raise exception 'بند قيد الدفعة يحتوي حساباً أو مبلغاً غير صالح';
  end if;
  select count(*), count(distinct (l->>'account_id')::uuid),
         coalesce(sum(coalesce((l->>'debit')::numeric,0)),0),
         coalesce(sum(coalesce((l->>'credit')::numeric,0)),0)
    into v_line_count, v_distinct_accounts, v_debit, v_credit
  from jsonb_array_elements(p_lines) l;
  if v_line_count <> 2 or v_distinct_accounts <> 2
     or round(v_debit,2) is distinct from round(p_amount,2)
     or round(v_credit,2) is distinct from round(p_amount,2) then
    raise exception 'إجمالي قيد الدفعة لا يساوي مبلغ الدفعة';
  end if;

  if p_bank_account_id is not null then
    select ba.company_id,
           coalesce(nullif(to_jsonb(ba)->>'account_id',''),
                    nullif(to_jsonb(ba)->>'gl_account_id',''))::uuid
      into v_bank_company, v_bank_ledger
    from public.bank_accounts ba where ba.id = p_bank_account_id;
    if not found then raise exception 'الحساب البنكي غير موجود'; end if;
    if v_bank_company is not null and v_bank_company is distinct from v_inv.company_id then
      raise exception 'الحساب البنكي من شركة أخرى';
    end if;
    if v_bank_ledger is null then
      raise exception 'اربط الحساب البنكي بحساب دفتر الأستاذ قبل تسجيل الدفعة';
    end if;
  else
    select count(*), min((l->>'account_id')::uuid)
      into v_line_count, v_bank_ledger
    from jsonb_array_elements(p_lines) l
    where (l->>'account_id')::uuid <> v_inv.receivable_payable_account_id
      and case when v_inv.kind = 'sales'
        then coalesce((l->>'debit')::numeric,0) > 0
        else coalesce((l->>'credit')::numeric,0) > 0 end;
    if v_line_count <> 1 or v_bank_ledger is null then
      raise exception 'قيد الدفعة يحتاج حساب بنك أو نقدية واحداً';
    end if;
  end if;
  select account_type, account_role into v_bank_type, v_bank_role
  from public.chart_of_accounts
  where id = v_bank_ledger and (company_id is null or company_id = v_inv.company_id)
    and is_postable and is_active;
  if v_bank_type is distinct from 'asset'
     or v_bank_role is null or v_bank_role not in ('cash','bank','card_clearing') then
    raise exception 'حساب الطرف المقابل للدفعة يجب أن يكون نقدية أو بنكاً فعالاً وقابلاً للترحيل';
  end if;
  if v_bank_ledger = v_inv.receivable_payable_account_id then
    raise exception 'حساب البنك لا يجوز أن يساوي حساب الذمم';
  end if;
  select
    coalesce(sum((l->>'debit')::numeric) filter (where (l->>'account_id')::uuid = v_bank_ledger),0),
    coalesce(sum((l->>'credit')::numeric) filter (where (l->>'account_id')::uuid = v_bank_ledger),0),
    coalesce(sum((l->>'debit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.receivable_payable_account_id),0),
    coalesce(sum((l->>'credit')::numeric) filter (where (l->>'account_id')::uuid = v_inv.receivable_payable_account_id),0)
    into v_bank_debit, v_bank_credit, v_rp_debit, v_rp_credit
  from jsonb_array_elements(p_lines) l;
  if v_inv.kind = 'sales' then
    if round(v_bank_debit,2) is distinct from round(p_amount,2)
       or round(v_bank_credit,2) <> 0
       or round(v_rp_debit,2) <> 0
       or round(v_rp_credit,2) is distinct from round(p_amount,2) then
      raise exception 'قيد تحصيل المبيعات لا يطابق حساب البنك والذمم';
    end if;
  else
    if round(v_rp_debit,2) is distinct from round(p_amount,2)
       or round(v_rp_credit,2) <> 0
       or round(v_bank_debit,2) <> 0
       or round(v_bank_credit,2) is distinct from round(p_amount,2) then
      raise exception 'قيد سداد المشتريات لا يطابق حساب البنك والذمم';
    end if;
  end if;
end $$;
revoke all on function public.assert_invoice_payment_payload(uuid,numeric,uuid,jsonb)
  from public, anon, authenticated;

create or replace function public.assert_invoice_payment_entry(
  p_invoice_id uuid, p_amount numeric, p_bank_account_id uuid,
  p_journal_entry_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_company uuid; v_entry_company uuid; v_status text; v_lines jsonb;
begin
  select company_id into v_company from public.invoices where id = p_invoice_id;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  select company_id, status::text into v_entry_company, v_status
  from public.journal_entries_v2 where id = p_journal_entry_id;
  if not found or v_status <> 'posted' or v_entry_company is distinct from v_company then
    raise exception 'قيد الدفعة غير مرحّل أو تابع لمنشأة أخرى';
  end if;
  select jsonb_agg(jsonb_build_object('account_id', account_id,
      'debit', debit, 'credit', credit)) into v_lines
  from public.journal_lines where entry_id = p_journal_entry_id;
  perform public.assert_invoice_payment_payload(
    p_invoice_id, p_amount, p_bank_account_id, v_lines);
end $$;
revoke all on function public.assert_invoice_payment_entry(uuid,numeric,uuid,uuid)
  from public, anon, authenticated;

-- ===== إصدار الفاتورة: قيد اليومية يجب أن يطابق البند والإجمالي المحفوظ =====
create or replace function public.issue_invoice_atomic(
  p_invoice_id uuid, p_idempotency_key text,
  p_journal_description text, p_journal_date date, p_journal_lines jsonb,
  p_stock_movements jsonb default '[]'::jsonb,
  p_stock_journal_description text default null,
  p_stock_journal_lines jsonb default '[]'::jsonb,
  p_zatca_qr text default null, p_issue_time text default null,
  p_match_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  perform public.assert_invoice_issue_payload(v_inv.id, p_journal_lines);
  v_journal := public.post_journal_internal(v_inv.company_id,
    p_idempotency_key, p_journal_date, p_journal_description,
    v_inv.number, p_journal_lines);
  perform public.assert_invoice_issue_entry(v_inv.id, v_journal);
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

-- ===== الدفعة: مبلغها وقيدها وحسابها البنكي يجب أن تطابق الفاتورة =====
create or replace function public.record_invoice_payment_atomic(
  p_invoice_id uuid, p_idempotency_key text, p_amount numeric,
  p_payment_date date, p_bank_account_id uuid,
  p_journal_description text, p_journal_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  perform public.assert_invoice_payment_payload(
    v_inv.id, p_amount, p_bank_account_id, p_journal_lines);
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
  perform public.assert_invoice_payment_entry(
    v_inv.id, p_amount, p_bank_account_id, v_journal);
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

-- ===== الاستلام: جمع الكمية المطلوبة في الطلب نفسه قبل مقارنتها بالمتبقي =====
create or replace function public.post_goods_receipt_atomic(
  p_purchase_order_id uuid, p_idempotency_key text, p_number text,
  p_receipt_date date, p_lines jsonb,
  p_stock_movements jsonb default '[]'::jsonb,
  p_journal_description text default null,
  p_journal_lines jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if v_po.status not in ('approved','partially_received') then
    raise exception 'لا يمكن استلام أمر شراء غير معتمد أو مغلق';
  end if;
  select id into v_existing from public.goods_receipts
  where company_id = v_po.company_id
    and idempotency_key = p_idempotency_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('receipt_id', v_existing, 'already', true);
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) = 0 then
    raise exception 'الاستلام يحتاج بنداً واحداً على الأقل';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
    where nullif(l->>'quantity_received','') is null
       or (l->>'quantity_received')::numeric <= 0) then
    raise exception 'كمية الاستلام يجب أن تكون أكبر من صفر';
  end if;
  if exists (
    select 1
    from (
      select (l->>'purchase_order_line_id')::uuid as purchase_order_line_id,
             sum((l->>'quantity_received')::numeric) as requested_quantity,
             bool_or(nullif(l->>'product_id','')::uuid is distinct from pol.product_id)
               as product_mismatch
      from jsonb_array_elements(p_lines) l
      left join public.purchase_order_lines pol
        on pol.id = (l->>'purchase_order_line_id')::uuid
      group by (l->>'purchase_order_line_id')::uuid
    ) requested
    left join public.purchase_order_lines pol
      on pol.id = requested.purchase_order_line_id
    where pol.id is null or pol.purchase_order_id <> v_po.id
       or pol.company_id is distinct from v_po.company_id
       or requested.product_mismatch
       or coalesce((select sum(grl.quantity_received)
                    from public.goods_receipt_lines grl
                    where grl.purchase_order_line_id = pol.id),0)
          + requested.requested_quantity > pol.quantity
  ) then
    raise exception 'بند استلام غير مطابق لأمر الشراء أو يتجاوز الكمية المتبقية';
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

-- ===== إجازات معتمدة للحضور: الشركة والتواريخ فقط، دون السبب أو نوع الإجازة =====
create or replace function public.attendance_approved_leave_days(
  p_company_id uuid, p_year integer, p_month integer)
returns table(employee_id uuid, work_date date)
language plpgsql stable security definer set search_path = public as $$
declare
  v_start date; v_end date;
begin
  if p_year not between 2000 and 2100 or p_month not between 1 and 12 then
    raise exception 'الفترة الشهرية غير صالحة';
  end if;
  if not public.has_company_role(p_company_id,
      array['owner','admin','hr','accountant']) then
    raise exception 'دورك لا يسمح بقراءة أيام الإجازة لتلخيص الحضور';
  end if;
  v_start := make_date(p_year, p_month, 1);
  v_end := (v_start + interval '1 month - 1 day')::date;
  if exists (
    select 1
    from public.leave_requests lr
    join public.employees e on e.id = lr.employee_id
    where lr.company_id is null and e.company_id = p_company_id
      and lr.status = 'approved'
      and lr.start_date <= v_end and lr.end_date >= v_start
  ) then
    raise exception 'توجد إجازات معتمدة بلا شركة مرتبطة؛ راجع ربط الإجازات بموظفي الشركة قبل توليد الملخص';
  end if;
  return query
    select distinct lr.employee_id, dates.work_date::date
    from public.leave_requests lr
    join public.employees e on e.id = lr.employee_id
    cross join lateral generate_series(
      greatest(lr.start_date, v_start)::timestamp,
      least(lr.end_date, v_end)::timestamp,
      interval '1 day') as dates(work_date)
    where lr.company_id = p_company_id and e.company_id = p_company_id
      and lr.status = 'approved'
      and lr.start_date <= v_end and lr.end_date >= v_start
    order by lr.employee_id, dates.work_date::date;
end $$;
revoke all on function public.attendance_approved_leave_days(uuid,integer,integer)
  from public, anon;
grant execute on function public.attendance_approved_leave_days(uuid,integer,integer)
  to authenticated;
