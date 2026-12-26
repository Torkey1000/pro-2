// اختبار منطق إقفال الفترات: منع الترحيل في المقفلة، تداخل، تقرير
// فترة، وإقفال سنوي ربحاً وخسارة متوازناً إلى الأرباح المحتجزة.
import assert from "node:assert";
import {
  annualClosing, isDateLocked, lockedPeriodFor, lockedPeriodMessage,
  monthPeriod, periodReport, validatePeriod,
} from "../src/components/periods/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

const periods = [
  { id: "p1", name: "2026/11", start_date: "2026-11-01", end_date: "2026-11-30", status: "locked" },
  { id: "p2", name: "2026/12", start_date: "2026-12-01", end_date: "2026-12-31", status: "open" },
];
assert.equal(isDateLocked("2026-11-15", periods), true);
assert.equal(isDateLocked("2026-11-01", periods), true);   // الحدود شاملة
assert.equal(isDateLocked("2026-11-30", periods), true);
assert.equal(isDateLocked("2026-12-15", periods), false);  // مفتوحة
assert.equal(isDateLocked("2027-01-15", periods), false);  // خارج أي فترة
assert.equal(lockedPeriodFor("2026-11-15", periods).name, "2026/11");
assert.match(lockedPeriodMessage("2026-11-15", periods), /مقفلة/);
assert.equal(lockedPeriodMessage("2026-12-15", periods), null);

assert.deepEqual(monthPeriod(2026, 2),
  { name: "2026/02", start_date: "2026-02-01", end_date: "2026-02-28", status: "open" });
assert.equal(monthPeriod(2028, 2).end_date, "2028-02-29"); // كبيسة

assert.deepEqual(validatePeriod(monthPeriod(2027, 1), periods), []);
assert.ok(validatePeriod(monthPeriod(2026, 11), periods).length >= 1); // تداخل
assert.ok(validatePeriod({ name: "x", start_date: "2027-02-01", end_date: "2027-01-01", status: "open" }, []).length >= 1);
assert.ok(validatePeriod({ name: " ", start_date: "", end_date: "", status: "open" }, []).length >= 1);

// دفاتر: إيراد 100000 ومصروف 60000 في 2026، ومسودة لا تؤثر، وقيد 2025 خارج السنة
const accounts = [
  { id: "cash", account_number: "1110", name_ar: "نقدية", account_type: "asset", parent_account_id: null, is_postable: true, is_active: true },
  { id: "rev", account_number: "4100", name_ar: "إيرادات", account_type: "revenue", parent_account_id: null, is_postable: true, is_active: true },
  { id: "exp", account_number: "5100", name_ar: "مصروفات", account_type: "expense", parent_account_id: null, is_postable: true, is_active: true },
  { id: "ret", account_number: "3200", name_ar: "أرباح محتجزة", account_type: "equity", parent_account_id: null, is_postable: true, is_active: true },
];
const entries = [
  { id: "e1", entry_no: 1, entry_date: "2026-03-10", description: "إيراد", status: "posted", document_ref: null, reversal_of: null },
  { id: "e2", entry_no: 2, entry_date: "2026-04-10", description: "مصروف", status: "posted", document_ref: null, reversal_of: null },
  { id: "e3", entry_no: 3, entry_date: "2026-05-10", description: "مسودة", status: "draft", document_ref: null, reversal_of: null },
  { id: "e4", entry_no: 4, entry_date: "2025-12-10", description: "سنة سابقة", status: "posted", document_ref: null, reversal_of: null },
];
const lines = [
  { id: "l1", entry_id: "e1", account_id: "cash", debit: 100000, credit: 0 },
  { id: "l2", entry_id: "e1", account_id: "rev", debit: 0, credit: 100000 },
  { id: "l3", entry_id: "e2", account_id: "exp", debit: 60000, credit: 0 },
  { id: "l4", entry_id: "e2", account_id: "cash", debit: 0, credit: 60000 },
  { id: "l5", entry_id: "e3", account_id: "exp", debit: 9999, credit: 0 },
  { id: "l6", entry_id: "e3", account_id: "cash", debit: 0, credit: 9999 },
  { id: "l7", entry_id: "e4", account_id: "cash", debit: 5000, credit: 0 },
  { id: "l8", entry_id: "e4", account_id: "rev", debit: 0, credit: 5000 },
];
const report = periodReport(accounts, entries, lines, "2026-01-01", "2026-12-31");
assert.equal(report.entryCount, 2);
assert.equal(report.draftCount, 1);
assert.equal(report.revenue, 100000);
assert.equal(report.expenses, 60000);
assert.equal(report.netProfit, 40000);
assert.equal(report.totalDebit, report.totalCredit);

// تقرير شهر واحد فقط
const march = periodReport(accounts, entries, lines, "2026-03-01", "2026-03-31");
assert.equal(march.revenue, 100000); assert.equal(march.expenses, 0);

// إقفال سنوي بربح: مدين إيراد 100000 / دائن مصروف 60000 ومحتجزة 40000
let closing = annualClosing(accounts, entries, lines, 2026, "ret");
assert.equal(closing.netProfit, 40000);
assert.ok(isBalanced(closing.lines));
assert.equal(closing.lines.find((l) => l.account_id === "rev").debit, 100000);
assert.equal(closing.lines.find((l) => l.account_id === "exp").credit, 60000);
assert.equal(closing.lines.find((l) => l.account_id === "ret").credit, 40000);
assert.ok(!closing.lines.some((l) => l.account_id === "cash")); // الأصول لا تُقفل

// خسارة: إيراد 10000 مصروف 25000 => مدين محتجزة 15000
const lossEntries = [
  { id: "x1", entry_no: 1, entry_date: "2026-02-01", description: "", status: "posted", document_ref: null, reversal_of: null },
  { id: "x2", entry_no: 2, entry_date: "2026-02-02", description: "", status: "posted", document_ref: null, reversal_of: null },
];
const lossLines = [
  { id: "a", entry_id: "x1", account_id: "cash", debit: 10000, credit: 0 },
  { id: "b", entry_id: "x1", account_id: "rev", debit: 0, credit: 10000 },
  { id: "c", entry_id: "x2", account_id: "exp", debit: 25000, credit: 0 },
  { id: "d", entry_id: "x2", account_id: "cash", debit: 0, credit: 25000 },
];
closing = annualClosing(accounts, lossEntries, lossLines, 2026, "ret");
assert.equal(closing.netProfit, -15000);
assert.ok(isBalanced(closing.lines));
assert.equal(closing.lines.find((l) => l.account_id === "ret").debit, 15000);

// سنة بلا حركة: لا قيد
closing = annualClosing(accounts, entries, lines, 2030, "ret");
assert.equal(closing.netProfit, 0);
assert.deepEqual(closing.lines, []);

console.log("test-periods: كل الاختبارات ناجحة");
