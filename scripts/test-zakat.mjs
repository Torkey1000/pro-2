// اختبار منطق الزكاة: مسودة/تصحيح موثق/حذف ناعم/حفظ بتأكيد ووسم محاكاة.
import assert from "node:assert";
import {
  correctionInsertBody, draftUpdateBody, hawlDays, hawlWarning, isEditableDraft,
  isSimulation, newCalculationBody, partitionZakat, zakatAmount, zakatBase,
  zakatPaymentLines, zakatRatePercent, SIMULATION_NOTE,
} from "../src/pages/zakat/calc.ts";

assert.equal(zakatAmount(100000, 20000), 3000);
assert.equal(zakatAmount(-5000, 1000), 0);

const pending = { id: "a", year: 2026, capital_amount: 100000, annual_profits: 0,
  zakat_amount: 2500, tax_amount: 0, status: "pending", record_status: "draft" };
const paid = { ...pending, id: "b", status: "paid" };
const deleted = { ...pending, id: "c", deleted_at: "2026-12-27T00:00:00Z" };
assert.equal(isEditableDraft(pending), true);   // معلق/مسودة قابل للتعديل
assert.equal(isEditableDraft(paid), false);     // مدفوع لا يُعدل ولا يُحذف
assert.equal(isEditableDraft(deleted), false);
const parts = partitionZakat([pending, paid, deleted]);
assert.deepEqual(parts.active.map((r) => r.id), ["a", "b"]);
assert.deepEqual(parts.deleted.map((r) => r.id), ["c"]); // يختفي من القائمة ويبقى للاستعادة

// تعديل مسودة يعيد حساب الزكاة من الوعاء
assert.deepEqual(
  draftUpdateBody({ year: 2026, capital_amount: 120000, annual_profits: 8000, tax_amount: 500 }),
  { year: 2026, capital_amount: 120000, annual_profits: 8000, tax_amount: 500,
    additions_amount: 0, deductions_amount: 0, hawl_start: null, hawl_end: null,
    rate_percent: 2.5, zakat_amount: 3200 });
// إضافات/خصومات صريحة ونسبة مدة ميلادية وحول ناقص بتحذير
assert.equal(zakatBase(100000, 20000, 10000, 30000), 100000);
assert.equal(zakatBase(1000, 0, 0, 5000), 0);
assert.equal(zakatRatePercent(354), 2.5);
assert.equal(zakatRatePercent(365), 2.5777);
assert.equal(hawlDays("2026-01-01", "2027-01-01"), 365);
assert.ok(hawlWarning("2026-01-01", "2026-06-01").includes("{0}"));
assert.ok(hawlWarning(null, null).includes("لم يُسجل الحول"));
assert.equal(hawlWarning("2025-01-01", "2026-01-01"), null);
const adj = draftUpdateBody({ year: 2026, capital_amount: 100000, annual_profits: 0,
  tax_amount: 0, additions_amount: 20000, deductions_amount: 20000,
  hawl_start: "2026-01-01", hawl_end: "2027-01-01" });
assert.equal(adj.rate_percent, 2.5777);
assert.equal(adj.zakat_amount, 2577.7);
// قيد دفع متوازن، وبلا حسابات أو مبلغ لا بنود
assert.deepEqual(zakatPaymentLines(2500, "z", "b"),
  [{ account_id: "z", debit: 2500, credit: 0 }, { account_id: "b", debit: 0, credit: 2500 }]);
assert.deepEqual(zakatPaymentLines(2500, "", "b"), []);
assert.deepEqual(zakatPaymentLines(0, "z", "b"), []);

// تصحيح موثق: نسخة معلقة مرتبطة بالأصل، وسبب إلزامي
const corr = correctionInsertBody(pending,
  { year: 2026, capital_amount: 90000, annual_profits: 0, tax_amount: 0 },
  "تصحيح رأس المال بعد مراجعة الدفاتر", "co-1", "user-1");
assert.equal(corr.correction_of, "a");
assert.equal(corr.record_status, "correction");
assert.equal(corr.status, "pending");
assert.equal(corr.zakat_amount, 2250);
assert.ok(corr.correction_reason.includes("مراجعة"));
assert.throws(() => correctionInsertBody(pending,
  { year: 2026, capital_amount: 1, annual_profits: 0, tax_amount: 0 }, "  ", "co-1", "u"));

// حفظ جديد: مسودة معلقة، وسم محاكاة، ورفض بلا شركة (لا حفظ صامت بلا سياق)
const sim = newCalculationBody(
  { year: 2026, capital_amount: 1000, annual_profits: 0, tax_amount: 0, zakat_amount: 25 },
  "co-1", "user-1", true);
assert.equal(sim.status, "pending"); assert.equal(sim.record_status, "draft");
assert.equal(sim.notes, SIMULATION_NOTE); assert.equal(isSimulation(sim), true);
const real = newCalculationBody(
  { year: 2026, capital_amount: 1000, annual_profits: 0, tax_amount: 0, zakat_amount: 25 },
  "co-1", "user-1", false);
assert.equal(real.notes, null); assert.equal(isSimulation(real), false);
assert.throws(() => newCalculationBody(
  { year: 2026, capital_amount: 1, annual_profits: 0, tax_amount: 0, zakat_amount: 0 },
  null, "user-1", false));

console.log("test-zakat: كل الاختبارات ناجحة");
