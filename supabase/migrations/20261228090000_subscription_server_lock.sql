-- مرحلة 1 (دراسة 2026-12-28): قفل خادمي للاشتراك والتجربة.
-- العميل لا يفعّل اشتراكه ولا يسدد فاتورته ولا ينشئ شركة مباشرة،
-- ودلالة غياب صف الاستحقاق واحدة خادماً وواجهة (غائب = مفتوح،
-- والإغلاق صريح فقط) مع زرع كل الأقسام عند الإنشاء وإصلاح القائم،
-- وانتهاء/إيقاف/غياب اتفاقية = قراءة وتصدير وطلب ترقية فقط.
-- آمنة: لا حذف بيانات ولا حذف صفوف؛ إسقاط سياسات/مشغّل إنشاء ذاتي
-- واستبدالها فقط. لا تُطبق تلقائياً؛ التطبيق قرار منفصل بموافقة.

-- قائمة الأقسام القانونية الواحدة (مرآة MODULE_KEYS في الواجهة).
create or replace function public.platform_module_keys()
returns text[] language sql immutable as $$
  select array['dashboard','assistant','accounting','financial_reports',
    'zakat_tax','fixed_assets','period_closing','partners','clients','crm',
    'projects','inventory','purchasing','salon','hr','payroll','attendance',
    'documents','investor_portal','billing','governance','settings']
$$;
revoke all on function public.platform_module_keys() from public;
grant execute on function public.platform_module_keys() to authenticated;

-- حالة وصول شركة: writable فقط باتفاقية حاكمة نشطة سارية، واشتراك
-- (إن وُجد) تجربة/نشط/متأخر ضمن فترته. غياب اتفاقية أو انتهاؤها أو
-- تعليقها أو انتهاء/تعليق/إلغاء الاشتراك أو cancel_at_period_end بعد
-- نهاية الفترة = قراءة وتصدير فقط. اتفاقية بلا اشتراك (داخلية/معتمدة
-- من مالك النظام) قابلة للكتابة بحدود اتفاقيتها.
create or replace function public.company_access_state(p_company_id uuid)
returns text language plpgsql stable security definer
set search_path = public as $$
declare
  agr record;
  sub record;
begin
  if p_company_id is null then return 'no_company'; end if;
  if not exists (select 1 from public.companies where id = p_company_id) then
    return 'no_company';
  end if;
  select * into agr from public.company_agreements
   where company_id = p_company_id
     and status in ('active', 'suspended', 'expired')
     and effective_from <= current_date
   order by effective_from desc, created_at desc limit 1;
  if not found then
    if exists (select 1 from public.company_agreements
               where company_id = p_company_id and status = 'active'
                 and effective_from > current_date) then
      return 'agreement_not_started';
    end if;
    return 'no_agreement';
  end if;
  if agr.status = 'suspended' then return 'agreement_suspended'; end if;
  if agr.status <> 'active'
     or (agr.effective_to is not null and agr.effective_to < current_date) then
    return 'agreement_ended';
  end if;
  select * into sub from public.company_subscriptions
   where company_id = p_company_id
   order by created_at desc limit 1;
  if not found then return 'writable'; end if;
  if sub.status = 'suspended' then return 'subscription_suspended'; end if;
  if sub.status in ('expired', 'cancelled') then
    return 'subscription_' || sub.status;
  end if;
  if sub.status = 'trial' and (
       (sub.trial_ends_at is not null and sub.trial_ends_at < now())
       or sub.current_period_end < current_date) then
    return 'subscription_expired';
  end if;
  if sub.status in ('active', 'past_due')
     and sub.current_period_end < current_date then
    return 'subscription_expired';
  end if;
  if sub.status in ('trial', 'active', 'past_due') then return 'writable'; end if;
  return 'subscription_' || coalesce(sub.status, 'unknown');
end $$;
revoke all on function public.company_access_state(uuid) from public;
grant execute on function public.company_access_state(uuid) to authenticated;

create or replace function public.company_writable(p_company_id uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select public.company_access_state(p_company_id) = 'writable'
$$;
revoke all on function public.company_writable(uuid) from public;
grant execute on function public.company_writable(uuid) to authenticated;

-- توحيد الاستحقاقات: أساسيان دائماً، salon لغير الصالون مغلق ولو
-- full_access، استحقاق كامل باتفاقية سارية يفتح الباقي، أحدث صف سارٍ
-- صريح يحسم، وغياب الصف مفتوح كما في الواجهة تماماً (الإغلاق صريح).
create or replace function public.company_module_enabled(
  p_company_id uuid, p_module_key text)
returns boolean language sql stable security definer
set search_path = public as $$
  select case
    when p_company_id is null then true
    when p_module_key = 'salon' and not exists (
      select 1 from public.companies
      where id = p_company_id and tenant_type = 'salon') then false
    when p_module_key in ('dashboard', 'billing') then true
    when exists (
      select 1 from public.company_agreements
      where company_id = p_company_id and full_access
        and status = 'active' and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date))
      then true
    else coalesce((
      select enabled from public.company_entitlements
      where company_id = p_company_id and module_key = p_module_key
        and feature_key is null
        and effective_from <= current_date
        and (effective_to is null or effective_to >= current_date)
      order by effective_from desc, created_at desc limit 1), true)
    end
$$;
revoke all on function public.company_module_enabled(uuid, text) from public;
grant execute on function public.company_module_enabled(uuid, text)
  to authenticated;

-- إصلاح استحقاقات القائمين ذوي الاتفاقية: زرع كل قسم غائب صراحة
-- (مفتوح، وsalon بحسب نوع المستأجر) حتى لا يعتمد مستأجر بصف واحد
-- على دلالة الغياب، وإغلاق salon لغير الصالون وفتح الأساسيين.
update public.company_entitlements e
set enabled = false, updated_at = now()
from public.companies c
where c.id = e.company_id and e.module_key = 'salon' and e.enabled
  and coalesce(c.tenant_type, 'company') <> 'salon';
update public.company_entitlements
set enabled = true, updated_at = now()
where module_key in ('dashboard', 'billing') and not enabled
  and feature_key is null;
insert into public.company_entitlements
  (company_id, agreement_id, module_key, feature_key, enabled,
   effective_from, notes)
select c.id, a.id, m, null,
       case when m = 'salon' then coalesce(c.tenant_type, 'company') = 'salon'
            else true end,
       current_date, 'زرع كل الأقسام: قفل اشتراك خادمي مرحلة 1'
from public.companies c
join lateral (
  select id from public.company_agreements
  where company_id = c.id
  order by effective_from desc, created_at desc limit 1
) a on true
cross join unnest(public.platform_module_keys()) as m
where not exists (
  select 1 from public.company_entitlements e
  where e.company_id = c.id and e.module_key = m and e.feature_key is null
    and e.effective_from <= current_date
    and (e.effective_to is null or e.effective_to >= current_date))
on conflict do nothing;

-- قفل جداول التحكم: قراءة العضو فقط؛ الكتابة لمالك المنصة عبر دوال
-- security definer أو لمدير القاعدة، لا للعميل إطلاقاً.
do $$
declare t text; pol record;
begin
  foreach t in array array['company_subscriptions', 'subscription_invoices',
    'company_agreements', 'company_entitlements'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'revoke insert, update, delete on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
    execute format(
      'create policy %I on public.%I for select to authenticated using ('
      || 'not public.is_investor_user() and company_id is not null '
      || 'and company_id in (select public.my_company_ids()))',
      t || '_tenant_select', t);
  end loop;
end $$;
revoke insert, update, delete on public.subscription_plans
  from public, anon, authenticated;
grant select on public.subscription_plans to authenticated;

-- لا إنشاء شركة مباشرة من API: الإنشاء عبر start_trial_tenant أو
-- provision_tenant فقط (اتفاقية وحدود واستحقاقات كاملة)، ولا حذف.
-- مشغّل «المنشئ مالك» يُسقط حتى لا يمنح عضوية قبل الاتفاقية ولا
-- يصطدم بإدراج العضوية الصريح في دوال التجهيز.
drop trigger if exists companies_creator_owner on public.companies;
drop policy if exists companies_insert on public.companies;
revoke insert, delete on public.companies from public, anon, authenticated;
grant select, update on public.companies to authenticated;
drop policy if exists companies_subscription_lock_update on public.companies;

-- طلبات العميل تبقى مفتوحة في القراءة فقط، لكن معلقة دائماً:
-- لا طلب تجديد approved جاهز، ولا قرار ذاتي، وسجل التصدير باسمه.
do $$
declare pol record;
begin
  if to_regclass('public.subscription_renewal_requests') is not null then
    alter table public.subscription_renewal_requests enable row level security;
    revoke update, delete on public.subscription_renewal_requests
      from public, anon, authenticated;
    grant select, insert on public.subscription_renewal_requests to authenticated;
    for pol in select policyname from pg_policies
               where schemaname = 'public'
                 and tablename = 'subscription_renewal_requests' loop
      execute format('drop policy if exists %I on public.subscription_renewal_requests',
                     pol.policyname);
    end loop;
    create policy subscription_renewal_requests_member_select
      on public.subscription_renewal_requests for select to authenticated
      using (exists (select 1 from public.users_companies uc
                     where uc.user_id = auth.uid()
                       and uc.company_id = subscription_renewal_requests.company_id
                       and uc.status = 'active'));
    create policy subscription_renewal_requests_owner_insert
      on public.subscription_renewal_requests for insert to authenticated
      with check (status = 'submitted' and requested_by = auth.uid()
        and decided_by is null and decided_at is null
        and exists (select 1 from public.users_companies uc
                    where uc.user_id = auth.uid()
                      and uc.company_id = subscription_renewal_requests.company_id
                      and uc.status = 'active' and uc.role in ('owner', 'admin')));
  end if;
  if to_regclass('public.data_export_log') is not null then
    alter table public.data_export_log enable row level security;
    revoke update, delete on public.data_export_log
      from public, anon, authenticated;
    grant select, insert on public.data_export_log to authenticated;
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = 'data_export_log' loop
      execute format('drop policy if exists %I on public.data_export_log',
                     pol.policyname);
    end loop;
    create policy data_export_log_member_select
      on public.data_export_log for select to authenticated
      using (exists (select 1 from public.users_companies uc
                     where uc.user_id = auth.uid()
                       and uc.company_id = data_export_log.company_id
                       and uc.status = 'active'));
    create policy data_export_log_owner_insert
      on public.data_export_log for insert to authenticated
      with check (exported_by = auth.uid()
        and exists (select 1 from public.users_companies uc
                    where uc.user_id = auth.uid()
                      and uc.company_id = data_export_log.company_id
                      and uc.status = 'active' and uc.role in ('owner', 'admin')));
  end if;
end $$;
revoke delete on public.agreement_change_requests
  from public, anon, authenticated;
drop policy if exists agreement_change_requests_member_update
  on public.agreement_change_requests;
create policy agreement_change_requests_member_update
  on public.agreement_change_requests for update to authenticated
  using (not public.is_investor_user()
         and public.is_company_member(company_id)
         and status in ('draft', 'submitted'))
  with check (not public.is_investor_user()
              and company_id is not null
              and public.is_company_member(company_id)
              and requested_by = auth.uid()
              and status in ('draft', 'submitted')
              and decided_by is null and decided_at is null);

-- حارس قراءة/تصدير فقط: مشغّل يرفع خطأ صريحاً على كل جدول أعمال
-- ذي company_id (عدا جداول التحكم والطلبات وسجل التصدير والتدقيق)
-- وعلى companies نفسها، بدل سياسة تقييدية صامتة توهم بنجاح كاذب.
-- مالك المنصة ومدير القاعدة (بلا
-- auth.uid) والتجهيز الداخلي المعلن بـ app.provisioning مستثنون؛
-- العميل لا يستطيع ضبط هذا الإعداد عبر PostgREST.
create or replace function public.guard_company_writable()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  old_company uuid;
  new_company uuid;
begin
  if auth.uid() is null or public.is_platform_owner()
     or current_setting('app.provisioning', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    old_company := nullif(to_jsonb(old) ->> 'company_id', '')::uuid;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new_company := nullif(to_jsonb(new) ->> 'company_id', '')::uuid;
  end if;
  if (old_company is not null and not public.company_writable(old_company))
     or (new_company is not null and not public.company_writable(new_company)) then
    raise exception 'الحساب قراءة وتصدير فقط (%): اطلب الترقية أو التجديد من مالك النظام',
      public.company_access_state(coalesce(new_company, old_company));
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_company_writable() from public;

do $$
declare rec record;
begin
  for rec in
    select c.relname as table_name, c.relrowsecurity as rls_enabled
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and c.relname not in (
        'companies', 'company_agreements', 'company_entitlements',
        'company_subscriptions', 'subscription_invoices',
        'subscription_plans', 'agreement_change_requests',
        'subscription_renewal_requests', 'data_export_log',
        'platform_owners', 'platform_audit_log', 'audit_log')
      and exists (select 1 from information_schema.columns col
                  where col.table_schema = 'public'
                    and col.table_name = c.relname
                    and col.column_name = 'company_id'
                    and col.data_type = 'uuid')
  loop
    execute format('drop trigger if exists %I on public.%I',
                   rec.table_name || '_zz_subscription_lock', rec.table_name);
    execute format(
      'create trigger %I before insert or update or delete on public.%I '
      || 'for each row execute function public.guard_company_writable()',
      rec.table_name || '_zz_subscription_lock', rec.table_name);
  end loop;
end $$;

create or replace function public.guard_company_row_writable()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if auth.uid() is null or public.is_platform_owner()
     or current_setting('app.provisioning', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'إنشاء شركة مباشرة ممنوع: التجربة أو مالك النظام فقط';
  end if;
  if not public.company_writable(old.id) then
    raise exception 'الحساب قراءة وتصدير فقط (%): اطلب الترقية أو التجديد من مالك النظام',
      public.company_access_state(old.id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_company_row_writable() from public;
drop trigger if exists companies_zz_subscription_lock on public.companies;
create trigger companies_zz_subscription_lock
  before insert or update or delete on public.companies
  for each row execute function public.guard_company_row_writable();

-- تجهيز تجربة: اتفاقية وحدود واشتراك وكل الأقسام صراحة قبل العضوية.
create or replace function public.start_trial_tenant(p_name text, p_tenant_type text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); v_company uuid; v_plan uuid; v_agr uuid;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_tenant_type not in ('company', 'salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'company name required'; end if;
  if exists (select 1 from public.companies
             where created_by = v_user and source = 'trial_signup') then
    raise exception 'trial already used';
  end if;
  if (select count(*) from public.companies
      where created_by = v_user and created_at >= current_date) >= 3 then
    raise exception 'daily creation limit';
  end if;
  perform set_config('app.provisioning', 'on', true);
  select id into v_plan from public.subscription_plans
   where is_active order by sort_order limit 1;
  insert into public.companies (name, tenant_type, created_by, source)
  values (trim(p_name), p_tenant_type, v_user, 'trial_signup')
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, current_date + 14, 'active',
          'تجربة مجانية 14 يوماً؛ بعدها قراءة وتصدير فقط حتى الترقية أو موافقة مالك النظام')
  returning id into v_agr;
  if v_plan is not null then
    insert into public.company_subscriptions
      (company_id, plan_id, status, trial_ends_at,
       current_period_start, current_period_end, created_by)
    values (v_company, v_plan, 'trial', now() + interval '14 days',
            current_date, current_date + 14, v_user);
  end if;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then p_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (v_user, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'tenant_type', p_tenant_type));
  return v_company;
end $$;
revoke all on function public.start_trial_tenant(text, text) from public;
grant execute on function public.start_trial_tenant(text, text) to authenticated;

create or replace function public.start_trial_tenant(
  p_name text, p_legal_form text, p_activity text,
  p_cr_number text default null, p_cr_city text default null,
  p_cr_expiry date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); v_company uuid; v_plan uuid; v_agr uuid;
  v_tenant_type text := case
    when coalesce(p_activity, '') ~* 'صالون|حلاقة|حلاق|barber|salon'
    then 'salon' else 'company' end;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_legal_form not in ('sole_establishment', 'llc', 'jsc', 'sjsc',
      'general_partnership', 'limited_partnership', 'professional') then
    raise exception 'legal_form not in Saudi companies law forms';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'company name required'; end if;
  if length(trim(coalesce(p_activity, ''))) < 2 then raise exception 'activity required'; end if;
  if exists (select 1 from public.companies
             where created_by = v_user and source = 'trial_signup') then
    raise exception 'trial already used';
  end if;
  if (select count(*) from public.companies
      where created_by = v_user and created_at >= current_date) >= 3 then
    raise exception 'daily creation limit';
  end if;
  perform set_config('app.provisioning', 'on', true);
  select id into v_plan from public.subscription_plans
   where is_active order by sort_order limit 1;
  insert into public.companies
    (name, tenant_type, legal_form, activity,
     cr_number, cr_city, cr_expiry, created_by, source)
  values (trim(p_name), v_tenant_type, p_legal_form,
          left(trim(p_activity), 120),
          nullif(left(trim(coalesce(p_cr_number, '')), 20), ''),
          nullif(left(trim(coalesce(p_cr_city, '')), 80), ''),
          p_cr_expiry, v_user, 'trial_signup')
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, current_date + 14, 'active',
          'تجربة مجانية 14 يوماً؛ بعدها قراءة وتصدير فقط حتى الترقية أو موافقة مالك النظام')
  returning id into v_agr;
  if v_plan is not null then
    insert into public.company_subscriptions
      (company_id, plan_id, status, trial_ends_at,
       current_period_start, current_period_end, created_by)
    values (v_company, v_plan, 'trial', now() + interval '14 days',
            current_date, current_date + 14, v_user);
  end if;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then v_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (v_user, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'legal_form', p_legal_form,
                             'activity', left(trim(p_activity), 120)));
  return v_company;
end $$;
revoke all on function public.start_trial_tenant(text, text, text, text, text, date)
  from public;
grant execute on function public.start_trial_tenant(text, text, text, text, text, date)
  to authenticated;

-- تجهيز يدوي لمدير القاعدة فقط: اتفاقية بحدود صريحة وكل الأقسام،
-- لا مستأجر بلا اتفاقية/حدود. مالك النظام يراجع الحدود والمدة بعدها.
create or replace function public.provision_tenant(
  p_name text, p_tenant_type text, p_owner_user_id uuid)
returns uuid language plpgsql security definer
set search_path = public as $$
declare v_company uuid; v_agr uuid;
begin
  if p_tenant_type not in ('company', 'salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if not exists (select 1 from auth.users where id = p_owner_user_id) then
    raise exception 'owner auth user does not exist';
  end if;
  perform set_config('app.provisioning', 'on', true);
  insert into public.companies (name, tenant_type)
  values (p_name, p_tenant_type)
  returning id into v_company;
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, null, 'active',
          'تجهيز يدوي بحدود صريحة؛ يراجع مالك النظام الحدود والمدة')
  returning id into v_agr;
  insert into public.company_entitlements
    (company_id, agreement_id, module_key, feature_key, enabled, effective_from)
  select v_company, v_agr, m, null,
         case when m = 'salon' then p_tenant_type = 'salon' else true end,
         current_date
  from unnest(public.platform_module_keys()) as m
  on conflict do nothing;
  insert into public.users_companies (user_id, company_id, role, status)
  values (p_owner_user_id, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do update
    set role = 'owner', status = 'active';
  return v_company;
end $$;
revoke all on function public.provision_tenant(text, text, uuid) from public;
revoke all on function public.provision_tenant(text, text, uuid) from authenticated;

-- تحقق قراءة بعد التطبيق اليدوي:
-- select name, public.company_access_state(id) from public.companies;
-- select company_id, count(*) from public.company_entitlements
--  where feature_key is null group by company_id;
