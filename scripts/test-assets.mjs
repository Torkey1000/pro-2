// اختبار منطق الأصول: قسط ثابت ومتناقص وجدول شهري، قيود شراء وإهلاك
// واستبعاد بيع/إتلاف بربح وخسارة متوازنة، وتحقق ومجاميع سجل.
import assert from "node:assert";
import {
  assetTotals, bookValueAt, decliningAnnualRate, depreciationForMonth,
  depreciationJournalLines, depreciationSchedule, disposalJournalLines,
  disposalResult, purchaseJournalLines, validateAsset,
} from "../src/components/assets/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

// قسط ثابت: تكلفة 120000 تخريدية 12000 عمر 5 سنوات من 2026-01
const sl = { cost: 120000, salvageValue: 12000, usefulLifeYears: 5,
  method: "straight_line", acquisitionDate: "2026-01-15" };
const slRows = depreciationSchedule(sl);
assert.equal(slRows.length, 60);
assert.equal(slRows[0].amount, 1800);           // 108000/60
assert.equal(slRows[0].year, 2026); assert.equal(slRows[0].month, 1);
assert.equal(slRows[59].accumulated, 108000);
assert.equal(slRows[59].bookValue, 12000);      // يقفل على التخريدية
assert.equal(depreciationForMonth(sl, 2026, 12), 1800);
assert.equal(depreciationForMonth(sl, 2025, 12), 0);  // قبل الاقتناء
assert.equal(depreciationForMonth(sl, 2031, 1), 0);   // بعد العمر
assert.deepEqual(bookValueAt(sl, 2026, 12), { accumulated: 21600, bookValue: 98400 });

// تقريب: 10000 على 3 سنوات بلا تخريدية يقفل تماماً بلا كسور متبقية
const odd = depreciationSchedule({ cost: 10000, usefulLifeYears: 3,
  method: "straight_line", acquisitionDate: "2026-03-01" });
assert.equal(odd.length, 36);
assert.equal(odd[35].accumulated, 10000);
assert.equal(odd[35].bookValue, 0);

// متناقص بمعدل صريح 20% سنوياً: الشهر الأول 100000×20%/12
const db = { cost: 100000, salvageValue: 5000, usefulLifeYears: 5,
  method: "declining_balance", decliningRatePercent: 20, acquisitionDate: "2026-01-01" };
assert.equal(decliningAnnualRate(db), 0.2);
const dbRows = depreciationSchedule(db);
assert.equal(dbRows[0].amount, 1666.67);
assert.ok(dbRows[1].amount < dbRows[0].amount);        // متناقص فعلاً
assert.equal(dbRows[59].bookValue, 5000);              // يقفل على التخريدية
assert.ok(dbRows.every((r) => r.bookValue >= 5000));   // لا ينزل عنها
// الافتراضي ضعف القسط الثابت: عمر 5 => 40%
assert.equal(decliningAnnualRate({ ...db, decliningRatePercent: undefined }), 0.4);

// قيود متوازنة
const acc = { asset: "a", accumulated: "acc", expense: "exp", payableOrCash: "pay",
  vatInput: "vat", gain: "gain", loss: "loss" };
let lines = purchaseJournalLines(100000, 15000, acc);
assert.ok(isBalanced(lines));
assert.equal(lines.find((l) => l.account_id === "pay").credit, 115000);
lines = purchaseJournalLines(100000, 0, acc);
assert.equal(lines.length, 2); assert.ok(isBalanced(lines));
lines = depreciationJournalLines(1800, acc);
assert.deepEqual(lines, [
  { account_id: "exp", debit: 1800, credit: 0 },
  { account_id: "acc", debit: 0, credit: 1800 }]);
assert.deepEqual(depreciationJournalLines(0, acc), []);

// بيع بربح: دفترية 98400 بيع 110000 => ربح 11600
let res = disposalResult(sl, 21600, 110000);
assert.equal(res.bookValue, 98400); assert.equal(res.gainLoss, 11600);
lines = disposalJournalLines(120000, res, acc);
assert.ok(isBalanced(lines));
assert.equal(lines.find((l) => l.account_id === "gain").credit, 11600);
// بيع بخسارة: بيع 80000 => خسارة 18400
res = disposalResult(sl, 21600, 80000);
assert.equal(res.gainLoss, -18400);
lines = disposalJournalLines(120000, res, acc);
assert.ok(isBalanced(lines));
assert.equal(lines.find((l) => l.account_id === "loss").debit, 18400);
// إتلاف: متحصلات صفر => خسارة كامل الدفترية، وبلا سطر نقدية
res = disposalResult(sl, 21600, 0);
assert.equal(res.gainLoss, -98400);
lines = disposalJournalLines(120000, res, acc);
assert.ok(isBalanced(lines));
assert.ok(!lines.some((l) => l.account_id === "pay"));
// مهلك كاملاً حتى التخريدية ثم إتلاف بلا قيمة: خسارة التخريدية فقط
res = disposalResult(sl, 108000, 0);
assert.equal(res.gainLoss, -12000);
assert.ok(isBalanced(disposalJournalLines(120000, res, acc)));

// تحقق
assert.deepEqual(validateAsset({ ...sl, name: "سيارة" }), []);
assert.ok(validateAsset({ ...sl, name: " ", cost: 0 }).length >= 2);
assert.ok(validateAsset({ ...sl, salvageValue: 120000 }).length >= 1);
assert.ok(validateAsset({ ...db, decliningRatePercent: 150 }).length >= 1);

// مجاميع: المستبعد لا يدخل مجاميع السجل النشط
const totals = assetTotals([
  { cost: 120000, accumulated_depreciation: 21600, status: "active" },
  { cost: 50000, accumulated_depreciation: 50000, status: "fully_depreciated" },
  { cost: 30000, accumulated_depreciation: 10000, status: "disposed" },
]);
assert.equal(totals.count, 3); assert.equal(totals.activeCount, 2);
assert.equal(totals.totalCost, 170000);
assert.equal(totals.totalAccumulated, 71600);
assert.equal(totals.totalBookValue, 98400);

console.log("test-assets: كل الاختبارات ناجحة");
