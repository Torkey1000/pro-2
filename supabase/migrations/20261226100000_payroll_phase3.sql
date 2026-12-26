-- مرحلة الرواتب 3: هياكل ومكونات وبدلات وخصومات، تأمينات سعودي/غير سعودي
-- بنسب قابلة للتعديل، مسير شهري باعتماد وقيود استحقاق وسداد، مكافأة نهاية
-- خدمة، وسجل تصدير ملف حماية الأجور مدد/WPS (تصدير محلي، لا إرسال).
-- company_id في كل جدول جديد. RLS للمصادقين فقط، بلا سياسة حذف:
-- المسير يُلغى بحالة موثقة والمكون/الهيكل يُعطَّل.

create extension if not exists pgcrypto;

create table if not exists public.payroll_settings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  saudi_employee_rate numeric(6,3) not null default 9.75 check (saudi_employee_rate between 0 and 100),
  saudi_employer_rate numeric(6,3) not null default 11.75 check (saudi_employer_rate between 0 and 100),
  non_saudi_employee_rate numeric(6,3) not null default 0 check (non_saudi_employee_rate between 0 and 100),
  non_saudi_employer_rate numeric(6,3) not null default 2 check (non_saudi_employer_rate between 0 and 100),
  gosi_wage_floor numeric(14,2) not null default 1500 check (gosi_wage_floor >= 0),
  gosi_wage_ceiling numeric(14,2) not null default 45000 check (gosi_wage_ceiling >= gosi_wage_floor),
  overtime_multiplier numeric(5,2) not null default 1.5 check (overtime_multiplier >= 0),
  daily_hours numeric(5,2) not null default 8 check (daily_hours > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id)
);

create table if not exists public.salary_components (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  code text not null,
  name_ar text not null,
  name_en text,
  kind text not null check (kind in ('earning','deduction')),
  calc_type text not null default 'fixed'
    check (calc_type in ('fixed','percent_basic','percent_basic_housing')),
  default_amount numeric(14,2) not null default 0 check (default_amount >= 0),
  default_percent numeric(6,3) not null default 0 check (default_percent between 0 and 100),
  is_gosi_subject boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists public.employee_salary_structures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  effective_from date not null default current_date,
  is_saudi boolean not null default true,
  basic_salary numeric(14,2) not null default 0 check (basic_salary >= 0),
  housing_allowance numeric(14,2) not null default 0 check (housing_allowance >= 0),
  transportation_allowance numeric(14,2) not null default 0 check (transportation_allowance >= 0),
  other_allowances numeric(14,2) not null default 0 check (other_allowances >= 0),
  iban text,
  bank_name text,
  gosi_number text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.employee_component_assignments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  component_id uuid not null references public.salary_components(id) on delete restrict,
  amount numeric(14,2) check (amount is null or amount >= 0),
  percent numeric(6,3) check (percent is null or percent between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, component_id)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  number text not null,
  period_year integer not null check (period_year between 2000 and 2100),
  period_month integer not null check (period_month between 1 and 12),
  status text not null default 'draft'
    check (status in ('draft','pending_approval','approved','rejected','paid','cancelled')),
  total_gross numeric(14,2) not null default 0,
  total_deductions numeric(14,2) not null default 0,
  total_gosi_employee numeric(14,2) not null default 0,
  total_gosi_employer numeric(14,2) not null default 0,
  total_net numeric(14,2) not null default 0,
  employee_count integer not null default 0,
  expense_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  payable_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  gosi_payable_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  deductions_payable_account_id uuid references public.chart_of_accounts(id) on delete restrict,
  bank_account_id uuid references public.bank_accounts(id) on delete restrict,
  accrual_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  payment_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  gosi_payment_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  submitted_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  paid_at timestamptz,
  gosi_paid_at timestamptz,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number)
);
-- مسير واحد غير ملغى لكل فترة وشركة.
create unique index if not exists payroll_runs_period_unique
  on public.payroll_runs (company_id, period_year, period_month)
  where status <> 'cancelled';

create table if not exists public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  employee_name text not null,
  identity_number text,
  is_saudi boolean not null default true,
  iban text,
  bank_name text,
  basic_salary numeric(14,2) not null default 0,
  housing_allowance numeric(14,2) not null default 0,
  transportation_allowance numeric(14,2) not null default 0,
  other_allowances numeric(14,2) not null default 0,
  allowances_total numeric(14,2) not null default 0,
  overtime_hours numeric(8,2) not null default 0 check (overtime_hours >= 0),
  overtime_amount numeric(14,2) not null default 0,
  gross numeric(14,2) not null default 0,
  gosi_wage numeric(14,2) not null default 0,
  gosi_employee numeric(14,2) not null default 0,
  gosi_employer numeric(14,2) not null default 0,
  absence_days numeric(6,2) not null default 0 check (absence_days >= 0),
  absence_deduction numeric(14,2) not null default 0,
  late_minutes integer not null default 0 check (late_minutes >= 0),
  late_deduction numeric(14,2) not null default 0,
  other_deductions numeric(14,2) not null default 0,
  deductions_total numeric(14,2) not null default 0,
  net numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (payroll_run_id, employee_id)
);

create table if not exists public.payroll_line_components (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  payroll_line_id uuid not null references public.payroll_lines(id) on delete cascade,
  component_id uuid references public.salary_components(id) on delete restrict,
  name text not null,
  kind text not null check (kind in ('earning','deduction')),
  amount numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.end_of_service_calculations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  employee_name text not null,
  joining_date date not null,
  end_date date not null,
  reason text not null check (reason in
    ('resignation','termination','contract_end','retirement','death','other')),
  last_monthly_wage numeric(14,2) not null check (last_monthly_wage >= 0),
  service_years numeric(8,4) not null default 0,
  full_award numeric(14,2) not null default 0,
  factor numeric(6,4) not null default 1,
  payable numeric(14,2) not null default 0,
  status text not null default 'draft' check (status in ('draft','approved','paid','cancelled')),
  accrual_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  payment_journal_entry_id uuid references public.journal_entries_v2(id) on delete restrict,
  bank_account_id uuid references public.bank_accounts(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= joining_date)
);

create table if not exists public.wps_exports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete restrict,
  format text not null check (format in ('csv','sif')),
  file_name text not null,
  employee_count integer not null default 0,
  total_net numeric(14,2) not null default 0,
  -- تصدير محلي للرفع اليدوي في مدد/البنك؛ لا إرسال من النظام.
  status text not null default 'exported_not_submitted'
    check (status in ('exported_not_submitted','submitted_manually','accepted','rejected')),
  submission_reference text,
  exported_by uuid references auth.users(id) on delete set null,
  exported_at timestamptz not null default now(),
  notes text
);

create index if not exists salary_components_company_idx on public.salary_components (company_id, is_active);
create index if not exists employee_salary_structures_emp_idx
  on public.employee_salary_structures (employee_id, is_active, effective_from);
create index if not exists employee_component_assignments_emp_idx
  on public.employee_component_assignments (employee_id, is_active);
create index if not exists payroll_runs_company_period_idx
  on public.payroll_runs (company_id, period_year, period_month, status);
create index if not exists payroll_lines_run_idx on public.payroll_lines (payroll_run_id);
create index if not exists payroll_line_components_line_idx on public.payroll_line_components (payroll_line_id);
create index if not exists eos_employee_idx on public.end_of_service_calculations (employee_id, status);
create index if not exists wps_exports_run_idx on public.wps_exports (payroll_run_id, exported_at);

alter table public.payroll_settings enable row level security;
alter table public.salary_components enable row level security;
alter table public.employee_salary_structures enable row level security;
alter table public.employee_component_assignments enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_lines enable row level security;
alter table public.payroll_line_components enable row level security;
alter table public.end_of_service_calculations enable row level security;
alter table public.wps_exports enable row level security;

do $$
declare t text;
begin
  foreach t in array array['payroll_settings','salary_components','employee_salary_structures',
    'employee_component_assignments','payroll_runs','payroll_lines','payroll_line_components',
    'end_of_service_calculations','wps_exports'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: إلغاء/تعطيل موثق بحالة فقط.
