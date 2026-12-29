// اختبار عزل المستأجرين مرحلة 11: محاكاة منطق السياسات (عضوية،
// مستثمر محصور، نقل بين شركات، تعبئة آمنة) وفحص نصي لهجرة SQL.
import assert from "node:assert";
import fs from "node:fs";
import {
  activeCompanyIds, backfillCompanyId, canAccessTenantRow, canReadPartner,
  canAdministerCompany, canReadOwnership, canUpdateTenantRow,
  fillCompanyId, isCompanyAdmin, isInvestorOnlyAccount, primaryCompanyId,
} from "../src/components/tenant/calc.ts";

const memberships = [
  { userId: "u1", companyId: "co1", role: "owner", status: "active", createdAt: "2026-01-01" },
  { userId: "u1", companyId: "co2", role: "member", status: "active", createdAt: "2026-02-01" },
  { userId: "u2", companyId: "co1", role: "member", status: "suspended", createdAt: "2026-01-01" },
  { userId: "u3", companyId: "co2", role: "admin", status: "invited", createdAt: "2026-01-01" },
];
const staff = { userId: "u1", isInvestor: false };
const suspended = { userId: "u2", isInvestor: false };
const outsider = { userId: "u9", isInvestor: false };
const investor = {
  userId: "u5", isInvestor: true,
  investorPartnerIds: ["pa1"], investorCompanyIds: ["co1"],
};

assert.deepEqual(activeCompanyIds(memberships, "u1"), ["co1", "co2"]);
assert.deepEqual(activeCompanyIds(memberships, "u2"), []); // معلّق لا يصل
assert.deepEqual(activeCompanyIds(memberships, "u3"), []); // مدعو لم يفعّل
assert.equal(primaryCompanyId(memberships, "u1"), "co1");  // الأقدم
assert.equal(fillCompanyId(memberships, "u1", null), "co1");
assert.equal(fillCompanyId(memberships, "u1", "co2"), "co2"); // صريح يبقى
assert.equal(fillCompanyId(memberships, "u9", null), null);

// قراءة/كتابة جدول أعمال بعضوية شركة الصف فقط
assert.equal(canAccessTenantRow(staff, memberships, "co1"), true);
assert.equal(canAccessTenantRow(staff, memberships, "co2"), true);
assert.equal(canAccessTenantRow(staff, memberships, "co3"), false);
assert.equal(canAccessTenantRow(staff, memberships, null), false); // يتيم مخفي
assert.equal(canAccessTenantRow(suspended, memberships, "co1"), false);
assert.equal(canAccessTenantRow(outsider, memberships, "co1"), false);
// المستخدم ذو الربط المستثمر والعضوية النشطة يصبح حساباً ذا دورين؛
// تُطبّق عليه صلاحية الشركة نفسها فقط، ويظل المستثمر المنفرد محصوراً.
const investorMemberships = [...memberships,
  { userId: "u5", companyId: "co1", role: "owner", status: "active", createdAt: "2026-01-01" }];
const dualRole = {
  ...investor,
  isInvestor: isInvestorOnlyAccount([{ userId: "u5", status: "active" }], investorMemberships, "u5"),
};
assert.equal(dualRole.isInvestor, false);
assert.equal(canAccessTenantRow(dualRole, investorMemberships, "co1"), true);
assert.equal(canAccessTenantRow(dualRole, investorMemberships, "co3"), false);
assert.equal(canReadPartner(dualRole, investorMemberships, "co1", "pa2"), true);
assert.equal(canReadPartner(dualRole, investorMemberships, "co3", "pa2"), false);
assert.equal(isInvestorOnlyAccount([{ userId: "u5", status: "revoked" }], [], "u5"), true);
assert.equal(isInvestorOnlyAccount([{ userId: "u5", status: "revoked" }], investorMemberships, "u5"), false);
assert.equal(canReadPartner(investor, memberships, "co1", "pa1"), true);
assert.equal(canReadPartner(investor, memberships, "co1", "pa2"), false);

// لا نقل صف بين الشركات بالتحديث
assert.equal(canUpdateTenantRow(staff, memberships, "co1", "co1"), true);
assert.equal(canUpdateTenantRow(staff, memberships, "co1", "co3"), false);
assert.equal(canUpdateTenantRow(staff, memberships, "co3", "co1"), false);

// قراءة ملكية المستثمر: سجله وشركته فقط
assert.equal(canReadOwnership(investor, memberships, { companyId: "co1", partnerId: "pa1" }), true);
assert.equal(canReadOwnership(investor, memberships, { companyId: "co1", partnerId: "pa2" }), true);
assert.equal(canReadOwnership(investor, memberships, { companyId: "co2", partnerId: "pa2" }), false);
assert.equal(canReadOwnership(outsider, memberships, { companyId: "co1", partnerId: "pa1" }), false);

// إدارة الشركة للمالك/المشرف النشط فقط
assert.equal(isCompanyAdmin(memberships, "u1", "co1"), true);
assert.equal(isCompanyAdmin(memberships, "u1", "co2"), false);
assert.equal(canAdministerCompany(staff, memberships, "co1"), true);
assert.equal(canAdministerCompany(investor, investorMemberships, "co1"), false);

// تعبئة آمنة: شركة واحدة فقط
assert.equal(backfillCompanyId(null, ["co1"]), "co1");
assert.equal(backfillCompanyId(null, ["co1", "co2"]), null);
assert.equal(backfillCompanyId("co2", ["co1"]), "co2");

// فحص نصي للهجرة: عضوية ودوال وسياسات وحصر مستثمر وتعبئة مشروطة
const sql = fs.readFileSync(
  "supabase/migrations/20261226160000_tenant_isolation_phase11.sql", "utf8");
for (const needle of [
  "create table if not exists public.users_companies",
  "unique (user_id, company_id)",
  "create or replace function public.my_company_ids()",
  "create or replace function public.is_company_member(p_company_id uuid)",
  "create or replace function public.is_company_admin(p_company_id uuid)",
  "create or replace function public.my_primary_company_id()",
  "security definer set search_path = public",
  "add column company_id uuid",
  "tenant_fill_company_id",
  "companies_creator_owner",
  "guard_membership_not_investor",
  "حساب المستثمر لا يُمنح عضوية موظف",
  "_tenant_select", "_tenant_insert", "_tenant_update", "_tenant_delete",
  "company_id in (select public.my_company_ids())",
  "not public.is_investor_user()",
  "id in (select public.investor_partner_ids())",
  "id in (select public.investor_company_ids())",
  "auto_saves_own_select",
  "users_companies_select", "users_companies_insert", "users_companies_update",
  "revoke all on public.users_companies from public, anon",
]) assert.ok(sql.includes(needle), needle);
// التعبئة مشروطة بشركة واحدة لا تعبئة عمياء
assert.match(sql, /count\(\*\) from public\.companies\) = 1/);
// مشغّلا قفل القيود المرحّلة يُعطَّلان حول تعبئة company_id فقط
// ويُعاد تفعيلهما، وإلا رفضا تحديث القيود وبنودها المرحّلة
for (const needle of [
  "when 'journal_entries_v2' then 'journal_entries_v2_guard'",
  "when 'journal_lines' then 'journal_lines_guard'",
  "disable trigger %I",
  "enable trigger %I",
  "tgenabled = 'O'",
]) assert.ok(sql.includes(needle), needle);
assert.ok(sql.indexOf("disable trigger %I")
  < sql.indexOf("set company_id = $1 where company_id is null"));
assert.ok(sql.indexOf("set company_id = $1 where company_id is null")
  < sql.indexOf("enable trigger %I"));
// إعادة التفعيل عند الخطأ أيضاً قبل إعادة رفعه
assert.match(sql, /exception when others then[\s\S]*?enable trigger %I[\s\S]*?raise;/);
// لا سياسة مفتوحة للمصادقين ولا حذف عضوية/شركة/ملكية
assert.ok(!/using \(true\)/.test(sql));
assert.ok(!/create policy users_companies_delete/.test(sql));
assert.ok(!/create policy companies_\w*delete/.test(sql));
assert.ok(!/create policy ownership_events_tenant_delete/.test(sql));
// كل جدول أعمال رئيسي مدرج في قائمة العزل
for (const t of ["clients", "employees", "invoices", "journal_entries",
  "chart_of_accounts", "crm_opportunities", "payroll_runs",
  "ownership_event_lines", "company_partners", "zakat_calculations"]) {
  assert.ok(sql.includes(`('${t}',`), t);
}

console.log("test-tenant: كل الاختبارات ناجحة");
