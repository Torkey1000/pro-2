-- حدود اتفاقية ديناميكية لكل عميل: حدود منفصلة لمستخدمي الدخول
-- وسجلات الموظفين النشطين والفروع/الوحدات، تُضبط بياناتِ اتفاقية
-- لكل شركة (لا حد عام ثابت في الكود ولا سعر مفترض هنا؛ أسعار بذرة
-- الخطط في مرحلة 12 ليست قرار تسعير). null في حد يعني بلا حد لذلك
-- البند. إعداد أي عميل حالي (مثل مالك واحد وعدد موظفين متفق عليه)
-- يُدخل صفاً في company_agreements بعد تحديد company_id، لا بذرة هنا.
--
-- الإنفاذ خادمي بمشغّلات عند إدراج users_companies/employees (وتفعيل
-- صف مؤرشف/معلّق بالتحديث)، والموظف المؤرشف/المنتهي لا يُحسب نشطاً
-- ولا يُحذف تاريخه. شركة بلا اتفاقية مسجلة تبقى على وضعها القائم،
-- واتفاقية بدأت ثم انتهت/عُلّقت تمنع الإضافة الجديدة فقط.
-- العميل يطلب تعديل الاتفاقية، والاعتماد/الرفض لجهة الاتفاقية
-- الأخرى عبر دوال لا يملك authenticated تنفيذها (لا اعتماد ذاتي).
-- النظام متشابه لكل الشركات (منتج وكود واحد لا نسخ خاصة) والاختلاف
-- في العدد وفي فتح الأقسام والميزات: company_entitlements بإعدادات
-- module_key/feature_key/enabled، والقسم المغلق يختفي من التنقل
-- ويُمنع وصوله خادمياً بسياسات تقييدية دون حذف بياناته، وفتحه
-- لاحقاً يعيد بياناته وتاريخه كما هما. قسما dashboard وbilling
-- أساسيان لا يُغلقان. شركة بلا إعدادات استحقاق بدأت سريانها تبقى
-- كل أقسامها مفتوحة (وضع قائم قبل التسجيل/الهجرة).
-- هجرة دفاعية: تتحقق من وجود الجداول/الأعمدة/الدوال قبل استعمالها.
-- لا تُطبق هذه الهجرة تلقائياً؛ تطبيقها قرار منفصل بعد مراجعة.

create extension if not exists pgcrypto;

-- استكمال دفاعي: company_id لازم للمشغّلات إن وُجد الجدولان.
alter table if exists public.users_companies
  add column if not exists company_id uuid;
alter table if exists public.employees
  add column if not exists company_id uuid;

create table if not exists public.company_agreements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  max_login_users integer check (max_login_users is null or max_login_users > 0),
  max_active_employees integer
    check (max_active_employees is null or max_active_employees > 0),
  max_branches integer check (max_branches is null or max_branches > 0),
  effective_from date not null default current_date,
  effective_to date,
  status text not null default 'active'
    check (status in ('draft', 'active', 'suspended', 'expired', 'superseded')),
  approved_by uuid,
  approved_at timestamptz,
  notes text,
  -- اتفاقية داخلية باستحقاق كامل (شركة عين): كل قسم وميزة مفتوحة
  -- للتجربة وحدود العدد غير محدودة (null)، مع بقاء عزل البيانات
  -- وصلاحيات المستخدمين داخل الشركة كما هي.
  full_access boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
-- استكمال دفاعي إن وُجد الجدول ببنية أقدم (بلا قيود على صفوف قائمة).
alter table public.company_agreements
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists max_login_users integer,
  add column if not exists max_active_employees integer,
  add column if not exists max_branches integer,
  add column if not exists effective_from date default current_date,
  add column if not exists effective_to date,
  add column if not exists status text default 'active',
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists notes text,
  add column if not exists full_access boolean default false,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.agreement_change_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agreement_id uuid,
  -- null في حد مطلوب يعني طلب بلا حد لذلك البند.
  requested_max_login_users integer
    check (requested_max_login_users is null or requested_max_login_users > 0),
  requested_max_active_employees integer
    check (requested_max_active_employees is null
           or requested_max_active_employees > 0),
  requested_max_branches integer
    check (requested_max_branches is null or requested_max_branches > 0),
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'rejected')),
  requested_by uuid,
  submitted_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_reason text,
  effective_from date,
  -- أقسام/ميزات مطلوبة مع التعديل: [{module_key, feature_key, enabled}]
  requested_entitlements jsonb not null default '[]'::jsonb
    check (jsonb_typeof(requested_entitlements) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'rejected'
         or (decision_reason is not null and length(trim(decision_reason)) > 0)),
  check (status <> 'approved' or decided_at is not null)
);
alter table public.agreement_change_requests
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists agreement_id uuid,
  add column if not exists requested_max_login_users integer,
  add column if not exists requested_max_active_employees integer,
  add column if not exists requested_max_branches integer,
  add column if not exists reason text,
  add column if not exists status text default 'draft',
  add column if not exists requested_by uuid,
  add column if not exists submitted_at timestamptz,
  add column if not exists decided_by uuid,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_reason text,
  add column if not exists effective_from date,
  add column if not exists requested_entitlements jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

-- استحقاقات الأقسام والميزات لكل شركة: feature_key فارغ يعني القسم
-- كله. إغلاق قسم صف enabled=false أو غيابه بعد بدء الإعدادات،
-- وبياناته تبقى محفوظة وتعود عند فتحه من جديد.
create table if not exists public.company_entitlements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agreement_id uuid,
  module_key text not null check (module_key in (
    'dashboard', 'assistant', 'accounting', 'financial_reports',
    'zakat_tax', 'fixed_assets', 'period_closing', 'partners', 'clients',
    'crm', 'projects', 'inventory', 'purchasing', 'salon', 'hr', 'payroll',
    'attendance', 'documents', 'investor_portal', 'billing', 'governance',
    'settings')),
  feature_key text,
  enabled boolean not null default true,
  effective_from date not null default current_date,
  effective_to date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
alter table public.company_entitlements
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists agreement_id uuid,
  add column if not exists module_key text,
  add column if not exists feature_key text,
  add column if not exists enabled boolean default true,
  add column if not exists effective_from date default current_date,
  add column if not exists effective_to date,
  add column if not exists notes text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();
do $$ begin
  create unique index if not exists company_entitlements_unique_idx
    on public.company_entitlements
    (company_id, module_key, coalesce(feature_key, ''), effective_from);
exception when others then
  raise notice 'company_entitlements_unique_idx skipped: %', sqlerrm;
end $$;
create index if not exists company_entitlements_company_idx
  on public.company_entitlements (company_id, module_key, effective_from desc);

-- مفاتيح خارجية فقط إن وُجدت جداولها، وبمنع حذف التاريخ (restrict).
-- كل إضافة محروسة باستثناء: صف يتيم في جدول سابق لا يُفشل الهجرة.
do $$
declare
  fk record;
begin
  for fk in
    select * from (values
      ('company_agreements', 'company_agreements_company_fk',
       'company_id', 'public.companies', 'restrict', true),
      ('agreement_change_requests', 'agreement_change_requests_company_fk',
       'company_id', 'public.companies', 'restrict', true),
      ('agreement_change_requests', 'agreement_change_requests_agreement_fk',
       'agreement_id', 'public.company_agreements', 'restrict', false),
      ('company_entitlements', 'company_entitlements_company_fk',
       'company_id', 'public.companies', 'restrict', true),
      ('company_entitlements', 'company_entitlements_agreement_fk',
       'agreement_id', 'public.company_agreements', 'restrict', false),
      ('company_agreements', 'company_agreements_approved_by_fk',
       'approved_by', 'auth.users', 'set null', true)
    ) as f(tbl, conname, col, ref, act, need_ref)
  loop
    if fk.need_ref and to_regclass(fk.ref) is null then
      continue;
    end if;
    if exists (select 1 from pg_constraint where conname = fk.conname) then
      continue;
    end if;
    begin
      execute format(
        'alter table public.%I add constraint %I foreign key (%I) '
        || 'references %s(id) on delete %s',
        fk.tbl, fk.conname, fk.col, fk.ref, fk.act);
    exception when others then
      raise notice '% skipped: %', fk.conname, sqlerrm;
    end;
  end loop;
end $$;

create index if not exists company_agreements_company_idx
  on public.company_agreements (company_id, status, effective_from desc);
create index if not exists agreement_change_requests_company_idx
  on public.agreement_change_requests (company_id, status, created_at desc);

-- عدّ ديناميكي دفاعي: عمود الحالة يُستعمل فقط إن وُجد فعلاً،
-- والمؤرشف/المنتهي/المستقيل/المفصول لا يُحسب نشطاً.
create or replace function public.agreement_count_active_employees(
  p_company_id uuid)
returns bigint language plpgsql stable security definer
set search_path = public as $$
declare
  pred text := 'company_id = $1';
  col text;
  n bigint;
begin
  if to_regclass('public.employees') is null then
    return 0;
  end if;
  foreach col in array array['status', 'employment_status', 'employee_status']
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'employees'
                 and column_name = col) then
      pred := pred || format(
        ' and lower(coalesce(%I::text, '''')) not in (%s)', col,
        '''archived'',''terminated'',''ended'',''inactive'',''resigned'','
        || '''dismissed'',''contract_ended'',''left'',''former'','
        || '''مؤرشف'',''منتهي'',''منتهٍ'',''غير نشط'',''مستقيل'',''مفصول''');
    end if;
  end loop;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'is_archived') then
    pred := pred || ' and coalesce(is_archived, false) = false';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'archived_at') then
    pred := pred || ' and archived_at is null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'is_active') then
    pred := pred || ' and coalesce(is_active, true) = true';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'terminated_at') then
    pred := pred || ' and terminated_at is null';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'employees'
               and column_name = 'termination_date') then
    pred := pred || ' and termination_date is null';
  end if;
  execute 'select count(*) from public.employees where ' || pred
    into n using p_company_id;
  return coalesce(n, 0);
end $$;
revoke all on function public.agreement_count_active_employees(uuid) from public;

create or replace function public.agreement_count_login_users(
  p_company_id uuid)
returns bigint language plpgsql stable security definer
set search_path = public as $$
declare
  pred text := 'company_id = $1';
  n bigint;
begin
  if to_regclass('public.users_companies') is null then
    return 0;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'users_companies' and column_name = 'status') then
    pred := pred ||
      ' and lower(coalesce(status::text, '''')) not in ('
      || '''inactive'',''suspended'',''revoked'',''archived'',''disabled'','
      || '''ended'',''غير نشط'',''معلّق'',''معلق'',''مؤرشف'')';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'users_companies'
               and column_name = 'is_active') then
    pred := pred || ' and coalesce(is_active, true) = true';
  end if;
  execute 'select count(*) from public.users_companies where ' || pred
    into n using p_company_id;
  return coalesce(n, 0);
end $$;
revoke all on function public.agreement_count_login_users(uuid) from public;

-- هل الصف الجديد نفسه غير نشط؟ (إدراج مؤرشف/معلّق لا يستهلك حداً)
create or replace function public.agreement_row_is_inactive(
  p_row jsonb, p_kind text)
returns boolean language sql immutable as $$
  select case
    when p_kind = 'employees' then
      coalesce((p_row ->> 'is_archived')::boolean, false)
      or coalesce((p_row ->> 'archived')::boolean, false)
      or nullif(p_row ->> 'archived_at', '') is not null
      or (p_row ->> 'is_active') = 'false'
      or nullif(p_row ->> 'terminated_at', '') is not null
      or nullif(p_row ->> 'termination_date', '') is not null
      or lower(coalesce(p_row ->> 'status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
      or lower(coalesce(p_row ->> 'employment_status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
      or lower(coalesce(p_row ->> 'employee_status', '')) in
         ('archived','terminated','ended','inactive','resigned','dismissed',
          'contract_ended','left','former',
          'مؤرشف','منتهي','منتهٍ','غير نشط','مستقيل','مفصول')
    else
      (p_row ->> 'is_active') = 'false'
      or lower(coalesce(p_row ->> 'status', '')) in
         ('inactive','suspended','revoked','archived','disabled','ended',
          'غير نشط','معلّق','معلق','مؤرشف')
    end
$$;
revoke all on function public.agreement_row_is_inactive(jsonb, text) from public;

-- فرض حد الاتفاقية السارية عند الإضافة/التفعيل، مع قفل استشاري
-- للمعاملة حتى لا تتجاوز إضافتان متزامنتان الحد معاً.
create or replace function public.guard_agreement_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind text := tg_argv[0];
  agr record;
  used bigint;
  lim integer;
begin
  if new.company_id is null then
    return new;
  end if;
  if public.agreement_row_is_inactive(to_jsonb(new), kind) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.company_id is not distinct from new.company_id
     and not public.agreement_row_is_inactive(to_jsonb(old), kind) then
    return new; -- تعديل صف نشط قائم لا يستهلك مقعداً جديداً
  end if;
  perform pg_advisory_xact_lock(
    hashtext('agreement-limit:' || kind || ':' || new.company_id::text));
  select * into agr
  from public.company_agreements
  where company_id = new.company_id
    and status = 'active'
    and effective_from <= current_date
    and (effective_to is null or effective_to >= current_date)
  order by effective_from desc, created_at desc
  limit 1;
  if not found then
    if exists (select 1 from public.company_agreements
               where company_id = new.company_id
                 and effective_from <= current_date
                 and status in ('active', 'suspended', 'expired')) then
      raise exception 'اتفاقية الشركة منتهية أو معلّقة؛ لا إضافة جديدة حتى تجديد الاتفاقية';
    end if;
    return new; -- لا اتفاقية مسجلة بعد: وضع قائم بلا منع
  end if;
  if kind = 'login_users' then
    lim := agr.max_login_users;
    used := public.agreement_count_login_users(new.company_id);
  else
    lim := agr.max_active_employees;
    used := public.agreement_count_active_employees(new.company_id);
  end if;
  if lim is not null and used >= lim then
    raise exception 'بلغت الشركة حد الاتفاقية (%: %)؛ اطلب تعديل الاتفاقية قبل الإضافة',
      kind, lim;
  end if;
  return new;
end $$;
revoke all on function public.guard_agreement_limit() from public;

-- اسم zz حتى يعمل بعد tenant_fill (تعبئة company_id) ومشغّلات مرحلة 12.
do $$
begin
  if to_regclass('public.users_companies') is not null then
    drop trigger if exists users_companies_zz_agreement_limit
      on public.users_companies;
    create trigger users_companies_zz_agreement_limit
      before insert or update on public.users_companies
      for each row execute function public.guard_agreement_limit('login_users');
  end if;
  if to_regclass('public.employees') is not null then
    drop trigger if exists employees_zz_agreement_limit on public.employees;
    create trigger employees_zz_agreement_limit
      before insert or update on public.employees
      for each row execute function public.guard_agreement_limit('employees');
  end if;
end $$;

-- هل قسم مفتوح لشركة؟ أساسيان دائماً، وبلا إعدادات بدأت سريانها
-- مفتوح (وضع قائم)، وبوجودها المفعَّل صراحة فقط وأحدث سارٍ يحسم.
-- company_id فارغ (صف قديم غير منسوب) لا يُخفى بهذه السياسة وحدها؛
-- نسبته لشركته مسؤولية عزل المستأجرين ويُتحقق منه حياً.
create or replace function public.company_module_enabled(
  p_company_id uuid, p_module_key text)
returns boolean language sql stable security definer
set search_path = public as $$
  select case
    when p_company_id is null then true
    when p_module_key in ('dashboard', 'billing') then true
    when exists (
      select 1 from public.company_agreements
      where company_id = p_company_id and full_access
        and status = 'active' and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date))
      then true
    when not exists (
      select 1 from public.company_entitlements
      where company_id = p_company_id and feature_key is null
        and effective_from <= current_date) then true
    else coalesce((
      select enabled from public.company_entitlements
      where company_id = p_company_id and module_key = p_module_key
        and feature_key is null
        and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date)
      order by effective_from desc, created_at desc limit 1), false)
    end
$$;
revoke all on function public.company_module_enabled(uuid, text) from public;
grant execute on function public.company_module_enabled(uuid, text)
  to authenticated;

-- ميزة داخل قسم: تتبع قسمها بلا صفوف ميزات، وبوجودها المفعَّلة فقط.
create or replace function public.company_feature_enabled(
  p_company_id uuid, p_module_key text, p_feature_key text)
returns boolean language sql stable security definer
set search_path = public as $$
  select public.company_module_enabled(p_company_id, p_module_key)
    and case
      when exists (
        select 1 from public.company_agreements
        where company_id = p_company_id and full_access
          and status = 'active' and effective_from <= current_date
          and (effective_to is null or effective_to >= current_date))
        then true
      when not exists (
        select 1 from public.company_entitlements
        where company_id = p_company_id and module_key = p_module_key
          and feature_key is not null
          and effective_from <= current_date) then true
      else coalesce((
        select enabled from public.company_entitlements
        where company_id = p_company_id and module_key = p_module_key
          and feature_key = p_feature_key
          and effective_from <= current_date
          and (effective_to is null or effective_to >= current_date)
        order by effective_from desc, created_at desc limit 1), false)
      end
$$;
revoke all on function public.company_feature_enabled(uuid, text, text)
  from public;
grant execute on function public.company_feature_enabled(uuid, text, text)
  to authenticated;

-- منع خادمي لبيانات القسم المغلق: سياسة تقييدية (restrictive) تُضاف
-- فوق سياسات العضوية القائمة على جداول القسم المنسوبة لشركة، فلا
-- قراءة ولا كتابة من authenticated، والبيانات محفوظة لا تُحذف وتعود
-- بفتح القسم. جداول مشتركة بين أقسام (employees/invoices) لا تُربط
-- بقسم واحد حتى لا يكسر إغلاق قسمٍ عملَ قسم مفتوح يستعملها.
do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('accounting', 'journal_entries_v2'), ('accounting', 'journal_lines'),
      ('accounting', 'bank_accounts'), ('accounting', 'bank_transactions'),
      ('fixed_assets', 'fixed_assets'), ('fixed_assets', 'asset_disposals'),
      ('fixed_assets', 'depreciation_entries'),
      ('period_closing', 'accounting_periods'),
      ('period_closing', 'period_closings'),
      ('partners', 'ownership_events'), ('partners', 'ownership_event_lines'),
      ('partners', 'share_classes'),
      ('clients', 'clients'),
      ('crm', 'crm_opportunities'), ('crm', 'crm_activities'),
      ('crm', 'crm_quotes'), ('crm', 'crm_quote_lines'),
      ('projects', 'projects'), ('projects', 'project_records'),
      ('projects', 'project_tasks'),
      ('inventory', 'products'), ('inventory', 'warehouses'),
      ('inventory', 'stock_movements'),
      ('purchasing', 'suppliers'), ('purchasing', 'purchase_requests'),
      ('purchasing', 'purchase_request_lines'),
      ('purchasing', 'purchase_orders'), ('purchasing', 'purchase_order_lines'),
      ('purchasing', 'goods_receipts'), ('purchasing', 'goods_receipt_lines'),
      ('salon', 'salon_bookings'), ('salon', 'salon_commissions'),
      ('salon', 'salon_day_sessions'), ('salon', 'guided_operation_runs'),
      ('hr', 'leave_requests'), ('hr', 'employee_documents'),
      ('hr', 'end_of_service_calculations'), ('hr', 'absence_cases'),
      ('hr', 'onboarding_tasks'),
      ('payroll', 'payroll_runs'), ('payroll', 'payroll_lines'),
      ('payroll', 'payroll_line_components'), ('payroll', 'payroll_settings'),
      ('payroll', 'salary_components'),
      ('payroll', 'employee_salary_structures'),
      ('payroll', 'employee_component_assignments'), ('payroll', 'wps_exports'),
      ('attendance', 'attendance_records'),
      ('attendance', 'attendance_monthly_summaries'),
      ('attendance', 'attendance_qr_tokens'),
      ('attendance', 'employee_schedules'), ('attendance', 'work_schedules'),
      ('documents', 'documents'),
      ('investor_portal', 'investor_links'),
      ('governance', 'permission_grants'), ('governance', 'role_permissions'),
      ('governance', 'policy_references')
    ) as m(module_key, table_name)
  loop
    if to_regclass('public.' || rec.table_name) is not null
       and exists (select 1 from information_schema.columns
                   where table_schema = 'public'
                     and table_name = rec.table_name
                     and column_name = 'company_id'
                     and data_type = 'uuid') then
      begin
      -- تفعيل RLS فقط إن وُجدت سياسة سماحية أصلاً، حتى لا يُقفل
      -- جدول مفتوح القسم لانعدام سياساته لا لإغلاق قسمه.
      if exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = rec.table_name
                   and permissive = 'PERMISSIVE') then
        execute format('alter table public.%I enable row level security',
                       rec.table_name);
      end if;
      execute format(
        'drop policy if exists %I on public.%I',
        rec.table_name || '_entitlement_gate', rec.table_name);
      execute format(
        'create policy %I on public.%I as restrictive '
        || 'for all to authenticated '
        || 'using (public.company_module_enabled(company_id, %L)) '
        || 'with check (public.company_module_enabled(company_id, %L))',
        rec.table_name || '_entitlement_gate', rec.table_name,
        rec.module_key, rec.module_key);
      exception when others then
        raise notice 'entitlement gate for % skipped: %',
          rec.table_name, sqlerrm;
      end;
    end if;
  end loop;
end $$;

-- اعتماد طلب تعديل: اتفاقية جديدة تحل محل السارية، ولا اعتماد ذاتي
-- (التنفيذ محجوب عن authenticated؛ لجهة الاتفاقية الأخرى/الخدمة).
create or replace function public.approve_agreement_change_request(
  p_request_id uuid, p_approver uuid default null,
  p_decision_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  req record;
  new_id uuid;
  eff date;
begin
  select * into req from public.agreement_change_requests
  where id = p_request_id for update;
  if not found then
    raise exception 'طلب تعديل الاتفاقية غير موجود';
  end if;
  if req.status <> 'submitted' then
    raise exception 'لا يُعتمد إلا طلب مقدم (الحالة الحالية: %)', req.status;
  end if;
  if req.requested_max_login_users is not null
     and req.requested_max_login_users
         < public.agreement_count_login_users(req.company_id) then
    raise exception 'الحد المطلوب لمستخدمي الدخول أقل من الاستخدام الحالي';
  end if;
  if req.requested_max_active_employees is not null
     and req.requested_max_active_employees
         < public.agreement_count_active_employees(req.company_id) then
    raise exception 'الحد المطلوب للموظفين النشطين أقل من الاستخدام الحالي';
  end if;
  eff := coalesce(req.effective_from, current_date);
  insert into public.company_agreements (
    company_id, max_login_users, max_active_employees, max_branches,
    effective_from, effective_to, status, approved_by, approved_at, notes)
  values (
    req.company_id, req.requested_max_login_users,
    req.requested_max_active_employees, req.requested_max_branches,
    eff, null, 'active', p_approver, now(), req.reason)
  returning id into new_id;
  if eff <= current_date then
    update public.company_agreements
    set status = 'superseded', updated_at = now()
    where company_id = req.company_id and id <> new_id
      and status = 'active' and effective_from <= current_date;
  end if;
  -- أقسام/ميزات الطلب تُطبق من تاريخ السريان نفسه؛ إغلاق قسم لا
  -- يحذف بياناته وفتحه يعيدها.
  insert into public.company_entitlements (
    company_id, agreement_id, module_key, feature_key, enabled,
    effective_from, notes)
  select req.company_id, new_id, e ->> 'module_key',
         nullif(e ->> 'feature_key', ''),
         coalesce((e ->> 'enabled')::boolean, true), eff, req.reason
  from jsonb_array_elements(
    coalesce(req.requested_entitlements, '[]'::jsonb)) as e
  where coalesce(e ->> 'module_key', '') <> ''
  on conflict (company_id, module_key, coalesce(feature_key, ''),
               effective_from)
  do update set enabled = excluded.enabled,
                agreement_id = excluded.agreement_id,
                notes = excluded.notes, updated_at = now();
  update public.agreement_change_requests
  set status = 'approved', decided_by = p_approver, decided_at = now(),
      decision_reason = nullif(trim(coalesce(p_decision_reason, '')), ''),
      updated_at = now()
  where id = p_request_id;
  return new_id;
end $$;
revoke all on function
  public.approve_agreement_change_request(uuid, uuid, text)
  from public, anon, authenticated;

create or replace function public.reject_agreement_change_request(
  p_request_id uuid, p_decider uuid, p_decision_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_decision_reason is null or length(trim(p_decision_reason)) = 0 then
    raise exception 'رفض طلب تعديل الاتفاقية يتطلب سبباً';
  end if;
  update public.agreement_change_requests
  set status = 'rejected', decided_by = p_decider, decided_at = now(),
      decision_reason = trim(p_decision_reason), updated_at = now()
  where id = p_request_id and status = 'submitted';
  if not found then
    raise exception 'لا يُرفض إلا طلب مقدم موجود';
  end if;
end $$;
revoke all on function
  public.reject_agreement_change_request(uuid, uuid, text)
  from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function
      public.approve_agreement_change_request(uuid, uuid, text),
      public.reject_agreement_change_request(uuid, uuid, text)
      to service_role;
  end if;
end $$;

-- بذرة استحقاق كامل لشركة عين المتكاملة بالاسم إن وُجد صفها وحيداً:
-- اتفاقية داخلية بلا حدود عدد وfull_access وكل الأقسام مفعَّلة،
-- لتجربة كل ميزة وخاصية. لا يُنشأ مستأجر جديد ولا بيانات حقيقية،
-- وإن غاب الصف أو تعدد المطابق تُتخطى البذرة بتنبيه. عزل بياناتها
-- عن دايموند ليفل وأي عميل وصلاحيات مستخدميها تبقى بسياسات العضوية.
do $$
declare
  pred text := 'false';
  col text;
  ids uuid[];
  ain_id uuid;
  agr_id uuid;
begin
  if to_regclass('public.companies') is null then
    raise notice 'لا جدول شركات؛ بذرة عين متخطاة';
    return;
  end if;
  foreach col in array array['company_name', 'name', 'name_ar', 'legal_name']
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'companies'
                 and column_name = col) then
      pred := pred || format(
        ' or %I::text ilike %L or %I::text ilike %L',
        col, '%عين المتكاملة%', col, '%Ain Integrated%');
    end if;
  end loop;
  begin
    execute 'select coalesce(array_agg(id::uuid), ''{}'') from public.companies where '
      || pred into ids;
  exception when others then
    raise notice 'بذرة عين متخطاة: %', sqlerrm;
    return;
  end;
  if coalesce(array_length(ids, 1), 0) <> 1 then
    raise notice 'صف شركة عين المتكاملة غير وحيد أو غائب (%); البذرة متخطاة',
      coalesce(array_length(ids, 1), 0);
    return;
  end if;
  ain_id := ids[1];
  select id into agr_id from public.company_agreements
  where company_id = ain_id and status = 'active'
    and effective_from <= current_date
    and (effective_to is null or effective_to >= current_date)
  order by effective_from desc, created_at desc limit 1;
  if agr_id is null then
    insert into public.company_agreements (
      company_id, max_login_users, max_active_employees, max_branches,
      effective_from, effective_to, status, full_access, notes)
    values (ain_id, null, null, null, current_date, null, 'active', true,
            'اتفاقية داخلية: النظام بالكامل مفتوح لتجربة كل ميزة وخاصية')
    returning id into agr_id;
  else
    update public.company_agreements
    set full_access = true, max_login_users = null,
        max_active_employees = null, max_branches = null,
        updated_at = now()
    where id = agr_id;
  end if;
  if exists (select 1 from pg_indexes
             where schemaname = 'public'
               and indexname = 'company_entitlements_unique_idx') then
  insert into public.company_entitlements (
    company_id, agreement_id, module_key, feature_key, enabled,
    effective_from, notes)
  select ain_id, agr_id, m, null, true, current_date,
         'استحقاق كامل داخلي لشركة عين'
  from unnest(array[
    'dashboard', 'assistant', 'accounting', 'financial_reports',
    'zakat_tax', 'fixed_assets', 'period_closing', 'partners', 'clients',
    'crm', 'projects', 'inventory', 'purchasing', 'salon', 'hr', 'payroll',
    'attendance', 'documents', 'investor_portal', 'billing', 'governance',
    'settings']) as m
  on conflict (company_id, module_key, coalesce(feature_key, ''),
               effective_from)
  do update set enabled = true, agreement_id = excluded.agreement_id,
                notes = excluded.notes, updated_at = now();
  else
    -- بلا الفهرس الفريد: إدراج الناقص فقط دون on conflict.
    insert into public.company_entitlements (
      company_id, agreement_id, module_key, feature_key, enabled,
      effective_from, notes)
    select ain_id, agr_id, m, null, true, current_date,
           'استحقاق كامل داخلي لشركة عين'
    from unnest(array[
      'dashboard', 'assistant', 'accounting', 'financial_reports',
      'zakat_tax', 'fixed_assets', 'period_closing', 'partners', 'clients',
      'crm', 'projects', 'inventory', 'purchasing', 'salon', 'hr', 'payroll',
      'attendance', 'documents', 'investor_portal', 'billing', 'governance',
      'settings']) as m
    where not exists (select 1 from public.company_entitlements e
                      where e.company_id = ain_id and e.module_key = m
                        and e.feature_key is null
                        and e.effective_from = current_date);
  end if;
end $$;

-- RLS عضوية صارمة بلا حذف وبلا company_id فارغ؛ إن غابت دوال
-- العضوية (مرحلة 11) يبقى الجدولان مقفلين حتى تُطبق.
alter table public.company_agreements enable row level security;
alter table public.agreement_change_requests enable row level security;
alter table public.company_entitlements enable row level security;
revoke all on public.company_agreements from public, anon, authenticated;
revoke all on public.agreement_change_requests from public, anon, authenticated;
revoke all on public.company_entitlements from public, anon, authenticated;

do $$
declare
  t text;
  pol record;
  has_membership boolean :=
    to_regprocedure('public.my_company_ids()') is not null
    and to_regprocedure('public.is_company_member(uuid)') is not null
    and to_regprocedure('public.is_investor_user()') is not null;
begin
  foreach t in array array['company_agreements', 'agreement_change_requests',
                           'company_entitlements']
  loop
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
  end loop;
  if not has_membership then
    raise notice 'دوال العضوية غير موجودة؛ جدولا الاتفاقية مقفلان حتى مرحلة 11';
    return;
  end if;
  grant select on public.company_agreements to authenticated;
  grant select on public.company_entitlements to authenticated;
  grant select, insert, update on public.agreement_change_requests
    to authenticated;
  -- الاتفاقية قراءة للعضو فقط؛ إنشاؤها/تعديلها لجهة الاتفاقية الأخرى.
  execute $p$
    create policy company_agreements_tenant_select
      on public.company_agreements
      for select to authenticated
      using (not public.is_investor_user()
             and company_id is not null
             and company_id in (select public.my_company_ids()))
  $p$;
  -- الاستحقاقات قراءة للعضو فقط؛ فتح/إغلاق الأقسام لجهة الاتفاقية.
  execute $p$
    create policy company_entitlements_tenant_select
      on public.company_entitlements
      for select to authenticated
      using (not public.is_investor_user()
             and company_id is not null
             and company_id in (select public.my_company_ids()))
  $p$;
  execute $p$
    create policy agreement_change_requests_tenant_select
      on public.agreement_change_requests
      for select to authenticated
      using (not public.is_investor_user()
             and company_id is not null
             and company_id in (select public.my_company_ids()))
  $p$;
  execute $p$
    create policy agreement_change_requests_member_insert
      on public.agreement_change_requests
      for insert to authenticated
      with check (not public.is_investor_user()
                  and company_id is not null
                  and public.is_company_member(company_id)
                  and requested_by = auth.uid()
                  and status in ('draft', 'submitted')
                  and decided_by is null and decided_at is null)
  $p$;
  -- العضو يحرر مسودته ويقدمها فقط؛ الاعتماد/الرفض ليسا بيده.
  execute $p$
    create policy agreement_change_requests_member_update
      on public.agreement_change_requests
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_member(company_id)
             and status in ('draft', 'submitted'))
      with check (not public.is_investor_user()
                  and company_id is not null
                  and public.is_company_member(company_id)
                  and status in ('draft', 'submitted')
                  and decided_by is null and decided_at is null)
  $p$;
end $$;
-- لا سياسة حذف إطلاقاً: الاتفاقيات والطلبات سجل تاريخي.

-- فروع/وحدات: جدول عدّاد حد الفروع في الاتفاقية، حذف ناعم فقط.
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,
  name text not null default '',
  code text,
  is_active boolean not null default true,
  is_simulation boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.branches enable row level security;
do $$
begin
  if to_regprocedure('public.is_company_member(uuid)') is null then
    raise notice 'branches policy skipped: is_company_member missing';
  elsif not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'branches' and policyname = 'branches_member_all') then
    execute $p$
      create policy branches_member_all on public.branches
        for all to authenticated
        using (company_id is not null and public.is_company_member(company_id))
        with check (company_id is not null and public.is_company_member(company_id))
    $p$;
  end if;
end $$;
revoke delete on public.branches from authenticated;
