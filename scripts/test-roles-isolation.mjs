// مرحلة 2: أدوار تُفرض في RLS، حماية آخر مالك، منع ترقية ذاتية،
// company_id صريح، قيد مرحل لا يفك/يحذف ولا إدراج مرحل، فترة مقفلة.
import assert from "node:assert";
import fs from "node:fs";
import { defaultPermission } from "../src/components/governance/calc.ts";

// مصفوفة الحوكمة القائمة هي مرجع الأدوار
assert.equal(defaultPermission("owner", "المحاسبة", "ترحيل"), true);
assert.equal(defaultPermission("viewer", "المحاسبة", "تعديل"), false);
assert.equal(defaultPermission("viewer", "المحاسبة", "عرض"), true);
assert.equal(defaultPermission("member", "المحاسبة", "تعديل"), false);
assert.equal(defaultPermission("employee", "المحاسبة", "عرض"), false);
assert.equal(defaultPermission("hr", "الموارد البشرية", "تعديل"), true);
assert.equal(defaultPermission("hr", "المحاسبة", "تعديل"), false);
assert.equal(defaultPermission("accountant", "المحاسبة", "ترحيل"), true);
assert.equal(defaultPermission("accountant", "الرواتب", "تعديل"), false);
assert.equal(defaultPermission("project_manager", "المشاريع", "تعديل"), true);
assert.equal(defaultPermission("project_manager", "المشتريات", "تعديل"), false);
assert.equal(defaultPermission("admin", "الشركاء", "حذف ناعم"), false);

const sql = fs.readFileSync(
  "supabase/migrations/20261228100000_roles_isolation_phase2.sql", "utf8");

// دوال دور وسياسات لكل جدول أعمال، بلا حذف بيانات
for (const needle of [
  "company_role", "has_company_role", "is_company_owner",
  "_role_select", "_role_insert", "_role_update", "_role_delete",
  "guard_membership_roles", "users_companies_zz_roles_guard",
  "آخر مالك نشط للشركة محمي",
  "لا يغيّر المستخدم دوره أو حالته بنفسه",
  "لا يمنح المستخدم عضوية لنفسه",
  "منح دور المالك للمالك فقط",
  "pg_advisory_xact_lock",
  "guard_permission_grant", "لا يمنح المستخدم صلاحية لنفسه",
  "company_id صريح مطلوب: للمستخدم عضويات نشطة في أكثر من شركة",
  "period_locked_for", "guard_accounting_period",
  "إعادة فتح فترة مقفلة تحتاج سبباً موثقاً",
  "الفترة المحاسبية لا تُحذف",
  "القيد يُدرج مسودة فقط",
  "القيد المرحَّل لا يُفك إلى مسودة",
  "لا يمكن حذف قيد مرحَّل أو معكوس",
  "القيد يحتاج بندين على الأقل قبل الترحيل",
  "بنود أو حسابات القيد من شركة أخرى",
  "الفترة مقفلة: لا يُرحَّل قيد بتاريخ",
  "CLOSE-",
  "journal_entries_v2_zz_guard", "journal_lines_zz_guard",
  "company_partners_owner_delete",
  "actor_id = auth.uid()",
]) assert.ok(sql.includes(needle), needle);
assert.ok(!/delete\s+from\s+public\./i.test(sql));
assert.ok(!/drop\s+table/i.test(sql));
// لا تعبئة من أقدم عضوية بعد الآن
assert.ok(!sql.includes("my_primary_company_id()"));

// أدوار الكتابة في الهجرة: viewer/employee لا يكتبون في أي جدول،
// وmember فقط تشغيل صالون/عملاء/فواتير/مخزون، والحساسة مقيدة قراءة.
const tuples = [...sql.matchAll(
  /\('([a-z_0-9]+)',\s*(null|array\[[^\]]*\]),\s*array\[([^\]]*)\]/g)];
assert.ok(tuples.length >= 70, `جداول أدوار: ${tuples.length}`);
const memberWriteOk = new Set(["clients", "invoices", "invoice_lines",
  "invoice_payments", "stock_movements", "guided_operation_runs",
  "salon_day_sessions", "salon_bookings", "salon_commissions"]);
for (const [, table, read, write] of tuples) {
  assert.ok(!write.includes("'viewer'"), `${table}: viewer يكتب`);
  assert.ok(!write.includes("'employee'"), `${table}: employee يكتب`);
  if (write.includes("'member'")) {
    assert.ok(memberWriteOk.has(table), `${table}: member يكتب خارج الصالون`);
  }
  assert.ok(write.includes("'owner'"), `${table}: بلا مالك كاتب`);
  if (["payroll_runs", "bank_transactions", "employees",
       "zakat_calculations"].includes(table)) {
    assert.ok(read !== "null" && !read.includes("'member'")
      && !read.includes("'viewer'") && !read.includes("'employee'"),
      `${table}: قراءة حساسة مفتوحة`);
  }
}
const byTable = Object.fromEntries(tuples.map((t) => [t[1], t[3]]));
assert.ok(byTable.journal_entries_v2.includes("'accountant'")
  && !byTable.journal_entries_v2.includes("'member'"));
assert.ok(byTable.employees.includes("'hr'")
  && !byTable.employees.includes("'accountant'"));
assert.ok(byTable.role_permissions === "'owner','admin'");
assert.ok(byTable.accounting_periods.includes("'accountant'"));

// الواجهة: company_id صريح من الشركة الحالية في المسارات الحرجة
const read = (f) => fs.readFileSync(f, "utf8");
assert.ok(read("src/lib/currentCompany.ts").includes("fetchCurrentCompanyId"));
assert.ok(read("src/lib/ops.ts").includes("company_id: companyId"));
assert.ok(read("src/lib/ops.ts").includes("no_current_company"));
// مرحلة 3: قيد المالية عبر ops الذري بشركة صريحة لا إدراج محلي برقم
assert.ok(read("src/components/finance/Finance.tsx")
  .includes('from "@/lib/ops"'));
assert.ok(read("src/lib/ops.ts").includes("p_company_id: companyId"));
assert.ok(read("src/components/accounting/ledger/Ledger.tsx")
  .includes("values = { ...values, company_id: companyId }"));
for (const f of [
  "src/components/hr/EmployeeForm.tsx", "src/components/clients/ClientForm.tsx",
  "src/components/projects/ProjectForm.tsx",
  "src/components/capital/CapitalForm.tsx",
  "src/components/hr/automation/HRAutomation.tsx",
  "src/components/partners/ownership/OwnershipLedger.tsx",
  "src/components/documents/DocumentForm.tsx",
  "src/hooks/useEmployees.ts",
]) assert.ok(read(f).includes("fetchCurrentCompanyId"), f);

console.log("test-roles-isolation: كل الاختبارات ناجحة");
