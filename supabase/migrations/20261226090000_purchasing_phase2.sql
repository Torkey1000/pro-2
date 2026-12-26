-- مرحلة المشتريات 2: موردون، أوامر شراء واعتماد، استلام بضاعة، فاتورة مورد
-- (على جدول invoices القائم kind='purchase')، مطابقة ثلاثية كمية وسعر، وسداد
-- على invoice_payments القائم. company_id في كل جدول جديد.
-- RLS للمصادقين فقط، بلا سياسة حذف: إلغاء موثق بحالة، والمورد يُعطَّل.

create extension if not exists pgcrypto;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  code text not null,
  name text not null,
  vat_number text,
  cr_number text,
  email text,
  phone text,
  address text,
  payment_terms_days integer not null default 30 check (payment_terms_days >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  number text not null,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  warehouse_id uuid references public.warehouses(id) on delete restrict,
  project_id uuid,
  order_date date not null default current_date,
  expected_date date,
  status text not null default 'draft'
    check (status in ('draft','pending_approval','approved','rejected','partially_received','received','cancelled')),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  taxable numeric(14,2) not null default 0,
  vat numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0 check (total >= 0),
  currency text not null default 'SAR',
  submitted_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number)
);

create table if not exists public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete restrict,
  description text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  vat_rate numeric(5,2) not null default 15 check (vat_rate between 0 and 100),
  created_at timestamptz not null default now()
);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  number text not null,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  warehouse_id uuid references public.warehouses(id) on delete restrict,
  receipt_date date not null default current_date,
  status text not null default 'posted' check (status in ('posted','cancelled')),
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, number)
);

create table if not exists public.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  goods_receipt_id uuid not null references public.goods_receipts(id) on delete cascade,
  purchase_order_line_id uuid not null references public.purchase_order_lines(id) on delete restrict,
  product_id uuid references public.products(id) on delete restrict,
  quantity_received numeric(14,3) not null check (quantity_received > 0),
  unit_cost numeric(14,4) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now()
);

create index if not exists suppliers_company_idx on public.suppliers (company_id, is_active);
create index if not exists purchase_orders_company_status_idx
  on public.purchase_orders (company_id, status, order_date);
create index if not exists purchase_order_lines_po_idx on public.purchase_order_lines (purchase_order_id);
create index if not exists goods_receipts_po_idx on public.goods_receipts (purchase_order_id);
create index if not exists goods_receipt_lines_receipt_idx on public.goods_receipt_lines (goods_receipt_id);
create index if not exists goods_receipt_lines_po_line_idx on public.goods_receipt_lines (purchase_order_line_id);

-- فاتورة المورد على invoices القائم: ربط بالمورد وأمر الشراء وحالة المطابقة.
alter table public.invoices
  add column if not exists supplier_id uuid references public.suppliers(id) on delete restrict,
  add column if not exists purchase_order_id uuid references public.purchase_orders(id) on delete restrict,
  add column if not exists match_status text
    check (match_status is null or match_status in ('matched','qty_variance','price_variance','qty_and_price_variance','not_applicable')),
  add column if not exists matched_at timestamptz;
alter table public.invoice_lines
  add column if not exists purchase_order_line_id uuid references public.purchase_order_lines(id) on delete restrict;

alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_lines enable row level security;

do $$
declare t text;
begin
  foreach t in array array['suppliers','purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: أمر الشراء يُلغى/يُرفض بحالة موثقة، والاستلام لا يُمحى.
