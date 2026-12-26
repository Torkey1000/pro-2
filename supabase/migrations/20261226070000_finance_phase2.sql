-- المرحلة 2: فواتير مبيعات/مشتريات، دفعات، ذمم، بنوك وتسوية.
-- company_id في كل جدول لعزل المستأجرين مستقبلاً (اشتراكات الشركات الناشئة).
-- RLS للمصادقين فقط، بلا سياسة حذف للفواتير والدفعات (إلغاء موثق لا حذف صامت).

create extension if not exists pgcrypto;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  kind text not null check (kind in ('sales','purchase')),
  number text not null,
  client_id uuid,
  partner_name text not null default '',
  partner_vat_number text,
  partner_cr_number text,
  partner_address text,
  project_id uuid,
  issue_date date not null default current_date,
  due_date date,
  status text not null default 'draft'
    check (status in ('draft','issued','partially_paid','paid','overdue','cancelled')),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  taxable numeric(14,2) not null default 0,
  vat numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0 check (total >= 0),
  currency text not null default 'SAR',
  receivable_payable_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  revenue_expense_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  vat_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  zatca_qr text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, kind, number)
);

create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  vat_rate numeric(5,2) not null default 15 check (vat_rate between 0 and 100),
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  name text not null,
  bank_name text,
  iban text,
  account_id uuid references public.chart_of_accounts(id) on delete restrict,
  opening_balance numeric(14,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  bank_account_id uuid references public.bank_accounts(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  payment_date date not null default current_date,
  method text not null default 'bank_transfer',
  reference text,
  journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  bank_account_id uuid not null references public.bank_accounts(id) on delete cascade,
  txn_date date not null default current_date,
  description text not null default '',
  amount numeric(14,2) not null, -- موجب إيداع، سالب سحب
  reference text,
  reconciled boolean not null default false,
  reconciled_at timestamptz,
  invoice_payment_id uuid references public.invoice_payments(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists invoices_company_kind_status_idx on public.invoices (company_id, kind, status, due_date);
create index if not exists invoice_lines_invoice_idx on public.invoice_lines (invoice_id);
create index if not exists invoice_payments_invoice_idx on public.invoice_payments (invoice_id);
create index if not exists bank_transactions_account_idx on public.bank_transactions (bank_account_id, txn_date);

alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.bank_transactions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['invoices','invoice_lines','invoice_payments','bank_accounts','bank_transactions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: الفاتورة المصدرة تُلغى بحالة موثقة، والدفعة لا تُمحى.
