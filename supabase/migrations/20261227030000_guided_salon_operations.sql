-- عمليات موجهة وصالون حلاقة 2026-12-27 (دفاعية، قابلة لإعادة التشغيل).
--
-- تنبيهات ملزمة:
--   * هذه الهجرة لا تُطبق تلقائياً؛ كتابة هذا الملف لا تعني تطبيقه على
--     أي قاعدة، والتطبيق قرار منفصل بعد مراجعة ونسخ احتياطي.
--   * البيانات المسموحة حتى الآن بيانات محاكاة فقط، موسومة is_simulation.
--   * البيانات الحقيقية ممنوعة قبل اكتمال اختبار عزل مستأجر ثانٍ
--     (docs/guided-operations-tenant-isolation-plan.md) وقبل توضيح حالة
--     نشاط/ترخيص مؤسسة دايموند ليفل من صاحبها؛ لا تفترض هذه الهجرة أن
--     النشاط بدأ ولا أن ترخيصاً صدر.
--
-- القواعد (نفس نمط 20261227010000 و20261227020000): إنشاء الناقص فقط
-- (if not exists)، بلا حذف جداول أو أعمدة أو صفوف، والأعمدة المضافة على
-- جدول قائم جزئياً قابلة للفراغ أو لها افتراضي يملأ الصفوف القائمة.
-- RLS صارمة بعضوية الشركة is_company_member(company_id) بلا سماح بـ
-- company_id فارغ، ومشغّل tenant_fill يعبئه من عضوية المستخدم قبل فحص
-- السياسة فإن لم توجد عضوية بقي فارغاً ورفضته السياسة. لا سياسة حذف
-- لأي جدول هنا: الحذف ناعم فقط (deleted_at) أو إلغاء بحالة موثقة.
-- audit_log يبقى إدراجاً وقراءة فقط، بلا تعديل ولا حذف.
--
-- ملاحظة صلاحيات: سياسات هذه الهجرة على مستوى عضوية الشركة فقط؛ تقييد
-- الأدوار داخل الشركة (كاشير/حلاق/مدير فرع) يحتاج سياسات/دوال خادمية
-- إضافية قبل أي بيانات حقيقية، وإخفاء الواجهة وحده ليس حماية.

create extension if not exists pgcrypto;

-- دوال العضوية والتعبئة (نفس تعريفات مرحلة 11 وهجرة 20261227020000؛
-- إعادة إنشاء تجعل الهجرة مكتفية ذاتياً إن غابت، ولا تغيّر سلوكاً قائماً).
create or replace function public.is_company_member(p_company_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_company_id is not null and exists (
    select 1 from public.users_companies
    where user_id = auth.uid() and company_id = p_company_id and status = 'active')
$$;
create or replace function public.my_primary_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.users_companies
  where user_id = auth.uid() and status = 'active'
  order by created_at, company_id limit 1
$$;
create or replace function public.tenant_fill_company_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then
    new.company_id := public.my_primary_company_id();
  end if;
  return new;
end $$;
revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.my_primary_company_id() from public;
revoke all on function public.tenant_fill_company_id() from public;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.my_primary_company_id() to authenticated;

-- ===== توسيع أدوار العضوية: كاشير/حلاق/مدير فرع =====
-- جدول الأدوار الفعلي في هذا المشروع هو users_companies (مرحلة 11
-- و20261227010000)، ويوجد حياً user_roles وعموده role من نوع enum
-- app_role لا يحتوي member (فشل التطبيق الأول 22P02 عند مقارنته
-- حرفياً)؛ الكتلة واعية بالنوع: عدّ بـ role::text، وتوسيع قيم
-- الـenum نفسه لعمود enum، وقيد check لعمود نصي فقط. لا يُسقط قيد
-- قائم إلا بعد
-- التأكد أن لا صفوف حالية خارج القائمة الموسعة، وإلا تُرك كما هو
-- بملاحظة بدل إفشال الهجرة أو تضييق أدوار قائمة.
do $$
declare
  allowed constant text :=
    '''owner'',''admin'',''member'',''hr'',''accountant'',''project_manager'','
    || '''employee'',''viewer'',''cashier'',''barber'',''branch_manager''';
  allowed_values constant text[] := array['owner','admin','member','hr',
    'accountant','project_manager','employee','viewer','cashier','barber',
    'branch_manager'];
  t text;
  v text;
  outside_count bigint;
  col_type text;
  col_udt text;
  col_udt_schema text;
begin
  foreach t in array array['users_companies', 'user_roles']
  loop
    if to_regclass('public.' || t) is null then
      raise notice 'role expansion: table % does not exist, skipped', t;
      continue;
    end if;
    select data_type, udt_name, udt_schema
      into col_type, col_udt, col_udt_schema
      from information_schema.columns
     where table_schema = 'public' and table_name = t
       and column_name = 'role';
    if not found then
      raise notice 'role expansion: %.role column missing, skipped', t;
      continue;
    end if;
    -- role::text دائماً: عمود enum (مثل user_roles.role من نوع app_role
    -- الذي لا يحتوي member) يفشل بمقارنة حرفية مباشرة 22P02، بينما
    -- التحويل لنص يجعل العدّ آمناً أياً كان نوع العمود.
    execute format('select count(*) from public.%I where role is not null and role::text not in (%s)',
                   t, allowed)
      into outside_count;
    if outside_count > 0 then
      raise notice 'role expansion: % has % rows with roles outside the expanded list, constraint left unchanged',
        t, outside_count;
      continue;
    end if;
    if col_type = 'USER-DEFINED' then
      -- عمود enum: الـenum نفسه هو القيد، فلا قيد check فوقه. تُضاف
      -- القيم الموسعة الناقصة إلى النوع حتى تقبل الأدوار الجديدة
      -- (cashier/barber/branch_manager وغيرها) إدراجاً فعلياً. إضافة
      -- قيمة enum لا تُستعمل في نفس المعاملة هنا، وكل إضافة محروسة
      -- باستثناء حتى لا تُفشل الهجرة إن رفضتها بيئة أقدم؛ عندها يبقى
      -- العمود على قيمه الحالية وتُنشأ جداول الصالون بعد هذه الكتلة.
      foreach v in array allowed_values
      loop
        if not exists (select 1 from pg_enum e
                       join pg_type ty on ty.oid = e.enumtypid
                       join pg_namespace n on n.oid = ty.typnamespace
                       where n.nspname = col_udt_schema
                         and ty.typname = col_udt
                         and e.enumlabel = v) then
          begin
            execute format('alter type %I.%I add value %L',
                           col_udt_schema, col_udt, v);
          exception when others then
            raise notice 'role expansion: adding enum value % to %.% skipped: %',
              v, col_udt_schema, col_udt, sqlerrm;
          end;
        end if;
      end loop;
      raise notice 'role expansion: %.role is enum %.%, values ensured, no check constraint added',
        t, col_udt_schema, col_udt;
      continue;
    end if;
    begin
      execute format('alter table public.%I drop constraint if exists %I', t, t || '_role_check');
      execute format('alter table public.%I add constraint %I check (role::text in (%s))',
                     t, t || '_role_check', allowed);
    exception when others then
      raise notice 'role expansion for % skipped: %', t, sqlerrm;
    end;
  end loop;
end $$;

-- ===== تشغيلات العمليات الموجهة =====
-- steps: مصفوفة jsonb بسجل كل خطوة، عنصرها المتوقع:
--   {"key":"...","label":"...","status":"pending|done|skipped",
--    "completed_by":"<user uuid>","completed_at":"<iso timestamp>","note":"..."}
-- summary: كائن jsonb بنتيجة التشغيل (أعداد/مبالغ/روابط كيانات) عند الإقفال.
create table if not exists public.guided_operation_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  operation_key text not null,
  title text,
  status text not null default 'in_progress'
    check (status in ('draft','in_progress','completed','cancelled','failed')),
  current_step text,
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  is_simulation boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  deleted_at timestamptz,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.guided_operation_runs
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists operation_key text,
  add column if not exists title text,
  add column if not exists status text not null default 'in_progress'
    check (status in ('draft','in_progress','completed','cancelled','failed')),
  add column if not exists current_step text,
  add column if not exists steps jsonb not null default '[]'::jsonb,
  add column if not exists summary jsonb not null default '{}'::jsonb,
  add column if not exists is_simulation boolean not null default true,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists completed_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists delete_reason text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- ===== جلسات يوم الصالون: فتح وإقفال وعدّ نقدي =====
-- expected_cash = opening_cash + مبيعات نقدية مسجلة أثناء اليوم (تحسبها
-- الواجهة/الخادم وتوثقها في summary التشغيل الموجه)، وvariance =
-- counted_cash - expected_cash عند الإقفال (قد يكون سالباً).
create table if not exists public.salon_day_sessions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  branch_name text,
  business_date date not null default current_date,
  status text not null default 'open'
    check (status in ('open','closed','cancelled')),
  opening_cash numeric(14,2) not null default 0 check (opening_cash >= 0),
  expected_cash numeric(14,2) check (expected_cash is null or expected_cash >= 0),
  counted_cash numeric(14,2) check (counted_cash is null or counted_cash >= 0),
  card_total numeric(14,2) not null default 0 check (card_total >= 0),
  variance numeric(14,2),
  opened_by uuid references auth.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz,
  close_reason text,
  is_simulation boolean not null default true,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closed_at is null or closed_at >= opened_at)
);
alter table public.salon_day_sessions
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists branch_name text,
  add column if not exists business_date date not null default current_date,
  add column if not exists status text not null default 'open'
    check (status in ('open','closed','cancelled')),
  add column if not exists opening_cash numeric(14,2) not null default 0,
  add column if not exists expected_cash numeric(14,2),
  add column if not exists counted_cash numeric(14,2),
  add column if not exists card_total numeric(14,2) not null default 0,
  add column if not exists variance numeric(14,2),
  add column if not exists opened_by uuid references auth.users(id) on delete set null,
  add column if not exists opened_at timestamptz not null default now(),
  add column if not exists closed_by uuid references auth.users(id) on delete set null,
  add column if not exists closed_at timestamptz,
  add column if not exists close_reason text,
  add column if not exists is_simulation boolean not null default true,
  add column if not exists notes text,
  add column if not exists deleted_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- ===== حجوزات الصالون وحضور بدون حجز =====
-- booking_type يفرق الحجز المسبق عن الحضور المباشر (walk_in)، وstatus
-- يتتبع الحضور والتنفيذ وعدم الحضور. customer_id/service_id بلا مفتاح
-- خارجي: لا جدول عملاء/خدمات صالون مؤكد في الهجرات، والاسم النصي هو
-- السجل حتى يُبنى جدولاهما؛ employee_id هو الحلاق المنفذ.
create table if not exists public.salon_bookings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  day_session_id uuid references public.salon_day_sessions(id) on delete set null,
  customer_id uuid,
  customer_name text not null,
  customer_phone text,
  employee_id uuid references public.employees(id) on delete restrict,
  service_id uuid,
  service_name text not null,
  scheduled_at timestamptz not null,
  duration_minutes int not null default 30 check (duration_minutes > 0),
  booking_type text not null default 'appointment'
    check (booking_type in ('appointment','walk_in')),
  status text not null default 'booked'
    check (status in ('booked','confirmed','arrived','in_service','completed','cancelled','no_show')),
  price numeric(14,2) not null default 0 check (price >= 0),
  invoice_id uuid references public.invoices(id) on delete set null,
  is_simulation boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.salon_bookings
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists day_session_id uuid references public.salon_day_sessions(id) on delete set null,
  add column if not exists customer_id uuid,
  add column if not exists customer_name text,
  add column if not exists customer_phone text,
  add column if not exists employee_id uuid references public.employees(id) on delete restrict,
  add column if not exists service_id uuid,
  add column if not exists service_name text,
  add column if not exists scheduled_at timestamptz,
  add column if not exists duration_minutes int not null default 30,
  add column if not exists booking_type text not null default 'appointment'
    check (booking_type in ('appointment','walk_in')),
  add column if not exists status text not null default 'booked'
    check (status in ('booked','confirmed','arrived','in_service','completed','cancelled','no_show')),
  add column if not exists price numeric(14,2) not null default 0,
  add column if not exists invoice_id uuid references public.invoices(id) on delete set null,
  add column if not exists is_simulation boolean not null default true,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists notes text,
  add column if not exists deleted_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- ===== عمولات الحلاقين =====
-- rate نسبة مئوية (0..100) وamount = service_amount * rate / 100 عند
-- الإنشاء؛ لا قيد مساواة صارم حتى يبقى التعديل الموثق ممكناً، والتحقق
-- الحسابي في اختبارات القبول ومراجعة الاعتماد. invoice_id اختياري لأن
-- العمولة قد تُسجل قبل إصدار الفاتورة أو لخدمة محاكاة بلا فاتورة.
create table if not exists public.salon_commissions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  invoice_id uuid references public.invoices(id) on delete set null,
  booking_id uuid references public.salon_bookings(id) on delete set null,
  day_session_id uuid references public.salon_day_sessions(id) on delete set null,
  service_amount numeric(14,2) not null default 0 check (service_amount >= 0),
  rate numeric(5,2) not null default 0 check (rate between 0 and 100),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  status text not null default 'pending'
    check (status in ('pending','approved','paid','cancelled')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  paid_at timestamptz,
  is_simulation boolean not null default true,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.salon_commissions
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists employee_id uuid references public.employees(id) on delete restrict,
  add column if not exists invoice_id uuid references public.invoices(id) on delete set null,
  add column if not exists booking_id uuid references public.salon_bookings(id) on delete set null,
  add column if not exists day_session_id uuid references public.salon_day_sessions(id) on delete set null,
  add column if not exists service_amount numeric(14,2) not null default 0,
  add column if not exists rate numeric(5,2) not null default 0,
  add column if not exists amount numeric(14,2) not null default 0,
  add column if not exists status text not null default 'pending'
    check (status in ('pending','approved','paid','cancelled')),
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists paid_at timestamptz,
  add column if not exists is_simulation boolean not null default true,
  add column if not exists notes text,
  add column if not exists deleted_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- سجل التدقيق: يُنشأ إن غاب (نفس بنية 20261227010000) ويُستكمل إن وُجد،
-- وسياساته أدناه إدراج وقراءة فقط مهما كان حاله قبل هذه الهجرة.
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete restrict,
  actor_id uuid, actor_label text, module text not null,
  entity text not null, entity_id text, action text not null,
  before_data jsonb, after_data jsonb, reason text, source text default 'web',
  created_at timestamptz not null default now()
);
alter table public.audit_log
  add column if not exists company_id uuid references public.companies(id) on delete restrict,
  add column if not exists actor_id uuid,
  add column if not exists actor_label text,
  add column if not exists module text,
  add column if not exists entity text,
  add column if not exists entity_id text,
  add column if not exists action text,
  add column if not exists before_data jsonb,
  add column if not exists after_data jsonb,
  add column if not exists reason text,
  add column if not exists source text default 'web',
  add column if not exists created_at timestamptz not null default now();

-- ===== فهارس =====
create index if not exists guided_operation_runs_company_idx
  on public.guided_operation_runs (company_id, status, created_at desc);
create index if not exists guided_operation_runs_key_idx
  on public.guided_operation_runs (company_id, operation_key, status);
create index if not exists salon_day_sessions_company_date_idx
  on public.salon_day_sessions (company_id, business_date desc, status);
create index if not exists salon_bookings_company_time_idx
  on public.salon_bookings (company_id, scheduled_at, status);
create index if not exists salon_bookings_employee_time_idx
  on public.salon_bookings (employee_id, scheduled_at);
create index if not exists salon_bookings_session_idx
  on public.salon_bookings (day_session_id, status);
create index if not exists salon_commissions_company_status_idx
  on public.salon_commissions (company_id, status, created_at desc);
create index if not exists salon_commissions_employee_idx
  on public.salon_commissions (employee_id, status);
create index if not exists salon_commissions_invoice_idx
  on public.salon_commissions (invoice_id);
create index if not exists audit_log_company_created_idx
  on public.audit_log (company_id, created_at desc);

-- جلسة يوم مفتوحة واحدة لكل شركة/فرع/تاريخ: تُحاول وتُترك بملاحظة إن
-- تعارضت مع بيانات قائمة بدل إفشال الهجرة.
do $$ begin
  create unique index if not exists salon_day_sessions_one_open_uidx
    on public.salon_day_sessions (company_id, coalesce(branch_name, ''), business_date)
    where status = 'open' and deleted_at is null;
exception when others then
  raise notice 'salon_day_sessions one-open unique index skipped: %', sqlerrm;
end $$;

-- ===== RLS صارمة بعضوية الشركة + tenant_fill، بلا سياسة حذف =====
-- تُستبدل سياسات معروفة الاسم فقط بحالة نهائية حتمية: قراءة/إدراج/
-- تحديث لعضو الشركة، ولا حذف لأحد (حذف ناعم بـ deleted_at). مشغّل
-- tenant_fill يُربط فقط إن وُجدت الدالة فعلاً (صيغة آمنة)، ولا منح
-- للمجهول anon على جداول العمليات والصالون.
do $$
declare
  t text;
  p text;
  has_fill boolean;
begin
  select exists (select 1 from pg_proc pr
                 join pg_namespace n on n.oid = pr.pronamespace
                 where n.nspname = 'public'
                   and pr.proname = 'tenant_fill_company_id')
    into has_fill;
  foreach t in array array['guided_operation_runs','salon_day_sessions',
    'salon_bookings','salon_commissions']
  loop
    execute format('alter table public.%I enable row level security', t);
    foreach p in array array[t || '_select_auth', t || '_insert_auth', t || '_update_auth',
      t || '_delete_auth', t || '_member_all', t || '_tenant_select', t || '_tenant_insert',
      t || '_tenant_update', t || '_tenant_delete',
      t || '_member_select', t || '_member_insert', t || '_member_update', t || '_member_delete']
    loop
      execute format('drop policy if exists %I on public.%I', p, t);
    end loop;
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (public.is_company_member(company_id))', t || '_member_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (public.is_company_member(company_id))', t || '_member_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (public.is_company_member(company_id)) '
      'with check (public.is_company_member(company_id))', t || '_member_update', t);
    if has_fill then
      execute format('drop trigger if exists %I on public.%I', t || '_tenant_fill', t);
      execute format(
        'create trigger %I before insert on public.%I '
        'for each row execute function public.tenant_fill_company_id()',
        t || '_tenant_fill', t);
    else
      raise notice 'tenant_fill_company_id() missing: trigger for % not created', t;
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke delete on public.%I from authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

-- ===== audit_log: إدراج وقراءة فقط =====
do $$
declare
  p text;
  has_fill boolean;
begin
  select exists (select 1 from pg_proc pr
                 join pg_namespace n on n.oid = pr.pronamespace
                 where n.nspname = 'public'
                   and pr.proname = 'tenant_fill_company_id')
    into has_fill;
  alter table public.audit_log enable row level security;
  foreach p in array array['audit_log_select_auth','audit_log_insert_auth',
    'audit_log_update_auth','audit_log_delete_auth','audit_log_member_all',
    'audit_log_tenant_select','audit_log_tenant_insert','audit_log_tenant_update',
    'audit_log_tenant_delete','audit_log_member_select','audit_log_member_insert',
    'audit_log_member_update','audit_log_member_delete',
    'audit_log_select','audit_log_insert']
  loop
    execute format('drop policy if exists %I on public.audit_log', p);
  end loop;
  if has_fill then
    drop trigger if exists audit_log_tenant_fill on public.audit_log;
    create trigger audit_log_tenant_fill before insert on public.audit_log
      for each row execute function public.tenant_fill_company_id();
  end if;
end $$;
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_company_member(company_id));
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check (public.is_company_member(company_id));
revoke all on public.audit_log from anon;
revoke update, delete on public.audit_log from authenticated;
grant select, insert on public.audit_log to authenticated;
