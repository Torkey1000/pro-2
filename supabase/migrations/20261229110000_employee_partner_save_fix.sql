-- إصلاح حفظ موظف جديد وبيانات الشركاء/رأس المال (2026-12-29).
-- employees: أعمدة نصية/تاريخية قديمة NOT NULL كانت تُفشل حفظ موظف
-- ترك حقلاً اختيارياً فارغاً (بريد/جوال/قسم/مسمى/ميلاد). تُخفف إلى
-- قابلة للخلو؛ الإلزام الحقيقي (اسم/هوية/مباشرة/راتب) في الواجهة.
-- لا حذف بيانات ولا جداول، وكل خطوة محروسة بوجود الجدول/العمود.
do $$
declare c text;
begin
  if to_regclass('public.employees') is not null then
    foreach c in array array['email','phone','department','position','birth_date'] loop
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
