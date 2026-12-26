-- الأساس المحاسبي — المرحلة م1
-- شجرة حسابات سعودية، قيود مزدوجة متوازنة، ترحيل يقفل التعديل، تصحيح بقيد عكسي.
-- جداول جديدة (v2) حتى لا تنكسر وحدة المحاسبة الحالية أثناء الانتقال.

create extension if not exists pgcrypto;

-- الشجرة موجودة أصلاً في القاعدة الحية (36 حساباً) بأعمدة account_number وparent_account_id؛
-- لا تُنشأ من جديد ولا تُزرع بذرة. نضيف فقط عمودي الاسم العربي وقابلية الترحيل.
alter table public.chart_of_accounts
  add column if not exists name_ar text,
  add column if not exists is_postable boolean not null default true;

update public.chart_of_accounts
set name_ar = account_name
where name_ar is null;

-- القابل للترحيل هو الحساب الورقي فقط: الذي لا أبناء له عبر parent_account_id.
update public.chart_of_accounts c
set is_postable = not exists (
  select 1 from public.chart_of_accounts child where child.parent_account_id = c.id
);

create index if not exists chart_of_accounts_parent_account_idx
  on public.chart_of_accounts (parent_account_id);

create sequence if not exists public.journal_entry_v2_seq;

create table if not exists public.journal_entries_v2 (
  id uuid primary key default gen_random_uuid(),
  entry_no bigint not null unique default nextval('public.journal_entry_v2_seq'),
  entry_date date not null default current_date,
  description text not null,
  status text not null default 'draft' check (status in ('draft','posted','reversed')),
  document_ref text,
  reversal_of uuid references public.journal_entries_v2(id) on delete restrict,
  reversed_by uuid references public.journal_entries_v2(id) on delete restrict,
  posted_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'posted' or posted_at is not null)
);

create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.journal_entries_v2(id) on delete restrict,
  account_id uuid not null references public.chart_of_accounts(id) on delete restrict,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  cost_center text,
  project_id uuid,
  line_description text,
  created_at timestamptz not null default now(),
  -- لا مدين ودائن معاً في بند واحد، ولا بند صفري
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);

create index if not exists journal_lines_entry_idx on public.journal_lines (entry_id);
create index if not exists journal_lines_account_idx on public.journal_lines (account_id);
create index if not exists journal_entries_v2_status_idx on public.journal_entries_v2 (status, entry_date);

-- منع ترحيل قيد غير متوازن أو بلا بنود، ومنع تعديل/حذف المرحَّل (التصحيح بعكسي فقط)
create or replace function public.guard_journal_entry_v2() returns trigger
language plpgsql as $$
declare
  total_debit numeric; total_credit numeric; line_count int;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'لا يمكن حذف قيد مرحَّل؛ التصحيح بقيد عكسي';
    end if;
    return old;
  end if;
  if old.status = 'posted' and new.status = 'posted' then
    raise exception 'القيد المرحَّل مقفل؛ التصحيح بقيد عكسي';
  end if;
  if old.status = 'reversed' then
    raise exception 'القيد المعكوس مقفل نهائياً';
  end if;
  if new.status = 'posted' and old.status = 'draft' then
    select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*)
      into total_debit, total_credit, line_count
      from public.journal_lines where entry_id = new.id;
    if line_count < 2 then
      raise exception 'القيد يحتاج بندين على الأقل';
    end if;
    if total_debit <> total_credit or total_debit = 0 then
      raise exception 'قيد غير متوازن: مدين % ودائن %', total_debit, total_credit;
    end if;
    new.posted_at := coalesce(new.posted_at, now());
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists journal_entries_v2_guard on public.journal_entries_v2;
create trigger journal_entries_v2_guard
  before update or delete on public.journal_entries_v2
  for each row execute function public.guard_journal_entry_v2();

-- بنود القيد المرحَّل/المعكوس مقفلة، والترحيل على حسابات قابلة للترحيل ونشطة فقط
create or replace function public.guard_journal_line() returns trigger
language plpgsql as $$
declare entry_status text; postable boolean; active boolean;
begin
  select status into entry_status from public.journal_entries_v2
    where id = coalesce(new.entry_id, old.entry_id);
  if entry_status <> 'draft' then
    raise exception 'بنود القيد المرحَّل مقفلة؛ التصحيح بقيد عكسي';
  end if;
  if tg_op <> 'DELETE' then
    select is_postable, is_active into postable, active
      from public.chart_of_accounts where id = new.account_id;
    if not postable or not active then
      raise exception 'الحساب غير قابل للترحيل أو غير نشط';
    end if;
    return new;
  end if;
  return old;
end $$;

drop trigger if exists journal_lines_guard on public.journal_lines;
create trigger journal_lines_guard
  before insert or update or delete on public.journal_lines
  for each row execute function public.guard_journal_line();

alter table public.chart_of_accounts enable row level security;
alter table public.journal_entries_v2 enable row level security;
alter table public.journal_lines enable row level security;

do $$
declare t text;
begin
  foreach t in array array['chart_of_accounts','journal_entries_v2','journal_lines'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select_authenticated', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_authenticated', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_authenticated', t);
  end loop;
end $$;
-- لا سياسة حذف: القيود والبنود والحسابات تبقى للتوثيق.

-- لا بذرة حسابات: الشجرة الحية القائمة (36 حساباً) هي المعتمدة وتبقى كما هي.
