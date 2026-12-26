-- مرحلة عزل المستأجرين 11: تفعيل RLS مقيد بـ company_id عبر عضوية
-- users_companies لكل جداول الأعمال، مع إبقاء حصر مستثمر مرحلة 10.
-- هجرة منفصلة لا تُطبق تلقائياً؛ تتطلب كل الهجرات السابقة وخاصة
-- 20261226150000 (investor_links ودوال المستثمر) قبلها.
--
-- نموذج الصلاحية: «الموظف» صار من له عضوية نشطة في users_companies
-- لشركة الصف تحديداً، لا أي مصادق. المستثمر (أي ربط مرحلة 10، نشطاً
-- أو ملغياً) ممنوع من جداول الموظفين ومن العضوية أصلاً، ويبقى محصوراً
-- في سجله وملكيته ودوال RPC المجمعة كما في مرحلة 10.
--
-- تعبئة آمنة فقط: company_id يُضاف حيث ينقص، ويُعبأ فقط إن وُجدت شركة
-- واحدة في companies، أو من صف أب واضح (حدث ملكية/مشروع/موظف/قيد).
-- مع أكثر من شركة تبقى الصفوف القديمة بلا شركة وغير مرئية لأحد حتى
-- تُسند يدوياً؛ لا يُخمَّن مالكها. قبل التطبيق على قاعدة متعددة
-- الشركات يجب إنشاء عضويات users_companies يدوياً وإسناد الصفوف
-- اليتيمة، وإلا انقطع الوصول (وهذا مقصود أمنياً لا عطل).
-- عضويات البداية: إن كان users_companies فارغاً ووُجدت شركة واحدة،
-- يُربط كل مستخدم مصادق غير مستثمر بها (الأقدم مالكاً والبقية
-- أعضاء) حتى لا يُقفل النظام القائم؛ راجع الأدوار بعد التطبيق.
-- الإدراج بلا company_id (واجهات قديمة) يعبئه مشغّل من أقدم عضوية
-- نشطة للمستخدم قبل فحص السياسة؛ من له شركات عدة يحدد company_id
-- صراحة في الواجهات الجديدة. حاوية التخزين documents خارج الهجرة.

create extension if not exists pgcrypto;

-- استكمال دفاعي لجداول سابقة تستعملها السياسات أدناه.
alter table if exists public.auto_saves
  add column if not exists user_id uuid;
alter table if exists public.investor_links
  add column if not exists company_id uuid,
  add column if not exists partner_id uuid,
  add column if not exists user_id uuid,
  add column if not exists status text;
alter table if exists public.share_classes
  add column if not exists company_id uuid;
alter table if exists public.ownership_events
  add column if not exists company_id uuid;
alter table if exists public.ownership_event_lines
  add column if not exists company_id uuid,
  add column if not exists event_id uuid,
  add column if not exists partner_id uuid;
alter table if exists public.company_partners
  add column if not exists company_id uuid;

-- جدول العضوية: يُنشأ إن غاب، ويُستكمل إن وُجد من قبل بلا أعمدة الدور.
create table if not exists public.users_companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete restrict,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  invited_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, company_id)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.users_companies
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists user_id uuid,
  add column if not exists company_id uuid,
  add column if not exists role text default 'member',
  add column if not exists status text default 'active',
  add column if not exists invited_email text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

alter table public.users_companies
  add column if not exists role text not null default 'member',
  add column if not exists status text not null default 'active',
  add column if not exists invited_email text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
-- عضوية واحدة لكل مستخدم في الشركة؛ التكرار القائم يوقف الهجرة عمداً
-- ليُنظَّف يدوياً قبل العزل بدل اختيار صف عشوائي.
create unique index if not exists users_companies_user_company_idx
  on public.users_companies (user_id, company_id);
create index if not exists users_companies_company_idx
  on public.users_companies (company_id, status, role);

-- دوال مستثمر مرحلة 10 يفترض وجودها؛ إن غابت (تطبيق خارج التسلسل)
-- تُعرَّف نسخ فارغة حتى لا تنكسر السياسات، ويبقى التسلسل الصحيح شرطاً.
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'is_investor_user') then
    execute 'create function public.is_investor_user() returns boolean
             language sql stable as $f$ select false $f$';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'investor_partner_ids') then
    execute 'create function public.investor_partner_ids() returns setof uuid
             language sql stable as $f$ select null::uuid where false $f$';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'investor_company_ids') then
    execute 'create function public.investor_company_ids() returns setof uuid
             language sql stable as $f$ select null::uuid where false $f$';
  end if;
end $$;

-- دوال العضوية للسياسات: security definer حتى لا تتكرر قراءة العضوية
-- داخل سياسة جدول العضوية نفسه.
create or replace function public.my_company_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
$$;
create or replace function public.is_company_member(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id and status = 'active')
$$;
create or replace function public.is_company_admin(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id
      and status = 'active' and role in ('owner', 'admin'))
$$;
create or replace function public.my_primary_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
  order by created_at, company_id limit 1
$$;
revoke all on function public.my_company_ids() from public;
revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.is_company_admin(uuid) from public;
revoke all on function public.my_primary_company_id() from public;
grant execute on function public.my_company_ids() to authenticated;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.is_company_admin(uuid) to authenticated;
grant execute on function public.my_primary_company_id() to authenticated;

-- جداول الأعمال الخاضعة للعزل. allow_delete فقط حيث تحذف الواجهة فعلاً
-- (كما في مرحلة 10)؛ البقية إلغاء/عكس موثق بلا حذف.
-- auto_saves شخصي (user_id) ويعالج وحده في الأسفل.
do $$
declare
  rec record;
  pol record;
  col_type text;
  single_company uuid;
  lock_trigger text;
begin
  if (select count(*) from public.companies) = 1 then
    select id into single_company from public.companies;
  end if;

  for rec in
    select * from (values
      ('clients', true), ('projects', true), ('employees', true),
      ('company_documents', true), ('journal_entries', true),
      ('company_partners', true),
      ('allowance_types', false), ('capital', false),
      ('capital_history', false), ('capital_management', false),
      ('cash_flow', false), ('client_categories', false),
      ('financials', false), ('government_fees', false),
      ('journal_entry_items', false), ('notifications', false),
      ('project_categories', false), ('project_expenses', false),
      ('project_invoices', false), ('project_tasks', false),
      ('salary_records', false), ('sponsorship_transfer_fees', false),
      ('zakat_calculations', false), ('documents', false),
      ('chart_of_accounts', false), ('journal_entries_v2', false),
      ('journal_lines', false), ('share_classes', false),
      ('ownership_events', false), ('ownership_event_lines', false),
      ('leave_requests', false), ('employee_documents', false),
      ('onboarding_tasks', false),
      ('invoices', false), ('invoice_lines', false), ('invoice_payments', false),
      ('bank_accounts', false), ('bank_transactions', false),
      ('warehouses', false), ('products', false), ('stock_movements', false),
      ('suppliers', false), ('purchase_orders', false),
      ('purchase_order_lines', false), ('goods_receipts', false),
      ('goods_receipt_lines', false),
      ('payroll_settings', false), ('salary_components', false),
      ('employee_salary_structures', false),
      ('employee_component_assignments', false), ('payroll_runs', false),
      ('payroll_lines', false), ('payroll_line_components', false),
      ('end_of_service_calculations', false), ('wps_exports', false),
      ('work_schedules', false), ('employee_schedules', false),
      ('attendance_records', false), ('attendance_qr_tokens', false),
      ('attendance_monthly_summaries', false),
      ('fixed_assets', false), ('depreciation_entries', false),
      ('asset_disposals', false),
      ('accounting_periods', false), ('period_closings', false),
      ('crm_opportunities', false), ('crm_quotes', false),
      ('crm_quote_lines', false), ('crm_activities', false)
    ) as t(name, allow_delete)
  loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = rec.name and c.relkind in ('r', 'p')
    ) then
      continue;
    end if;

    select data_type into col_type from information_schema.columns
    where table_schema = 'public' and table_name = rec.name
      and column_name = 'company_id';
    if col_type is null then
      execute format(
        'alter table public.%I add column company_id uuid
           references public.companies(id) on delete restrict', rec.name);
    elsif col_type <> 'uuid' then
      raise warning 'تخطي %: company_id القائم من نوع % لا uuid؛ يحتاج معالجة يدوية',
        rec.name, col_type;
      continue;
    end if;

    -- تعبئة الشركة الواحدة فقط؛ متعدد الشركات يبقى null للإسناد اليدوي.
    -- مشغّلا قفل القيود المرحّلة (الأساس المحاسبي) يرفضان أي تحديث
    -- للقيود/بنودها المرحّلة، فتعبئة company_id وحدها ستفشل عليهما.
    -- هما مشغّلا القفل الوحيدان على جداول التعبئة في الهجرات: حدود
    -- مرحلة 12 إدراج فقط وتأتي بعد هذه الهجرة، ومشغّل tenant_fill
    -- إدراج فقط ويُنشأ لاحقاً أدناه، وجداول التعبئة من أب في الأسفل
    -- (ownership_event_lines/journal_entry_items/salary_records)
    -- بلا مشغّلات قفل. يُعطَّل المشغّل حول تحديث التعبئة فقط ويُعاد
    -- تفعيله فوراً (وعند أي خطأ قبل إعادة رفع الخطأ)؛ إن كان معطّلاً
    -- أصلاً (tgenabled <> 'O') تُرك على حاله. لا يمس هذا قفل القيود
    -- في التشغيل العادي، ولا يغيّر أي عمود غير company_id الفارغ.
    lock_trigger := case rec.name
      when 'journal_entries_v2' then 'journal_entries_v2_guard'
      when 'journal_lines' then 'journal_lines_guard'
      else null
    end;
    if single_company is not null then
      if lock_trigger is not null and exists (
        select 1 from pg_trigger
        where tgrelid = format('public.%I', rec.name)::regclass
          and tgname = lock_trigger and not tgisinternal and tgenabled = 'O'
      ) then
        execute format('alter table public.%I disable trigger %I',
                       rec.name, lock_trigger);
        begin
          execute format('update public.%I set company_id = $1 where company_id is null',
                         rec.name) using single_company;
        exception when others then
          execute format('alter table public.%I enable trigger %I',
                         rec.name, lock_trigger);
          raise;
        end;
        execute format('alter table public.%I enable trigger %I',
                       rec.name, lock_trigger);
      else
        execute format('update public.%I set company_id = $1 where company_id is null',
                       rec.name) using single_company;
      end if;
    end if;
    execute format('create index if not exists %I on public.%I (company_id)',
                   rec.name || '_company_idx', rec.name);
    execute format('alter table public.%I enable row level security', rec.name);
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = rec.name
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, rec.name);
    end loop;
  end loop;
end $$;

-- تعبئة من أب واضح للصفوف الباقية بلا شركة (تفيد متعدد الشركات أيضاً).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'ownership_event_lines' and column_name in ('company_id','event_id')
             group by table_name having count(*) = 2) then
    update public.ownership_event_lines l set company_id = e.company_id
    from public.ownership_events e
    where l.event_id = e.id and l.company_id is null and e.company_id is not null;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'journal_entry_items' and column_name in ('company_id','journal_entry_id')
             group by table_name having count(*) = 2) then
    update public.journal_entry_items i set company_id = j.company_id
    from public.journal_entries j
    where i.journal_entry_id = j.id and i.company_id is null and j.company_id is not null;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'salary_records' and column_name in ('company_id','employee_id')
             group by table_name having count(*) = 2) then
    update public.salary_records s set company_id = e.company_id
    from public.employees e
    where s.employee_id = e.id and s.company_id is null and e.company_id is not null;
  end if;
end $$;

-- عضويات بداية لشركة واحدة فارغة العضوية: غير المستثمرين فقط،
-- الأقدم مالك والبقية أعضاء. لا تخمين مع أكثر من شركة.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = 'investor_links') then
    insert into public.users_companies (user_id, company_id, role, status)
    select u.id, c.id,
           case when u.id = (select id from auth.users order by created_at, id limit 1)
                then 'owner' else 'member' end,
           'active'
    from auth.users u cross join public.companies c
    where (select count(*) from public.companies) = 1
      and not exists (select 1 from public.users_companies)
      and not exists (select 1 from public.investor_links l where l.user_id = u.id)
    on conflict (user_id, company_id) do nothing;
  end if;
end $$;

-- تعبئة company_id عند الإدراج من عضوية المستخدم إن غاب صراحة.
create or replace function public.tenant_fill_company_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then
    new.company_id := public.my_primary_company_id();
  end if;
  return new;
end $$;
revoke all on function public.tenant_fill_company_id() from public;

-- إنشاء شركة جديدة يجعل منشئها مالكها؛ والمستثمر لا يصير عضواً أبداً.
create or replace function public.company_creator_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_investor_user() then
    insert into public.users_companies (user_id, company_id, role, status)
    values (auth.uid(), new.id, 'owner', 'active')
    on conflict (user_id, company_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.company_creator_owner() from public;
drop trigger if exists companies_creator_owner on public.companies;
create trigger companies_creator_owner
  after insert on public.companies
  for each row execute function public.company_creator_owner();

create or replace function public.guard_membership_not_investor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('public.investor_links') is not null and exists (select 1 from public.investor_links where user_id = new.user_id) then
    raise exception 'حساب المستثمر لا يُمنح عضوية موظف في أي شركة';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_membership_not_investor() from public;
drop trigger if exists users_companies_not_investor on public.users_companies;
create trigger users_companies_not_investor
  before insert or update on public.users_companies
  for each row execute function public.guard_membership_not_investor();

-- سياسات جداول الأعمال: عضوية شركة الصف + ليس مستثمراً، للقراءة
-- والإدراج والتحديث (بفحص ما بعد التحديث فلا نقل بين الشركات)،
-- والحذف فقط حيث كان مسموحاً في مرحلة 10.
-- جداول الملكية والشركاء تُستثنى هنا لسياساتها الخاصة في الأسفل.
do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('clients', true), ('projects', true), ('employees', true),
      ('company_documents', true), ('journal_entries', true),
      ('allowance_types', false), ('capital', false),
      ('capital_history', false), ('capital_management', false),
      ('cash_flow', false), ('client_categories', false),
      ('financials', false), ('government_fees', false),
      ('journal_entry_items', false), ('notifications', false),
      ('project_categories', false), ('project_expenses', false),
      ('project_invoices', false), ('project_tasks', false),
      ('salary_records', false), ('sponsorship_transfer_fees', false),
      ('zakat_calculations', false), ('documents', false),
      ('chart_of_accounts', false), ('journal_entries_v2', false),
      ('journal_lines', false),
      ('leave_requests', false), ('employee_documents', false),
      ('onboarding_tasks', false),
      ('invoices', false), ('invoice_lines', false), ('invoice_payments', false),
      ('bank_accounts', false), ('bank_transactions', false),
      ('warehouses', false), ('products', false), ('stock_movements', false),
      ('suppliers', false), ('purchase_orders', false),
      ('purchase_order_lines', false), ('goods_receipts', false),
      ('goods_receipt_lines', false),
      ('payroll_settings', false), ('salary_components', false),
      ('employee_salary_structures', false),
      ('employee_component_assignments', false), ('payroll_runs', false),
      ('payroll_lines', false), ('payroll_line_components', false),
      ('end_of_service_calculations', false), ('wps_exports', false),
      ('work_schedules', false), ('employee_schedules', false),
      ('attendance_records', false), ('attendance_qr_tokens', false),
      ('attendance_monthly_summaries', false),
      ('fixed_assets', false), ('depreciation_entries', false),
      ('asset_disposals', false),
      ('accounting_periods', false), ('period_closings', false),
      ('crm_opportunities', false), ('crm_quotes', false),
      ('crm_quote_lines', false), ('crm_activities', false)
    ) as t(name, allow_delete)
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = rec.name
        and column_name = 'company_id' and data_type = 'uuid'
    ) then
      continue;
    end if;
    execute format('drop trigger if exists %I on public.%I',
                   rec.name || '_tenant_fill', rec.name);
    execute format(
      'create trigger %I before insert on public.%I
         for each row execute function public.tenant_fill_company_id()',
      rec.name || '_tenant_fill', rec.name);
    execute format(
      'create policy %I on public.%I for select to authenticated
         using (not public.is_investor_user()
                and company_id in (select public.my_company_ids()))',
      rec.name || '_tenant_select', rec.name);
    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check (not public.is_investor_user()
                and company_id in (select public.my_company_ids()))',
      rec.name || '_tenant_insert', rec.name);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (not public.is_investor_user()
                and company_id in (select public.my_company_ids()))
         with check (not public.is_investor_user()
                and company_id in (select public.my_company_ids()))',
      rec.name || '_tenant_update', rec.name);
    if rec.allow_delete then
      execute format(
        'create policy %I on public.%I for delete to authenticated
           using (not public.is_investor_user()
                  and company_id in (select public.my_company_ids()))',
        rec.name || '_tenant_delete', rec.name);
    end if;
  end loop;
end $$;

-- auto_saves شخصي: صاحبه فقط، ولا عضوية شركة تفتحه لغيره.
do $$
declare pol record;
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = 'auto_saves'
               and c.relkind in ('r', 'p')) then
    execute 'alter table public.auto_saves enable row level security';
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = 'auto_saves' loop
      execute format('drop policy if exists %I on public.auto_saves', pol.policyname);
    end loop;
    execute 'create policy auto_saves_own_select on public.auto_saves
             for select to authenticated using (user_id = auth.uid())';
    execute 'create policy auto_saves_own_insert on public.auto_saves
             for insert to authenticated with check (user_id = auth.uid())';
    execute 'create policy auto_saves_own_update on public.auto_saves
             for update to authenticated
             using (user_id = auth.uid()) with check (user_id = auth.uid())';
    execute 'create policy auto_saves_own_delete on public.auto_saves
             for delete to authenticated using (user_id = auth.uid())';
  end if;
end $$;

-- الشركات والعضوية وربط المستثمر والملكية: عضوية مقيدة مع بقاء
-- استثناءات قراءة المستثمر لشركته وسجله من مرحلة 10 حرفياً.
alter table public.companies enable row level security;
alter table public.users_companies enable row level security;
revoke all on public.users_companies from public, anon;
grant select, insert, update on public.users_companies to authenticated;

do $$
declare t text; pol record;
begin
  foreach t in array array['companies', 'users_companies', 'investor_links',
                           'company_partners', 'share_classes',
                           'ownership_events', 'ownership_event_lines']
  loop
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relname = t
                     and c.relkind in ('r', 'p')) then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
  end loop;
end $$;

create policy companies_tenant_select on public.companies
  for select to authenticated
  using ((not public.is_investor_user()
          and id in (select public.my_company_ids()))
         or id in (select public.investor_company_ids()));
create policy companies_insert on public.companies
  for insert to authenticated with check (not public.is_investor_user());
create policy companies_tenant_update on public.companies
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_admin(id))
  with check (not public.is_investor_user() and public.is_company_admin(id));
-- لا حذف شركة.

-- العضوية: أرى عضوياتي وعضويات شركاتي، والإدارة لمالك/مشرف الشركة.
-- لا حذف: التعليق status='suspended' يوقف الوصول ويبقي السجل.
create policy users_companies_select on public.users_companies
  for select to authenticated
  using (not public.is_investor_user()
         and (user_id = auth.uid()
              or company_id in (select public.my_company_ids())));
create policy users_companies_insert on public.users_companies
  for insert to authenticated
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id));
create policy users_companies_update on public.users_companies
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_admin(company_id))
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id));

create policy investor_links_tenant_select on public.investor_links
  for select to authenticated
  using (user_id = auth.uid()
         or (not public.is_investor_user()
             and company_id in (select public.my_company_ids())));
create policy investor_links_tenant_insert on public.investor_links
  for insert to authenticated
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id));
create policy investor_links_tenant_update on public.investor_links
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_admin(company_id))
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id));

-- الشركاء والملكية: كتابة بعضوية الشركة، وقراءة المستثمر لسجله فقط.
do $$
declare t text;
begin
  foreach t in array array['company_partners', 'share_classes',
                           'ownership_events', 'ownership_event_lines']
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t
                 and column_name = 'company_id' and data_type = 'uuid') then
      execute format('drop trigger if exists %I on public.%I',
                     t || '_tenant_fill', t);
      execute format(
        'create trigger %I before insert on public.%I
           for each row execute function public.tenant_fill_company_id()',
        t || '_tenant_fill', t);
    end if;
  end loop;
end $$;

create policy company_partners_tenant_select on public.company_partners
  for select to authenticated
  using ((not public.is_investor_user()
          and company_id in (select public.my_company_ids()))
         or id in (select public.investor_partner_ids()));
create policy company_partners_tenant_insert on public.company_partners
  for insert to authenticated
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
create policy company_partners_tenant_update on public.company_partners
  for update to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()))
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
create policy company_partners_tenant_delete on public.company_partners
  for delete to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()));

create policy share_classes_tenant_select on public.share_classes
  for select to authenticated
  using ((not public.is_investor_user()
          and company_id in (select public.my_company_ids()))
         or company_id in (select public.investor_company_ids()));
create policy share_classes_tenant_insert on public.share_classes
  for insert to authenticated
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
create policy share_classes_tenant_update on public.share_classes
  for update to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()))
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));

create policy ownership_events_tenant_select on public.ownership_events
  for select to authenticated
  using ((not public.is_investor_user()
          and company_id in (select public.my_company_ids()))
         or exists (select 1 from public.ownership_event_lines l
                    where l.event_id = ownership_events.id
                      and l.partner_id in (select public.investor_partner_ids())));
create policy ownership_events_tenant_insert on public.ownership_events
  for insert to authenticated
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
create policy ownership_events_tenant_update on public.ownership_events
  for update to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()))
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));

create policy ownership_event_lines_tenant_select on public.ownership_event_lines
  for select to authenticated
  using ((not public.is_investor_user()
          and company_id in (select public.my_company_ids()))
         or partner_id in (select public.investor_partner_ids()));
create policy ownership_event_lines_tenant_insert on public.ownership_event_lines
  for insert to authenticated
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
create policy ownership_event_lines_tenant_update on public.ownership_event_lines
  for update to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()))
  with check (not public.is_investor_user()
              and company_id in (select public.my_company_ids()));
-- لا حذف لأحداث الملكية وأسطرها كما في مرحلة 10.

-- تقرير يتامى قبل/بعد التطبيق (يُشغَّل يدوياً، لا جزء من الهجرة):
-- select 'clients' t, count(*) from public.clients where company_id is null
-- union all select 'employees', count(*) from public.employees where company_id is null;
-- كرر لكل جدول أعمال؛ أي عدد > 0 مع أكثر من شركة يحتاج إسناداً يدوياً.
