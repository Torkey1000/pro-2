-- مرحلة إقفال الفترات 6: فترات محاسبية مفتوحة/مقفلة تمنع في الكود
-- ترحيل قيود بتاريخ داخل فترة مقفلة، وإقفال سنوي اختياري إلى الأرباح
-- المحتجزة، وتقارير فترة من الدفاتر.
-- company_id في كل جدول جديد. RLS للمصادقين فقط، بلا سياسة حذف:
-- الفترة تُقفل وتُفتح بتوثيق ولا تُحذف.

create extension if not exists pgcrypto;

create table if not exists public.accounting_periods (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  name text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open','locked')),
  locked_by uuid references auth.users(id) on delete set null,
  locked_at timestamptz,
  reopened_by uuid references auth.users(id) on delete set null,
  reopened_at timestamptz,
  reopen_reason text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  unique (company_id, start_date, end_date)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.accounting_periods
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists name text,
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists status text default 'open',
  add column if not exists locked_by uuid,
  add column if not exists locked_at timestamptz,
  add column if not exists reopened_by uuid,
  add column if not exists reopened_at timestamptz,
  add column if not exists reopen_reason text,
  add column if not exists notes text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


create table if not exists public.period_closings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  closing_type text not null default 'annual' check (closing_type in ('annual')),
  fiscal_year integer not null check (fiscal_year between 2000 and 2100),
  period_id uuid references public.accounting_periods(id) on delete restrict,
  revenue_total numeric(14,2) not null default 0,
  expense_total numeric(14,2) not null default 0,
  net_profit numeric(14,2) not null default 0, -- موجب ربح، سالب خسارة
  retained_earnings_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  unique (company_id, closing_type, fiscal_year)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.period_closings
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists closing_type text default 'annual',
  add column if not exists fiscal_year integer,
  add column if not exists period_id uuid,
  add column if not exists revenue_total numeric default 0,
  add column if not exists expense_total numeric default 0,
  add column if not exists net_profit numeric default 0,
  add column if not exists retained_earnings_account_id uuid,
  add column if not exists journal_entry_id uuid,
  add column if not exists closed_by uuid,
  add column if not exists closed_at timestamptz default now(),
  add column if not exists notes text,
  add column if not exists created_at timestamptz default now();


create index if not exists accounting_periods_company_dates_idx
  on public.accounting_periods (company_id, start_date, end_date, status);
create index if not exists period_closings_year_idx
  on public.period_closings (company_id, fiscal_year);

alter table public.accounting_periods enable row level security;
alter table public.period_closings enable row level security;

do $$
declare t text;
begin
  foreach t in array array['accounting_periods','period_closings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: قفل وفتح موثقان فقط.
