import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migration = fs.readFileSync(
  "supabase/migrations/20261230010000_departments_job_titles_company_rls.sql",
  "utf8",
);

try {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;

    CREATE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;

    CREATE TABLE public.users_companies (
      user_id uuid NOT NULL,
      company_id uuid NOT NULL,
      role text,
      status text NOT NULL DEFAULT 'active'
    );
    CREATE TABLE public.investor_links (user_id uuid NOT NULL);
    CREATE TABLE public.employees (
      id uuid PRIMARY KEY,
      company_id uuid
    );
    CREATE TABLE public.departments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid,
      name text NOT NULL,
      parent_department_id uuid,
      manager_id uuid
    );
    CREATE TABLE public.job_titles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid,
      department_id uuid,
      title text NOT NULL
    );

    CREATE FUNCTION public.is_company_member(p_company_id uuid)
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = public AS $$
        SELECT p_company_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.users_companies
          WHERE user_id = auth.uid()
            AND company_id = p_company_id
            AND status = 'active'
        )
      $$;
    CREATE FUNCTION public.has_company_role(p_company_id uuid, p_roles text[])
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = public AS $$
        SELECT p_company_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.users_companies
          WHERE user_id = auth.uid()
            AND company_id = p_company_id
            AND status = 'active'
            AND role = ANY (p_roles)
        )
      $$;
    CREATE FUNCTION public.is_investor_user()
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = public AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.investor_links WHERE user_id = auth.uid()
        ) AND NOT EXISTS (
          SELECT 1 FROM public.users_companies
          WHERE user_id = auth.uid() AND status = 'active'
        )
      $$;
    CREATE FUNCTION public.tenant_fill_company_id()
    RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = public AS $$
      DECLARE v_count integer; v_company uuid;
      BEGIN
        IF NEW.company_id IS NOT NULL OR auth.uid() IS NULL THEN
          RETURN NEW;
        END IF;
        SELECT count(*), min(company_id::text)::uuid
          INTO v_count, v_company
          FROM public.users_companies
          WHERE user_id = auth.uid() AND status = 'active';
        IF v_count = 1 THEN
          NEW.company_id := v_company;
        ELSIF v_count > 1 THEN
          RAISE EXCEPTION 'company_id صريح مطلوب: عضويات نشطة متعددة';
        END IF;
        RETURN NEW;
      END
      $$;

    REVOKE ALL ON FUNCTION public.is_company_member(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.has_company_role(uuid, text[]) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.is_investor_user() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.is_company_member(uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.has_company_role(uuid, text[]) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.is_investor_user() TO authenticated;

    INSERT INTO public.users_companies (user_id, company_id, role, status) VALUES
      ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'owner', 'active'),
      ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'hr', 'active'),
      ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'viewer', 'active'),
      ('30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 'owner', 'active'),
      ('30000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', 'hr', 'suspended'),
      ('30000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', 'admin', 'active'),
      ('30000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000001', 'hr', 'active'),
      ('30000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000002', 'hr', 'active');
    INSERT INTO public.investor_links (user_id)
      VALUES ('30000000-0000-4000-8000-000000000006');

    INSERT INTO public.employees (id, company_id) VALUES
      ('44000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
      ('44000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002');
    INSERT INTO public.departments (id, company_id, name) VALUES
      ('11000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Dept A'),
      ('11000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Dept B'),
      ('11000000-0000-4000-8000-000000000003', NULL, 'Unassigned');
    INSERT INTO public.job_titles (id, company_id, department_id, title) VALUES
      ('22000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'Title A'),
      ('22000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000002', 'Title B'),
      ('22000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', 'Legacy cross-company title');
  `);

  await db.exec(migration);
  await db.exec(migration); // Migration is intentionally re-runnable.

  const user = {
    ownerA: "30000000-0000-4000-8000-000000000001",
    hrA: "30000000-0000-4000-8000-000000000002",
    viewerA: "30000000-0000-4000-8000-000000000003",
    ownerB: "30000000-0000-4000-8000-000000000004",
    noMembership: "30000000-0000-4000-8000-000000000005",
    investor: "30000000-0000-4000-8000-000000000006",
    suspended: "30000000-0000-4000-8000-000000000007",
    adminA: "30000000-0000-4000-8000-000000000008",
    hrBoth: "30000000-0000-4000-8000-000000000009",
  };
  const companyA = "10000000-0000-4000-8000-000000000001";
  const companyB = "10000000-0000-4000-8000-000000000002";
  const deptA = "11000000-0000-4000-8000-000000000001";
  const deptB = "11000000-0000-4000-8000-000000000002";
  const titleA = "22000000-0000-4000-8000-000000000001";
  const titleB = "22000000-0000-4000-8000-000000000002";
  const crossTitle = "22000000-0000-4000-8000-000000000003";
  const employeeA = "44000000-0000-4000-8000-000000000001";
  const employeeB = "44000000-0000-4000-8000-000000000002";

  async function asUser(userId, operation) {
    await db.exec("BEGIN");
    try {
      await db.exec("SET LOCAL ROLE authenticated");
      await db.query(
        "SELECT set_config('request.jwt.claim.sub', $1, true)",
        [userId],
      );
      const result = await operation();
      await db.exec("ROLLBACK");
      return result;
    } catch (error) {
      await db.exec("ROLLBACK");
      throw error;
    }
  }

  async function visibleCount(userId, table) {
    const result = await asUser(userId, () => db.query(`SELECT id FROM public.${table}`));
    return result.rows.length;
  }

  assert.equal(await visibleCount(user.ownerA, "departments"), 1, "owner A sees only A department");
  assert.equal(await visibleCount(user.hrA, "departments"), 1, "HR A sees only A department");
  assert.equal(await visibleCount(user.viewerA, "departments"), 1, "viewer A retains read access inside A");
  assert.equal(await visibleCount(user.ownerB, "departments"), 1, "owner B sees only B department");
  assert.equal(await visibleCount(user.noMembership, "departments"), 0, "no membership sees no departments");
  assert.equal(await visibleCount(user.investor, "departments"), 0, "investor-only user sees no departments");
  assert.equal(await visibleCount(user.suspended, "departments"), 0, "suspended membership sees no departments");
  assert.equal(await visibleCount(user.hrA, "job_titles"), 1, "HR A sees only valid A title");
  assert.equal(await visibleCount(user.ownerB, "job_titles"), 1, "owner B sees only valid B title");
  assert.equal(await visibleCount(user.viewerA, "job_titles"), 1, "viewer A retains valid same-company title read");

  const ownerWrite = await asUser(user.ownerA, () => db.query(
    "INSERT INTO public.departments (company_id, name) VALUES ($1, 'owner A') RETURNING company_id",
    [companyA],
  ));
  assert.equal(ownerWrite.rows[0].company_id, companyA, "owner can manage own company department");
  const adminWrite = await asUser(user.adminA, () => db.query(
    "INSERT INTO public.departments (company_id, name) VALUES ($1, 'admin A') RETURNING company_id",
    [companyA],
  ));
  assert.equal(adminWrite.rows[0].company_id, companyA, "admin can manage own company department");
  const hrTitleWrite = await asUser(user.hrA, () => db.query(
    "INSERT INTO public.job_titles (company_id, department_id, title) VALUES ($1, $2, 'HR title A') RETURNING company_id",
    [companyA, deptA],
  ));
  assert.equal(hrTitleWrite.rows[0].company_id, companyA, "HR can manage own company title");

  const knownOtherCompanyDepartment = await asUser(user.hrA, () =>
    db.query("SELECT id FROM public.departments WHERE id = $1", [deptB]));
  assert.equal(knownOtherCompanyDepartment.rows.length, 0, "known B id is hidden from A");
  const knownOtherCompanyTitle = await asUser(user.hrA, () =>
    db.query("SELECT id FROM public.job_titles WHERE id = $1", [titleB]));
  assert.equal(knownOtherCompanyTitle.rows.length, 0, "known B title id is hidden from A");
  const mismatchedTitle = await asUser(user.hrA, () =>
    db.query("SELECT id FROM public.job_titles WHERE id = $1", [crossTitle]));
  assert.equal(mismatchedTitle.rows.length, 0, "A title linked to B department is hidden");

  await assert.rejects(
    asUser(user.hrA, () => db.query(
      "INSERT INTO public.departments (company_id, name) VALUES ($1, 'forbidden B')",
      [companyB],
    )),
    /row-level security policy/i,
    "HR A cannot insert a B department",
  );
  await assert.rejects(
    asUser(user.viewerA, () => db.query(
      "INSERT INTO public.departments (company_id, name) VALUES ($1, 'viewer write')",
      [companyA],
    )),
    /row-level security policy/i,
    "viewer keeps read-only access",
  );
  await assert.rejects(
    asUser(user.hrA, () => db.query(
      "INSERT INTO public.job_titles (company_id, department_id, title) VALUES ($1, $2, 'cross link')",
      [companyA, deptB],
    )),
    /مرجع عابر للشركات: department_id|row-level security policy/i,
    "HR A cannot attach a title to B department",
  );
  await assert.rejects(
    asUser(user.hrA, () => db.query(
      "UPDATE public.departments SET company_id = $1 WHERE id = $2",
      [companyB, deptA],
    )),
    /لا يمكن نقل الصف بين الشركات|row-level security policy/i,
    "HR A cannot move an A row into B",
  );

  const autofilled = await asUser(user.hrA, () => db.query(
    "INSERT INTO public.departments (name) VALUES ('autofilled A') RETURNING company_id",
  ));
  assert.equal(autofilled.rows[0].company_id, companyA, "single-company insert is auto-scoped");
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "INSERT INTO public.departments (name) VALUES ('ambiguous company')",
    )),
    /company_id صريح مطلوب/i,
    "multi-company insert requires explicit company_id",
  );
  const explicitMultiCompany = await asUser(user.hrBoth, () => db.query(
    "INSERT INTO public.departments (company_id, name) VALUES ($1, 'explicit A') RETURNING company_id",
    [companyA],
  ));
  assert.equal(explicitMultiCompany.rows[0].company_id, companyA, "multi-company HR may write to explicitly selected company");
  assert.equal(await visibleCount(user.adminA, "departments"), 1, "admin retains own-company read");

  // مخول في الشركتين: النقل بتغيير company_id مرفوض رغم التخويل المزدوج.
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "UPDATE public.departments SET company_id = $1 WHERE id = $2",
      [companyB, deptA],
    )),
    /لا يمكن نقل الصف بين الشركات/i,
    "dual-company HR cannot move a department A->B",
  );
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "UPDATE public.job_titles SET company_id = $1, department_id = $2 WHERE id = $3",
      [companyB, deptB, titleA],
    )),
    /لا يمكن نقل الصف بين الشركات/i,
    "dual-company HR cannot move a job title A->B",
  );

  // مراجع عابرة للشركات: إنشاء وتحديث، للقسم الأب والمدير وقسم المسمى.
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "INSERT INTO public.departments (company_id, name, parent_department_id) VALUES ($1, 'cross parent', $2)",
      [companyA, deptB],
    )),
    /مرجع عابر للشركات: parent_department_id/i,
    "insert with B parent department is rejected",
  );
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "UPDATE public.departments SET parent_department_id = $1 WHERE id = $2",
      [deptB, deptA],
    )),
    /مرجع عابر للشركات: parent_department_id/i,
    "update to B parent department is rejected",
  );
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "INSERT INTO public.departments (company_id, name, manager_id) VALUES ($1, 'cross manager', $2)",
      [companyA, employeeB],
    )),
    /مرجع عابر للشركات: manager_id/i,
    "insert with B manager is rejected",
  );
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "UPDATE public.departments SET manager_id = $1 WHERE id = $2",
      [employeeB, deptA],
    )),
    /مرجع عابر للشركات: manager_id/i,
    "update to B manager is rejected",
  );
  await assert.rejects(
    asUser(user.hrBoth, () => db.query(
      "UPDATE public.job_titles SET department_id = $1 WHERE id = $2",
      [deptB, titleA],
    )),
    /مرجع عابر للشركات: department_id|row-level security policy/i,
    "update title to B department is rejected",
  );

  // مراجع نفس الشركة ما زالت تعمل إنشاءً وتحديثاً.
  const validRefs = await asUser(user.hrBoth, () => db.query(
    "INSERT INTO public.departments (company_id, name, parent_department_id, manager_id) VALUES ($1, 'valid refs', $2, $3) RETURNING company_id",
    [companyA, deptA, employeeA],
  ));
  assert.equal(validRefs.rows[0].company_id, companyA, "same-company parent and manager insert succeeds");
  const validRefUpdate = await asUser(user.hrBoth, () => db.query(
    "UPDATE public.departments SET manager_id = $1 WHERE id = $2 RETURNING manager_id",
    [employeeA, deptA],
  ));
  assert.equal(validRefUpdate.rows[0].manager_id, employeeA, "same-company manager update succeeds");

  await assert.rejects(
    (async () => {
      await db.exec("BEGIN");
      await db.exec("SET LOCAL ROLE anon");
      try {
        return await db.query("SELECT id FROM public.departments");
      } finally {
        await db.exec("ROLLBACK");
      }
    })(),
    /permission denied/i,
    "anon has no table grants",
  );

  console.log("test-department-job-title-rls: PostgreSQL RLS company/role regression checks passed");
} finally {
  await db.close();
}
