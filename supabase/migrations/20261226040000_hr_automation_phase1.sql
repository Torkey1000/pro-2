-- إدارة الموارد البشرية المؤتمتة — المرحلة الأولى
-- طلبات إجازة، مستندات موظفين بتنبيه انتهاء، مهام تهيئة.
-- ملاحظة: يفترض أن employees.id من نوع uuid كما يوحي الكود؛ يُتحقق قبل التطبيق.

create extension if not exists pgcrypto;

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  leave_type text not null default 'annual' check (leave_type in (
    'annual','sick','marriage','birth','bereavement','hajj','unpaid','other'
  )),
  start_date date not null,
  end_date date not null,
  days numeric(6,2) not null check (days > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reason text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (status = 'pending' or approved_at is not null)
);

create table if not exists public.employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  doc_type text not null check (doc_type in (
    'identity','iqama','contract','certificate','license','medical_insurance','other'
  )),
  title text not null,
  storage_path text,
  issued_date date,
  expiry_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.onboarding_tasks (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  title text not null,
  responsible text not null default 'hr' check (responsible in ('owner','hr','manager','employee')),
  due_date date,
  status text not null default 'open' check (status in ('open','done','cancelled')),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id);
create index if not exists leave_requests_status_idx on public.leave_requests (status, start_date);
create index if not exists employee_documents_employee_idx on public.employee_documents (employee_id);
create index if not exists employee_documents_expiry_idx on public.employee_documents (expiry_date);
create index if not exists onboarding_tasks_employee_idx on public.onboarding_tasks (employee_id);
create index if not exists onboarding_tasks_status_idx on public.onboarding_tasks (status, due_date);

alter table public.leave_requests enable row level security;
alter table public.employee_documents enable row level security;
alter table public.onboarding_tasks enable row level security;

do $$
declare t text;
begin
  foreach t in array array['leave_requests','employee_documents','onboarding_tasks'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_authenticated', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_authenticated', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_authenticated', t);
  end loop;
end $$;
-- لا سياسة حذف: السجلات تبقى للتوثيق.
