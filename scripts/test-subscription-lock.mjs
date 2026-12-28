// مرحلة 1: قفل خادمي اشتراك/تجربة — لا تفعيل/سداد ذاتي، لا شركة
// مباشرة بلا اتفاقية، استحقاقات موحدة، انتهاء/إيقاف قراءة وتصدير فقط.
import assert from "node:assert";
import fs from "node:fs";
import {
  MODULE_KEYS, canAddWithinAgreement, evaluateAgreement,
  isFeatureEnabled, resolveEntitlements,
} from "../src/components/billing/agreementLimits.ts";

const today = "2026-12-28";
const usage = { loginUsers: 0, activeEmployees: 0, branches: 0 };
const agr = (over = {}) => ({
  companyId: "c1",
  limits: { maxLoginUsers: 3, maxActiveEmployees: 10, maxBranches: 1 },
  effectiveFrom: "2026-12-01", effectiveTo: "2027-01-01",
  status: "active", ...over,
});

// لا اتفاقية/مستقبلية/منتهية/معلقة: لا إضافة (قراءة وتصدير فقط)
for (const list of [[], [agr({ effectiveFrom: "2027-02-01" })],
  [agr({ effectiveTo: "2026-12-27" })], [agr({ status: "suspended" })]]) {
  const ev = evaluateAgreement(list, usage, today);
  assert.equal(canAddWithinAgreement(ev, "activeEmployees").allowed, false);
  assert.equal(ev.meters.activeEmployees.canAdd, false);
}
assert.equal(canAddWithinAgreement(
  evaluateAgreement([agr()], usage, today), "activeEmployees").allowed, true);

// دلالة الغياب واحدة: غائب مفتوح، إغلاق صريح يغلق، salon لغير الصالون
// مغلق ولو full_access، والأساسيان مفتوحان دائماً
const rows = [
  { companyId: "c1", moduleKey: "salon", featureKey: null, enabled: false },
  { companyId: "c1", moduleKey: "inventory", featureKey: null, enabled: false },
  { companyId: "c1", moduleKey: "dashboard", featureKey: null, enabled: false },
];
const ent = resolveEntitlements(rows, "c1", today, false, "company");
assert.equal(ent.modules.crm, true); // غائب = مفتوح كالخادم
assert.equal(ent.modules.inventory, false); // إغلاق صريح
assert.equal(ent.modules.salon, false);
assert.equal(ent.modules.dashboard, true);
assert.equal(ent.modules.billing, true);
const full = resolveEntitlements([], "c1", today, true, "company");
assert.equal(full.modules.salon, false); // full_access لا يفتح صالون شركة
assert.ok(MODULE_KEYS.filter((k) => k !== "salon")
  .every((k) => full.modules[k]));
assert.equal(resolveEntitlements([], "c1", today, true, "salon")
  .modules.salon, true);
assert.equal(isFeatureEnabled([], "c1", "salon", "bookings", today,
  true, "company"), false);

// الهجرة: قفل تحكم وشركة وحارس كتابة وزرع كل الأقسام، بلا حذف بيانات
const sql = fs.readFileSync(
  "supabase/migrations/20261228090000_subscription_server_lock.sql", "utf8");
for (const needle of [
  "company_access_state", "company_writable", "no_agreement",
  "agreement_suspended", "subscription_suspended", "subscription_expired",
  "platform_module_keys", "guard_company_writable",
  "_zz_subscription_lock", "guard_company_row_writable",
  "companies_zz_subscription_lock",
  "revoke insert, update, delete on public.%I from public, anon, authenticated",
  "'company_subscriptions', 'subscription_invoices'",
  "drop policy if exists companies_insert on public.companies",
  "revoke insert, delete on public.companies from public, anon, authenticated",
  "drop trigger if exists companies_creator_owner on public.companies",
  "status = 'submitted' and requested_by = auth.uid()",
  "decided_by is null and decided_at is null",
  "exported_by = auth.uid()",
  "app.provisioning",
  "unnest(public.platform_module_keys())",
  "قراءة وتصدير فقط",
]) assert.ok(sql.includes(needle), needle);
for (const key of MODULE_KEYS) assert.ok(sql.includes(`'${key}'`), key);
// لا حذف صفوف ولا سياسة كتابة عميل على جداول التحكم
assert.ok(!/delete\s+from\s+public\./i.test(sql));
assert.ok(!/company_subscriptions_member_(insert|update)/.test(sql));
assert.ok(!/subscription_invoices_member_(insert|update)/.test(sql));
assert.ok(!/create policy companies_insert/.test(sql));
// غياب الاستحقاق مفتوح خادمياً كما في الواجهة (coalesce ... true)
assert.ok(/order by effective_from desc, created_at desc limit 1\), true\)/
  .test(sql));

// الواجهة: طلب ترقية فقط، لا بدء خطة/إلغاء/تسجيل سداد ذاتي
const billing = fs.readFileSync("src/components/billing/Billing.tsx", "utf8");
assert.ok(billing.includes('rpc("request_upgrade"'));
assert.ok(!/from\("company_subscriptions"\)\.(insert|update)/.test(billing));
assert.ok(!/from\("subscription_invoices"\)\.(insert|update)/.test(billing));
assert.ok(!/startPlan|markPaid|تسجيل سداد يدوي|اشتراك سنوي يدوي|بدء التجربة/
  .test(billing));
const layout = fs.readFileSync("src/components/AppLayout.tsx", "utf8");
assert.ok(layout.includes("readOnly") && layout.includes("request_upgrade"));
const guard = fs.readFileSync("src/lib/subscriptionGuard.ts", "utf8");
assert.ok(guard.includes("company_agreements") && guard.includes("hasAgreement"));

console.log("test-subscription-lock: كل الاختبارات ناجحة");
