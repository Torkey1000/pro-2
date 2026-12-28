-- لوحة مالك النظام: كل العملاء وتعديل أقسام/حدود/مدة كل عميل.
-- مالك المنصة فقط، تدقيق لكل تعديل، لا حذف بيانات.
create or replace function public.platform_clients()
returns table (company_id uuid, name text, tenant_type text, legal_form text,
  activity text, status text, effective_from date, effective_to date,
  max_login_users int, max_active_employees int, max_branches int,
  full_access boolean, modules jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.tenant_type, c.legal_form, c.activity,
    coalesce(a.status,'none'), a.effective_from, a.effective_to,
    a.max_login_users, a.max_active_employees, a.max_branches,
    coalesce(a.full_access,false),
    coalesce((select jsonb_object_agg(e.module_key, e.enabled)
      from public.company_entitlements e
      where e.company_id=c.id and e.feature_key is null),'{}'::jsonb),
    c.created_at
  from public.companies c
  left join lateral (select * from public.company_agreements
    where company_id=c.id order by effective_from desc limit 1) a on true
  where public.is_platform_owner()
  order by c.created_at desc
$$;
revoke all on function public.platform_clients() from public;
grant execute on function public.platform_clients() to authenticated;

create or replace function public.platform_update_client(
  p_company_id uuid, p_months int, p_max_login int, p_max_employees int,
  p_max_branches int, p_full_access boolean, p_modules jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_agr uuid; v_from date;
begin
  if not public.is_platform_owner() then raise exception 'platform owner only'; end if;
  if p_months is null or p_months < 1 or p_months > 120 then raise exception 'months 1-120'; end if;
  select id, effective_from into v_agr, v_from from public.company_agreements
   where company_id=p_company_id order by effective_from desc limit 1;
  if v_agr is null then
    v_from := current_date;
    insert into public.company_agreements (company_id,effective_from,status)
    values (p_company_id,v_from,'active') returning id into v_agr;
  end if;
  update public.company_agreements set status='active',
    max_login_users=p_max_login, max_active_employees=p_max_employees,
    max_branches=p_max_branches, full_access=coalesce(p_full_access,false),
    effective_to=(v_from + make_interval(months=>p_months))::date,
    approved_by=auth.uid(), approved_at=now(), updated_at=now()
   where id=v_agr;
  insert into public.company_entitlements
    (company_id,module_key,feature_key,enabled,effective_from,agreement_id)
  select p_company_id, kv.key, null, kv.value::boolean, current_date, v_agr
    from jsonb_each_text(coalesce(p_modules,'{}'::jsonb)) kv
  on conflict (company_id,module_key,coalesce(feature_key,''),effective_from)
  do update set enabled=excluded.enabled;
  insert into public.platform_audit_log (actor_user_id,company_id,action,detail)
  values (auth.uid(),p_company_id,'client_updated',
    jsonb_build_object('months',p_months,'modules',p_modules,
      'max_login',p_max_login,'max_employees',p_max_employees));
  return 'updated';
end $$;
revoke all on function public.platform_update_client(uuid,int,int,int,int,boolean,jsonb) from public;
grant execute on function public.platform_update_client(uuid,int,int,int,int,boolean,jsonb) to authenticated;
