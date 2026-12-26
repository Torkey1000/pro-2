// اختبار فوترة الاشتراكات مرحلة 12: خطط وتجربة وحالات وحدود
// وفواتير بضريبة وبلا بوابة دفع، وفحص نصي لهجرة SQL.
import assert from "node:assert";
import fs from "node:fs";
import {
  PLANS, annualPeriodEnd, checkLimit, daysRemaining, effectiveStatus,
  invoiceEffectiveStatus, invoiceTotals, isLive, nextInvoiceNumber,
  planByCode, trialEnd, usagePercent,
} from "../src/components/billing/calc.ts";

const today = "2026-12-26";
assert.deepEqual(PLANS.map((p) => p.code), ["starter", "growth", "professional"]);
assert.equal(planByCode("growth").maxEmployees, 50);
assert.equal(planByCode("غير-موجودة").code, "starter");

// فترة سنوية وتجربة
assert.equal(annualPeriodEnd("2026-12-26"), "2027-12-25");
assert.equal(annualPeriodEnd("2028-02-29"), "2029-02-28");
assert.equal(trialEnd(today, PLANS[0]), "2027-01-09");

// حالات فعلية
const trial = { status: "trial", trialEndsAt: "2027-01-09T23:59:59Z",
  periodStart: today, periodEnd: "2027-12-25" };
assert.equal(effectiveStatus(trial, today), "trial");
assert.equal(effectiveStatus(trial, "2027-01-10"), "expired");
assert.equal(daysRemaining(trial, today), 14);
const active = { ...trial, status: "active", trialEndsAt: null };
assert.equal(effectiveStatus(active, "2027-12-25"), "active");
assert.equal(effectiveStatus(active, "2027-12-26"), "expired");
assert.equal(isLive({ ...active, status: "past_due" }, today), true);
assert.equal(isLive({ ...active, status: "suspended" }, today), false);
assert.equal(isLive(null, today), false);

// فاتورة اشتراك بضريبة 15%
assert.deepEqual(invoiceTotals(PLANS[0]),
  { subtotal: 1200, vatRate: 15, vatAmount: 180, total: 1380 });
assert.deepEqual(invoiceTotals(PLANS[2]),
  { subtotal: 6000, vatRate: 15, vatAmount: 900, total: 6900 });
assert.equal(invoiceEffectiveStatus("issued", "2026-12-20", today), "overdue");
assert.equal(invoiceEffectiveStatus("issued", "2026-12-26", today), "issued");
assert.equal(invoiceEffectiveStatus("paid", "2026-12-20", today), "paid");
assert.equal(nextInvoiceNumber(0, today), "SUB-2026-0001");
assert.equal(nextInvoiceNumber(41, today), "SUB-2026-0042");

// حدود: بلا اشتراك سماح قائم، حي ضمن الحد، بلوغ الحد ومنتهٍ منع
const usage = { users: 3, employees: 9, invoices: 500 };
let c = checkLimit(null, PLANS[0], usage, "employees", today);
assert.deepEqual([c.allowed, c.reason], [true, "no_subscription"]);
c = checkLimit(active, PLANS[0], usage, "employees", today);
assert.deepEqual([c.allowed, c.remaining], [true, 1]);
c = checkLimit(active, PLANS[0], usage, "users", today);
assert.deepEqual([c.allowed, c.reason, c.remaining], [false, "limit_reached", 0]);
c = checkLimit(active, PLANS[0], usage, "invoices", today);
assert.equal(c.allowed, false);
c = checkLimit({ ...active, status: "cancelled" }, PLANS[0], usage, "employees", today);
assert.deepEqual([c.allowed, c.reason], [false, "not_live"]);
c = checkLimit(active, PLANS[1], usage, "users", today); // ترقية تفتح
assert.equal(c.allowed, true);
assert.equal(usagePercent(5, 10), 50);
assert.equal(usagePercent(99, 10), 100);

// فحص نصي للهجرة: خطط واشتراك وفواتير وحدود ووسم لا بوابة
const sql = fs.readFileSync(
  "supabase/migrations/20261226170000_subscription_billing_phase12.sql", "utf8");
for (const needle of [
  "create table if not exists public.subscription_plans",
  "create table if not exists public.company_subscriptions",
  "create table if not exists public.subscription_invoices",
  "'starter'", "'growth'", "'professional'",
  "max_users", "max_employees", "max_invoices_per_period",
  "company_subscriptions_live_idx",
  "unique (company_id, number)",
  "manual_no_gateway", "not_connected",
  "subscription_effective_status", "subscription_usage",
  "guard_subscription_limit",
  "users_companies_subscription_limit",
  "employees_subscription_limit", "invoices_subscription_limit",
  "company_id in (select public.my_company_ids())",
  "public.is_company_member(company_id)",
  "company_subscriptions_member_insert",
  "subscription_invoices_member_insert",
  "not public.is_investor_user()",
  "revoke all on public.company_subscriptions from public, anon",
]) assert.ok(sql.includes(needle), needle);
// لا بوابة دفع ولا حذف ولا سياسة مفتوحة
assert.ok(!/stripe|paypal|moyasar|hyperpay|checkout/i.test(sql));
assert.ok(!/create policy \w+_delete/.test(sql));
assert.ok(!/using \(true\)/.test(sql));
// بذرة الخطط مطابقة للحساب النقي
for (const p of PLANS) {
  assert.ok(sql.includes(`'${p.code}'`), p.code);
  assert.ok(sql.includes(String(p.annualPrice)), String(p.annualPrice));
}

console.log("test-billing: كل الاختبارات ناجحة");
