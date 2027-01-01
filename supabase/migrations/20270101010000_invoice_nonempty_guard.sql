-- حماية خادمية: لا فاتورة صفرية، ولا إصدار بلا بند صالح.
-- الإنشاء من المالية ذري (رأس + بنود) حتى لا تبقى فاتورة بلا بنود عند فشل جزئي.

create or replace function public.assert_invoice_valid_lines(p_invoice_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_valid bigint;
  v_invalid bigint;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if coalesce(v_inv.total, 0) <= 0 then
    raise exception 'لا يمكن إصدار فاتورة بإجمالي صفري';
  end if;
  select
    count(*) filter (where btrim(coalesce(description,'')) <> ''
      and quantity > 0 and unit_price > 0
      and coalesce(discount_percent,0) >= 0
      and coalesce(discount_percent,0) < 100
      and round(quantity * unit_price,2)
        - round(round(quantity * unit_price,2)
          * coalesce(discount_percent,0) / 100,2) > 0),
    count(*) filter (where btrim(coalesce(description,'')) = ''
      or quantity <= 0 or unit_price <= 0
      or coalesce(discount_percent,0) < 0
      or coalesce(discount_percent,0) >= 100)
  into v_valid, v_invalid
  from public.invoice_lines
  where invoice_id = v_inv.id
    and company_id is not distinct from v_inv.company_id;
  if v_valid = 0 or v_invalid > 0 then
    raise exception 'لا يمكن إصدار فاتورة بلا بند صالح بوصف وكمية وسعر';
  end if;
end $$;
revoke all on function public.assert_invoice_valid_lines(uuid)
  from public, anon, authenticated;

create or replace function public.guard_invoice_positive_total()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'cancelled' and coalesce(new.total,0) <= 0 then
    raise exception 'لا يمكن إنشاء فاتورة بإجمالي صفري';
  end if;
  return new;
end $$;
drop trigger if exists invoices_positive_total_guard on public.invoices;
create trigger invoices_positive_total_guard
  before insert or update of total, status on public.invoices
  for each row execute function public.guard_invoice_positive_total();
revoke all on function public.guard_invoice_positive_total()
  from public, anon, authenticated;

-- مؤجل لنهاية المعاملة: فاتورة الصالون تُدرج مصدرة ثم بندها في المعاملة نفسها.
create or replace function public.guard_issued_invoice_lines()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  v_id := case when tg_table_name = 'invoices' then new.id
               else coalesce(new.invoice_id, old.invoice_id) end;
  if exists (select 1 from public.invoices
             where id = v_id
               and status in ('issued','partially_paid','paid','overdue')) then
    perform public.assert_invoice_valid_lines(v_id);
  end if;
  return null;
end $$;
drop trigger if exists invoices_issued_lines_guard on public.invoices;
create constraint trigger invoices_issued_lines_guard
  after insert or update of status,total on public.invoices
  deferrable initially deferred
  for each row execute function public.guard_issued_invoice_lines();
drop trigger if exists invoice_lines_issued_guard on public.invoice_lines;
create constraint trigger invoice_lines_issued_guard
  after insert or update or delete on public.invoice_lines
  deferrable initially deferred
  for each row execute function public.guard_issued_invoice_lines();
revoke all on function public.guard_issued_invoice_lines()
  from public, anon, authenticated;

create or replace function public.create_invoice_atomic(
  p_invoice jsonb, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_company uuid := nullif(p_invoice->>'company_id','')::uuid;
  v_id uuid;
  v_subtotal numeric; v_discount numeric; v_taxable numeric;
  v_vat numeric; v_total numeric;
begin
  perform public.assert_company_writer(v_company,
    array['owner','admin','accountant','member']);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) = 0 then
    raise exception 'لا يمكن إنشاء فاتورة بلا بند صالح بوصف وكمية وسعر';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
    where btrim(coalesce(l->>'description','')) = ''
       or coalesce((l->>'quantity')::numeric,0) <= 0
       or coalesce((l->>'unit_price')::numeric,0) <= 0
       or coalesce((l->>'discount_percent')::numeric,0) < 0
       or coalesce((l->>'discount_percent')::numeric,0) >= 100
       or coalesce((l->>'vat_rate')::numeric,15) < 0
       or coalesce((l->>'vat_rate')::numeric,15) > 100) then
    raise exception 'لا يمكن إنشاء فاتورة بلا بند صالح بوصف وكمية وسعر';
  end if;
  select coalesce(sum(x.gross),0), coalesce(sum(x.discount),0),
         coalesce(sum(x.taxable),0), coalesce(sum(x.vat),0),
         coalesce(sum(x.taxable+x.vat),0)
    into v_subtotal,v_discount,v_taxable,v_vat,v_total
  from (select round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2) gross,
      round(round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2)
        *coalesce((l->>'discount_percent')::numeric,0)/100,2) discount,
      round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2)
      -round(round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2)
        *coalesce((l->>'discount_percent')::numeric,0)/100,2) taxable,
      round((round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2)
      -round(round((l->>'quantity')::numeric*(l->>'unit_price')::numeric,2)
        *coalesce((l->>'discount_percent')::numeric,0)/100,2))
        *coalesce((l->>'vat_rate')::numeric,15)/100,2) vat
    from jsonb_array_elements(p_lines) l) x;
  if v_total <= 0 then
    raise exception 'لا يمكن إنشاء فاتورة بإجمالي صفري';
  end if;
  if round(coalesce((p_invoice->>'subtotal')::numeric,-1),2) <> round(v_subtotal,2)
     or round(coalesce((p_invoice->>'discount')::numeric,-1),2) <> round(v_discount,2)
     or round(coalesce((p_invoice->>'taxable')::numeric,-1),2) <> round(v_taxable,2)
     or round(coalesce((p_invoice->>'vat')::numeric,-1),2) <> round(v_vat,2)
     or round(coalesce((p_invoice->>'total')::numeric,-1),2) <> round(v_total,2) then
    raise exception 'بنود الفاتورة لا تطابق إجمالياتها؛ أعد احتسابها قبل الحفظ';
  end if;
  insert into public.invoices (
    company_id,kind,number,document_type,client_id,partner_name,
    partner_vat_number,project_id,issue_date,due_date,status,subtotal,
    discount,taxable,vat,total,receivable_payable_account_id,
    revenue_expense_account_id,vat_account_id,supplier_id,purchase_order_id,
    match_status,matched_at,original_invoice_id,original_number,note_reason,
    notes,created_by)
  values (
    v_company,p_invoice->>'kind',p_invoice->>'number',
    coalesce(nullif(p_invoice->>'document_type',''),'simplified'),
    nullif(p_invoice->>'client_id','')::uuid,
    coalesce(p_invoice->>'partner_name',''),
    nullif(p_invoice->>'partner_vat_number',''),
    nullif(p_invoice->>'project_id','')::uuid,
    coalesce(nullif(p_invoice->>'issue_date','')::date,current_date),
    nullif(p_invoice->>'due_date','')::date,'draft',
    v_subtotal,v_discount,v_taxable,v_vat,v_total,
    nullif(p_invoice->>'receivable_payable_account_id','')::uuid,
    nullif(p_invoice->>'revenue_expense_account_id','')::uuid,
    nullif(p_invoice->>'vat_account_id','')::uuid,
    nullif(p_invoice->>'supplier_id','')::uuid,
    nullif(p_invoice->>'purchase_order_id','')::uuid,
    nullif(p_invoice->>'match_status',''),
    nullif(p_invoice->>'matched_at','')::timestamptz,
    nullif(p_invoice->>'original_invoice_id','')::uuid,
    nullif(p_invoice->>'original_number',''),
    nullif(p_invoice->>'note_reason',''),
    nullif(p_invoice->>'notes',''),auth.uid())
  returning id into v_id;
  insert into public.invoice_lines (
    company_id,invoice_id,description,quantity,unit_price,
    discount_percent,vat_rate,product_id,warehouse_id,purchase_order_line_id)
  select v_company,v_id,btrim(l->>'description'),
    (l->>'quantity')::numeric,(l->>'unit_price')::numeric,
    coalesce((l->>'discount_percent')::numeric,0),
    coalesce((l->>'vat_rate')::numeric,15),
    nullif(l->>'product_id','')::uuid,
    nullif(l->>'warehouse_id','')::uuid,
    nullif(l->>'purchase_order_line_id','')::uuid
  from jsonb_array_elements(p_lines) l;
  perform public.assert_invoice_valid_lines(v_id);
  return jsonb_build_object('invoice_id',v_id,'number',p_invoice->>'number');
end $$;
revoke all on function public.create_invoice_atomic(jsonb,jsonb)
  from public, anon;
grant execute on function public.create_invoice_atomic(jsonb,jsonb)
  to authenticated;
