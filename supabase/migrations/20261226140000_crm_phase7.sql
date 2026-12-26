-- مرحلة CRM 7: فرص بمراحل واحتمالية وقيمة، عروض أسعار ببنود وضريبة
-- وتحويل إلى فاتورة أو مشروع، ومتابعات ومهام بتنبيه استحقاق.
-- company_id في كل جدول جديد. RLS للمصادقين فقط، بلا سياسة حذف:
-- الفرصة تُخسر والعرض يُرفض والمهمة تُلغى، والسجل يبقى موثقاً.

create extension if not exists pgcrypto;

create table if not exists public.crm_opportunities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  title text not null,
  client_id uuid references public.clients(id) on delete restrict,
  client_name text not null default '',
  stage text not null default 'lead'
    check (stage in ('lead','qualified','proposal','negotiation','won','lost')),
  value numeric(14,2) not null default 0 check (value >= 0),
  probability integer not null default 10 check (probability between 0 and 100),
  expected_close_date date,
  source text,
  lost_reason text,
  notes text,
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.crm_opportunities
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists title text,
  add column if not exists client_id uuid,
  add column if not exists client_name text default '',
  add column if not exists stage text default 'lead',
  add column if not exists value numeric default 0,
  add column if not exists probability integer default 10,
  add column if not exists expected_close_date date,
  add column if not exists source text,
  add column if not exists lost_reason text,
  add column if not exists notes text,
  add column if not exists owner_id uuid,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


create table if not exists public.crm_quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  number text not null,
  opportunity_id uuid references public.crm_opportunities(id) on delete restrict,
  client_id uuid references public.clients(id) on delete restrict,
  client_name text not null default '',
  issue_date date not null default current_date,
  valid_until date,
  status text not null default 'draft'
    check (status in ('draft','sent','accepted','rejected','expired','converted')),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  taxable numeric(14,2) not null default 0,
  vat numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0 check (total >= 0),
  currency text not null default 'SAR',
  converted_invoice_id uuid references public.invoices(id) on delete restrict,
  converted_project_id uuid references public.projects(id) on delete restrict,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.crm_quotes
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists number text,
  add column if not exists opportunity_id uuid,
  add column if not exists client_id uuid,
  add column if not exists client_name text default '',
  add column if not exists issue_date date default current_date,
  add column if not exists valid_until date,
  add column if not exists status text default 'draft',
  add column if not exists subtotal numeric default 0,
  add column if not exists discount numeric default 0,
  add column if not exists taxable numeric default 0,
  add column if not exists vat numeric default 0,
  add column if not exists total numeric default 0,
  add column if not exists currency text default 'SAR',
  add column if not exists converted_invoice_id uuid,
  add column if not exists converted_project_id uuid,
  add column if not exists notes text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


create table if not exists public.crm_quote_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  quote_id uuid not null references public.crm_quotes(id) on delete restrict,
  description text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  vat_rate numeric(5,2) not null default 15 check (vat_rate between 0 and 100),
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.crm_quote_lines
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists quote_id uuid,
  add column if not exists description text,
  add column if not exists quantity numeric default 1,
  add column if not exists unit_price numeric default 0,
  add column if not exists discount_percent numeric default 0,
  add column if not exists vat_rate numeric default 15,
  add column if not exists line_total numeric default 0,
  add column if not exists created_at timestamptz default now();


create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  kind text not null default 'follow_up'
    check (kind in ('follow_up','task','call','meeting','email')),
  title text not null,
  opportunity_id uuid references public.crm_opportunities(id) on delete restrict,
  client_id uuid references public.clients(id) on delete restrict,
  client_name text not null default '',
  due_date date,
  due_time time,
  status text not null default 'open' check (status in ('open','done','cancelled')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  notes text,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.crm_activities
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists kind text default 'follow_up',
  add column if not exists title text,
  add column if not exists opportunity_id uuid,
  add column if not exists client_id uuid,
  add column if not exists client_name text default '',
  add column if not exists due_date date,
  add column if not exists due_time time,
  add column if not exists status text default 'open',
  add column if not exists priority text default 'medium',
  add column if not exists notes text,
  add column if not exists completed_at timestamptz,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


create index if not exists crm_opportunities_company_stage_idx
  on public.crm_opportunities (company_id, stage, expected_close_date);
create index if not exists crm_quotes_company_status_idx
  on public.crm_quotes (company_id, status, valid_until);
create index if not exists crm_quote_lines_quote_idx
  on public.crm_quote_lines (quote_id);
create index if not exists crm_activities_due_idx
  on public.crm_activities (company_id, status, due_date);

alter table public.crm_opportunities enable row level security;
alter table public.crm_quotes enable row level security;
alter table public.crm_quote_lines enable row level security;
alter table public.crm_activities enable row level security;

do $$
declare t text;
begin
  foreach t in array array['crm_opportunities','crm_quotes','crm_quote_lines','crm_activities'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: إلغاء ورفض موثقان فقط.
