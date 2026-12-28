-- تجربة ذاتية 14 يوماً ولوحة مالك النظام (طلب تركي 2026-12-28).
-- أي شركة/مؤسسة تنشئ مستأجراً مستقلاً معزولاً بعد تأكيد البريد،
-- بلا إسناد تلقائي لأي شركة، وبلا بوابة دفع: الفتح/التمديد بموافقة
-- مالك المنصة يدوياً. انتهاء التجربة قراءة/تصدير فقط، لا حذف بيانات.
-- لا أسعار مخترعة: الخطط القائمة قابلة للإعداد من subscription_plans.

alter table public.companies
  add column if not exists created_by uuid,
  add column if not exists source text;

create table if not exists public.platform_owners (
  user_id uuid primary key references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.platform_owners enable row level security;
-- لا سياسات للعميل: العضوية تُدار من مدير القاعدة فقط، والوصول عبر
-- دوال security definer أدناه. مالك المنصة منفصل عن مالك المستأجر.

create table if not exists public.platform_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  company_id uuid references public.companies(id) on delete restrict,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.platform_audit_log enable row level security;

create or replace function public.is_platform_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_owners where user_id = auth.uid())
$$;
revoke all on function public.is_platform_owner() from public;
grant execute on function public.is_platform_owner() to authenticated;

-- بدء تجربة: بريد مؤكد، تجربة واحدة لكل مالك، حد 3 إنشاءات/يوم،
-- مستأجر جديد دائماً (لا انضمام لشركة قائمة)، حدود تجربة واضحة.
create or replace function public.start_trial_tenant(p_name text, p_tenant_type text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); v_company uuid; v_plan uuid;
begin
  if v_user is null then raise exception 'auth required'; end if;
  if not exists (select 1 from auth.users
                 where id = v_user and email_confirmed_at is not null) then
    raise exception 'email confirmation required';
  end if;
  if p_tenant_type not in ('company','salon') then
    raise exception 'tenant_type must be company or salon';
  end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'company name required'; end if;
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
  insert into public.companies (name, tenant_type, created_by, source)
  values (trim(p_name), p_tenant_type, v_user, 'trial_signup')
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
  values (v_company, 'salon', null, p_tenant_type = 'salon', current_date)
  on conflict do nothing;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (v_user, v_company, 'trial_started',
          jsonb_build_object('days', 14, 'tenant_type', p_tenant_type));
  return v_company;
end $$;
revoke all on function public.start_trial_tenant(text, text) from public;
grant execute on function public.start_trial_tenant(text, text) to authenticated;

-- قائمة شركات التجربة لمالك المنصة فقط.
create or replace function public.platform_trial_companies()
returns table (company_id uuid, name text, tenant_type text, status text,
               trial_ends_at timestamptz, period_end date, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.tenant_type,
         coalesce(s.status, a.status, 'trial'),
         s.trial_ends_at, coalesce(s.current_period_end, a.effective_to),
         c.created_at
  from public.companies c
  left join public.company_subscriptions s
    on s.company_id = c.id and s.status in ('trial','active','suspended','expired')
  left join lateral (select status, effective_to from public.company_agreements
                     where company_id = c.id order by effective_from desc limit 1) a on true
  where public.is_platform_owner()
  order by c.created_at desc
$$;
revoke all on function public.platform_trial_companies() from public;
grant execute on function public.platform_trial_companies() to authenticated;

-- إجراء مالك المنصة: تمديد/فتح مدفوع يدوي/إيقاف/استئناف، بلا دفع
-- وبلا حذف، مع تدقيق. الأشهر/الأيام من إدخال المالك لا سعر مخترع.
create or replace function public.platform_subscription_action(
  p_company_id uuid, p_action text, p_days integer default 14)
returns text language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if not public.is_platform_owner() then raise exception 'platform owner only'; end if;
  if p_action not in ('extend_trial','activate_paid','suspend','resume') then
    raise exception 'unknown action';
  end if;
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'days 1-366'; end if;
  v_status := case p_action when 'extend_trial' then 'trial'
    when 'activate_paid' then 'active' when 'suspend' then 'suspended'
    else 'active' end;
  update public.company_subscriptions set
    status = v_status,
    trial_ends_at = case when p_action = 'extend_trial'
      then greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => p_days)
      else trial_ends_at end,
    current_period_end = case when p_action in ('extend_trial','activate_paid')
      then greatest(current_period_end, current_date) + p_days else current_period_end end,
    updated_at = now()
  where company_id = p_company_id
    and status in ('trial','active','suspended','expired','past_due');
  if not found then raise exception 'no subscription for company'; end if;
  update public.company_agreements set
    status = case when p_action = 'suspend' then 'suspended' else 'active' end,
    effective_to = case when p_action in ('extend_trial','activate_paid')
      then greatest(coalesce(effective_to, current_date), current_date) + p_days
      else effective_to end,
    approved_by = auth.uid(), approved_at = now(), updated_at = now()
  where company_id = p_company_id
    and id = (select id from public.company_agreements
              where company_id = p_company_id order by effective_from desc limit 1);
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (auth.uid(), p_company_id, p_action, jsonb_build_object('days', p_days));
  return v_status;
end $$;
revoke all on function public.platform_subscription_action(uuid, text, integer) from public;
grant execute on function public.platform_subscription_action(uuid, text, integer) to authenticated;

-- طلب ترقية/فتح من العميل: يُسجل تدقيقاً معلقاً بلا دفع ولا فتح ذاتي.
create or replace function public.request_upgrade(p_company_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.users_companies
                 where user_id = auth.uid() and company_id = p_company_id
                   and status = 'active' and role in ('owner','admin')) then
    raise exception 'tenant owner/admin only';
  end if;
  insert into public.platform_audit_log (actor_user_id, company_id, action, detail)
  values (auth.uid(), p_company_id, 'upgrade_requested',
          jsonb_build_object('note', left(coalesce(p_note,''), 500)));
end $$;
revoke all on function public.request_upgrade(uuid, text) from public;
grant execute on function public.request_upgrade(uuid, text) to authenticated;
