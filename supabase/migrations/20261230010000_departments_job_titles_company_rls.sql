-- عزل departments وjob_titles بحسب company_id والعضوية النشطة.
-- يُسقط سياسات USING(true) وis_hr_staff العامة قبل إنشاء بدائل محددة بالشركة.
-- يعتمد على دوال is_company_member/has_company_role/is_investor_user/
-- tenant_fill_company_id المنشأة في migrations السابقة.
BEGIN;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_titles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_select_departments ON public.departments;
DROP POLICY IF EXISTS departments_manage ON public.departments;
DROP POLICY IF EXISTS departments_company_member_read ON public.departments;
DROP POLICY IF EXISTS departments_company_hr_manage ON public.departments;

DROP POLICY IF EXISTS auth_select_job_titles ON public.job_titles;
DROP POLICY IF EXISTS job_titles_manage ON public.job_titles;
DROP POLICY IF EXISTS job_titles_company_member_read ON public.job_titles;
DROP POLICY IF EXISTS job_titles_company_hr_manage ON public.job_titles;

-- RLS لا يحمي TRUNCATE أو امتيازات trigger؛ لا يحتاجهما عميل التطبيق.
-- الخدمة الإدارية تحتفظ بامتيازاتها الموجودة وتتجاوز RLS كما هو متوقع.
REVOKE ALL PRIVILEGES ON TABLE public.departments
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.job_titles
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.departments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.job_titles TO authenticated;

-- العضو النشط في الشركة يقرأ بيانات شركته فقط، بما يحافظ على وصول
-- الأدوار التشغيلية/المشاهدة الحالي داخل الشركة دون كشف شركات أخرى.
CREATE POLICY departments_company_member_read
  ON public.departments FOR SELECT TO authenticated
  USING (
    NOT public.is_investor_user()
    AND public.is_company_member(company_id)
  );

-- إدارة الموارد البشرية/المالك/المشرف محصورة في الشركة نفسها.
CREATE POLICY departments_company_hr_manage
  ON public.departments FOR ALL TO authenticated
  USING (
    NOT public.is_investor_user()
    AND public.has_company_role(company_id, ARRAY['owner', 'admin', 'hr']::text[])
  )
  WITH CHECK (
    NOT public.is_investor_user()
    AND public.has_company_role(company_id, ARRAY['owner', 'admin', 'hr']::text[])
  );

CREATE POLICY job_titles_company_member_read
  ON public.job_titles FOR SELECT TO authenticated
  USING (
    NOT public.is_investor_user()
    AND public.is_company_member(company_id)
    AND (
      department_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.departments d
        WHERE d.id = job_titles.department_id
          AND d.company_id = job_titles.company_id
      )
    )
  );

CREATE POLICY job_titles_company_hr_manage
  ON public.job_titles FOR ALL TO authenticated
  USING (
    NOT public.is_investor_user()
    AND public.has_company_role(company_id, ARRAY['owner', 'admin', 'hr']::text[])
    AND (
      department_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.departments d
        WHERE d.id = job_titles.department_id
          AND d.company_id = job_titles.company_id
      )
    )
  )
  WITH CHECK (
    NOT public.is_investor_user()
    AND public.has_company_role(company_id, ARRAY['owner', 'admin', 'hr']::text[])
    AND (
      department_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.departments d
        WHERE d.id = job_titles.department_id
          AND d.company_id = job_titles.company_id
      )
    )
  );

-- تبقى الإدخالات القديمة متوافقة لمستخدم ذي شركة نشطة واحدة؛ تعدد
-- الشركات يتطلب company_id صريحاً، ولا تُنسب صفوف null لأي شركة للقراءة.
DROP TRIGGER IF EXISTS departments_company_id_autofill ON public.departments;
CREATE TRIGGER departments_company_id_autofill
  BEFORE INSERT ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.tenant_fill_company_id();

DROP TRIGGER IF EXISTS job_titles_company_id_autofill ON public.job_titles;
CREATE TRIGGER job_titles_company_id_autofill
  BEFORE INSERT ON public.job_titles
  FOR EACH ROW EXECUTE FUNCTION public.tenant_fill_company_id();

COMMIT;
