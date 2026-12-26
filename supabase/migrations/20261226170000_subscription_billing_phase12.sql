-- مرحلة فوترة الاشتراكات 12: خطط سنوية وتجربة واشتراك شركة وفواتير
-- اشتراك وحالات وحدود مستخدمين/موظفين/فواتير، بلا بوابة دفع حقيقية:
-- الدفع يدوي موثق (تحويل/تأكيد إداري) ووسم صريح not_connected،
-- ولا خصم ولا بطاقة ولا مزوّد خارجي في هذه الهجرة أو الواجهة.
-- هجرة منفصلة تتطلب مرحلة 11 (users_companies ودوال العضوية) قبلها.
--
-- الحدود: تُفرض بمشغّلات عند وجود اشتراك حي (تجربة/نشط/متأخر)؛
-- شركة بلا اشتراك تبقى على وضعها القائم حتى تبدأ تجربة من الواجهة،
-- واشتراك منتهٍ/ملغى/معلّق يمنع إضافة مستخدم وموظف وفاتورة جديدة
-- ولا يحذف أو يخفي بيانات قائمة. حد الفواتير لفترة الاشتراك الحالية.
-- الأسعار بذرة قابلة للتعديل من القاعدة، قبل الضريبة؛ فاتورة الاشتراك
-- تضيف VAT 15% في الواجهة والحساب النقي.

create extension if not exists pgcrypto;

-- استكمال دفاعي لجداول سابقة تستعملها دوال الاستعمال ومشغلات الحدود.
alter table if exists public.users_companies
  add column if not exists company_id uuid,
  add column if not exists user_id uuid,
  add column if not exists status text;
alter table if exists public.employees
  add column if not exists company_id uuid;
alter table if exists public.invoices
  add column if not exists company_id uuid,
  add column if not exists issued_at timestamptz,
  add column if not exists created_at timestamptz default now();

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('starter', 'growth', 'professional')),
  name_ar text not null,
  name_en text not null,
  annual_price numeric(14,2) not null check (annual_price >= 0),
  currency text not null default 'SAR',
  trial_days integer not null default 14 check (trial_days between 0 and 90),
  max_users integer not null check (max_users > 0),
  max_employees integer not null check (max_employees > 0),
  max_invoices_per_period integer not null check (max_invoices_per_period > 0),
  features jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.subscription_plans
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists code text,
  add column if not exists name_ar text,
  add column if not exists name_en text,
  add column if not exists annual_price numeric,
  add column if not exists currency text default 'SAR',
  add column if not exists trial_days integer default 14,
  add column if not exists max_users integer,
  add column if not exists max_employees integer,
  add column if not exists max_invoices_per_period integer,
  add column if not exists features jsonb default '[]',
  add column if not exists is_active boolean default true,
  add column if not exists sort_order integer default 0,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();


insert into public.subscription_plans
  (code, name_ar, name_en, annual_price, trial_days,
   max_users, max_employees, max_invoices_per_period, sort_order)
values
  ('starter', 'الأساسية', 'Starter', 1200, 14, 3, 10, 500, 1),
  ('growth', 'النمو', 'Growth', 3000, 14, 10, 50, 5000, 2),
  ('professional', 'الاحترافية', 'Professional', 6000, 14, 25, 200, 50000, 3)
on conflict (code) do nothing;

create table if not exists public.company_subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  status text not null default 'trial'
    check (status in ('trial', 'active', 'past_due', 'cancelled', 'expired', 'suspended')),
  trial_ends_at timestamptz,
  current_period_start date not null default current_date,
  current_period_end date not null,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  -- وسم صريح: لا بوابة دفع متصلة في مرحلة 12.
  payment_provider text not null default 'manual_no_gateway'
    check (payment_provider = 'manual_no_gateway'),
  gateway_status text not null default 'not_connected'
    check (gateway_status = 'not_connected'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end > current_period_start),
  check (status <> 'trial' or trial_ends_at is not null)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.company_subscriptions
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists plan_id uuid,
  add column if not exists status text default 'trial',
  add column if not exists trial_ends_at timestamptz,
  add column if not exists current_period_start date default current_date,
  add column if not exists current_period_end date,
  add column if not exists cancel_at_period_end boolean default false,
  add column if not exists cancelled_at timestamptz,
  add column if not exists payment_provider text default 'manual_no_gateway',
  add column if not exists gateway_status text default 'not_connected',
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

-- اشتراك حي واحد لكل شركة؛ المنتهي/الملغى يبقى سجلاً تاريخياً.
create unique index if not exists company_subscriptions_live_idx
  on public.company_subscriptions (company_id)
  where status in ('trial', 'active', 'past_due', 'suspended');
create index if not exists company_subscriptions_company_idx
  on public.company_subscriptions (company_id, status, current_period_end);

create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  subscription_id uuid not null
    references public.company_subscriptions(id) on delete restrict,
  number text not null,
  period_start date not null,
  period_end date not null,
  subtotal numeric(14,2) not null check (subtotal >= 0),
  vat_rate numeric(5,2) not null default 15 check (vat_rate between 0 and 100),
  vat_amount numeric(14,2) not null check (vat_amount >= 0),
  total numeric(14,2) not null check (total >= 0),
  currency text not null default 'SAR',
  status text not null default 'issued'
    check (status in ('draft', 'issued', 'paid', 'overdue', 'void')),
  issued_at timestamptz not null default now(),
  due_date date,
  paid_at timestamptz,
  payment_method text check (payment_method in ('manual', 'bank_transfer', 'cash')),
  gateway_status text not null default 'not_connected'
    check (gateway_status = 'not_connected'),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number),
  check (period_end > period_start),
  check (status <> 'paid' or paid_at is not null)
);
-- استكمال دفاعي: إن وُجد الجدول من قبل ببنية أقدم، تُضاف الأعمدة
-- الناقصة قبل أي فهرس/سياسة/استعمال في الواجهة (بلا not null/check
-- على صفوف قائمة؛ القيود الكاملة في إنشاء الجدول الجديد فقط).
alter table public.subscription_invoices
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists company_id uuid,
  add column if not exists subscription_id uuid,
  add column if not exists number text,
  add column if not exists period_start date,
  add column if not exists period_end date,
  add column if not exists subtotal numeric,
  add column if not exists vat_rate numeric default 15,
  add column if not exists vat_amount numeric,
  add column if not exists total numeric,
  add column if not exists currency text default 'SAR',
  add column if not exists status text default 'issued',
  add column if not exists issued_at timestamptz default now(),
  add column if not exists due_date date,
  add column if not exists paid_at timestamptz,
  add column if not exists payment_method text,
  add column if not exists gateway_status text default 'not_connected',
  add column if not exists notes text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create index if not exists subscription_invoices_company_idx
  on public.subscription_invoices (company_id, status, issued_at desc);

-- الحالة الفعلية بتاريخ اليوم: تجربة/نشط تجاوزا نهايتهما منتهيان
-- حسابياً ولو لم يُحدَّث الصف بعد (لا مهمة مجدولة في هذه المرحلة).
create or replace function public.subscription_effective_status(
  p_status text, p_trial_ends_at timestamptz, p_period_end date)
returns text language sql stable as $$
  select case
    when p_status = 'trial' and p_trial_ends_at is not null
         and p_trial_ends_at < now() then 'expired'
    when p_status in ('active', 'past_due') and p_period_end < current_date
      then 'expired'
    else p_status end
$$;
revoke all on function public.subscription_effective_status(text, timestamptz, date) from public;
grant execute on function public.subscription_effective_status(text, timestamptz, date)
  to authenticated;

-- استهلاك الشركة الحالي مقابل حدود خطتها (للواجهة والمشغّلات).
create or replace function public.subscription_usage(p_company_id uuid)
returns table (
  plan_code text, status text, effective_status text,
  max_users integer, max_employees integer, max_invoices_per_period integer,
  users_count bigint, employees_count bigint, invoices_count bigint,
  trial_ends_at timestamptz, current_period_end date
) language sql stable security definer set search_path = public as $$
  select p.code, s.status,
         public.subscription_effective_status(s.status, s.trial_ends_at,
                                              s.current_period_end),
         p.max_users, p.max_employees, p.max_invoices_per_period,
         (select count(*) from public.users_companies
           where company_id = p_company_id and status = 'active'),
         (select count(*) from public.employees where company_id = p_company_id),
         (select count(*) from public.invoices
           where company_id = p_company_id
             and issue_date >= s.current_period_start
             and issue_date <= s.current_period_end),
         s.trial_ends_at, s.current_period_end
  from public.company_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.company_id = p_company_id
    and s.status in ('trial', 'active', 'past_due', 'suspended')
    and (not public.is_investor_user()
         and p_company_id in (select public.my_company_ids()))
  order by s.created_at desc limit 1
$$;
revoke all on function public.subscription_usage(uuid) from public;
grant execute on function public.subscription_usage(uuid) to authenticated;

-- فرض الحدود والحالة عند الإضافة: بلا اشتراك حي لا منع (وضع قائم)،
-- واشتراك منتهٍ فعلياً أو معلّق يمنع الإضافة الجديدة فقط.
create or replace function public.guard_subscription_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sub record;
  used bigint;
  lim integer;
  kind text := tg_argv[0];
begin
  if new.company_id is null then
    return new;
  end if;
  select s.*, p.max_users, p.max_employees, p.max_invoices_per_period,
         public.subscription_effective_status(
           s.status, s.trial_ends_at, s.current_period_end) as eff
    into sub
  from public.company_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.company_id = new.company_id
    and s.status in ('trial', 'active', 'past_due', 'suspended')
  order by s.created_at desc limit 1;
  if not found then
    return new;
  end if;
  if sub.eff not in ('trial', 'active', 'past_due') then
    raise exception 'اشتراك الشركة %: لا إضافة جديدة حتى التجديد', sub.eff;
  end if;
  if kind = 'users' then
    lim := sub.max_users;
    select count(*) into used from public.users_companies
    where company_id = new.company_id and status = 'active';
  elsif kind = 'employees' then
    lim := sub.max_employees;
    select count(*) into used from public.employees
    where company_id = new.company_id;
  else
    lim := sub.max_invoices_per_period;
    select count(*) into used from public.invoices
    where company_id = new.company_id
      and issue_date >= sub.current_period_start
      and issue_date <= sub.current_period_end;
  end if;
  if used >= lim then
    raise exception 'بلغت الشركة حد الخطة (%)؛ رقِّ الخطة قبل الإضافة', lim;
  end if;
  return new;
end $$;
revoke all on function public.guard_subscription_limit() from public;

drop trigger if exists users_companies_subscription_limit on public.users_companies;
create trigger users_companies_subscription_limit
  before insert on public.users_companies
  for each row execute function public.guard_subscription_limit('users');
drop trigger if exists employees_subscription_limit on public.employees;
create trigger employees_subscription_limit
  before insert on public.employees
  for each row execute function public.guard_subscription_limit('employees');
-- مشغّل الفواتير بعد تعبئة company_id في مرحلة 11: الترتيب الأبجدي
-- يجعل invoices_tenant_fill قبل invoices_subscription_limit.
drop trigger if exists invoices_subscription_limit on public.invoices;
create trigger invoices_subscription_limit
  before insert on public.invoices
  for each row execute function public.guard_subscription_limit('invoices');

alter table public.subscription_plans enable row level security;
alter table public.company_subscriptions enable row level security;
alter table public.subscription_invoices enable row level security;
revoke all on public.subscription_plans from public, anon;
revoke all on public.company_subscriptions from public, anon;
revoke all on public.subscription_invoices from public, anon;
grant select on public.subscription_plans to authenticated;
grant select, insert, update on public.company_subscriptions to authenticated;
grant select, insert, update on public.subscription_invoices to authenticated;

do $$
declare t text; pol record;
begin
  foreach t in array array['subscription_plans', 'company_subscriptions',
                           'subscription_invoices']
  loop
    for pol in select policyname from pg_policies
               where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
  end loop;
end $$;

-- الخطط كتالوج قراءة للمصادقين غير المستثمرين؛ تعديلها من القاعدة فقط.
create policy subscription_plans_select on public.subscription_plans
  for select to authenticated
  using (not public.is_investor_user() and is_active);
-- اشتراك وفواتير الشركة: قراءة وكتابة لأي عضو نشط فيها (عضويات قائمة قد تكون member لا owner).
create policy company_subscriptions_tenant_select on public.company_subscriptions
  for select to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()));
create policy company_subscriptions_member_insert on public.company_subscriptions
  for insert to authenticated
  with check (not public.is_investor_user()
              and public.is_company_member(company_id));
create policy company_subscriptions_member_update on public.company_subscriptions
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_member(company_id))
  with check (not public.is_investor_user()
              and public.is_company_member(company_id));
create policy subscription_invoices_tenant_select on public.subscription_invoices
  for select to authenticated
  using (not public.is_investor_user()
         and company_id in (select public.my_company_ids()));
create policy subscription_invoices_member_insert on public.subscription_invoices
  for insert to authenticated
  with check (not public.is_investor_user()
              and public.is_company_member(company_id));
create policy subscription_invoices_member_update on public.subscription_invoices
  for update to authenticated
  using (not public.is_investor_user() and public.is_company_member(company_id))
  with check (not public.is_investor_user()
              and public.is_company_member(company_id));
-- لا حذف اشتراك أو فاتورة اشتراك: إلغاء وإبطال موثقان فقط.
