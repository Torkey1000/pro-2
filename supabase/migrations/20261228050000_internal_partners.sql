-- شركاء داخليون/اتفاقيون (طلب تركي 2026-12-28): مؤسسة قد فيها
-- شركاء غير مسجلين رسمياً؛ صاحبها يحفظ بياناتهم وأنصبتهم والمبالغ
-- التي دفعوها. سجل داخلي سري داخل حساب المنشأة فقط، منفصل عن
-- الشركاء المسجلين في السجل وسجل الحصص، بلا أي أثر قانوني أو
-- تسجيل رسمي. الوصول للمالك/المدير فقط، بلا حذف من العميل.

create table if not exists public.internal_partners (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null check (length(trim(name)) >= 2),
  share_percent numeric(7,3) not null default 0
    check (share_percent >= 0 and share_percent <= 100),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0),
  paid_date date,
  notes text,
  document_name text,
  document_path text,
  status text not null default 'active' check (status in ('active','ended')),
  deleted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.internal_partner_distributions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  internal_partner_id uuid not null references public.internal_partners(id),
  period_label text not null,
  profit_amount numeric(14,2) not null,
  share_percent numeric(7,3) not null check (share_percent >= 0 and share_percent <= 100),
  amount numeric(14,2) not null,
  paid_date date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.internal_partners enable row level security;
alter table public.internal_partner_distributions enable row level security;

-- سرية: مالك/مدير نفس المنشأة فقط قراءة وكتابة؛ لا عضو عادي ولا
-- مستثمر ولا منشأة أخرى، ولا سياسة حذف (إنهاء/حذف ناعم بالتحديث).
do $$
declare t text;
begin
  foreach t in array array['internal_partners','internal_partner_distributions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active'' and uc.role in (''owner'',''admin'')))',
      t || '_owner_select', t, t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active'' and uc.role in (''owner'',''admin'')))',
      t || '_owner_insert', t, t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active'' and uc.role in (''owner'',''admin''))) '
      || 'with check ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active'' and uc.role in (''owner'',''admin'')))',
      t || '_owner_update', t, t, t);
  end loop;
end $$;

create index if not exists internal_partners_company_idx
  on public.internal_partners (company_id, status, created_at);
create index if not exists internal_partner_distributions_company_idx
  on public.internal_partner_distributions (company_id, created_at desc);

-- تحقق قراءة:
-- select tablename, rowsecurity from pg_tables
--  where tablename in ('internal_partners','internal_partner_distributions');

-- سلاسة الشركاء: دفعات متعددة، تغيير نسبة بتاريخ سريان وسجل تاريخي،
-- خروج شريك، وتحويل مؤسسة إلى شركة دون فقدان.
alter table public.internal_partners
  add column if not exists exit_date date,
  add column if not exists exit_reason text,
  add column if not exists exit_settlement numeric(14,2);

create table if not exists public.internal_partner_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  internal_partner_id uuid not null references public.internal_partners(id),
  amount numeric(14,2) not null check (amount <> 0),
  paid_date date not null default current_date,
  method text, notes text, document_name text, document_path text,
  created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.internal_partner_share_changes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  internal_partner_id uuid not null references public.internal_partners(id),
  old_percent numeric(7,3) not null, new_percent numeric(7,3) not null
    check (new_percent >= 0 and new_percent <= 100),
  effective_date date not null default current_date,
  reason text, created_by uuid, created_at timestamptz not null default now()
);
create table if not exists public.establishment_conversions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  from_legal_form text, to_legal_form text not null,
  new_cr_number text, new_cr_city text, new_cr_expiry date,
  snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'prepared'
    check (status in ('prepared','completed','cancelled')),
  created_by uuid, created_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.internal_partner_payments enable row level security;
alter table public.internal_partner_share_changes enable row level security;
alter table public.establishment_conversions enable row level security;
do $$
declare t text;
begin
  foreach t in array array['internal_partner_payments',
      'internal_partner_share_changes','establishment_conversions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ('
      || 'exists (select 1 from public.users_companies uc where uc.user_id = auth.uid() '
      || 'and uc.company_id = %I.company_id and uc.status = ''active'' '
      || 'and uc.role in (''owner'',''admin'')))', t || '_owner_select', t, t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ('
      || 'exists (select 1 from public.users_companies uc where uc.user_id = auth.uid() '
      || 'and uc.company_id = %I.company_id and uc.status = ''active'' '
      || 'and uc.role in (''owner'',''admin'')))', t || '_owner_insert', t, t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
    execute format('create policy %I on public.%I for update to authenticated using ('
      || 'exists (select 1 from public.users_companies uc where uc.user_id = auth.uid() '
      || 'and uc.company_id = %I.company_id and uc.status = ''active'' '
      || 'and uc.role in (''owner'',''admin''))) with check ('
      || 'exists (select 1 from public.users_companies uc where uc.user_id = auth.uid() '
      || 'and uc.company_id = %I.company_id and uc.status = ''active'' '
      || 'and uc.role in (''owner'',''admin'')))', t || '_owner_update', t, t, t);
  end loop;
end $$;
create index if not exists internal_partner_payments_company_idx
  on public.internal_partner_payments (company_id, internal_partner_id, paid_date);
create index if not exists internal_partner_share_changes_company_idx
  on public.internal_partner_share_changes (company_id, internal_partner_id, effective_date);
