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

-- RLS وحده لا يمنع مستخدماً مخولاً في شركتين من نقل صف بتغيير
-- company_id، ولا يفحص مراجع القسم الأب/المدير. هذا الحارس يغلق
-- الحالتين على مستوى القاعدة لأي عميل API (authenticated/anon).
-- تبقى أدوار الصيانة (postgres/service_role) قادرة على إصلاح صفوف
-- قديمة بلا شركة عبر SQL إداري موثق، خارج واجهة التطبيق.
CREATE OR REPLACE FUNCTION public.guard_department_job_title_company_refs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_company_id uuid := (v_new ->> 'company_id')::uuid;
  v_parent_id uuid := (v_new ->> 'parent_department_id')::uuid;
  v_manager_id uuid := (v_new ->> 'manager_id')::uuid;
  v_department_id uuid := (v_new ->> 'department_id')::uuid;
BEGIN
  -- SECURITY DEFINER يجعل current_user هو مالك الدالة، لذا يُفحص دور
  -- الجلسة الفعلي: PostgREST يضبطه authenticated/service_role، وSQL
  -- الإداري المباشر يبقيه none.
  IF current_setting('role', true) IN ('service_role', 'none') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND v_company_id IS DISTINCT FROM (to_jsonb(OLD) ->> 'company_id')::uuid THEN
    RAISE EXCEPTION 'لا يمكن نقل الصف بين الشركات بتغيير company_id'
      USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'departments' THEN
    IF v_parent_id IS NOT NULL THEN
      IF v_parent_id = (v_new ->> 'id')::uuid THEN
        RAISE EXCEPTION 'مرجع عابر للشركات أو ذاتي: parent_department_id'
          USING ERRCODE = '23514';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.departments parent
        WHERE parent.id = v_parent_id
          AND parent.company_id = v_company_id
      ) THEN
        RAISE EXCEPTION 'مرجع عابر للشركات: parent_department_id من شركة أخرى'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    IF v_manager_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.employees manager
      WHERE manager.id = v_manager_id
        AND manager.company_id = v_company_id
    ) THEN
      RAISE EXCEPTION 'مرجع عابر للشركات: manager_id من شركة أخرى'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'job_titles'
     AND v_department_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.departments department
       WHERE department.id = v_department_id
         AND department.company_id = v_company_id
     ) THEN
    RAISE EXCEPTION 'مرجع عابر للشركات: department_id من شركة أخرى'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_department_job_title_company_refs()
  FROM PUBLIC, anon, authenticated;

-- اسم zz يضمن تشغيل حارس المراجع بعد محفز تعبئة company_id التلقائية
-- (ترتيب أبجدي لمحفزات BEFORE INSERT على الجدول نفسه).
DROP TRIGGER IF EXISTS departments_zz_company_refs_guard ON public.departments;
CREATE TRIGGER departments_zz_company_refs_guard
  BEFORE INSERT OR UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.guard_department_job_title_company_refs();

DROP TRIGGER IF EXISTS job_titles_zz_company_refs_guard ON public.job_titles;
CREATE TRIGGER job_titles_zz_company_refs_guard
  BEFORE INSERT OR UPDATE ON public.job_titles
  FOR EACH ROW EXECUTE FUNCTION public.guard_department_job_title_company_refs();

COMMIT;
