-- مرحلة 2 (دراسة 2026-12-28): صلاحيات أدوار تُفرض في RLS وعزل.
-- بعد مرحلة 1 (20261228090000 قفل الاشتراك) حصراً. آمنة: لا حذف
-- بيانات ولا صفوف؛ إسقاط سياسات واستبدالها وحراس مشغّلات فقط.
-- لا تُطبق تلقائياً؛ التطبيق قرار منفصل بموافقة وبنسخة احتياطية.
--
-- الأدوار: owner/admin/hr/accountant/project_manager/member/
-- employee/viewer (مصفوفة الحوكمة القائمة في governance/calc.ts).
-- member/employee/viewer قراءة فقط عدا تشغيل الصالون للعضو،
-- والجداول الحساسة (رواتب/بنك/شركاء/زكاة/موظفون) قراءتها مقيدة
-- بالأدوار المعنية لا لكل عضو. الحذف الصلب لمالك/مشرف فقط حيث كان
-- مسموحاً أصلاً، وللشركاء للمالك فقط؛ البقية حذف ناعم/عكس موثق.
-- كتابة القيود لمالك/مشرف/محاسب/موارد/مدير مشروع لأن مسارات
-- الرواتب والمشتريات والمشاريع ترحّل قيوداً من الواجهة حتى مرحلة
-- RPC الذرية؛ member/employee/viewer لا يرحّلون.

-- ===== دوال الدور =====
create or replace function public.company_role(p_company_id uuid)
returns text language sql stable security definer
set search_path = public as $$
  select role from public.users_companies
  where user_id = auth.uid() and company_id = p_company_id
    and status = 'active' limit 1
$$;
create or replace function public.has_company_role(
  p_company_id uuid, p_roles text[])
returns boolean language sql stable security definer
set search_path = public as $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id
      and status = 'active' and role = any (p_roles))
$$;
create or replace function public.is_company_owner(p_company_id uuid)
returns boolean language sql stable security definer
set search_path = public as $$
  select public.has_company_role(p_company_id, array['owner'])
$$;
revoke all on function public.company_role(uuid) from public;
revoke all on function public.has_company_role(uuid, text[]) from public;
revoke all on function public.is_company_owner(uuid) from public;
grant execute on function public.company_role(uuid) to authenticated;
grant execute on function public.has_company_role(uuid, text[])
  to authenticated;
grant execute on function public.is_company_owner(uuid) to authenticated;

-- استكمال دفاعي: أعمدة الشركة التي تعتمدها الحراس والسياسات أدناه
-- (مرحلة 11 تضيفها عادة؛ غيابها لا يكسر هذه الهجرة).
alter table if exists public.journal_entries_v2
  add column if not exists company_id uuid;
alter table if exists public.journal_lines
  add column if not exists company_id uuid;
alter table if exists public.chart_of_accounts
  add column if not exists company_id uuid;
alter table if exists public.accounting_periods
  add column if not exists company_id uuid;

-- ===== company_id صريح: لا نسبة لأقدم عضوية عند التعدد =====
-- عضوية نشطة واحدة: تُعبأ (واجهات قديمة). صفر: يبقى فارغاً فترفضه
-- RLS. أكثر من واحدة بلا company_id صريح: خطأ صريح بدل ترحيل قيد
-- الصالون في شركة أخرى. مالك المنصة/مدير القاعدة بلا auth.uid لا
-- يُعبأ له شيء ويحدد الشركة صراحة في أدواته.
create or replace function public.tenant_fill_company_id()
returns trigger language plpgsql security definer
set search_path = public as $$
declare v_count int; v_company uuid;
begin
  if new.company_id is not null then return new; end if;
  if auth.uid() is null then return new; end if;
  select count(*), min(company_id::text)::uuid into v_count, v_company
  from public.users_companies
  where user_id = auth.uid() and status = 'active';
  if v_count = 1 then
    new.company_id := v_company;
  elsif v_count > 1 then
    raise exception
      'company_id صريح مطلوب: للمستخدم عضويات نشطة في أكثر من شركة';
  end if;
  return new;
end $$;
revoke all on function public.tenant_fill_company_id() from public;

-- ===== العضوية: حماية آخر مالك ومنع الترقية الذاتية =====
-- مالك المنصة/التجهيز/مدير القاعدة يتجاوز فحص الفاعل، لكن حماية
-- آخر مالك نشط تسري على الجميع حتى لا تُقفل شركة بلا مالك.
create or replace function public.guard_membership_roles()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  v_actor_role text;
  v_privileged boolean := auth.uid() is null
    or public.is_platform_owner()
    or current_setting('app.provisioning', true) = 'on';
  v_company uuid := coalesce(
    case when tg_op <> 'INSERT' then old.company_id end,
    case when tg_op <> 'DELETE' then new.company_id end);
begin
  -- قفل استشاري لكل شركة: مالكان لا ينزّلان بعضهما معاً فيبقى صفر.
  perform pg_advisory_xact_lock(hashtext('users_companies:' || v_company::text));

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id
       or new.company_id is distinct from old.company_id then
      raise exception 'هوية العضوية (المستخدم/الشركة) لا تتغير؛ علّق وأنشئ عضوية جديدة';
    end if;
  end if;

  -- آخر مالك نشط: لا تنزيل ولا تعليق ولا حذف.
  if tg_op in ('UPDATE', 'DELETE')
     and old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active')
     and not exists (
       select 1 from public.users_companies
       where company_id = old.company_id and id <> old.id
         and role = 'owner' and status = 'active') then
    raise exception 'آخر مالك نشط للشركة محمي: عيّن مالكاً آخر أولاً';
  end if;

  if v_privileged then
    if tg_op = 'DELETE' then return old; end if;
    new.updated_at := now();
    return new;
  end if;

  v_actor_role := public.company_role(v_company);
  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'إدارة العضويات لمالك أو مشرف الشركة فقط';
  end if;

  if tg_op = 'INSERT' then
    if new.user_id = auth.uid() then
      raise exception 'لا يمنح المستخدم عضوية لنفسه';
    end if;
    if new.role = 'owner' and v_actor_role <> 'owner' then
      raise exception 'منح دور المالك للمالك فقط';
    end if;
  elsif tg_op = 'UPDATE' then
    if old.user_id = auth.uid()
       and (new.role is distinct from old.role
            or new.status is distinct from old.status) then
      raise exception 'لا يغيّر المستخدم دوره أو حالته بنفسه (ترقية ذاتية ممنوعة)';
    end if;
    if (old.role = 'owner' or new.role = 'owner')
       and v_actor_role <> 'owner' then
      raise exception 'تعديل عضوية مالك أو منح الملكية للمالك فقط';
    end if;
    if old.role = 'admin' and v_actor_role <> 'owner' then
      raise exception 'تعديل عضوية مشرف للمالك فقط';
    end if;
  elsif tg_op = 'DELETE' then
    if old.user_id = auth.uid() then
      raise exception 'لا يحذف المستخدم عضويته بنفسه؛ التعليق بيد مالك أو مشرف آخر';
    end if;
    if old.role in ('owner', 'admin') and v_actor_role <> 'owner' then
      raise exception 'حذف عضوية مالك أو مشرف للمالك فقط';
    end if;
    return old;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_membership_roles() from public;
drop trigger if exists users_companies_zz_roles_guard
  on public.users_companies;
create trigger users_companies_zz_roles_guard
  before insert or update or delete on public.users_companies
  for each row execute function public.guard_membership_roles();

-- منح صلاحية مؤقتة: لا منح ذاتي إلا للمالك، وانتهاء مستقبلي.
create or replace function public.guard_permission_grant()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_platform_owner()
     and current_setting('app.provisioning', true) <> 'on' then
    if new.user_id = auth.uid()
       and not public.is_company_owner(new.company_id) then
      raise exception 'لا يمنح المستخدم صلاحية لنفسه';
    end if;
    if new.expires_at is null or new.expires_at <= now() then
      raise exception 'منح الصلاحية يحتاج انتهاءً مستقبلياً';
    end if;
    new.granted_by := auth.uid();
  end if;
  return new;
end $$;
revoke all on function public.guard_permission_grant() from public;
do $$
begin
  if to_regclass('public.permission_grants') is not null then
    execute 'drop trigger if exists permission_grants_zz_guard '
      || 'on public.permission_grants';
    execute 'create trigger permission_grants_zz_guard '
      || 'before insert or update on public.permission_grants '
      || 'for each row execute function public.guard_permission_grant()';
  end if;
end $$;

-- ===== سياسات الأدوار لجداول الأعمال =====
-- (جدول، أدوار قراءة أو null=كل عضو نشط، أدوار كتابة، أدوار حذف
-- أو null=لا حذف، أدوار إدراج خاصة أو null=أدوار الكتابة)
do $$
declare
  rec record;
  pol record;
  read_expr text;
  write_expr text;
  insert_expr text;
begin
  for rec in
    select * from (values
      ('clients', null, array['owner','admin','project_manager','member'], array['owner','admin'], null),
      ('projects', null, array['owner','admin','project_manager'], array['owner','admin'], null),
      ('project_tasks', null, array['owner','admin','project_manager'], null, null),
      ('project_records', null, array['owner','admin','project_manager'], null, null),
      ('project_categories', null, array['owner','admin','project_manager'], null, null),
      ('project_expenses', array['owner','admin','project_manager','accountant'], array['owner','admin','project_manager','accountant'], null, null),
      ('project_invoices', array['owner','admin','project_manager','accountant'], array['owner','admin','project_manager','accountant'], null, null),
      ('crm_opportunities', array['owner','admin','project_manager','accountant','member'], array['owner','admin','project_manager'], null, null),
      ('crm_quotes', array['owner','admin','project_manager','accountant','member'], array['owner','admin','project_manager'], null, null),
      ('crm_quote_lines', array['owner','admin','project_manager','accountant','member'], array['owner','admin','project_manager'], null, null),
      ('crm_activities', array['owner','admin','project_manager','accountant','member'], array['owner','admin','project_manager'], null, null),
      ('employees', array['owner','admin','hr','accountant'], array['owner','admin','hr'], array['owner','admin'], null),
      ('employee_documents', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('leave_requests', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('onboarding_tasks', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('allowance_types', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('work_schedules', null, array['owner','admin','hr'], null, null),
      ('employee_schedules', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('attendance_records', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('attendance_qr_tokens', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('attendance_monthly_summaries', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('absence_cases', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('notification_outbox', array['owner','admin','hr'], array['owner','admin','hr'], null, null),
      ('notifications', null, array['owner','admin','hr','accountant','project_manager'], null, null),
      ('salary_records', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('payroll_settings', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('salary_components', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('employee_salary_structures', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('employee_component_assignments', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('payroll_runs', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('payroll_lines', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('payroll_line_components', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('end_of_service_calculations', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('wps_exports', array['owner','admin','hr','accountant'], array['owner','admin','hr'], null, null),
      ('chart_of_accounts', null, array['owner','admin','accountant'], null, null),
      ('journal_entries_v2', array['owner','admin','accountant','hr','project_manager'], array['owner','admin','accountant','hr','project_manager'], null, null),
      ('journal_lines', array['owner','admin','accountant','hr','project_manager'], array['owner','admin','accountant','hr','project_manager'], null, null),
      ('journal_entries', array['owner','admin','accountant'], array['owner','admin','accountant'], array['owner','admin'], null),
      ('journal_entry_items', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('invoices', array['owner','admin','accountant','project_manager','member'], array['owner','admin','accountant','member'], null, null),
      ('invoice_lines', array['owner','admin','accountant','project_manager','member'], array['owner','admin','accountant','member'], null, null),
      ('invoice_payments', array['owner','admin','accountant','member'], array['owner','admin','accountant','member'], null, null),
      ('bank_accounts', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('bank_transactions', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('zakat_calculations', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('capital', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('capital_history', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('capital_management', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('cash_flow', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('financials', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('government_fees', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('sponsorship_transfer_fees', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('fixed_assets', null, array['owner','admin','accountant'], null, null),
      ('depreciation_entries', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('asset_disposals', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('accounting_periods', null, array['owner','admin','accountant'], null, null),
      ('period_closings', array['owner','admin','accountant'], array['owner','admin','accountant'], null, null),
      ('warehouses', null, array['owner','admin','project_manager','accountant'], null, null),
      ('products', null, array['owner','admin','project_manager','accountant'], null, null),
      ('stock_movements', null, array['owner','admin','project_manager','accountant','member'], null, null),
      ('suppliers', null, array['owner','admin','accountant'], null, null),
      ('purchase_orders', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant'], null, null),
      ('purchase_order_lines', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant'], null, null),
      ('goods_receipts', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant'], null, null),
      ('goods_receipt_lines', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant'], null, null),
      ('purchase_requests', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant'], null, array['owner','admin','accountant','project_manager']),
      ('purchase_request_lines', array['owner','admin','accountant','project_manager'], array['owner','admin','accountant','project_manager'], null, null),
      ('company_documents', null, array['owner','admin','hr','accountant','project_manager'], array['owner','admin'], null),
      ('documents', null, array['owner','admin','hr','accountant','project_manager'], null, null),
      ('branches', null, array['owner','admin'], null, null),
      ('guided_operation_runs', array['owner','admin','member','accountant'], array['owner','admin','member'], null, null),
      ('salon_day_sessions', array['owner','admin','member','accountant'], array['owner','admin','member'], null, null),
      ('salon_bookings', array['owner','admin','member','accountant'], array['owner','admin','member'], null, null),
      ('salon_commissions', array['owner','admin','member','accountant'], array['owner','admin','member'], null, null),
      ('internal_partners', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('internal_partner_distributions', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('internal_partner_payments', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('internal_partner_share_changes', array['owner','admin','accountant'], array['owner','admin'], null, null),
      ('establishment_conversions', array['owner','admin'], array['owner','admin'], null, null),
      ('policy_references', null, array['owner','admin'], null, null),
      ('communication_settings', array['owner','admin','hr'], array['owner','admin'], null, null),
      ('role_permissions', array['owner','admin'], array['owner','admin'], array['owner','admin'], null),
      ('permission_grants', array['owner','admin'], array['owner','admin'], null, null)
    ) as t(name, read_roles, write_roles, delete_roles, insert_roles)
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = rec.name
        and column_name = 'company_id' and data_type = 'uuid'
    ) then
      continue;
    end if;
    read_expr := case when rec.read_roles is null
      then 'public.is_company_member(company_id)'
      else format('public.has_company_role(company_id, %L::text[])',
                  rec.read_roles) end;
    write_expr := format('public.has_company_role(company_id, %L::text[])',
                         rec.write_roles);
    insert_expr := format('public.has_company_role(company_id, %L::text[])',
                          coalesce(rec.insert_roles, rec.write_roles));
    execute format('alter table public.%I enable row level security',
                   rec.name);
    execute format('revoke all on public.%I from public, anon', rec.name);
    execute format(
      'grant select, insert, update on public.%I to authenticated',
      rec.name);
    if rec.delete_roles is null then
      execute format('revoke delete on public.%I from authenticated',
                     rec.name);
    else
      execute format('grant delete on public.%I to authenticated',
                     rec.name);
    end if;
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = rec.name loop
      execute format('drop policy if exists %I on public.%I',
                     pol.policyname, rec.name);
    end loop;
    execute format('drop trigger if exists %I on public.%I',
                   rec.name || '_tenant_fill', rec.name);
    execute format(
      'create trigger %I before insert on public.%I '
      || 'for each row execute function public.tenant_fill_company_id()',
      rec.name || '_tenant_fill', rec.name);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      || 'using (not public.is_investor_user() and %s)',
      rec.name || '_role_select', rec.name, read_expr);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      || 'with check (not public.is_investor_user() and %s)',
      rec.name || '_role_insert', rec.name, insert_expr);
    -- فحص ما بعد التحديث بنفس الأدوار: لا نقل صف لشركة بلا دور فيها.
    execute format(
      'create policy %I on public.%I for update to authenticated '
      || 'using (not public.is_investor_user() and %s) '
      || 'with check (not public.is_investor_user() and %s)',
      rec.name || '_role_update', rec.name, write_expr, write_expr);
    if rec.delete_roles is not null then
      execute format(
        'create policy %I on public.%I for delete to authenticated '
        || 'using (not public.is_investor_user() and %s)',
        rec.name || '_role_delete', rec.name,
        format('public.has_company_role(company_id, %L::text[])',
               rec.delete_roles));
    end if;
  end loop;
end $$;

-- الشركاء والملكية: كتابة مالك/مشرف، حذف الشركاء للمالك فقط،
-- وقراءة المستثمر لسجله تبقى كما في مرحلة 11 حرفياً.
do $$
declare pol record; t text;
begin
  foreach t in array array['company_partners', 'share_classes',
                           'ownership_events', 'ownership_event_lines']
  loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t
                     and column_name = 'company_id'
                     and data_type = 'uuid') then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format(
      'grant select, insert, update on public.%I to authenticated', t);
    if t = 'company_partners' then
      execute 'grant delete on public.company_partners to authenticated';
    else
      execute format('revoke delete on public.%I from authenticated', t);
    end if;
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I',
                     pol.policyname, t);
    end loop;
    execute format('drop trigger if exists %I on public.%I',
                   t || '_tenant_fill', t);
    execute format(
      'create trigger %I before insert on public.%I '
      || 'for each row execute function public.tenant_fill_company_id()',
      t || '_tenant_fill', t);
  end loop;
end $$;
do $$
begin
  if to_regclass('public.company_partners') is not null then
    create policy company_partners_role_select on public.company_partners
      for select to authenticated
      using ((not public.is_investor_user()
              and public.has_company_role(company_id,
                    array['owner','admin','accountant']))
             or id in (select public.investor_partner_ids()));
    create policy company_partners_role_insert on public.company_partners
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy company_partners_role_update on public.company_partners
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id))
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy company_partners_owner_delete on public.company_partners
      for delete to authenticated
      using (not public.is_investor_user()
             and public.is_company_owner(company_id));
  end if;
  if to_regclass('public.share_classes') is not null then
    create policy share_classes_role_select on public.share_classes
      for select to authenticated
      using ((not public.is_investor_user()
              and public.has_company_role(company_id,
                    array['owner','admin','accountant']))
             or company_id in (select public.investor_company_ids()));
    create policy share_classes_role_insert on public.share_classes
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy share_classes_role_update on public.share_classes
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id))
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
  end if;
  if to_regclass('public.ownership_events') is not null then
    create policy ownership_events_role_select on public.ownership_events
      for select to authenticated
      using ((not public.is_investor_user()
              and public.has_company_role(company_id,
                    array['owner','admin','accountant']))
             or exists (select 1 from public.ownership_event_lines l
                        where l.event_id = ownership_events.id
                          and l.partner_id in
                            (select public.investor_partner_ids())));
    create policy ownership_events_role_insert on public.ownership_events
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy ownership_events_role_update on public.ownership_events
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id))
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
  end if;
  if to_regclass('public.ownership_event_lines') is not null then
    create policy ownership_event_lines_role_select
      on public.ownership_event_lines
      for select to authenticated
      using ((not public.is_investor_user()
              and public.has_company_role(company_id,
                    array['owner','admin','accountant']))
             or partner_id in (select public.investor_partner_ids()));
    create policy ownership_event_lines_role_insert
      on public.ownership_event_lines
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy ownership_event_lines_role_update
      on public.ownership_event_lines
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id))
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
  end if;
end $$;

-- الشركات والعضوية وربط المستثمر وسجل التدقيق.
alter table public.companies enable row level security;
alter table public.users_companies enable row level security;
revoke all on public.users_companies from public, anon;
revoke delete on public.users_companies from authenticated;
grant select, insert, update on public.users_companies to authenticated;
do $$
declare pol record; t text;
begin
  foreach t in array array['companies', 'users_companies',
                           'investor_links', 'audit_log']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I',
                     pol.policyname, t);
    end loop;
  end loop;
end $$;
create policy companies_role_select on public.companies
  for select to authenticated
  using ((not public.is_investor_user()
          and id in (select public.my_company_ids()))
         or id in (select public.investor_company_ids()));
create policy companies_admin_update on public.companies
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_admin(id))
  with check (not public.is_investor_user()
              and public.is_company_admin(id));
-- لا إدراج/حذف شركة من العميل (مرحلة 1).
create policy users_companies_role_select on public.users_companies
  for select to authenticated
  using (not public.is_investor_user()
         and (user_id = auth.uid()
              or company_id in (select public.my_company_ids())));
create policy users_companies_admin_insert on public.users_companies
  for insert to authenticated
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id)
              and user_id <> auth.uid());
create policy users_companies_admin_update on public.users_companies
  for update to authenticated
  using (not public.is_investor_user()
         and public.is_company_admin(company_id))
  with check (not public.is_investor_user()
              and public.is_company_admin(company_id));
-- لا حذف عضوية: تعليق موثق، والحارس يحمي آخر مالك حتى في الحذف.
do $$
begin
  if to_regclass('public.investor_links') is not null then
    create policy investor_links_role_select on public.investor_links
      for select to authenticated
      using (user_id = auth.uid()
             or (not public.is_investor_user()
                 and public.is_company_admin(company_id)));
    create policy investor_links_admin_insert on public.investor_links
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
    create policy investor_links_admin_update on public.investor_links
      for update to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id))
      with check (not public.is_investor_user()
                  and public.is_company_admin(company_id));
  end if;
  if to_regclass('public.audit_log') is not null then
    execute 'revoke all on public.audit_log from public, anon';
    execute 'revoke update, delete on public.audit_log from authenticated';
    execute 'grant select, insert on public.audit_log to authenticated';
    create policy audit_log_admin_select on public.audit_log
      for select to authenticated
      using (not public.is_investor_user()
             and public.is_company_admin(company_id));
    create policy audit_log_member_insert on public.audit_log
      for insert to authenticated
      with check (not public.is_investor_user()
                  and public.is_company_member(company_id)
                  and actor_id = auth.uid());
  end if;
end $$;

-- ===== فترة مقفلة: حارس قاعدة =====
create or replace function public.period_locked_for(
  p_company_id uuid, p_date date)
returns boolean language sql stable security definer
set search_path = public as $$
  select p_company_id is not null and p_date is not null and exists (
    select 1 from public.accounting_periods
    where company_id = p_company_id and status = 'locked'
      and p_date between start_date and end_date)
$$;
revoke all on function public.period_locked_for(uuid, date) from public;
grant execute on function public.period_locked_for(uuid, date)
  to authenticated;

-- الفترة المقفلة: لا تغيير تواريخ/شركة، إعادة الفتح بسبب موثق
-- فقط، ولا حذف فترة أبداً.
create or replace function public.guard_accounting_period()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'الفترة المحاسبية لا تُحذف؛ تُقفل وتُفتح بتوثيق';
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'locked' then
      raise exception 'الفترة تُنشأ مفتوحة ثم تُقفل بعد المراجعة';
    end if;
    if new.end_date < new.start_date then
      raise exception 'نهاية الفترة قبل بدايتها';
    end if;
    return new;
  end if;
  if new.company_id is distinct from old.company_id then
    raise exception 'شركة الفترة لا تتغير';
  end if;
  if old.status = 'locked' and new.status = 'locked'
     and (new.start_date is distinct from old.start_date
          or new.end_date is distinct from old.end_date) then
    raise exception 'تواريخ الفترة المقفلة لا تتغير؛ أعد فتحها بسبب موثق أولاً';
  end if;
  if old.status = 'locked' and new.status = 'open'
     and length(trim(coalesce(new.reopen_reason, ''))) < 3 then
    raise exception 'إعادة فتح فترة مقفلة تحتاج سبباً موثقاً';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_accounting_period() from public;
do $$
begin
  if to_regclass('public.accounting_periods') is not null then
    execute 'drop trigger if exists accounting_periods_zz_guard '
      || 'on public.accounting_periods';
    execute 'create trigger accounting_periods_zz_guard '
      || 'before insert or update or delete on public.accounting_periods '
      || 'for each row execute function public.guard_accounting_period()';
  end if;
end $$;

-- ===== قيد مرحل: لا فك ولا حذف ولا إدراج مرحل بلا بنود =====
-- الإدراج مسودة فقط. الترحيل مسودة→مرحل ببنود متوازنة وحسابات
-- نفس الشركة وخارج فترة مقفلة. المرحل لا يتغير إلا إلى معكوس
-- بقيد عكسي مرحل مرتبط به، والمعكوس مقفل نهائياً. استثناء ضيق:
-- قيد إقفال سنوي CLOSE-YYYY بتاريخ 31/12 مرة واحدة لكل سنة قبل
-- تسجيل إقفالها، لأنه جزء من عملية الإقفال نفسها.
create or replace function public.guard_journal_entry_v2()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  total_debit numeric; total_credit numeric; line_count int;
  v_year int;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.status, 'draft') <> 'draft' then
      raise exception
        'القيد يُدرج مسودة فقط ثم يُرحَّل بعد بنوده؛ لا إدراج مرحل مباشرة';
    end if;
    new.status := 'draft';
    new.posted_at := null;
    new.posted_by := null;
    new.reversed_by := null;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'لا يمكن حذف قيد مرحَّل أو معكوس؛ التصحيح بقيد عكسي';
    end if;
    return old;
  end if;
  -- UPDATE
  if new.company_id is distinct from old.company_id
     or new.entry_no is distinct from old.entry_no then
    raise exception 'شركة القيد ورقمه لا يتغيران';
  end if;
  if old.status = 'reversed' then
    raise exception 'القيد المعكوس مقفل نهائياً';
  end if;
  if old.status = 'posted' then
    if new.status = 'draft' then
      raise exception 'القيد المرحَّل لا يُفك إلى مسودة؛ التصحيح بقيد عكسي';
    end if;
    if new.status = 'posted' then
      raise exception 'القيد المرحَّل مقفل؛ التصحيح بقيد عكسي';
    end if;
    if new.status <> 'reversed' then
      raise exception 'انتقال حالة قيد غير مسموح: % إلى %',
        old.status, new.status;
    end if;
    -- posted→reversed: الحالة والرابط فقط، بعكسي مرحل من نفس الشركة.
    if new.entry_date is distinct from old.entry_date
       or new.description is distinct from old.description
       or new.document_ref is distinct from old.document_ref
       or new.reversal_of is distinct from old.reversal_of
       or new.posted_at is distinct from old.posted_at
       or new.posted_by is distinct from old.posted_by
       or new.created_by is distinct from old.created_by then
      raise exception 'القيد المرحَّل لا يتعدل عند عكسه إلا حالته ورابط عكسيه';
    end if;
    if new.reversed_by is null or not exists (
      select 1 from public.journal_entries_v2 r
      where r.id = new.reversed_by and r.reversal_of = old.id
        and r.status = 'posted'
        and r.company_id is not distinct from old.company_id) then
      raise exception 'العكس يحتاج قيداً عكسياً مرحَّلاً مرتبطاً من نفس الشركة';
    end if;
    new.updated_at := now();
    return new;
  end if;
  -- مسودة
  if new.status = 'reversed' then
    raise exception 'المسودة لا تُعكس؛ احذفها أو رحّلها ثم اعكسها';
  end if;
  if new.status = 'posted' then
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*)
      into total_debit, total_credit, line_count
      from public.journal_lines where entry_id = new.id;
    if line_count < 2 then
      raise exception 'القيد يحتاج بندين على الأقل قبل الترحيل';
    end if;
    if total_debit <> total_credit or total_debit = 0 then
      raise exception 'قيد غير متوازن: مدين % ودائن %',
        total_debit, total_credit;
    end if;
    if exists (
      select 1 from public.journal_lines l
      join public.chart_of_accounts a on a.id = l.account_id
      where l.entry_id = new.id
        and ((a.company_id is not null
              and a.company_id is distinct from new.company_id)
             or (l.company_id is not null
                 and l.company_id is distinct from new.company_id))) then
      raise exception 'بنود أو حسابات القيد من شركة أخرى';
    end if;
    if public.period_locked_for(new.company_id, new.entry_date) then
      v_year := extract(year from new.entry_date)::int;
      if not (
        new.document_ref = 'CLOSE-' || v_year::text
        and new.entry_date = make_date(v_year, 12, 31)
        and to_regclass('public.period_closings') is not null
        and not exists (select 1 from public.period_closings pc
                        where pc.company_id = new.company_id
                          and pc.fiscal_year = v_year)
        and (auth.uid() is null or public.has_company_role(
               new.company_id, array['owner','admin','accountant']))
      ) then
        raise exception
          'الفترة مقفلة: لا يُرحَّل قيد بتاريخ % فيها؛ أعد فتحها بسبب موثق أو رحّل بتاريخ مفتوح',
          new.entry_date;
      end if;
    end if;
    new.posted_at := coalesce(new.posted_at, now());
    new.posted_by := coalesce(new.posted_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_journal_entry_v2() from public;
drop trigger if exists journal_entries_v2_guard
  on public.journal_entries_v2;
drop trigger if exists journal_entries_v2_zz_guard
  on public.journal_entries_v2;
create trigger journal_entries_v2_zz_guard
  before insert or update or delete on public.journal_entries_v2
  for each row execute function public.guard_journal_entry_v2();

-- بنود القيد: مسودة فقط، شركة البند = شركة قيده، حساب نفس الشركة
-- وقابل للترحيل ونشط.
create or replace function public.guard_journal_line()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  v_status text; v_company uuid;
  v_postable boolean; v_active boolean; v_account_company uuid;
begin
  select status, company_id into v_status, v_company
  from public.journal_entries_v2
  where id = coalesce(new.entry_id, old.entry_id);
  if v_status is null then
    raise exception 'قيد البند غير موجود';
  end if;
  if v_status <> 'draft' then
    raise exception 'بنود القيد المرحَّل أو المعكوس مقفلة؛ التصحيح بقيد عكسي';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.company_id is null then
    new.company_id := v_company;
  elsif v_company is not null
        and new.company_id is distinct from v_company then
    raise exception 'شركة بند القيد يجب أن تكون شركة قيده';
  end if;
  select is_postable, is_active, company_id
    into v_postable, v_active, v_account_company
  from public.chart_of_accounts where id = new.account_id;
  if v_postable is null then
    raise exception 'حساب البند غير موجود';
  end if;
  if not v_postable or not v_active then
    raise exception 'الحساب غير قابل للترحيل أو غير نشط';
  end if;
  if v_account_company is not null and v_company is not null
     and v_account_company is distinct from v_company then
    raise exception 'حساب البند من شركة أخرى';
  end if;
  return new;
end $$;
revoke all on function public.guard_journal_line() from public;
drop trigger if exists journal_lines_guard on public.journal_lines;
drop trigger if exists journal_lines_zz_guard on public.journal_lines;
create trigger journal_lines_zz_guard
  before insert or update or delete on public.journal_lines
  for each row execute function public.guard_journal_line();

-- تحقق قراءة بعد التطبيق اليدوي:
-- select company_id, role, status, count(*) from public.users_companies
--  group by 1,2,3 order by 1,2,3;
-- select tablename, policyname, cmd from pg_policies
--  where schemaname = 'public' and policyname like '%_role_%'
--  order by 1,3;
