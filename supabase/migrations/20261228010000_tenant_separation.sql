-- فصل المستأجرين 2026-12-28 (طلب تركي): كل شركة/صالون حساب مستقل
-- بتسجيل دخول مستقل وبيانات معزولة. سبب ظهور الصالون داخل عين:
-- اتفاقية عين full_access + استحقاق salon مفعّل في بذرة 050000،
-- ففتح القسم داخل حساب الشركة. هذه الهجرة لا تنشئ حساباً حقيقياً
-- ولا بيانات حقيقية ولا تحذف شيئاً؛ تجهّز البنية والحراسة فقط.
-- التطبيق يحتاج موافقة تركي، ولا تُعدَّل هجرات مطبقة.

-- 1) نوع المستأجر: شركة عادية افتراضياً، صالون صراحة فقط.
alter table public.companies
  add column if not exists tenant_type text not null default 'company';
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'companies_tenant_type_check') then
    alter table public.companies
      add constraint companies_tenant_type_check
      check (tenant_type in ('company', 'salon'));
  end if;
end $$;

-- 2) إغلاق استحقاق الصالون لأي مستأجر ليس صالوناً (بيانات محاكاة
-- الصالون القديمة تحت عين تبقى محفوظة لكن غير قابلة للوصول من عين؛
-- نقلها لمستأجر الصالون قرار لاحق بموافقة تركي، لا حذف هنا).
update public.company_entitlements e
set enabled = false
from public.companies c
where c.id = e.company_id
  and e.module_key = 'salon'
  and coalesce(c.tenant_type, 'company') <> 'salon'
  and e.enabled;

-- 3) حراسة خادمية: قسم salon مغلق لغير الصالون ولو full_access.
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

-- 4) تجهيز مستأجر مستقل بمالك واحد صريح: يُستدعى يدوياً بموافقة
-- تركي بعد إنشاء حساب دخول المالك في Auth؛ لا يُستدعى في الهجرة.
-- ينشئ الشركة + عضوية مالك + اتفاقية واستحقاقات القسم المناسب لنوعه
-- فقط (صالون: salon مفتوح؛ شركة: salon مغلق صراحة).
create or replace function public.provision_tenant(
  p_name text, p_tenant_type text, p_owner_user_id uuid)
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  v_company uuid;
begin
  if p_tenant_type not in ('company', 'salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if not exists (select 1 from auth.users where id = p_owner_user_id) then
    raise exception 'owner auth user does not exist';
  end if;
  insert into public.companies (name, tenant_type)
  values (p_name, p_tenant_type)
  returning id into v_company;
  insert into public.users_companies (user_id, company_id, role, status)
  values (p_owner_user_id, v_company, 'owner', 'active')
  on conflict (user_id, company_id) do update
    set role = 'owner', status = 'active';
  insert into public.company_entitlements
    (company_id, module_key, feature_key, enabled, effective_from)
  values (v_company, 'salon', null, p_tenant_type = 'salon', current_date)
  on conflict do nothing;
  return v_company;
end $$;
revoke all on function public.provision_tenant(text, text, uuid) from public;
revoke all on function public.provision_tenant(text, text, uuid) from authenticated;
-- التنفيذ لمدير القاعدة فقط (SQL editor / service role) بموافقة تركي.

-- تحقق قراءة بعد التطبيق (يدوي):
-- select name, tenant_type from public.companies;
-- select public.company_module_enabled(id, 'salon') from public.companies;
