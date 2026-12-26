-- مرحلة الحضور 4: جداول دوام وإسنادها، تسجيل يدوي وQR، تأخير وغياب
-- وإضافي، وملخص شهري يغذي مسير الرواتب (مرحلة 3).
-- company_id في كل جدول جديد. RLS للمصادقين فقط، بلا سياسة حذف:
-- الجدول/الرمز يُعطَّل والسجل يُصحح بتحديث موثق.

create extension if not exists pgcrypto;

create table if not exists public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  name text not null,
  -- 0=الأحد … 6=السبت؛ الافتراضي أحد–خميس
  work_days integer[] not null default array[0,1,2,3,4],
  start_time time not null default '08:00',
  end_time time not null default '17:00',
  break_minutes integer not null default 60 check (break_minutes >= 0),
  grace_minutes integer not null default 15 check (grace_minutes >= 0),
  overtime_multiplier numeric(5,2) not null default 1.5 check (overtime_multiplier >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.employee_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  schedule_id uuid not null references public.work_schedules(id) on delete restrict,
  effective_from date not null default current_date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  schedule_id uuid references public.work_schedules(id) on delete restrict,
  work_date date not null,
  check_in time,
  check_out time,
  source text not null default 'manual' check (source in ('manual','qr')),
  status text not null default 'present'
    check (status in ('present','absent','leave','holiday','weekend','incomplete')),
  worked_minutes integer not null default 0 check (worked_minutes >= 0),
  late_minutes integer not null default 0 check (late_minutes >= 0),
  early_leave_minutes integer not null default 0 check (early_leave_minutes >= 0),
  overtime_minutes integer not null default 0 check (overtime_minutes >= 0),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date)
);

create table if not exists public.attendance_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  token text not null unique,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  is_active boolean not null default true,
  last_used_at timestamptz,
  use_count integer not null default 0 check (use_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_monthly_summaries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  schedule_id uuid references public.work_schedules(id) on delete restrict,
  period_year integer not null check (period_year between 2000 and 2100),
  period_month integer not null check (period_month between 1 and 12),
  work_days integer not null default 0,
  present_days integer not null default 0,
  absent_days numeric(6,2) not null default 0,
  leave_days integer not null default 0,
  holiday_days integer not null default 0,
  incomplete_days integer not null default 0,
  late_minutes integer not null default 0,
  overtime_minutes integer not null default 0,
  overtime_hours numeric(8,2) not null default 0,
  worked_minutes integer not null default 0,
  status text not null default 'draft' check (status in ('draft','locked')),
  payroll_run_id uuid references public.payroll_runs(id) on delete restrict,
  generated_by uuid references auth.users(id) on delete set null,
  generated_at timestamptz not null default now(),
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, period_year, period_month)
);

-- ربط سطر المسير بملخص الحضور الذي غذّاه (تتبع مصدر الإضافي والخصومات).
alter table public.payroll_lines
  add column if not exists attendance_summary_id uuid
    references public.attendance_monthly_summaries(id) on delete restrict;

create index if not exists work_schedules_company_idx on public.work_schedules (company_id, is_active);
create index if not exists employee_schedules_emp_idx
  on public.employee_schedules (employee_id, is_active, effective_from);
create index if not exists attendance_records_date_idx
  on public.attendance_records (company_id, work_date, status);
create index if not exists attendance_records_emp_idx
  on public.attendance_records (employee_id, work_date);
create index if not exists attendance_qr_tokens_emp_idx
  on public.attendance_qr_tokens (employee_id, is_active);
create index if not exists attendance_summaries_period_idx
  on public.attendance_monthly_summaries (company_id, period_year, period_month, status);

alter table public.work_schedules enable row level security;
alter table public.employee_schedules enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_qr_tokens enable row level security;
alter table public.attendance_monthly_summaries enable row level security;

do $$
declare t text;
begin
  foreach t in array array['work_schedules','employee_schedules','attendance_records',
    'attendance_qr_tokens','attendance_monthly_summaries'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_auth', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);
  end loop;
end $$;
-- لا سياسة delete: تعطيل وتصحيح موثق فقط.
