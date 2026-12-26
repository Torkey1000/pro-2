// اختبار منطق الزكاة: مسودة/تصحيح موثق/حذف ناعم/حفظ بتأكيد ووسم محاكاة.
import assert from "node:assert";
import {
  correctionInsertBody, draftUpdateBody, isEditableDraft, isSimulation,
  newCalculationBody, partitionZakat, zakatAmount, SIMULATION_NOTE,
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
  { year: 2026, capital_amount: 120000, annual_profits: 8000, tax_amount: 500, zakat_amount: 3200 });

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
