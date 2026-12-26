-- مرحلة الأصول 5: سجل أصول ثابتة، إهلاك قسط ثابت ومتناقص، قيود شراء
-- وإهلاك شهري واستبعاد بيع أو إتلاف بربح/خسارة، وجدول إهلاك محسوب.
-- company_id في كل جدول جديد. RLS للمصادقين فقط، بلا سياسة حذف:
-- الأصل يُستبعد أو يُعطَّل والسجل يبقى موثقاً.

create extension if not exists pgcrypto;

create table if not exists public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  asset_code text not null,
  name text not null,
  category text not null default '',
  location text,
  supplier_name text,
  acquisition_date date not null default current_date,
  in_service_date date,
  cost numeric(14,2) not null check (cost > 0),
  vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0),
  salvage_value numeric(14,2) not null default 0 check (salvage_value >= 0),
  useful_life_years numeric(6,2) not null check (useful_life_years > 0),
  depreciation_method text not null default 'straight_line'
    check (depreciation_method in ('straight_line','declining_balance')),
  declining_rate_percent numeric(5,2) check (declining_rate_percent is null
    or (declining_rate_percent > 0 and declining_rate_percent <= 100)),
  accumulated_depreciation numeric(14,2) not null default 0
    check (accumulated_depreciation >= 0),
  status text not null default 'active'
    check (status in ('active','disposed','scrapped','fully_depreciated')),
  asset_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  accumulated_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  expense_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  payable_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  purchase_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, asset_code),
  check (salvage_value < cost),
  check (accumulated_depreciation <= cost)
);

create table if not exists public.depreciation_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  asset_id uuid not null references public.fixed_assets(id) on delete restrict,
  period_year integer not null check (period_year between 2000 and 2100),
  period_month integer not null check (period_month between 1 and 12),
  amount numeric(14,2) not null check (amount > 0),
  accumulated_after numeric(14,2) not null default 0,
  book_value_after numeric(14,2) not null default 0,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (asset_id, period_year, period_month)
);

create table if not exists public.asset_disposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  asset_id uuid not null references public.fixed_assets(id) on delete restrict,
  disposal_type text not null check (disposal_type in ('sale','scrap')),
  disposal_date date not null default current_date,
  proceeds numeric(14,2) not null default 0 check (proceeds >= 0),
  accumulated_at_disposal numeric(14,2) not null default 0,
  book_value numeric(14,2) not null default 0,
  gain_loss numeric(14,2) not null default 0, -- موجب ربح، سالب خسارة
  buyer_name text,
  reason text,
  cash_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  gain_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  loss_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (disposal_type = 'sale' or proceeds = 0)
);

create index if not exists fixed_assets_company_status_idx
  on public.fixed_assets (company_id, status, category);
create index if not exists depreciation_entries_period_idx
  on public.depreciation_entries (company_id, period_year, period_month);
create index if not exists depreciation_entries_asset_idx
  on public.depreciation_entries (asset_id, period_year, period_month);
create index if not exists asset_disposals_asset_idx
  on public.asset_disposals (asset_id, disposal_date);

alter table public.fixed_assets enable row level security;
alter table public.depreciation_entries enable row level security;
alter table public.asset_disposals enable row level security;

do $$
declare t text;
begin
  foreach t in array array['fixed_assets','depreciation_entries','asset_disposals'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: استبعاد وتعطيل موثق فقط.
