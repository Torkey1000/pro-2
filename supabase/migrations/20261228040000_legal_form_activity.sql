-- نوع المنشأة حسب نظام الشركات السعودي + النشاط حسب السجل التجاري
-- (قرار تركي 2026-12-28). لا «صالون» نوعاً للمستخدم؛ tenant_type
-- يبقى داخلياً لفتح قسم العمليات الموجهة، وحساب دايموند القائم لا يُمس.

alter table public.companies
  add column if not exists legal_form text,
  add column if not exists activity text,
  add column if not exists cr_number text,
  add column if not exists cr_city text,
  add column if not exists cr_expiry date;

do $$ begin
  if not exists (select 1 from pg_constraint
                 where conname = 'companies_legal_form_check') then
    alter table public.companies
      add constraint companies_legal_form_check
      check (legal_form is null or legal_form in (
        'sole_establishment','llc','jsc','sjsc',
        'general_partnership','limited_partnership','professional'));
  end if;
end $$;

-- بدء تجربة بالشكل القانوني والنشاط. الدالة القديمة ذات الوسيطين تبقى
-- للتوافق. tenant_type يُشتق داخلياً من النشاط فقط.
create or replace function public.start_trial_tenant(
  p_name text, p_legal_form text, p_activity text,
  p_cr_number text default null, p_cr_city text default null,
  p_cr_expiry date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); v_company uuid; v_plan uuid;
  v_tenant_type text := case
    when coalesce(p_activity,'') ~* 'صالون|حلاقة|حلاق|barber|salon'
    then 'salon' else 'company' end;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_legal_form not in ('sole_establishment','llc','jsc','sjsc',
      'general_partnership','limited_partnership','professional') then
    raise exception 'legal_form not in Saudi companies law forms';
  end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'company name required'; end if;
  if length(trim(coalesce(p_activity,''))) < 2 then raise exception 'activity required'; end if;
  if exists (select 1 from public.companies
             where created_by = v_user and source = 'trial_signup') then
    raise exception 'trial already used';
  end if;
  if (select count(*) from public.companies
      where created_by = v_user and created_at >= current_date) >= 3 then
    raise exception 'daily creation limit';
  end if;
  select id into v_plan from public.subscription_plans
   where is_active order by sort_order limit 1;
  insert into public.companies
    (name, tenant_type, legal_form, activity,
     cr_number, cr_city, cr_expiry, created_by, source)
  values (trim(p_name), v_tenant_type, p_legal_form,
          left(trim(p_activity), 120),
          nullif(left(trim(coalesce(p_cr_number,'')), 20), ''),
          nullif(left(trim(coalesce(p_cr_city,'')), 80), ''),
          p_cr_expiry, v_user, 'trial_signup')
  returning id into v_company;
  insert into public.users_companies (user_id, company_id, role, status)
  values (v_user, v_company, 'owner', 'active');
  insert into public.company_agreements
    (company_id, max_login_users, max_active_employees, max_branches,
     effective_from, effective_to, status, notes)
  values (v_company, 3, 10, 1, current_date, current_date + 14, 'active',
          'تجربة مجانية 14 يوماً؛ بعدها قراءة وتصدير فقط حتى الترقية أو موافقة مالك النظام');
  if v_plan is not null then
    insert into public.company_subscriptions
      (company_id, plan_id, status, trial_ends_at,
       current_period_start, current_period_end, created_by)
    values (v_company, v_plan, 'trial', now() + interval '14 days',
            current_date, current_date + 14, v_user);
  end if;
  insert into public.company_entitlements
    (company_id, module_key, feature_key, enabled, effective_from)
  values (v_company, 'salon', null, v_tenant_type = 'salon', current_date)
  on conflict do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'legal_form', p_legal_form,
                             'activity', left(trim(p_activity), 120)));
  return v_company;
end $$;
revoke all on function public.start_trial_tenant(text, text, text, text, text, date) from public;
grant execute on function public.start_trial_tenant(text, text, text, text, text, date) to authenticated;

-- تحقق قراءة:
-- select name, tenant_type, legal_form, activity, cr_number, cr_city, cr_expiry from public.companies;
