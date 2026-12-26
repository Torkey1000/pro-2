-- تفعيل موحد للمخزون والمشتريات 2026-12-27 (دفاعي، قابل لإعادة التشغيل).
--
-- سبب وجوده: هجرتا 20261226080000_inventory_phase1 و
-- 20261226090000_purchasing_phase2 لم تُطبقا فعلياً على المشروع الحي، لكن
-- جداول قديمة جزئية تحمل الأسماء نفسها، فإعادة تشغيل الهجرتين كما هما لا
-- تكفي (create table if not exists يتخطى الجدول القائم بأعمدته الناقصة).
--
-- تدقيق حي 2026-12-27 بقراءة REST بالمفتاح العام (anon) على كل جداول
-- src (from('...')) وكل جداول الهجرات، ثم فحص أعمدة كل جدول:
--   * مفقودة كلياً (404 / 42P01): purchase_order_lines, goods_receipts,
--     goods_receipt_lines.
--   * قائمة ناقصة الأعمدة (200 للجدول، 400 للعمود):
--       warehouses:      code, is_active, updated_at
--       products:        name_ar, name_en, purchase_price, is_stock_tracked,
--                        inventory_account_id, cogs_account_id
--                        (القديم فيه name و barcode)
--       stock_movements: kind, movement_date, source_type, source_id,
--                        transfer_group_id, journal_entry_id
--                        (القديم فيه movement_type)
--       suppliers:       code, vat_number, cr_number, payment_terms_days
--                        (القديم فيه tax_number و balance)
--       purchase_orders: number, warehouse_id, project_id, taxable, vat,
--                        currency, submitted_by, approved_by, approved_at,
--                        rejection_reason (القديم فيه order_number و tax)
--       invoices:        supplier_id, purchase_order_id, match_status,
--                        matched_at, stock_journal_entry_id, stock_posted_at
--       invoice_lines:   product_id, warehouse_id, purchase_order_line_id
--   * purchase_requests و purchase_request_lines قائمتان فعلاً من هجرة
--     الحوكمة 20261227010000 (200، وكل أعمدتهما موجودة) فلا تُلمسان هنا.
--   * بقية جداول الواجهة والهجرات قائمة وأعمدتها مكتملة، عدا
--     company_subscriptions و subscription_plans و subscription_invoices و
--     users_companies التي ترد 401 (لا منح anon) فأعمدتها غير قابلة
--     للتحقق بالمفتاح العام، وهي خارج نطاق المخزون/المشتريات.
--   * documents في src حاوية Storage لا جدول، فلا تُنشأ هنا.
--
-- القواعد: إنشاء الناقص فقط (if not exists)، بلا حذف جداول أو أعمدة أو
-- صفوف، وبلا كسر القائم: الأعمدة المضافة على جداول قديمة قابلة للفراغ أو
-- لها افتراضي يملأ الصفوف القائمة، والقيود الفريدة/الفحص على الجداول
-- القديمة تُحاول وتُترك بملاحظة إن تعارضت مع بيانات قائمة. RLS صارمة
-- بعضوية الشركة is_company_member(company_id) بلا سماح بـ company_id
-- فارغ، ومشغّل tenant_fill يعبئه من عضوية المستخدم قبل فحص السياسة، فإن
-- لم توجد عضوية بقي فارغاً ورفضته السياسة. لا سياسة حذف: التعطيل
-- بـ is_active والإلغاء بحالة موثقة وتصحيح الحركة بحركة تسوية.

create extension if not exists pgcrypto;

-- دوال العضوية والتعبئة (نفس تعريفات مرحلة 11؛ إعادة إنشاء تجعل الهجرة
-- مكتفية ذاتياً إن غابت، ولا تغيّر سلوكاً قائماً).
create or replace function public.is_company_member(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id and status = 'active')
$$;
create or replace function public.my_primary_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
  order by created_at, company_id limit 1
$$;
create or replace function public.tenant_fill_company_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then
    new.company_id := public.my_primary_company_id();
  end if;
  return new;
end $$;
revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.my_primary_company_id() from public;
revoke all on function public.tenant_fill_company_id() from public;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.my_primary_company_id() to authenticated;

-- ===== الجداول: إنشاء الكامل إن غاب، ثم استكمال الأعمدة إن كان قديماً =====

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
alter table public.warehouses
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists code text,
  add column if not exists name text,
  add column if not exists location text,
  add column if not exists is_active boolean not null default true,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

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
alter table public.products
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists sku text,
  add column if not exists name_ar text,
  add column if not exists name_en text,
  add column if not exists category text,
  add column if not exists unit text not null default 'قطعة',
  add column if not exists sale_price numeric(14,2) not null default 0,
  add column if not exists purchase_price numeric(14,2) not null default 0,
  add column if not exists min_stock numeric(14,3) not null default 0,
  add column if not exists is_stock_tracked boolean not null default true,
  add column if not exists is_active boolean not null default true,
  add column if not exists inventory_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  add column if not exists cogs_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- سجل حركات: الكمية موجبة دائماً إلا التسوية فموقعة، والتحويل حركتان
-- مرتبطتان بـ transfer_group_id، و unit_cost تكلفة الوحدة عند الحركة.
-- على الجدول القديم لا يُفرض فحص إشارة الكمية (اتفاقية إشارتها غير مؤكدة).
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
alter table public.stock_movements
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict,
  add column if not exists kind text
    check (kind is null or kind in ('in','out','transfer_out','transfer_in','adjustment')),
  add column if not exists quantity numeric(14,3) not null default 0,
  add column if not exists unit_cost numeric(14,4) not null default 0,
  add column if not exists movement_date date not null default current_date,
  add column if not exists source_type text not null default 'manual'
    check (source_type in ('manual','sales_invoice','purchase_invoice','goods_receipt','opening')),
  add column if not exists source_id uuid,
  add column if not exists transfer_group_id uuid,
  add column if not exists reference text,
  add column if not exists notes text,
  add column if not exists journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists created_at timestamptz not null default now();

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
alter table public.suppliers
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists code text,
  add column if not exists name text,
  add column if not exists vat_number text,
  add column if not exists cr_number text,
  add column if not exists email text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists payment_terms_days integer not null default 30,
  add column if not exists is_active boolean not null default true,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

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
alter table public.purchase_orders
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists number text,
  add column if not exists supplier_id uuid references public.suppliers(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict,
  add column if not exists project_id uuid,
  add column if not exists order_date date not null default current_date,
  add column if not exists expected_date date,
  add column if not exists status text not null default 'draft',
  add column if not exists subtotal numeric(14,2) not null default 0,
  add column if not exists discount numeric(14,2) not null default 0,
  add column if not exists taxable numeric(14,2) not null default 0,
  add column if not exists vat numeric(14,2) not null default 0,
  add column if not exists total numeric(14,2) not null default 0,
  add column if not exists currency text not null default 'SAR',
  add column if not exists submitted_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists notes text,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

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
alter table public.purchase_order_lines
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists purchase_order_id uuid references public.purchase_orders(id) on delete cascade,
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists description text,
  add column if not exists quantity numeric(14,3) not null default 0,
  add column if not exists unit_price numeric(14,2) not null default 0,
  add column if not exists discount_percent numeric(5,2) not null default 0,
  add column if not exists vat_rate numeric(5,2) not null default 15,
  add column if not exists created_at timestamptz not null default now();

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
alter table public.goods_receipts
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists number text,
  add column if not exists purchase_order_id uuid references public.purchase_orders(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict,
  add column if not exists receipt_date date not null default current_date,
  add column if not exists status text not null default 'posted',
  add column if not exists journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  add column if not exists notes text,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists created_at timestamptz not null default now();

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
alter table public.goods_receipt_lines
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists goods_receipt_id uuid references public.goods_receipts(id) on delete cascade,
  add column if not exists purchase_order_line_id uuid references public.purchase_order_lines(id) on delete restrict,
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists quantity_received numeric(14,3) not null default 0,
  add column if not exists unit_cost numeric(14,4) not null default 0,
  add column if not exists created_at timestamptz not null default now();

-- ربط الفواتير القائمة بالمخزون والمشتريات (خصم/إضافة مخزون، مورد وأمر
-- شراء وحالة مطابقة ثلاثية) — أعمدة فقط، وسياسات الفواتير لا تُلمس.
alter table public.invoice_lines
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists warehouse_id uuid references public.warehouses(id) on delete restrict,
  add column if not exists purchase_order_line_id uuid references public.purchase_order_lines(id) on delete restrict;
alter table public.invoices
  add column if not exists stock_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  add column if not exists stock_posted_at timestamptz,
  add column if not exists supplier_id uuid references public.suppliers(id) on delete restrict,
  add column if not exists purchase_order_id uuid references public.purchase_orders(id) on delete restrict,
  add column if not exists match_status text
    check (match_status is null or match_status in ('matched','qty_variance','price_variance','qty_and_price_variance','not_applicable')),
  add column if not exists matched_at timestamptz;

-- ===== تعبئة من الأعمدة القديمة إن وجدت (لا تُكتب فوق قيمة قائمة) =====
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'products' and column_name = 'name') then
    execute 'update public.products set name_ar = name where name_ar is null and name is not null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'suppliers' and column_name = 'tax_number') then
    execute 'update public.suppliers set vat_number = tax_number where vat_number is null and tax_number is not null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'purchase_orders' and column_name = 'order_number') then
    execute 'update public.purchase_orders set number = order_number::text where number is null and order_number is not null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'purchase_orders' and column_name = 'tax') then
    execute 'update public.purchase_orders set vat = tax where coalesce(vat, 0) = 0 and tax is not null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'stock_movements' and column_name = 'movement_type') then
    execute $q$update public.stock_movements set kind = movement_type
               where kind is null
                 and movement_type in ('in','out','transfer_out','transfer_in','adjustment')$q$;
  end if;
end $$;

-- صفوف قديمة بلا شركة: تُنسب للشركة الوحيدة إن وجدت واحدة فقط (نمط مرحلة
-- 11)، وإلا بقيت فارغة فلا يراها أحد تحت السياسة الصارمة حتى تُنسب يدوياً.
do $$
declare
  single_company uuid;
  t text;
begin
  if (select count(*) from public.companies) = 1 then
    select id into single_company from public.companies;
    foreach t in array array['warehouses','products','stock_movements','suppliers',
      'purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines']
    loop
      execute format('update public.%I set company_id = $1 where company_id is null', t)
        using single_company;
    end loop;
  end if;
end $$;

-- ===== فهارس وقيود =====
create index if not exists products_company_idx on public.products (company_id, is_active);
create index if not exists warehouses_company_idx on public.warehouses (company_id, is_active);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id, movement_date, created_at);
create index if not exists stock_movements_warehouse_idx
  on public.stock_movements (warehouse_id, product_id);
create index if not exists stock_movements_source_idx
  on public.stock_movements (source_type, source_id);
create index if not exists suppliers_company_idx on public.suppliers (company_id, is_active);
create index if not exists purchase_orders_company_status_idx
  on public.purchase_orders (company_id, status, order_date);
create index if not exists purchase_order_lines_po_idx on public.purchase_order_lines (purchase_order_id);
create index if not exists goods_receipts_po_idx on public.goods_receipts (purchase_order_id);
create index if not exists goods_receipt_lines_receipt_idx on public.goods_receipt_lines (goods_receipt_id);
create index if not exists goods_receipt_lines_po_line_idx on public.goods_receipt_lines (purchase_order_line_id);

-- فريدية (شركة، رمز/رقم) وفحص حالة أمر الشراء على الجداول القديمة: تُحاول،
-- وإن تعارضت مع بيانات قائمة تُترك بملاحظة ولا تُفشل الهجرة كلها.
do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('warehouses', 'warehouses_company_code_uidx', '(company_id, code)'),
      ('products', 'products_company_sku_uidx', '(company_id, sku)'),
      ('suppliers', 'suppliers_company_code_uidx', '(company_id, code)'),
      ('purchase_orders', 'purchase_orders_company_number_uidx', '(company_id, number)'),
      ('goods_receipts', 'goods_receipts_company_number_uidx', '(company_id, number)')
    ) as v(tbl, idx, cols)
  loop
    begin
      execute format('create unique index if not exists %I on public.%I %s', rec.idx, rec.tbl, rec.cols);
    exception when others then
      raise notice 'unique index % skipped: %', rec.idx, sqlerrm;
    end;
  end loop;
  if not exists (select 1 from pg_constraint
                 where conname = 'purchase_orders_status_check'
                   and conrelid = 'public.purchase_orders'::regclass) then
    begin
      alter table public.purchase_orders add constraint purchase_orders_status_check
        check (status in ('draft','pending_approval','approved','rejected','partially_received','received','cancelled'));
    exception when others then
      raise notice 'purchase_orders status check skipped: %', sqlerrm;
    end;
  end if;
end $$;

-- ===== RLS صارمة بعضوية الشركة + tenant_fill، بلا سياسة حذف =====
-- تُستبدل سياسات معروفة الاسم فقط (مفتوحة للمصادقين من الهجرتين غير
-- المطبقتين، وسياسات عزل مرحلة 11، و member_all) بحالة نهائية واحدة
-- حتمية؛ لا تُحذف بيانات ولا أعمدة.
do $$
declare
  t text;
  p text;
begin
  foreach t in array array['warehouses','products','stock_movements','suppliers',
    'purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines']
  loop
    execute format('alter table public.%I enable row level security', t);
    foreach p in array array[t || '_select_auth', t || '_insert_auth', t || '_update_auth',
      t || '_member_all', t || '_tenant_select', t || '_tenant_insert',
      t || '_tenant_update', t || '_tenant_delete',
      t || '_member_select', t || '_member_insert', t || '_member_update']
    loop
      execute format('drop policy if exists %I on public.%I', p, t);
    end loop;
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (public.is_company_member(company_id))', t || '_member_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (public.is_company_member(company_id))', t || '_member_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (public.is_company_member(company_id)) '
      'with check (public.is_company_member(company_id))', t || '_member_update', t);
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_fill', t);
    execute format(
      'create trigger %I before insert on public.%I '
      'for each row execute function public.tenant_fill_company_id()',
      t || '_tenant_fill', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;
