-- مرحلة 5 أخيرة (دراسة 2026-12-28): مستندات خاصة، تصدير كامل،
-- زكاة بلا تضليل، ومخطط أعمال محفوظ. آمنة: لا حذف بيانات ولا صفوف
-- ولا تغيير قيم قائمة؛ أعمدة وجدول وحاويات خاصة وسياسات فقط.
-- لا تُطبق تلقائياً؛ التطبيق قرار منفصل بموافقة وبنسخة احتياطية.
-- لا بيانات حقيقية ولا ZATCA في هذه الهجرة.

-- ===== حذف ناعم للمستندات =====
alter table if exists public.company_documents
  add column if not exists deleted_at timestamptz;
alter table if exists public.employee_documents
  add column if not exists deleted_at timestamptz;
create index if not exists company_documents_alive_idx
  on public.company_documents (company_id) where deleted_at is null;
create index if not exists employee_documents_alive_idx
  on public.employee_documents (company_id) where deleted_at is null;

-- ===== زكاة: إضافات/خصومات/حول/نسبة/قيد دفع محفوظة كما حُسبت =====
alter table if exists public.zakat_calculations
  add column if not exists additions_amount numeric(14,2) not null default 0,
  add column if not exists deductions_amount numeric(14,2) not null default 0,
  add column if not exists hawl_start date,
  add column if not exists hawl_end date,
  add column if not exists rate_percent numeric(8,4),
  add column if not exists payment_journal_entry_id uuid;
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'zakat_calculations') then
    alter table public.zakat_calculations
      drop constraint if exists zakat_adjustments_nonneg;
    alter table public.zakat_calculations
      add constraint zakat_adjustments_nonneg
      check (additions_amount >= 0 and deductions_amount >= 0);
    alter table public.zakat_calculations
      drop constraint if exists zakat_hawl_order;
    alter table public.zakat_calculations
      add constraint zakat_hawl_order
      check (hawl_start is null or hawl_end is null or hawl_end >= hawl_start);
  end if;
end $$;

-- ===== أهداف مخطط الأعمال: حفظ حقيقي بشركة، حذف ناعم =====
create table if not exists public.business_goals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  title text not null,
  description text,
  target_amount numeric(14,2) not null default 0,
  current_amount numeric(14,2) not null default 0,
  deadline date,
  category text not null default 'other'
    check (category in ('sales','profit','expansion','other')),
  created_by uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_goals_company_idx
  on public.business_goals (company_id) where deleted_at is null;
alter table public.business_goals enable row level security;
revoke all on public.business_goals from public, anon;
grant select, insert, update on public.business_goals to authenticated;
revoke delete on public.business_goals from authenticated;
drop policy if exists business_goals_select on public.business_goals;
drop policy if exists business_goals_insert on public.business_goals;
drop policy if exists business_goals_update on public.business_goals;
create policy business_goals_select on public.business_goals
  for select to authenticated
  using (public.is_company_member(company_id));
create policy business_goals_insert on public.business_goals
  for insert to authenticated
  with check (public.has_company_role(company_id, array['owner','admin','project_manager']));
create policy business_goals_update on public.business_goals
  for update to authenticated
  using (public.has_company_role(company_id, array['owner','admin','project_manager']))
  with check (public.has_company_role(company_id, array['owner','admin','project_manager']));

-- ===== تخزين خاص: حاويتا المستندات ليستا عامتين، والمسار يبدأ
-- بشركة المالك (<company_id>/...) فتفرض السياسة العضوية. الملفات
-- القديمة بمسار لا يبدأ بشركة تبقى محفوظة لكن لا تُفتح حتى تُنقل
-- لمسار شركتها؛ لا حذف ولا نقل تلقائي هنا.
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public)
    values ('documents', 'documents', false),
           ('employee-files', 'employee-files', false)
    on conflict (id) do update set public = false;
  end if;
end $$;

do $$
declare pol record;
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'storage' and table_name = 'objects')
     and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'is_company_member') then
    for pol in
      select policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname like 'pro2_private_docs_%'
    loop
      execute format('drop policy if exists %I on storage.objects', pol.policyname);
    end loop;
    execute $p$
      create policy pro2_private_docs_select on storage.objects
        for select to authenticated
        using (
          bucket_id in ('documents', 'employee-files')
          and (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          and public.is_company_member(((storage.foldername(name))[1])::uuid)
        )$p$;
    execute $p$
      create policy pro2_private_docs_insert on storage.objects
        for insert to authenticated
        with check (
          bucket_id in ('documents', 'employee-files')
          and (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          and public.is_company_member(((storage.foldername(name))[1])::uuid)
        )$p$;
    execute $p$
      create policy pro2_private_docs_update on storage.objects
        for update to authenticated
        using (
          bucket_id in ('documents', 'employee-files')
          and (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          and public.is_company_member(((storage.foldername(name))[1])::uuid)
        )
        with check (
          bucket_id in ('documents', 'employee-files')
          and (storage.foldername(name))[1] ~
              '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          and public.is_company_member(((storage.foldername(name))[1])::uuid)
        )$p$;
    -- لا سياسة delete: الحذف ناعم في الجدول، والملف لا يُمحى من الواجهة.
  end if;
end $$;
