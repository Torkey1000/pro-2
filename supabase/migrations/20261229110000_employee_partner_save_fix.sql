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
    if not exists (select 1 from pg_constraint where conname='company_partners_ownership_range') then
      alter table public.company_partners add constraint company_partners_ownership_range
        check (ownership_percentage is null or (ownership_percentage >= 0 and ownership_percentage <= 100)) not valid;
    end if;
    if not exists (select 1 from pg_constraint where conname='company_partners_share_nonnegative') then
      alter table public.company_partners add constraint company_partners_share_nonnegative
        check (share_value is null or share_value >= 0) not valid;
    end if;
  end if;
end $$;
