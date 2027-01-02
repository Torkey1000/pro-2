-- إصلاح ملاحظتي PR #9: توقيع RPC واحد مطابق للواجهة، وعزل مراجع الفواتير.
-- يطبق على staging أولاً؛ لا يغير بيانات قائمة ولا يدمج أو ينشر إنتاجاً.

-- إزالة أي تحميلات زائدة قد تجعل PostgREST يختار توقيعاً غير مقصود.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'create_invoice_atomic'
      and pg_get_function_identity_arguments(p.oid) <> 'p_invoice jsonb, p_lines jsonb'
  loop execute 'drop function ' || r.sig; end loop;
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'issue_invoice_atomic'
      and pg_get_function_identity_arguments(p.oid) <>
        'p_invoice_id uuid, p_idempotency_key text, p_journal_description text, p_journal_date date, p_journal_lines jsonb, p_stock_movements jsonb, p_stock_journal_description text, p_stock_journal_lines jsonb, p_zatca_qr text, p_issue_time text, p_match_status text'
  loop execute 'drop function ' || r.sig; end loop;
end $$;

create or replace function public.assert_invoice_ref_company(
  p_company_id uuid, p_ref_id uuid, p_table text, p_label text,
  p_allow_global boolean default false)
returns void language plpgsql stable security definer set search_path = public as $$
declare v_company uuid; v_found boolean;
begin
  if p_ref_id is null then return; end if;
  if p_table not in ('clients','projects','chart_of_accounts','suppliers',
    'purchase_orders','invoices','journal_entries_v2','products','warehouses',
    'purchase_order_lines') then
    raise exception 'جدول مرجع فاتورة غير مسموح: %', p_table;
  end if;
  execute format('select company_id from public.%I where id = $1', p_table)
    into v_company using p_ref_id;
  v_found := found;
  if not v_found then
    raise exception 'مرجع الفاتورة غير موجود: %', p_label;
  end if;
  if v_company is distinct from p_company_id
     and not (p_allow_global and v_company is null) then
    raise exception 'مرجع الفاتورة من شركة أخرى: %', p_label;
  end if;
end $$;
revoke all on function public.assert_invoice_ref_company(uuid,uuid,text,text,boolean)
  from public, anon, authenticated;

create or replace function public.guard_invoice_references()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_po_supplier uuid;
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
  if new.purchase_order_id is not null and new.supplier_id is not null then
    select supplier_id into v_po_supplier from public.purchase_orders
    where id = new.purchase_order_id;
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

create or replace function public.guard_invoice_line_references()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_invoice_company uuid; v_invoice_po uuid; v_line_po uuid;
begin
  select company_id,purchase_order_id into v_invoice_company,v_invoice_po
  from public.invoices where id = new.invoice_id;
  if not found then raise exception 'بند فاتورة بلا فاتورة موجودة'; end if;
  if new.company_id is distinct from v_invoice_company then
    raise exception 'شركة بند الفاتورة لا تطابق شركة الفاتورة';
  end if;
  perform public.assert_invoice_ref_company(new.company_id,new.product_id,'products','المنتج أو الخدمة');
  perform public.assert_invoice_ref_company(new.company_id,new.warehouse_id,'warehouses','المستودع');
  perform public.assert_invoice_ref_company(new.company_id,new.purchase_order_line_id,'purchase_order_lines','بند أمر الشراء');
  if new.purchase_order_line_id is not null then
    select purchase_order_id into v_line_po from public.purchase_order_lines
    where id = new.purchase_order_line_id;
    if v_invoice_po is not null and v_line_po is distinct from v_invoice_po then
      raise exception 'بند أمر الشراء لا يتبع أمر شراء الفاتورة';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists invoice_lines_references_company_guard on public.invoice_lines;
create trigger invoice_lines_references_company_guard
  before insert or update of company_id,invoice_id,product_id,warehouse_id,purchase_order_line_id
  on public.invoice_lines for each row execute function public.guard_invoice_line_references();
revoke all on function public.guard_invoice_line_references()
  from public, anon, authenticated;

-- التوقيع المقصود الوحيد الذي تستدعيه الواجهة: p_invoice/p_lines.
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

comment on function public.create_invoice_atomic(jsonb,jsonb) is
  'pro-2 invoice RPC signature: create_invoice_atomic(p_invoice jsonb, p_lines jsonb)';
comment on function public.issue_invoice_atomic(uuid,text,text,date,jsonb,jsonb,text,jsonb,text,text,text) is
  'pro-2 invoice RPC signature: issue_invoice_atomic 11 args incl p_match_status';
