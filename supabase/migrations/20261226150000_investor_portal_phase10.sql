-- مرحلة بوابة المستثمر 10: دور/ربط مستثمر قراءة فقط لملكيته وتقارير
-- مجمعة من سجل الحصص. هجرة منفصلة، تتطلب هجرة سجل الحصص قبلها
-- (company_partners.id وownership_events وownership_event_lines).
--
-- نموذج الصلاحية بصراحة: لا يوجد جدول أدوار موظفين في النظام، وسياسات
-- الجداول القائمة «للمصادقين». لذا تعرّف هذه الهجرة «الموظف» بأنه
-- مستخدم مصادق لم يُربط كمستثمر قط، و«المستثمر» بأنه من له ربط
-- (نشطاً كان أو ملغياً: الإلغاء يوقف بوابته ولا يعيده موظفاً)،
-- وتستبدل سياسات الجداول الحساسة المدرجة أدناه بحيث يُحصر المستثمر
-- في سجله وملكيته وتقارير مجمعة عبر دوال RPC، ويبقى عمل الموظفين
-- كما هو. الحد الجوهري: أي حساب مصادق جديد بلا ربط يُعامل كموظف،
-- فيجب إبقاء التسجيل العام معطلاً وإنشاء حسابات المستثمرين يدوياً،
-- حتى يُبنى جدول أدوار موظفين صريح. سياسات حاوية التخزين (documents)
-- خارج هذه الهجرة وتحتاج مراجعة منفصلة قبل دعوة مستثمر فعلي.

create extension if not exists pgcrypto;

-- استكمال دفاعي لجداول سابقة تستعملها الفهارس والسياسات ودوال RPC أدناه.
alter table if exists public.ownership_events
  add column if not exists status text,
  add column if not exists effective_date date,
  add column if not exists event_type text,
  add column if not exists valuation numeric,
  add column if not exists created_at timestamptz default now();
alter table if exists public.ownership_event_lines
  add column if not exists event_id uuid,
  add column if not exists partner_id uuid,
  add column if not exists shares_delta numeric,
  add column if not exists price_per_share numeric;
alter table if exists public.company_partners
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists name text,
  add column if not exists company_id uuid;
alter table if exists public.companies
  add column if not exists name text;
alter table if exists public.invoices
  add column if not exists company_id uuid,
  add column if not exists kind text,
  add column if not exists status text,
  add column if not exists total numeric;
alter table if exists public.invoice_payments
  add column if not exists invoice_id uuid,
  add column if not exists amount numeric;
alter table if exists public.crm_opportunities
  add column if not exists company_id uuid,
  add column if not exists value numeric,
  add column if not exists probability numeric,
  add column if not exists stage text;

-- company_id لسجل الحصص لعزل الشركة (كان بلا عمود شركة).
alter table public.ownership_events
  add column if not exists company_id uuid references public.companies(id) on delete restrict;
alter table public.share_classes
  add column if not exists company_id uuid references public.companies(id) on delete restrict;
create index if not exists ownership_events_company_idx
  on public.ownership_events (company_id, status, effective_date);

-- تعبئة حتمية فقط إن وُجدت شركة واحدة؛ مع أكثر من شركة يبقى null
-- ليُسند يدوياً، ولا يُخمَّن.
update public.ownership_events
set company_id = (select id from public.companies)
where company_id is null and (select count(*) from public.companies) = 1;
update public.share_classes
set company_id = (select id from public.companies)
where company_id is null and (select count(*) from public.companies) = 1;

-- ربط مستثمر: مستخدم مصادق واحد لشريك واحد في شركة واحدة.
create table if not exists public.investor_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  partner_id uuid not null references public.company_partners(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null default 'investor' check (role = 'investor'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  invited_email text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.investor_links
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists partner_id uuid,
  add column if not exists user_id uuid,
  add column if not exists role text default 'investor',
  add column if not exists status text default 'active',
  add column if not exists invited_email text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

-- حساب نشط واحد لكل شريك في الشركة؛ الإلغاء يحرر الربط.
create unique index if not exists investor_links_active_partner_idx
  on public.investor_links (company_id, partner_id) where status = 'active';
create index if not exists investor_links_user_idx
  on public.investor_links (user_id, status);

-- دوال مساعدة للسياسات: security definer حتى لا تتكرر قراءة الربط
-- داخل سياسة الربط نفسه.
create or replace function public.is_investor_user()
returns boolean language sql stable security definer set search_path = public as $$
  -- أي ربط سابق يحصر الحساب عن جداول الموظفين؛ البوابة للنشط فقط
  -- عبر investor_partner_ids ودوال RPC. من صار موظفاً فعلاً يُحذف
  -- صف ربطه يدوياً من لوحة Supabase.
  select exists (
    select 1 from public.investor_links where user_id = auth.uid())
$$;
create or replace function public.investor_partner_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select partner_id from public.investor_links
  where user_id = auth.uid() and status = 'active'
$$;
create or replace function public.investor_company_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select company_id from public.investor_links
  where user_id = auth.uid() and status = 'active'
$$;
revoke all on function public.is_investor_user() from public;
revoke all on function public.investor_partner_ids() from public;
revoke all on function public.investor_company_ids() from public;
grant execute on function public.is_investor_user() to authenticated;
grant execute on function public.investor_partner_ids() to authenticated;
grant execute on function public.investor_company_ids() to authenticated;

alter table public.investor_links enable row level security;
drop policy if exists investor_links_select on public.investor_links;
drop policy if exists investor_links_insert on public.investor_links;
drop policy if exists investor_links_update on public.investor_links;
-- المستثمر يرى ربطه فقط؛ الإنشاء والإلغاء للموظفين؛ لا حذف.
create policy investor_links_select on public.investor_links
  for select to authenticated
  using (user_id = auth.uid() or not public.is_investor_user());
create policy investor_links_insert on public.investor_links
  for insert to authenticated with check (not public.is_investor_user());
create policy investor_links_update on public.investor_links
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());

-- حصر المستثمر عن الجداول الحساسة: تُستبدل سياساتها بسياسات موظفين
-- فقط (مصادق بلا ربط مستثمر نشط). الحذف يبقى فقط حيث تستخدمه الواجهة
-- فعلاً؛ بقية الجداول بلا سياسة حذف كما كانت. الجداول غير الموجودة
-- أو العروض تُتخطى.
do $$
declare
  rec record;
  pol record;
begin
  for rec in
    select * from (values
      ('clients', true), ('projects', true), ('employees', true),
      ('company_documents', true), ('journal_entries', true),
      ('invoices', false), ('invoice_lines', false), ('invoice_payments', false),
      ('products', false), ('warehouses', false), ('stock_movements', false),
      ('suppliers', false), ('purchase_orders', false), ('purchase_order_lines', false),
      ('goods_receipts', false), ('goods_receipt_lines', false),
      ('fixed_assets', false), ('depreciation_entries', false), ('asset_disposals', false),
      ('crm_opportunities', false), ('crm_quotes', false),
      ('crm_quote_lines', false), ('crm_activities', false),
      ('chart_of_accounts', false), ('journal_entries_v2', false), ('journal_lines', false),
      ('bank_accounts', false), ('bank_transactions', false),
      ('accounting_periods', false), ('period_closings', false),
      ('payroll_settings', false), ('salary_components', false),
      ('employee_salary_structures', false), ('employee_component_assignments', false),
      ('payroll_runs', false), ('payroll_lines', false), ('payroll_line_components', false),
      ('wps_exports', false), ('end_of_service_calculations', false),
      ('work_schedules', false), ('employee_schedules', false),
      ('attendance_records', false), ('attendance_monthly_summaries', false),
      ('attendance_qr_tokens', false), ('leave_requests', false),
      ('employee_documents', false), ('onboarding_tasks', false),
      ('zakat_calculations', false), ('capital_management', false),
      ('capital_history', false), ('salary_records', false),
      ('notifications', false), ('auto_saves', false),
      ('financials', false), ('cash_flow', false), ('capital', false)
    ) as t(name, allow_delete)
  loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = rec.name and c.relkind in ('r', 'p')
    ) then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', rec.name);
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = rec.name
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, rec.name);
    end loop;
    execute format(
      'create policy %I on public.%I for select to authenticated using (not public.is_investor_user())',
      rec.name || '_staff_select', rec.name);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (not public.is_investor_user())',
      rec.name || '_staff_insert', rec.name);
    execute format(
      'create policy %I on public.%I for update to authenticated using (not public.is_investor_user()) with check (not public.is_investor_user())',
      rec.name || '_staff_update', rec.name);
    if rec.allow_delete then
      execute format(
        'create policy %I on public.%I for delete to authenticated using (not public.is_investor_user())',
        rec.name || '_staff_delete', rec.name);
    end if;
  end loop;
end $$;

-- جداول الملكية والشركة: المستثمر يرى سجله وأحداثه وشركته فقط.
do $$
declare
  t text;
  pol record;
begin
  foreach t in array array['companies', 'company_partners', 'share_classes',
                           'ownership_events', 'ownership_event_lines']
  loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = t and c.relkind in ('r', 'p')
    ) then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    for pol in
      select policyname from pg_policies where schemaname = 'public' and tablename = t
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
  end loop;
end $$;

create policy companies_select on public.companies
  for select to authenticated
  using (not public.is_investor_user() or id in (select public.investor_company_ids()));
create policy companies_insert on public.companies
  for insert to authenticated with check (not public.is_investor_user());
create policy companies_update on public.companies
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());

create policy company_partners_select on public.company_partners
  for select to authenticated
  using (not public.is_investor_user() or id in (select public.investor_partner_ids()));
create policy company_partners_insert on public.company_partners
  for insert to authenticated with check (not public.is_investor_user());
create policy company_partners_update on public.company_partners
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());
create policy company_partners_delete on public.company_partners
  for delete to authenticated using (not public.is_investor_user());

create policy share_classes_select on public.share_classes
  for select to authenticated
  using (not public.is_investor_user()
         or company_id in (select public.investor_company_ids()));
create policy share_classes_insert on public.share_classes
  for insert to authenticated with check (not public.is_investor_user());
create policy share_classes_update on public.share_classes
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());

create policy ownership_events_select on public.ownership_events
  for select to authenticated
  using (not public.is_investor_user() or exists (
    select 1 from public.ownership_event_lines l
    where l.event_id = ownership_events.id
      and l.partner_id in (select public.investor_partner_ids())));
create policy ownership_events_insert on public.ownership_events
  for insert to authenticated with check (not public.is_investor_user());
create policy ownership_events_update on public.ownership_events
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());

create policy ownership_event_lines_select on public.ownership_event_lines
  for select to authenticated
  using (not public.is_investor_user()
         or partner_id in (select public.investor_partner_ids()));
create policy ownership_event_lines_insert on public.ownership_event_lines
  for insert to authenticated with check (not public.is_investor_user());
create policy ownership_event_lines_update on public.ownership_event_lines
  for update to authenticated
  using (not public.is_investor_user()) with check (not public.is_investor_user());
-- لا حذف لأحداث الملكية وأسطرها: التصحيح بحدث عكسي كما في سجل الحصص.

-- تقارير المستثمر مجمعة فقط: حصصه ونسبته دون أسماء شركاء آخرين،
-- وسجل أحداثه، ومجاميع شركة بلا تفاصيل عملاء أو موظفين.
create or replace function public.investor_my_portal()
returns table (
  company_id uuid, company_name text, partner_id uuid, partner_name text,
  shares numeric, total_shares numeric, percentage numeric,
  approved_events bigint, last_event_date date
) language sql stable security definer set search_path = public as $$
  select
    l.company_id,
    coalesce(c.name, ''),
    l.partner_id,
    coalesce(p.name, ''),
    coalesce(mine.shares, 0),
    coalesce(tot.shares, 0),
    case when coalesce(tot.shares, 0) > 0
      then round(coalesce(mine.shares, 0) / tot.shares * 100, 4) else 0 end,
    coalesce(mine.events, 0),
    mine.last_date
  from public.investor_links l
  left join public.companies c on c.id = l.company_id
  left join public.company_partners p on p.id = l.partner_id
  left join lateral (
    select sum(el.shares_delta) as shares, count(distinct e.id) as events,
           max(e.effective_date) as last_date
    from public.ownership_event_lines el
    join public.ownership_events e on e.id = el.event_id
    where el.partner_id = l.partner_id and e.status = 'approved'
      and (e.company_id is null or e.company_id = l.company_id)
  ) mine on true
  left join lateral (
    select sum(el.shares_delta) as shares
    from public.ownership_event_lines el
    join public.ownership_events e on e.id = el.event_id
    where e.status = 'approved'
      and (e.company_id is null or e.company_id = l.company_id)
  ) tot on true
  where l.user_id = auth.uid() and l.status = 'active'
$$;

create or replace function public.investor_my_history(p_company_id uuid)
returns table (
  effective_date date, event_type text, shares_delta numeric,
  price_per_share numeric, valuation numeric
) language sql stable security definer set search_path = public as $$
  select e.effective_date, e.event_type, el.shares_delta,
         el.price_per_share, e.valuation
  from public.investor_links l
  join public.ownership_event_lines el on el.partner_id = l.partner_id
  join public.ownership_events e on e.id = el.event_id
  where l.user_id = auth.uid() and l.status = 'active'
    and l.company_id = p_company_id and e.status = 'approved'
    and (e.company_id is null or e.company_id = l.company_id)
  order by e.effective_date, e.created_at
$$;

create or replace function public.investor_company_report(p_company_id uuid)
returns table (
  sales_total numeric, sales_count bigint, purchase_total numeric,
  receivables numeric, projects_count bigint, opportunities_weighted numeric
) language sql stable security definer set search_path = public as $$
  select
    coalesce((select sum(total) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)), 0),
    (select count(*) from public.invoices
      where kind = 'sales' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)),
    coalesce((select sum(total) from public.invoices
      where kind = 'purchase' and status not in ('draft', 'cancelled')
        and (company_id is null or company_id = p_company_id)), 0),
    coalesce((select sum(i.total - coalesce(p.paid, 0))
      from public.invoices i
      left join lateral (
        select sum(amount) as paid from public.invoice_payments
        where invoice_id = i.id) p on true
      where i.kind = 'sales' and i.status in ('issued', 'partially_paid', 'overdue')
        and (i.company_id is null or i.company_id = p_company_id)
        and i.total - coalesce(p.paid, 0) > 0), 0),
    (select count(*) from public.projects),
    coalesce((select sum(value * probability / 100.0) from public.crm_opportunities
      where stage not in ('won', 'lost')
        and (company_id is null or company_id = p_company_id)), 0)
  where exists (
    select 1 from public.investor_links
    where user_id = auth.uid() and status = 'active' and company_id = p_company_id)
$$;

revoke all on function public.investor_my_portal() from public;
revoke all on function public.investor_my_history(uuid) from public;
revoke all on function public.investor_company_report(uuid) from public;
grant execute on function public.investor_my_portal() to authenticated;
grant execute on function public.investor_my_history(uuid) to authenticated;
grant execute on function public.investor_company_report(uuid) to authenticated;
