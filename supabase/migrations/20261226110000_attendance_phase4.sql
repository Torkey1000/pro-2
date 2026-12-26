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
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.work_schedules
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists name text,
  add column if not exists work_days integer[] default array[0,1,2,3,4],
  add column if not exists start_time time default '08:00',
  add column if not exists end_time time default '17:00',
  add column if not exists break_minutes integer default 60,
  add column if not exists grace_minutes integer default 15,
  add column if not exists overtime_multiplier numeric default 1.5,
  add column if not exists is_active boolean default true,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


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
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.employee_schedules
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists employee_id uuid,
  add column if not exists schedule_id uuid,
  add column if not exists effective_from date default current_date,
  add column if not exists is_active boolean default true,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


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
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.attendance_records
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists employee_id uuid,
  add column if not exists schedule_id uuid,
  add column if not exists work_date date,
  add column if not exists check_in time,
  add column if not exists check_out time,
  add column if not exists source text default 'manual',
  add column if not exists status text default 'present',
  add column if not exists worked_minutes integer default 0,
  add column if not exists late_minutes integer default 0,
  add column if not exists early_leave_minutes integer default 0,
  add column if not exists overtime_minutes integer default 0,
  add column if not exists notes text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();



-- attendance_records قائم قديماً ببنية غير مؤكدة: أي عمود قديم إلزامي
-- خارج أعمدة هذه المرحلة يُرخى حتى لا يمنع إدراج الواجهة، دون حذف بيانات.
do $$
declare r record;
begin
  for r in
    select column_name from information_schema.columns
    where table_schema='public' and table_name='attendance_records'
      and is_nullable='NO' and column_default is null
      and column_name not in ('id','company_id','employee_id','schedule_id',
        'work_date','check_in','check_out','source','status','worked_minutes',
        'late_minutes','early_leave_minutes','overtime_minutes','notes',
        'created_by','created_at','updated_at')
  loop
    execute format('alter table public.attendance_records alter column %I drop not null',
                   r.column_name);
  end loop;
end $$;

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
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.attendance_qr_tokens
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists employee_id uuid,
  add column if not exists token text,
  add column if not exists valid_from timestamptz default now(),
  add column if not exists valid_until timestamptz,
  add column if not exists is_active boolean default true,
  add column if not exists last_used_at timestamptz,
  add column if not exists use_count integer default 0,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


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
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.attendance_monthly_summaries
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists employee_id uuid,
  add column if not exists schedule_id uuid,
  add column if not exists period_year integer,
  add column if not exists period_month integer,
  add column if not exists work_days integer default 0,
  add column if not exists present_days integer default 0,
  add column if not exists absent_days numeric default 0,
  add column if not exists leave_days integer default 0,
  add column if not exists holiday_days integer default 0,
  add column if not exists incomplete_days integer default 0,
  add column if not exists late_minutes integer default 0,
  add column if not exists overtime_minutes integer default 0,
  add column if not exists overtime_hours numeric default 0,
  add column if not exists worked_minutes integer default 0,
  add column if not exists status text default 'draft',
  add column if not exists payroll_run_id uuid,
  add column if not exists generated_by uuid,
  add column if not exists generated_at timestamptz default now(),
  add column if not exists locked_at timestamptz,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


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
