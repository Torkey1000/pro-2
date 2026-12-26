-- سجل الحصص والأحداث — المرحلة الأولى
-- الأحداث هي مصدر الحقيقة؛ النسب تُحسب من أسطر الأحداث المعتمدة.

create extension if not exists pgcrypto;

-- جدول الشركاء الحالي مفتاحه الأساسي name ولا معرّف ثابت له؛ نضيف معرّفاً فريداً للربط
alter table public.company_partners
  add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists company_partners_id_unique_idx
  on public.company_partners (id);

create table if not exists public.share_classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  par_value numeric(14,2) not null default 10 check (par_value >= 0),
  voting_rights text,
  distribution_priority text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ownership_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in (
    'founding','partner_entry','capital_increase','transfer','partner_exit','correction'
  )),
  status text not null default 'draft' check (status in ('draft','approved','cancelled')),
  effective_date date not null,
  share_class_id uuid references public.share_classes(id) on delete restrict,
  valuation numeric(16,2) check (valuation is null or valuation >= 0),
  amount_paid numeric(16,2) check (amount_paid is null or amount_paid >= 0),
  payment_method text,
  reason text,
  documents jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array'),
  corrects_event_id uuid references public.ownership_events(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'approved' or approved_at is not null),
  check (event_type <> 'correction' or corrects_event_id is not null)
);

create table if not exists public.ownership_event_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.ownership_events(id) on delete cascade,
  partner_id uuid not null references public.company_partners(id) on delete restrict,
  shares_delta numeric(18,4) not null check (shares_delta <> 0),
  price_per_share numeric(16,4) check (price_per_share is null or price_per_share >= 0),
  created_at timestamptz not null default now(),
  unique (event_id, partner_id)
);

create index if not exists ownership_events_effective_date_idx
  on public.ownership_events (effective_date, created_at);
create index if not exists ownership_events_status_idx
  on public.ownership_events (status);
create index if not exists ownership_event_lines_event_idx
  on public.ownership_event_lines (event_id);
create index if not exists ownership_event_lines_partner_idx
  on public.ownership_event_lines (partner_id);

-- فئة افتراضية
insert into public.share_classes (name, par_value, voting_rights)
values ('عادية', 10, 'صوت لكل حصة')
on conflict (name) do nothing;

alter table public.share_classes enable row level security;
alter table public.ownership_events enable row level security;
alter table public.ownership_event_lines enable row level security;

-- سياسات للمستخدمين المسجلين فقط، على نمط المشروع
do $$
declare t text;
begin
  foreach t in array array['share_classes','ownership_events','ownership_event_lines'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_authenticated', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_authenticated', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_authenticated', t);
  end loop;
end $$;
-- لا سياسة حذف: الأحداث لا تُحذف، والتصحيح بحدث عكسي.
