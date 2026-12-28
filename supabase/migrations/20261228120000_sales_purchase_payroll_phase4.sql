-- مرحلة 4 (2026-12-28): مسارات بيع/شراء/رواتب.
-- بعد مراحل 1-3 حصراً (تعتمد post_journal_internal وassert_company_writer
-- من مرحلة 3). آمنة: لا حذف بيانات ولا صفوف؛ أعمدة وفهارس وحراس
-- ودوال RPC فقط. لا تُطبق تلقائياً؛ التطبيق قرار منفصل بموافقة
-- وبنسخة احتياطية، والواجهة تعمل قبلها بمسارات قديمة معلنة.
-- لا بيانات حقيقية تُزرع هنا ولا ربط رسمي بزاتكا.

-- ===== أعمدة =====
alter table public.companies
  add column if not exists vat_registered boolean not null default false;
alter table public.invoices
  add column if not exists document_type text not null default 'simplified',
  add column if not exists original_invoice_id uuid references public.invoices(id) on delete restrict,
  add column if not exists original_number text,
  add column if not exists note_reason text,
  add column if not exists client_id uuid,
  add column if not exists idempotency_key text,
  add column if not exists issue_time time,
  add column if not exists stock_journal_entry_id uuid,
  add column if not exists stock_posted_at timestamptz;
alter table public.invoice_lines
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict;
alter table public.employees
  add column if not exists gosi_new_system boolean not null default false,
  add column if not exists other_allowances_amount numeric(14,2) not null default 0,
  add column if not exists iban text,
  add column if not exists bank_name text;
alter table public.employee_salary_structures
  add column if not exists gosi_new_system boolean not null default false;
alter table public.payroll_settings
  add column if not exists saudi_new_employee_rate numeric(6,3) not null default 10.75,
  add column if not exists saudi_new_employer_rate numeric(6,3) not null default 12.75;
alter table public.payroll_lines
  add column if not exists gosi_new_system boolean not null default false,
  add column if not exists attendance_summary_id uuid;
alter table public.salary_components
  add column if not exists absence_case_id uuid references public.absence_cases(id) on delete restrict;

-- ربط مكونات جزاء غياب قائمة بحالتها إن كان التطابق وحيداً بالكود.
update public.salary_components c set absence_case_id = a.id
from public.absence_cases a
where c.absence_case_id is null
  and c.code = 'ABS-PEN-' || upper(left(replace(a.id::text, '-', ''), 12))
  and (c.company_id is null or a.company_id is null or c.company_id = a.company_id)
  and (select count(*) from public.absence_cases a2
       where c.code = 'ABS-PEN-' || upper(left(replace(a2.id::text, '-', ''), 12))) = 1;

create unique index if not exists invoices_company_key_uidx
  on public.invoices (company_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists salary_components_absence_case_uidx
  on public.salary_components (company_id, absence_case_id)
  where absence_case_id is not null;
-- سطر مسير واحد للموظف ومكون واحد للسطر، إن لم تمنع مكررات قديمة.
do $$
begin
  if not exists (select 1 from public.payroll_lines
                 group by payroll_run_id, employee_id having count(*) > 1) then
    execute 'create unique index if not exists payroll_lines_run_employee_uidx '
      || 'on public.payroll_lines (payroll_run_id, employee_id)';
  end if;
  if not exists (select 1 from public.payroll_line_components
                 where component_id is not null
                 group by payroll_line_id, component_id having count(*) > 1) then
    execute 'create unique index if not exists payroll_line_components_line_component_uidx '
      || 'on public.payroll_line_components (payroll_line_id, component_id) '
      || 'where component_id is not null';
  end if;
  if not exists (select 1 from public.payroll_runs
                 where status <> 'cancelled'
                 group by company_id, period_year, period_month having count(*) > 1) then
    execute 'create unique index if not exists payroll_runs_period_active_uidx '
      || 'on public.payroll_runs (company_id, period_year, period_month) '
      || 'where status <> ''cancelled''';
  end if;
end $$;

-- ===== حارس فاتورة: ضريبة حسب التسجيل + سقف إشعار دائن =====
create or replace function public.invoices_guard_phase4()
returns trigger language plpgsql security definer set search_path = public as $$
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
drop trigger if exists invoices_guard_phase4 on public.invoices;
create trigger invoices_guard_phase4
  before insert or update on public.invoices
  for each row execute function public.invoices_guard_phase4();
revoke all on function public.invoices_guard_phase4() from public, anon, authenticated;

-- ===== حارس مخزون: لا خروج فوق الرصيد ولا عودة فوق المباع =====
create or replace function public.stock_movements_guard_phase4()
returns trigger language plpgsql security definer set search_path = public as $$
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
drop trigger if exists stock_movements_guard_phase4 on public.stock_movements;
create trigger stock_movements_guard_phase4
  before insert on public.stock_movements
  for each row execute function public.stock_movements_guard_phase4();
revoke all on function public.stock_movements_guard_phase4() from public, anon, authenticated;

-- ===== جزاء غياب مرة واحدة خادمياً =====
create or replace function public.payroll_absence_once_guard()
returns trigger language plpgsql security definer set search_path = public as $$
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
drop trigger if exists payroll_absence_once_guard on public.payroll_line_components;
create trigger payroll_absence_once_guard
  before insert on public.payroll_line_components
  for each row execute function public.payroll_absence_once_guard();
revoke all on function public.payroll_absence_once_guard() from public, anon, authenticated;

-- ===== فاتورة صالون حقيقية ذرية =====
create or replace function public.create_salon_invoice_atomic(
  p_company_id uuid, p_idempotency_key text,
  p_client_id uuid, p_service_id uuid,
  p_issue_date date, p_issue_time text,
  p_subtotal numeric, p_taxable numeric, p_vat numeric, p_total numeric,
  p_vat_rate numeric, p_cash numeric, p_card numeric,
  p_journal_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- ===== توليد مسير رواتب ذري =====
create or replace function public.generate_payroll_run_atomic(
  p_company_id uuid, p_number text,
  p_period_year int, p_period_month int,
  p_totals jsonb, p_lines jsonb,
  p_penalty_assignment_ids jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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

-- ===== اعتماد مسير ذري =====
create or replace function public.approve_payroll_run_atomic(
  p_run_id uuid, p_journal_date date, p_journal_description text,
  p_journal_lines jsonb,
  p_expense_account_id uuid, p_payable_account_id uuid,
  p_gosi_payable_account_id uuid, p_deductions_payable_account_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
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

-- ===== سداد مسير/تأمينات ذري =====
create or replace function public.pay_payroll_run_atomic(
  p_run_id uuid, p_kind text, p_amount numeric,
  p_bank_account_id uuid, p_payment_date date,
  p_journal_description text, p_journal_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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

revoke all on function public.create_salon_invoice_atomic(
  uuid, text, uuid, uuid, date, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, jsonb) from public, anon;
revoke all on function public.generate_payroll_run_atomic(
  uuid, text, int, int, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.approve_payroll_run_atomic(
  uuid, date, text, jsonb, uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.pay_payroll_run_atomic(
  uuid, text, numeric, uuid, date, text, jsonb) from public, anon;
grant execute on function public.create_salon_invoice_atomic(
  uuid, text, uuid, uuid, date, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, jsonb) to authenticated;
grant execute on function public.generate_payroll_run_atomic(
  uuid, text, int, int, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.approve_payroll_run_atomic(
  uuid, date, text, jsonb, uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.pay_payroll_run_atomic(
  uuid, text, numeric, uuid, date, text, jsonb) to authenticated;
