-- إصلاح حفظ موظف جديد وبيانات الشركاء/رأس المال (2026-12-29).
-- employees: أعمدة نصية/تاريخية قديمة NOT NULL كانت تُفشل حفظ موظف
-- ترك حقلاً اختيارياً فارغاً (بريد/جوال/قسم/مسمى)؛ birth_date يبقى إلزامياً باتساق النموذج والاستيراد. تُخفف إلى
-- قابلة للخلو؛ الإلزام الحقيقي (اسم/هوية/مباشرة/راتب) في الواجهة.
-- لا حذف بيانات ولا جداول، وكل خطوة محروسة بوجود الجدول/العمود.
do $$
declare c text;
begin
  if to_regclass('public.employees') is not null then
    foreach c in array array['email','phone','department','position'] loop
      if exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='employees' and column_name=c) then
        execute format('alter table public.employees alter column %I drop not null', c);
      end if;
    end loop;
  end if;
  -- company_partners: ضمان عمود الشركة وفهرس بحث التعديل داخل الشركة.
  if to_regclass('public.company_partners') is not null then
    alter table public.company_partners add column if not exists company_id uuid;
    create index if not exists company_partners_company_idx
      on public.company_partners (company_id);
  end if;
end $$;

-- قيود حصص الشركاء في القاعدة لا الواجهة فقط، وصفوف قديمة بلا شركة
-- تبقى معزولة لا تُنسب تخميناً؛ تُراجع يدوياً قبل أي إلزام company_id.
do $$
begin
  if to_regclass('public.company_partners') is not null then
    if not exists (select 1 from pg_constraint
                   where conrelid='public.company_partners'::regclass
                     and conname='company_partners_ownership_range') then
      alter table public.company_partners add constraint company_partners_ownership_range
        check (ownership_percentage is null or (ownership_percentage >= 0 and ownership_percentage <= 100)) not valid;
    end if;
    if not exists (select 1 from pg_constraint
                   where conrelid='public.company_partners'::regclass
                     and conname='company_partners_share_nonnegative') then
      alter table public.company_partners add constraint company_partners_share_nonnegative
        check (share_value is null or share_value >= 0) not valid;
    end if;
    -- New writes must identify a company; existing NULL rows are preserved for
    -- explicit audit/backfill instead of being assigned to an arbitrary tenant.
    if not exists (select 1 from pg_constraint
                   where conrelid='public.company_partners'::regclass
                     and conname='company_partners_company_required') then
      alter table public.company_partners add constraint company_partners_company_required
        check (company_id is not null) not valid;
    end if;
    if not exists (select 1 from pg_constraint
                   where conrelid='public.company_partners'::regclass
                     and conname='company_partners_company_id_fkey') then
      alter table public.company_partners add constraint company_partners_company_id_fkey
        foreign key (company_id) references public.companies(id) on delete restrict not valid;
    end if;

    -- Validate on a clean staging DB, but keep the migration deployable when
    -- legacy rows need a deliberate repair; NOT VALID still protects new writes.
    if not exists (select 1 from public.company_partners where company_id is null) then
      alter table public.company_partners validate constraint company_partners_company_required;
    else
      raise notice 'company_partners has NULL company_id rows; backfill before validating company_required';
    end if;
    if not exists (select 1 from public.company_partners p
                   left join public.companies c on c.id=p.company_id
                   where p.company_id is not null and c.id is null) then
      alter table public.company_partners validate constraint company_partners_company_id_fkey;
    else
      raise notice 'company_partners has orphan company_id rows; repair before validating FK';
    end if;
    if not exists (select 1 from public.company_partners
                   where ownership_percentage is not null
                     and (ownership_percentage < 0 or ownership_percentage > 100)) then
      alter table public.company_partners validate constraint company_partners_ownership_range;
    else
      raise notice 'company_partners has out-of-range ownership; repair before validating CHECK';
    end if;
    if not exists (select 1 from public.company_partners
                   where share_value is not null and share_value < 0) then
      alter table public.company_partners validate constraint company_partners_share_nonnegative;
    else
      raise notice 'company_partners has negative share_value; repair before validating CHECK';
    end if;
  end if;
end $$;
