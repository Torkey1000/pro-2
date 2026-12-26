-- مرحلة المخزون 1: منتجات، مستودعات، حركات (دخول/خروج/تحويل/تسوية)،
-- تقييم بالمتوسط المرجح يُحسب من سجل الحركات، وربط بنود الفواتير بالمنتج والمستودع.
-- company_id في كل جدول لعزل المستأجرين مستقبلاً.
-- RLS للمصادقين فقط، بلا سياسة حذف: المنتج يُعطَّل والحركات سجل لا يُمحى (تصحيح بحركة تسوية).

create extension if not exists pgcrypto;

create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  code text not null,
  name text not null,
  location text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  sku text not null,
  name_ar text not null,
  name_en text,
  category text,
  unit text not null default 'قطعة',
  sale_price numeric(14,2) not null default 0 check (sale_price >= 0),
  purchase_price numeric(14,2) not null default 0 check (purchase_price >= 0),
  min_stock numeric(14,3) not null default 0 check (min_stock >= 0),
  is_stock_tracked boolean not null default true,
  is_active boolean not null default true,
  inventory_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  cogs_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, sku)
);

-- سجل حركات لا يُعدَّل ولا يُحذف من الواجهة: الكمية موجبة دائماً إلا التسوية
-- فموقعة (موجبة زيادة جرد وسالبة نقص). التحويل حركتان مرتبطتان بـ transfer_group_id.
-- unit_cost تكلفة الوحدة عند الحركة (للخروج: المتوسط المرجح وقتها).
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  kind text not null check (kind in ('in','out','transfer_out','transfer_in','adjustment')),
  quantity numeric(14,3) not null check (quantity <> 0),
  unit_cost numeric(14,4) not null default 0 check (unit_cost >= 0),
  movement_date date not null default current_date,
  source_type text not null default 'manual'
    check (source_type in ('manual','sales_invoice','purchase_invoice','goods_receipt','opening')),
  source_id uuid,
  transfer_group_id uuid,
  reference text,
  notes text,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'adjustment') or (quantity > 0))
);

create index if not exists products_company_idx on public.products (company_id, is_active);
create index if not exists warehouses_company_idx on public.warehouses (company_id, is_active);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id, movement_date, created_at);
create index if not exists stock_movements_warehouse_idx
  on public.stock_movements (warehouse_id, product_id);
create index if not exists stock_movements_source_idx
  on public.stock_movements (source_type, source_id);

-- ربط بنود الفواتير القائمة بالمنتج والمستودع (خصم عند إصدار مبيعات، إضافة عند مشتريات مباشرة).
alter table public.invoice_lines
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict;
alter table public.invoices
  add column if not exists stock_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  add column if not exists stock_posted_at timestamptz;

alter table public.warehouses enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;

do $$
declare t text;
begin
  foreach t in array array['warehouses','products','stock_movements'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: تعطيل المنتج/المستودع بـ is_active، وتصحيح الحركة بحركة تسوية موثقة.
