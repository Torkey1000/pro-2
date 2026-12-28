// مرحلة 3: خريطة حسابات بالمعنى، منع رجوع صامت، منتقيات مصفاة،
// تقسيم مشتريات يمنع ازدواج المصروف، وRPC ذرية بمفاتيح تكرار.
import assert from "node:assert";
import fs from "node:fs";
import {
  ACCOUNT_ROLES, ROLE_KEYS, defaultAccount, defaultAccountOf,
  purchaseJournalLines, purchaseSplit, resolveRole, selectorOptions,
  sourceKey, suggestRole, unresolvedRoles,
} from "../src/lib/accountRoles.ts";

const acc = (id, number, name_ar, account_type, extra = {}) => ({
  id, account_number: number, name_ar, account_type,
  parent_account_id: null, is_postable: true, is_active: true, ...extra,
});

// شجرة مزروعة (دايموند): 1130 شبكة لا ذمم، 2130 ضريبة مستحقة.
const seeded = [
  acc("cash", "1110", "النقدية بالخزنة", "asset"),
  acc("bank", "1120", "البنك", "asset"),
  acc("card", "1130", "شبكة الدفع المستحقة", "asset", { account_name: "Card Clearing" }),
  acc("recv", "1140", "العملاء والذمم المدينة", "asset"),
  acc("inv", "1150", "المخزون", "asset"),
  acc("vatin", "1160", "ضريبة القيمة المضافة المدخلات", "asset"),
  acc("pay", "2110", "الموردون والذمم الدائنة", "liability"),
  acc("salpay", "2120", "رواتب مستحقة", "liability", { account_name: "Salaries Payable" }),
  acc("vatpay", "2130", "ضريبة القيمة المضافة المستحقة", "liability", { account_name: "VAT Payable" }),
  acc("svc", "4100", "إيرادات الخدمات", "revenue"),
  acc("cogs", "5100", "تكلفة المبيعات", "expense"),
  acc("salexp", "5200", "الرواتب والأجور", "expense"),
];
assert.equal(defaultAccount(seeded, "receivables"), "recv");
assert.equal(defaultAccount(seeded, "card_clearing"), "card");
assert.equal(defaultAccount(seeded, "vat_payable"), "vatpay");
assert.equal(defaultAccount(seeded, "vat_input"), "vatin");
assert.equal(defaultAccount(seeded, "inventory"), "inv");
assert.equal(defaultAccount(seeded, "cogs"), "cogs");
assert.equal(defaultAccount(seeded, "salaries_expense"), "salexp");
assert.equal(defaultAccount(seeded, "salaries_payable"), "salpay");
assert.equal(defaultAccount(seeded, "payables"), "pay");
assert.equal(defaultAccount(seeded, "grni"), ""); // غائب: فارغ لا أول التزام
assert.equal(resolveRole(seeded, "grni").reason, "unmapped");

// شجرة حية مختلفة الترقيم: مخزون 1130 ورواتب 5110 لا يلتبسان.
const live = [
  acc("inv2", "1130", "المخزون", "asset"),
  acc("sal2", "5110", "الرواتب والأجور", "expense"),
  acc("cogs2", "5120", "تكلفة البضاعة المباعة", "expense"),
];
assert.equal(defaultAccount(live, "inventory"), "inv2");
assert.equal(defaultAccount(live, "cogs"), "cogs2");
assert.equal(defaultAccount(live, "salaries_expense"), "sal2");

// ربط صريح يغلب الاسم والرقم، وتكراره أو تعطيله خطأ صريح.
const explicit = [
  acc("a", "9999", "حساب خاص", "asset", { account_role: "inventory" }),
  acc("b", "1150", "المخزون", "asset"),
];
assert.equal(defaultAccount(explicit, "inventory"), "a");
assert.equal(resolveRole(explicit, "inventory").source, "explicit");
const dup = [...explicit, acc("c", "8888", "آخر", "asset", { account_role: "inventory" })];
assert.equal(resolveRole(dup, "inventory").reason, "duplicate");
assert.equal(defaultAccount(dup, "inventory"), "");
const inactive = [acc("a", "1150", "المخزون", "asset", { account_role: "inventory", is_active: false })];
assert.equal(resolveRole(inactive, "inventory").reason, "inactive");

// التباس اسم = فراغ، لا أول مرشح.
const ambiguous = [
  acc("x", "4100", "إيرادات الخدمات", "revenue"),
  acc("y", "4110", "إيرادات الخدمات الفرعية", "revenue"),
];
assert.equal(resolveRole(ambiguous, "service_revenue").reason, "ambiguous");
assert.equal(defaultAccount(ambiguous, "service_revenue"), "");
assert.ok(unresolvedRoles(ambiguous, ["service_revenue"]).length === 1);
assert.equal(defaultAccountOf(seeded, ["grni", "payables"]), "pay");

// منتقي مصفى: نوع الدور فقط وقابل للترحيل ونشط، والمربوط أولاً.
const opts = selectorOptions([...seeded,
  acc("head", "1000", "الأصول", "asset", { is_postable: false }),
  acc("off", "1190", "أصل معطل", "asset", { is_active: false }),
], "inventory");
assert.ok(opts.every((a) => a.account_type === "asset" && a.is_postable && a.is_active));
assert.ok(!opts.some((a) => a.id === "head" || a.id === "off"));
assert.equal(selectorOptions(explicit, "inventory")[0].id, "a");
assert.equal(suggestRole(seeded[4]), "inventory");
for (const role of ROLE_KEYS) assert.ok(ACCOUNT_ROLES[role].label, role);

// ازدواج مصروف المشتريات: متتبع مخزون، غير متتبع مصروف، قيد متوازن.
const split = purchaseSplit([
  { quantity: 2, unit_price: 100, discount_percent: 0, tracked: true },
  { quantity: 1, unit_price: 50, discount_percent: 0, tracked: false },
], 250);
assert.deepEqual(split, { trackedTaxable: 200, untrackedTaxable: 50 });
const lines = purchaseJournalLines(
  { taxable: 250, vat: 37.5, total: 287.5 }, split,
  { inventory: "inv", expenseOrGrni: "exp", vatInput: "vatin", payables: "pay" });
assert.equal(lines.find((l) => l.account_id === "inv").debit, 200);
assert.equal(lines.find((l) => l.account_id === "exp").debit, 50);
assert.equal(lines.reduce((s, l) => s + l.debit, 0),
  lines.reduce((s, l) => s + l.credit, 0));
assert.equal(sourceKey("invoice-issue", "x"), "invoice-issue:x");

// الهجرة: دور فريد لكل منشأة، مفاتيح تكرار، RPC ذرية، بلا حذف بيانات.
const sql = fs.readFileSync(
  "supabase/migrations/20261228110000_atomic_accounting_phase3.sql", "utf8");
for (const needle of [
  "account_role", "chart_of_accounts_company_role_uidx",
  "idempotency_key", "journal_entries_v2_company_key_uidx",
  "invoice_payments_company_key_uidx", "goods_receipts_company_key_uidx",
  "post_journal_atomic", "issue_invoice_atomic",
  "record_invoice_payment_atomic", "post_goods_receipt_atomic",
  "record_stock_movements_atomic", "assert_company_writer",
  "pg_advisory_xact_lock", "for update",
  "الدفعة تتجاوز المبلغ المتبقي", "كمية استلام تتجاوز المتبقي",
  "الكمية تتجاوز رصيد المستودع", "'grni'", "'purchase_expense'",
  "grant execute on function public.issue_invoice_atomic",
]) assert.ok(sql.includes(needle), needle);
assert.ok(!/delete\s+from\s+public\./i.test(sql));
assert.ok(!/drop\s+table/i.test(sql));

// الواجهة: لا findAccount برقم ولا أول حساب من النوع في أي وحدة.
for (const file of [
  "src/lib/ops.ts", "src/components/finance/Finance.tsx",
  "src/components/purchasing/Purchasing.tsx",
  "src/components/inventory/Inventory.tsx",
  "src/components/payroll/Payroll.tsx", "src/components/assets/Assets.tsx",
  "src/components/periods/Periods.tsx",
  "src/components/salon/SalonOperations.tsx",
]) {
  const src = fs.readFileSync(file, "utf8");
  assert.ok(!src.includes("findAccount("), file);
  assert.ok(!/account_number === "(1110|1130|1140)"/.test(src), file);
}
const ops = fs.readFileSync("src/lib/ops.ts", "utf8");
assert.ok(ops.includes("post_journal_atomic") && ops.includes("isMissingRpc"));
const finance = fs.readFileSync("src/components/finance/Finance.tsx", "utf8");
assert.ok(finance.includes("issue_invoice_atomic")
  && finance.includes("record_invoice_payment_atomic")
  && finance.includes("purchaseSplit"));
const purchasing = fs.readFileSync("src/components/purchasing/Purchasing.tsx", "utf8");
assert.ok(purchasing.includes("post_goods_receipt_atomic")
  && purchasing.includes("purchaseSplit"));
const ledger = fs.readFileSync("src/components/accounting/ledger/Ledger.tsx", "utf8");
assert.ok(ledger.includes("خريطة الحسابات الافتراضية بالمعنى"));

console.log("atomic accounting phase3: ok");
