// اختبار لوحة التحكم التنفيذية: تجميع من بيانات حقيقية الشكل، مسودات لا تؤثر،
// مصادر فاشلة تبقى null (خطأ صريح)، وقرارات مرتبة بمفاتيح مترجمة.
import assert from "node:assert";
import fs from "node:fs";
import { buildDashboard } from "../src/components/dashboard/calc.ts";

const today = "2026-12-26";
const empty = {
  companyId: "co1", accounts: [], entries: [], journalLines: [],
  bankAccounts: [], bankTransactions: [], invoices: [], invoicePayments: [],
  projects: [], crmActivities: [], onboardingTasks: [], companyDocuments: [],
  employeeDocuments: [], partners: [], ownershipEvents: [], ownershipLines: [],
  employees: [], attendanceRecords: [], leaveRequests: [], products: [],
  stockMovements: [], opportunities: [], subscriptions: [],
  subscriptionPlans: [], subscriptionInvoices: [],
};

// فارغ كلياً: أصفار صادقة ولا قرارات ولا اشتراك (undefined لا خطأ)
{
  const m = buildDashboard(empty, today);
  assert.equal(m.ledger.period.net, 0);
  assert.equal(m.ledger.hasMonthlyData, false);
  assert.equal(m.ledger.monthly.length, 6);
  assert.equal(m.ledger.monthly[5].month, "2026-12");
  assert.equal(m.cashBank.total, 0);
  assert.equal(m.invoices.receivable.total, 0);
  assert.equal(m.subscription, undefined);
  assert.deepEqual(m.decisions, []);
}

// مصادر فاشلة: أقسامها null ولا قرارات منها، وبقية الأقسام تعمل
{
  const m = buildDashboard({
    ...empty, accounts: null, entries: null, journalLines: null,
    invoices: null, invoicePayments: null, subscriptions: null,
    projects: [{ id: "p1", title: "مشروع", status: "active", progress: 50 }],
  }, today);
  assert.equal(m.ledger, null);
  assert.equal(m.invoices, null);
  assert.equal(m.subscription, null);
  assert.equal(m.projects.activeCount, 1);
  assert.deepEqual(m.decisions, []);
}

const input = {
  ...empty,
  accounts: [
    { id: "cash", account_number: "1110", name_ar: "نقدية", account_type: "asset", parent_account_id: null, is_postable: true, is_active: true },
    { id: "rev", account_number: "4100", name_ar: "إيرادات", account_type: "revenue", parent_account_id: null, is_postable: true, is_active: true },
    { id: "exp", account_number: "5100", name_ar: "مصروفات", account_type: "expense", parent_account_id: null, is_postable: true, is_active: true },
    { id: "cap", account_number: "3100", name_ar: "رأس المال", account_type: "equity", parent_account_id: null, is_postable: true, is_active: true },
  ],
  entries: [
    { id: "e1", entry_no: 1, entry_date: "2026-12-05", description: "بيع", status: "posted", document_ref: null, reversal_of: null },
    { id: "e2", entry_no: 2, entry_date: "2026-12-10", description: "مصروف", status: "posted", document_ref: null, reversal_of: null },
    { id: "e3", entry_no: 3, entry_date: "2026-12-11", description: "مسودة ضخمة", status: "draft", document_ref: null, reversal_of: null },
    { id: "e4", entry_no: 4, entry_date: "2026-11-15", description: "بيع نوفمبر", status: "posted", document_ref: null, reversal_of: null },
    { id: "e5", entry_no: 5, entry_date: "2026-12-01", description: "رأس مال", status: "posted", document_ref: null, reversal_of: null },
    // قيد شركة أخرى صريحة يُستبعد
    { id: "e6", entry_no: 6, entry_date: "2026-12-06", description: "غيرنا", status: "posted", document_ref: null, reversal_of: null, company_id: "other" },
  ],
  journalLines: [
    { id: "l1", entry_id: "e1", account_id: "cash", debit: 10000, credit: 0 },
    { id: "l2", entry_id: "e1", account_id: "rev", debit: 0, credit: 10000 },
    { id: "l3", entry_id: "e2", account_id: "exp", debit: 4000, credit: 0 },
    { id: "l4", entry_id: "e2", account_id: "cash", debit: 0, credit: 4000 },
    { id: "l5", entry_id: "e3", account_id: "rev", debit: 0, credit: 999999 },
    { id: "l6", entry_id: "e3", account_id: "cash", debit: 999999, credit: 0 },
    { id: "l7", entry_id: "e4", account_id: "cash", debit: 2000, credit: 0 },
    { id: "l8", entry_id: "e4", account_id: "rev", debit: 0, credit: 2000 },
    { id: "l9", entry_id: "e5", account_id: "cash", debit: 5000, credit: 0 },
    { id: "l10", entry_id: "e5", account_id: "cap", debit: 0, credit: 5000 },
    { id: "l11", entry_id: "e6", account_id: "rev", debit: 0, credit: 777777 },
    { id: "l12", entry_id: "e6", account_id: "cash", debit: 777777, credit: 0 },
  ],
  bankAccounts: [
    { id: "b1", bank_name: "بنك أ", opening_balance: 1000, is_active: true },
    { id: "b2", bank_name: "بنك مقفل", opening_balance: 50000, is_active: false },
  ],
  bankTransactions: [
    { id: "t1", bank_account_id: "b1", amount: 3000, reconciled: true },
    { id: "t2", bank_account_id: "b1", amount: -500, reconciled: false },
  ],
  invoices: [
    { id: "i1", kind: "sales", number: "INV-1", partner_name: "عميل أ", status: "issued", total: 11500, issue_date: "2026-11-01", due_date: "2026-12-01" },
    { id: "i2", kind: "sales", number: "INV-2", partner_name: "عميل ب", status: "issued", total: 2000, issue_date: "2026-12-20", due_date: "2027-01-05" },
    { id: "i3", kind: "purchase", number: "PUR-1", partner_name: "مورد أ", status: "issued", total: 3000, issue_date: "2026-12-01", due_date: "2026-12-20" },
    { id: "i4", kind: "sales", number: "INV-D", partner_name: "مسودة", status: "draft", total: 9000, issue_date: "2026-12-01", due_date: "2026-12-02" },
  ],
  invoicePayments: [{ id: "pay1", invoice_id: "i1", amount: 1500 }],
  projects: [
    { id: "p1", title: "شبكات", status: "in-progress", progress: 40, budget: 100000, end_date: "2026-12-01" },
    { id: "p2", title: "خوادم", status: "active", progress: 80, budget: 50000, end_date: "2027-03-01" },
    { id: "p3", title: "منتهٍ", status: "completed", progress: 100, budget: 1, end_date: "2026-01-01" },
  ],
  crmActivities: [
    { id: "a1", title: "متابعة متأخرة", status: "open", due_date: "2026-12-20" },
    { id: "a2", title: "مكالمة اليوم", status: "open", due_date: "2026-12-26" },
    { id: "a3", title: "منجزة", status: "done", due_date: "2026-12-01" },
  ],
  onboardingTasks: [
    { id: "o1", title: "تهيئة موظف", status: "open", due_date: "2027-01-02" },
  ],
  companyDocuments: [
    { id: "d1", title: "سجل تجاري", expiry_date: "2026-12-20" },
    { id: "d2", title: "ترخيص", expiry_date: "2027-01-10" },
    { id: "d3", title: "بعيد", expiry_date: "2027-12-01" },
  ],
  employeeDocuments: [{ id: "d4", title: "إقامة", expiry_date: "2026-12-30" }],
  partners: [
    { id: "s1", name: "شريك أول", ownership_percentage: 0 },
    { id: "s2", name: "شريك ثانٍ", ownership_percentage: 0 },
  ],
  ownershipEvents: [
    { id: "ev1", status: "approved", effective_date: "2026-01-01" },
    { id: "ev2", status: "draft", effective_date: "2026-06-01" },
  ],
  ownershipLines: [
    { id: "ol1", event_id: "ev1", partner_id: "s1", shares_delta: 600 },
    { id: "ol2", event_id: "ev1", partner_id: "s2", shares_delta: 400 },
    { id: "ol3", event_id: "ev2", partner_id: "s2", shares_delta: 900 },
  ],
  employees: [
    { id: "em1", name: "أ", department: "تقنية" },
    { id: "em2", name: "ب", department: "تقنية" },
    { id: "em3", name: "ج", department: "مالية" },
  ],
  attendanceRecords: [
    { id: "at1", employee_id: "em1", work_date: "2026-12-26", status: "present" },
    { id: "at2", employee_id: "em2", work_date: "2026-12-26", status: "absent" },
    { id: "at3", employee_id: "em3", work_date: "2026-12-25", status: "present" },
  ],
  leaveRequests: [
    { id: "lv1", employee_id: "em1", status: "pending", start_date: "2027-01-05", end_date: "2027-01-09" },
    { id: "lv2", employee_id: "em3", status: "approved", start_date: "2026-12-24", end_date: "2026-12-28" },
  ],
  products: [
    { id: "pr1", name_ar: "سويتش", sku: "SW1", unit: "قطعة", min_stock: 5, is_stock_tracked: true, is_active: true },
    { id: "pr2", name_ar: "كابل", sku: "CB1", unit: "متر", min_stock: 10, is_stock_tracked: true, is_active: true },
  ],
  stockMovements: [
    { id: "mv1", product_id: "pr1", warehouse_id: "w1", kind: "in", quantity: 3, unit_cost: 100, movement_date: "2026-12-01" },
    { id: "mv2", product_id: "pr2", warehouse_id: "w1", kind: "in", quantity: 50, unit_cost: 2, movement_date: "2026-12-01" },
  ],
  opportunities: [
    { id: "op1", title: "صفقة أ", client_name: "عميل أ", stage: "negotiation", value: 100000, probability: 75 },
    { id: "op2", title: "صفقة ب", client_name: "عميل ب", stage: "lead", value: 20000, probability: 10 },
    { id: "op3", title: "مكسوبة", client_name: "عميل ج", stage: "won", value: 30000, probability: 100 },
  ],
  subscriptionPlans: [{ id: "plan1", code: "growth", name_ar: "النمو" }],
  subscriptions: [{
    id: "sub1", company_id: "co1", plan_id: "plan1", status: "trial",
    trial_ends_at: "2027-01-05T23:59:59Z",
    current_period_start: "2026-12-22", current_period_end: "2027-12-21",
    created_at: "2026-12-22",
  }],
  subscriptionInvoices: [
    { id: "si1", company_id: "co1", status: "issued", total: 3450, due_date: "2026-12-25" },
    { id: "si2", company_id: "co1", status: "paid", total: 100, due_date: "2026-12-01" },
  ],
};

const m = buildDashboard(input, today);

// الدفاتر: مسودة وشركة أخرى لا تؤثران؛ ربح ديسمبر 10000-4000
assert.equal(m.ledger.period.revenue, 10000);
assert.equal(m.ledger.period.expenses, 4000);
assert.equal(m.ledger.period.net, 6000);
assert.equal(m.ledger.period.margin, 60);
assert.equal(m.ledger.draftCount, 1);
assert.equal(m.ledger.monthly[4].month, "2026-11");
assert.equal(m.ledger.monthly[4].revenue, 2000);
assert.equal(m.ledger.hasMonthlyData, true);
// النقدية 10000-4000+2000+5000=13000؛ البنك 1000+3000-500=3500؛ المجموع بلا مضاعفة
assert.equal(m.cashBank.cash, 13000);
assert.equal(m.cashBank.banks.length, 1);
assert.equal(m.cashBank.banks[0].balance, 3500);
assert.equal(m.cashBank.banks[0].unreconciled, 1);
assert.equal(m.cashBank.total, 16500);

// الذمم: مدينة 10000 متأخرة 25 يوماً (1-30) + 2000 جارية؛ دائنة 3000
assert.equal(m.invoices.receivable.total, 12000);
assert.equal(m.invoices.receivable.d1_30, 10000);
assert.equal(m.invoices.receivable.current, 2000);
assert.equal(m.invoices.payable.total, 3000);
assert.equal(m.invoices.overdueSales.length, 1);
assert.equal(m.invoices.overdueSales[0].overdueDays, 25);
assert.equal(m.invoices.draftCount, 1);
assert.equal(m.invoices.dueSoon.length, 3); // متأخرتان + مستحقة 2027-01-05 ضمن 14 يوماً

// المشاريع والمهام والمستندات
assert.equal(m.projects.activeCount, 2);
assert.equal(m.projects.avgProgress, 60);
assert.equal(m.projects.overdueCount, 1);
assert.equal(m.tasks.overdueCount, 1);
assert.equal(m.tasks.todayCount, 1);
assert.equal(m.tasks.upcomingCount, 1);
assert.equal(m.documents.expired.length, 1);
assert.equal(m.documents.expiringSoon.length, 2);

// الملكية من السجل المعتمد فقط 60/40
assert.equal(m.ownership.fromLedger, true);
assert.equal(m.ownership.isComplete, true);
assert.deepEqual(m.ownership.rows.map((r) => r.percentage), [60, 40]);

// الناس والمخزون وCRM والاشتراك
assert.equal(m.people.employeesCount, 3);
assert.equal(m.people.departmentsCount, 2);
assert.deepEqual(m.people.attendanceToday,
  { present: 1, absent: 1, leave: 0, incomplete: 0, notRecorded: 1 });
assert.equal(m.people.leaves.pending, 1);
assert.equal(m.people.leaves.onLeaveNow, 1);
assert.equal(m.inventory.low.length, 1);
assert.equal(m.inventory.low[0].name, "سويتش");
assert.equal(m.inventory.stockValue, 400); // 3*100 + 50*2
assert.equal(m.crm.summary.weightedValue, 77000); // 75000 + 2000
assert.equal(m.crm.topOpen[0].title, "صفقة أ");
assert.equal(m.subscription.planName, "النمو");
assert.equal(m.subscription.status, "trial");
assert.equal(m.subscription.daysLeft, 10);
assert.equal(m.subscription.unpaidInvoices, 1);
assert.equal(m.subscription.unpaidTotal, 3450);

// القرارات: عالية أولاً، كلها بمسارات ومفاتيح في القاموس
const dict = JSON.parse(fs.readFileSync("src/i18n/dict.json", "utf8"));
assert.ok(m.decisions.length >= 8);
assert.equal(m.decisions[0].severity, "high");
for (const d of m.decisions) {
  assert.ok(d.route.startsWith("/"), d.id);
  assert.ok(d.labelKey in dict, `مفتاح قرار بلا ترجمة: ${d.labelKey}`);
}
const ids = m.decisions.map((d) => d.id);
for (const id of ["overdue-sales", "overdue-purchases", "expired-docs",
  "overdue-tasks", "overdue-projects", "pending-leaves", "low-stock",
  "draft-entries", "unreconciled", "subscription-ending", "subscription-invoices"]) {
  assert.ok(ids.includes(id), `قرار مفقود: ${id}`);
}
assert.ok(!ids.includes("ownership-incomplete"));

// ملكية بلا أحداث معتمدة: نسب مدخلة ناقصة تُوسم وتولّد قراراً
{
  const fb = buildDashboard({
    ...empty,
    partners: [
      { id: "s1", name: "أ", ownership_percentage: 70 },
      { id: "s2", name: "ب", ownership_percentage: 20 },
    ],
  }, today);
  assert.equal(fb.ownership.fromLedger, false);
  assert.equal(fb.ownership.percentageSum, 90);
  assert.equal(fb.ownership.isComplete, false);
  assert.ok(fb.decisions.some((d) => d.id === "ownership-incomplete"));
}

console.log("لوحة التحكم سليمة: دفاتر مرحلة فقط، ذمم وأعمار، قرارات مرتبة ومترجمة، ومصادر فاشلة صريحة.");
