// اختبار حدود الاتفاقية الديناميكية والاستحقاقات: منتج واحد لكل
// الشركات، اختلاف العدد والأقسام والميزات بالاتفاقية، دايموند ليفل
// بحدود إعداد محاكاة وعين باستحقاق كامل، عزل مستأجرين، وفحص نصي
// لهجرة SQL. أرقام دايموند هنا بيانات محاكاة للاختبار لا ثوابت كود.
import assert from "node:assert";
import fs from "node:fs";
import {
  MODULE_KEYS, agreementFromApprovedRequest, canAddWithinAgreement,
  canTransitionChangeRequest, countActiveEmployees, countLoginUsers,
  effectiveAgreement, evaluateAgreement, filterNavGroups,
  isFeatureEnabled, resolveEntitlements, transitionChangeRequest,
  usageMeter, validateChangeRequest,
} from "../src/components/billing/agreementLimits.ts";

const today = "2026-12-27";
const DIAMOND = "company-diamond-sim";
const AIN = "company-ain-sim";

// عدّاد وتنبيه قبل الحد 80/90/100 ومنع التجاوز وبلا حد وغير متاح
assert.deepEqual(
  [usageMeter("activeEmployees", 3, 4).percent,
   usageMeter("activeEmployees", 3, 4).level,
   usageMeter("activeEmployees", 3, 4).thresholdReached],
  [75, "ok", null]);
assert.equal(usageMeter("activeEmployees", 4, 5).level, "warning"); // 80%
assert.equal(usageMeter("activeEmployees", 9, 10).level, "critical"); // 90%
const full = usageMeter("activeEmployees", 4, 4);
assert.deepEqual([full.level, full.canAdd, full.remaining], ["full", false, 0]);
assert.equal(usageMeter("loginUsers", 99, null).level, "unlimited");
assert.equal(usageMeter("branches", null, 1).level, "unknown");

// اتفاقية دايموند محاكاة: مستخدم مالك واحد وحتى 4 موظفين وفرع واحد
const diamondAgreement = {
  companyId: DIAMOND,
  limits: { maxLoginUsers: 1, maxActiveEmployees: 4, maxBranches: 1 },
  effectiveFrom: "2026-12-27", effectiveTo: null, status: "active",
};
// اتفاقية عين الداخلية: بلا حدود عدد واستحقاق كامل
const ainAgreement = {
  companyId: AIN,
  limits: { maxLoginUsers: null, maxActiveEmployees: null, maxBranches: null },
  effectiveFrom: "2026-12-27", effectiveTo: null, status: "active",
  fullAccess: true,
};

let ev = evaluateAgreement([diamondAgreement],
  { loginUsers: 1, activeEmployees: 4, branches: 1 }, today);
assert.equal(canAddWithinAgreement(ev, "loginUsers").allowed, false);
assert.equal(canAddWithinAgreement(ev, "activeEmployees").reason, "limit_reached");
assert.equal(canAddWithinAgreement(ev, "branches").allowed, false);
ev = evaluateAgreement([diamondAgreement],
  { loginUsers: 1, activeEmployees: 3, branches: 0 }, today);
assert.equal(canAddWithinAgreement(ev, "activeEmployees").allowed, true);
assert.equal(canAddWithinAgreement(ev, "activeEmployees", 2).allowed, false);

// الموظف المؤرشف/المنتهي لا يحسب نشطاً ولا يحذف تاريخه فيحرر مقعداً
const diamondEmployees = [
  { company_id: DIAMOND, name: "أ" },
  { company_id: DIAMOND, name: "ب", status: "active" },
  { company_id: DIAMOND, name: "ج", status: "on_leave" },
  { company_id: DIAMOND, name: "د", status: "archived" },
  { company_id: DIAMOND, name: "هـ", employment_status: "terminated" },
  { company_id: DIAMOND, name: "و", archived_at: "2026-12-01" },
  { company_id: AIN, name: "ز", status: "active" },
];
assert.equal(countActiveEmployees(
  diamondEmployees.filter((e) => e.company_id === DIAMOND)), 3);
assert.equal(diamondEmployees.length, 7); // لا حذف تاريخ
assert.equal(countLoginUsers([
  { status: "active" }, { status: "suspended" }, {},
]), 2);

// بلا اتفاقية لا منع قائم، ومنتهية تمنع، ومستقبلية وحدها لا تمنع
assert.equal(evaluateAgreement([], { loginUsers: 9, activeEmployees: 9,
  branches: 9 }, today).reason, "no_agreement");
const ended = { ...diamondAgreement, effectiveTo: "2026-12-26" };
ev = evaluateAgreement([ended], { loginUsers: 0, activeEmployees: 0,
  branches: 0 }, today);
assert.deepEqual([ev.reason, canAddWithinAgreement(ev, "activeEmployees").allowed],
  ["agreement_ended", false]);
const future = { ...diamondAgreement, effectiveFrom: "2027-01-01" };
assert.equal(evaluateAgreement([future], { loginUsers: 0,
  activeEmployees: 0, branches: 0 }, today).reason, "not_yet_effective");
assert.equal(effectiveAgreement([ended, diamondAgreement], today),
  diamondAgreement);

// استحقاقات: قسم مغلق عند دايموند مفتوح عند عين، وعزل الصفوف
const entitlements = [
  { companyId: DIAMOND, moduleKey: "salon", featureKey: null, enabled: true },
  { companyId: DIAMOND, moduleKey: "hr", featureKey: null, enabled: true },
  { companyId: DIAMOND, moduleKey: "inventory", featureKey: null, enabled: false },
  { companyId: DIAMOND, moduleKey: "salon", featureKey: "commissions",
    enabled: false },
  { companyId: AIN, moduleKey: "inventory", featureKey: null, enabled: false },
];
const diamondEnt = resolveEntitlements(entitlements, DIAMOND, today);
assert.equal(diamondEnt.configured, true);
assert.equal(diamondEnt.modules.salon, true);
assert.equal(diamondEnt.modules.inventory, false); // مغلق عند دايموند
assert.equal(diamondEnt.modules.crm, true); // بلا إغلاق صريح = مفتوح؛ صف الصالون لا يغلق البقية
assert.equal(diamondEnt.modules.dashboard, true); // أساسي
assert.equal(diamondEnt.modules.billing, true); // أساسي
const ainEnt = resolveEntitlements(entitlements, AIN, today,
  ainAgreement.fullAccess);
assert.ok(MODULE_KEYS.every((k) => ainEnt.modules[k])); // عين كامل
assert.equal(ainEnt.modules.inventory, true); // مفتوح عند عين
assert.equal(isFeatureEnabled(entitlements, DIAMOND, "salon",
  "commissions", today), false);
assert.equal(isFeatureEnabled(entitlements, DIAMOND, "salon",
  "bookings", today), false); // ميزات مهيأة: المفعَّلة صراحة فقط
assert.equal(isFeatureEnabled(entitlements, AIN, "salon",
  "commissions", today, true), true); // كل خاصية عند عين
// بلا إعدادات: لا إخفاء (تدهور صادق قبل الهجرة/التسجيل)
const unconfigured = resolveEntitlements([], DIAMOND, today);
assert.equal(unconfigured.configured, false);
assert.ok(MODULE_KEYS.every((k) => unconfigured.modules[k]));

// فلترة تنقل محاكاة بنفس الكود للمستأجرين
const groups = [{ title: "الأعمال", items: [
  { href: "/salon" }, { href: "/inventory" }, { href: "/crm" }] },
  { title: "الشركة", items: [{ href: "/hr" }, { href: "/billing" }] }];
assert.deepEqual(filterNavGroups(groups, diamondEnt)
  .flatMap((g) => g.items.map((i) => i.href)),
  ["/salon", "/crm", "/hr", "/billing"]);
assert.deepEqual(filterNavGroups(groups, ainEnt)
  .flatMap((g) => g.items.map((i) => i.href)),
  ["/salon", "/inventory", "/crm", "/hr", "/billing"]);
assert.equal(filterNavGroups(groups, unconfigured), groups);

// عزل بيانات محاكاة: صفوف مختلطة لا تتسرب بين المستأجرين
const rows = [
  { company_id: DIAMOND, module: "inventory", secret: "diamond-only" },
  { company_id: AIN, module: "inventory", secret: "ain-only" },
];
const visibleTo = (cid, ent) => rows.filter((r) =>
  r.company_id === cid && ent.modules[r.module]);
assert.deepEqual(visibleTo(DIAMOND, diamondEnt), []); // مغلق + عزل
assert.deepEqual(visibleTo(AIN, ainEnt).map((r) => r.secret), ["ain-only"]);

// مسار تعديل اتفاقية باعتماد: مسودة ← مقدم ← مرفوض بسبب/معتمد
assert.deepEqual(validateChangeRequest(
  { maxLoginUsers: 2, maxActiveEmployees: 8, maxBranches: 2 }, "نمو",
  { loginUsers: 1, activeEmployees: 4, branches: 1 }), []);
assert.ok(validateChangeRequest(
  { maxLoginUsers: 0, maxActiveEmployees: 8, maxBranches: 2 }, "")
  .includes("invalid_limit"));
assert.ok(validateChangeRequest(
  { maxLoginUsers: 2, maxActiveEmployees: 3, maxBranches: 2 }, "نمو",
  { loginUsers: 1, activeEmployees: 4, branches: 1 })
  .includes("below_current_usage"));
let req = {
  companyId: DIAMOND, requested: { maxLoginUsers: 2,
    maxActiveEmployees: 8, maxBranches: 2 },
  reason: "توسع", status: "draft",
  requestedEntitlements: [{ moduleKey: "inventory", featureKey: null,
    enabled: true }],
};
assert.equal(canTransitionChangeRequest("draft", "approved"), false);
req = transitionChangeRequest(req, "submitted", { at: "2026-12-27T00:00:00Z" }).request;
assert.equal(req.status, "submitted");
assert.equal(transitionChangeRequest(req, "rejected", {}).error,
  "decision_reason_required");
const rejected = transitionChangeRequest(req, "rejected",
  { actorId: "approver", decisionReason: "خارج الاتفاقية" }).request;
assert.deepEqual([rejected.status, rejected.decisionReason],
  ["rejected", "خارج الاتفاقية"]);
assert.equal(transitionChangeRequest(req, "approved", {}).error,
  "approver_required");
const approved = transitionChangeRequest(req, "approved",
  { actorId: "approver", at: "2026-12-27T01:00:00Z" }).request;
const newAgreement = agreementFromApprovedRequest(approved, today);
assert.deepEqual([newAgreement.limits.maxActiveEmployees,
  newAgreement.status, newAgreement.approvedBy], [8, "active", "approver"]);

// لا حد عام ثابت ولا سعر في المنطق النقي
const pure = fs.readFileSync(
  "src/components/billing/agreementLimits.ts", "utf8");
assert.ok(!/maxActiveEmployees:\s*\d/.test(pure));
assert.ok(!/price|سعر|SAR|ريال/i.test(pure.replace(/لا سعر هنا.*/, "")));

// فحص نصي للهجرة: جداول وRLS وإنفاذ خادمي وبذرة عين بالاسم
const sql = fs.readFileSync(
  "supabase/migrations/20261227050000_agreement_limits.sql", "utf8");
for (const needle of [
  "create table if not exists public.company_agreements",
  "create table if not exists public.agreement_change_requests",
  "create table if not exists public.company_entitlements",
  "max_login_users", "max_active_employees", "max_branches",
  "effective_from", "effective_to", "approved_by", "approved_at",
  "full_access", "module_key", "feature_key", "enabled",
  "requested_entitlements",
  "check (status in ('draft', 'submitted', 'approved', 'rejected'))",
  "company_id uuid not null",
  "guard_agreement_limit", "pg_advisory_xact_lock",
  "users_companies_zz_agreement_limit", "employees_zz_agreement_limit",
  "agreement_count_active_employees", "agreement_count_login_users",
  "company_module_enabled", "company_feature_enabled",
  "as restrictive", "_entitlement_gate",
  "approve_agreement_change_request", "reject_agreement_change_request",
  "from public, anon, authenticated",
  "company_id in (select public.my_company_ids())",
  "public.is_company_member(company_id)",
  "not public.is_investor_user()",
  "revoke all on public.company_agreements from public, anon, authenticated",
  "revoke all on public.company_entitlements from public, anon, authenticated",
  "عين المتكاملة", "النظام بالكامل مفتوح لتجربة كل ميزة وخاصية",
  "to_regclass('public.employees')", "information_schema.columns",
  // بوابة الاستحقاق على company_id uuid فقط وباستثناء لكل جدول
  "data_type = 'uuid'", "entitlement gate for % skipped",
]) assert.ok(sql.includes(needle), needle);
// لا حذف ولا سياسة مفتوحة ولا إنشاء مستأجر ولا سعر بذرة
assert.ok(!/create policy \w+_delete/.test(sql));
assert.ok(!/using \(true\)/.test(sql));
assert.ok(!/insert into public\.companies/i.test(sql));
assert.ok(!/delete from public\.(employees|company_agreements|company_entitlements)/i
  .test(sql));

// الواجهة والتنقل يقرآن الاستحقاقات ويتدهوران بصدق
const billing = fs.readFileSync("src/components/billing/Billing.tsx", "utf8");
for (const needle of ["company_agreements", "agreement_change_requests",
  "company_entitlements", "agreementMissing", "countActiveEmployees",
  "طلب تعديل الاتفاقية"]) assert.ok(billing.includes(needle), needle);
const layout = fs.readFileSync("src/components/AppLayout.tsx", "utf8");
for (const needle of ["company_entitlements", "filterNavGroups",
  "setEntitlements(null)"]) assert.ok(layout.includes(needle), needle);

console.log("test-agreement-limits: كل الاختبارات ناجحة");
