-- إصلاح جذري 2026-12-27: مشاريع حقيقية، طلبات شراء، مركز سياسات ومراجع،
-- مصفوفة صلاحيات وتفويض، سجل تدقيق، أتمتة غياب وطابور إشعارات (لا إرسال فعلي
-- من القاعدة)، حذف ناعم. دفاعية قابلة لإعادة التشغيل، RLS بعضوية الشركة.
create extension if not exists pgcrypto;

-- توسيع أدوار العضوية
do $$ begin
  alter table public.users_companies drop constraint if exists users_companies_role_check;
  alter table public.users_companies add constraint users_companies_role_check
    check (role in ('owner','admin','member','hr','accountant','project_manager','employee','viewer'));
exception when others then raise notice 'role check: %', sqlerrm; end $$;

-- مشاريع: أعمدة موسعة
alter table public.projects
  add column if not exists client_id uuid,
  add column if not exists client_name text,
  add column if not exists contract_no text,
  add column if not exists contract_value numeric(16,2) default 0,
  add column if not exists currency text default 'SAR',
  add column if not exists manager_name text,
  add column if not exists team text,
  add column if not exists risk_level text default 'medium',
  add column if not exists scope text,
  add column if not exists objectives text,
  add column if not exists deliverables text,
  add column if not exists assumptions text,
  add column if not exists planned_budget numeric(16,2) default 0,
  add column if not exists actual_cost numeric(16,2) default 0,
  add column if not exists invoiced_amount numeric(16,2) default 0,
  add column if not exists collected_amount numeric(16,2) default 0,
  add column if not exists health text default 'on_track',
  add column if not exists is_template boolean default false,
  add column if not exists archived_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists delete_reason text;

-- موظفون: بيانات سعودية موسعة (اختيارية، لا تكسر القائم)
alter table public.employees
  add column if not exists iqama_number text,
  add column if not exists iqama_expiry date,
  add column if not exists passport_number text,
  add column if not exists passport_expiry date,
  add column if not exists manager_name text,
  add column if not exists work_location text,
  add column if not exists contract_end_date date,
  add column if not exists probation_end_date date,
  add column if not exists iban text,
  add column if not exists bank_name text,
  add column if not exists emergency_name text,
  add column if not exists emergency_phone text,
  add column if not exists preferred_channel text default 'in_app',
  add column if not exists deleted_at timestamptz;

-- زكاة/ضرائب: حالة مسودة/مقدم وتصحيح موثق
alter table public.zakat_calculations
  add column if not exists record_status text default 'draft',
  add column if not exists correction_of uuid,
  add column if not exists correction_reason text,
  add column if not exists deleted_at timestamptz;

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  project_id uuid not null references public.projects(id) on delete cascade,
  phase text, title text not null, assignee text,
  start_date date, due_date date,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done')),
  progress int not null default 0 check (progress between 0 and 100),
  is_milestone boolean not null default false,
  depends_on uuid references public.project_tasks(id) on delete set null,
  estimated_hours numeric(10,2) default 0, actual_hours numeric(10,2) default 0,
  estimated_cost numeric(14,2) default 0, actual_cost numeric(14,2) default 0,
  notes text, deleted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.project_records (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('risk','issue','decision','meeting','note','change_order','document','payment_milestone')),
  title text not null, detail text, owner text, due_date date,
  status text not null default 'open', amount numeric(14,2) default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  number text, title text not null, justification text,
  project_id uuid references public.projects(id) on delete set null,
  needed_by date, estimated_total numeric(14,2) default 0,
  status text not null default 'draft'
    check (status in ('draft','submitted','approved','rejected','converted','cancelled')),
  requested_by uuid, approved_by uuid, approval_note text,
  converted_po_id uuid, deleted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.purchase_request_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  request_id uuid not null references public.purchase_requests(id) on delete cascade,
  product_id uuid, description text not null,
  quantity numeric(14,3) not null default 1, estimated_price numeric(14,2) default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.policy_references (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  code text not null, title text not null, category text not null,
  article text, summary text, source_name text, source_url text,
  verified_at date, company_policy text,
  status text not null default 'reference' check (status in ('reference','company_approved','needs_review')),
  approved_by uuid, approved_at timestamptz, deleted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  role text not null, module text not null, action text not null,
  allowed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, role, module, action)
);

create table if not exists public.permission_grants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  user_id uuid not null, module text not null, action text not null,
  reason text not null, expires_at timestamptz not null,
  granted_by uuid, revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  actor_id uuid, actor_label text, module text not null,
  entity text not null, entity_id text, action text not null,
  before_data jsonb, after_data jsonb, reason text, source text default 'web',
  created_at timestamptz not null default now()
);

create table if not exists public.communication_settings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  absence_channel text not null default 'in_app' check (absence_channel in ('email','whatsapp','in_app')),
  grace_minutes int not null default 60,
  auto_notify boolean not null default true,
  require_manager_approval boolean not null default true,
  sender_email text, whatsapp_number text,
  channel_approved boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id)
);

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  channel text not null check (channel in ('email','whatsapp','in_app')),
  recipient_label text, recipient_address text,
  template_code text, subject text, body text not null,
  status text not null default 'queued'
    check (status in ('queued','awaiting_channel','approved','sent','failed','cancelled')),
  attempts int not null default 0, last_error text,
  related_entity text, related_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.absence_cases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid, employee_name text,
  absence_date date not null,
  status text not null default 'detected'
    check (status in ('detected','notified','excuse_submitted','excused','unexcused','penalty_approved','closed')),
  channel text default 'in_app', excuse_text text, excuse_proof text,
  decision_by uuid, decision_note text,
  deduction_days numeric(6,2) default 0, deduction_amount numeric(14,2) default 0,
  penalty_note text, reference_code text,
  outbox_id uuid references public.notification_outbox(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, employee_id, absence_date)
);

-- RLS بعضوية الشركة لكل جدول جديد (لا حذف صامت: حذف ناعم من الواجهة)
do $$
declare t text;
begin
  foreach t in array array['project_tasks','project_records','purchase_requests',
    'purchase_request_lines','policy_references','role_permissions','permission_grants',
    'audit_log','communication_settings','notification_outbox','absence_cases']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_member_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated '
      'using (company_id is null or public.is_company_member(company_id)) '
      'with check (company_id is null or public.is_company_member(company_id))',
      t||'_member_all', t);
  end loop;
end $$;

-- سجل التدقيق: إدراج وقراءة فقط، لا تعديل ولا حذف
drop policy if exists audit_log_member_all on public.audit_log;
drop policy if exists audit_log_select on public.audit_log;
drop policy if exists audit_log_insert on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated
  using (company_id is null or public.is_company_member(company_id));
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check (company_id is null or public.is_company_member(company_id));
