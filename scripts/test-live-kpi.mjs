// اختبار الأرقام الحية: دلالة ربح/خسارة بإشارة وسهم وكلمة لا لون وحده،
// مقارنة صادقة (غياب السابق ≠ صفر)، عتبة، اتجاه مصغر، سلسلة شهرية من
// تواريخ حقيقية، ومعايير قبول بصرية نصية في المكوّن (فصل العنوان عن
// القيمة، عزل LTR جدولي، مسافة عملة ثابتة، تقليل حركة، لا قص عناوين).
import assert from "node:assert";
import fs from "node:fs";
import {
  compare, lastMonths, monthlySums, signedParts, sparkline, thresholdBreached,
} from "../src/components/live/calc.ts";

// ربح/خسارة/صفر: لون + إشارة + سهم + كلمة
assert.deepEqual(signedParts(1500), { tone: "profit", sign: "+", arrow: "▲", magnitude: 1500, word: "profit" });
assert.deepEqual(signedParts(-250.5), { tone: "loss", sign: "−", arrow: "▼", magnitude: 250.5, word: "loss" });
assert.deepEqual(signedParts(0), { tone: "neutral", sign: "", arrow: "—", magnitude: 0, word: "zero" });
// مصروف/خصم يُعرض سالباً، ورصيد موجب محايد لا «ربح»، وسالب خسارة
assert.equal(signedParts(800, "outflow").sign, "−");
assert.equal(signedParts(800, "outflow").tone, "loss");
assert.equal(signedParts(0, "outflow").tone, "neutral");
assert.equal(signedParts(5000, "neutral").tone, "neutral");
assert.equal(signedParts(5000, "neutral").sign, "");
assert.equal(signedParts(-10, "neutral").tone, "loss");
assert.equal(signedParts(900, "inflow").word, null);

// مقارنة: لا سابق = لا مقارنة، لا نسبة مخترعة من صفر
assert.equal(compare(100, null).hasPrevious, false);
assert.equal(compare(100, undefined).pct, null);
assert.equal(compare(100, 0).pct, null);
assert.equal(compare(0, 0).pct, 0);
const up = compare(120, 100);
assert.equal(up.delta, 20); assert.equal(up.pct, 20);
assert.equal(up.deltaTone, "profit"); assert.equal(up.deltaArrow, "▲"); assert.equal(up.deltaSign, "+");
// أقل أفضل (مصروف/ذمم): النزول تحسن أخضر بسهم هبوط
const cheaper = compare(80, 100, "lower-better");
assert.equal(cheaper.deltaTone, "profit"); assert.equal(cheaper.deltaArrow, "▼");
assert.equal(compare(120, 100, "lower-better").deltaTone, "loss");
assert.equal(compare(100, 100).deltaTone, "neutral");
assert.equal(compare(-50, 100).pct, -150);

// عتبة تنبيه
assert.equal(thresholdBreached(-1, { value: 0, when: "below" }), true);
assert.equal(thresholdBreached(0, { value: 0, when: "below" }), false);
assert.equal(thresholdBreached(101, { value: 100, when: "above" }), true);
assert.equal(thresholdBreached(50, null), false);

// اتجاه مصغر: أقل من نقطتين فارغ، ثابت خط أوسط، عبور صفر له خط صفر
assert.equal(sparkline([5]).points, "");
assert.equal(sparkline(undefined).points, "");
const flat = sparkline([7, 7, 7]);
assert.ok(flat.points.split(" ").every((p) => p.endsWith(",14")));
const cross = sparkline([-10, 10]);
assert.equal(cross.zeroY, 14);
assert.equal(sparkline([1, 2, 3]).zeroY, null);
assert.equal(sparkline([3, 2, 1]).last.y, 26);

// سلسلة شهرية من تواريخ حقيقية: شهر بلا صفوف صفر في السلسلة لكنه
// ليس «فترة سابقة» (hasRows false) فلا مقارنة مخترعة
const months = lastMonths("2026-12-27", 6);
assert.deepEqual(months, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
const sums = monthlySums([
  { date: "2026-12-03", amount: 100 }, { date: "2026-12-20", amount: 50 },
  { date: "2026-10-11", amount: 70 }, { date: "2025-01-01", amount: 999 },
], months);
assert.deepEqual(sums.series, [0, 0, 0, 70, 0, 150]);
assert.deepEqual(sums.hasRows, [false, false, false, true, false, true]);

// معايير قبول بصرية في المكوّن (نقد: تقسيمات وتداخل أرقام مع كلمات)
const ui = fs.readFileSync(new URL("../src/components/live/LiveKpi.tsx", import.meta.url), "utf8");
for (const needle of [
  'dir="ltr"', "unicodeBidi: \"isolate\"", "tabular-nums", "whitespace-nowrap",
  "prefers-reduced-motion: reduce", "motion-reduce:transition-none",
  "لا مقارنة بعد", "aria-expanded", "labelBlock", "text-[10px]",
  "gap-1.5", "break-words", "grid-cols-[minmax(0,1fr)_auto]",
]) assert.ok(ui.includes(needle), `LiveKpi ينقصه ${needle}`);
assert.ok(!/truncate/.test(ui), "LiveKpi يقص عنواناً بـ truncate");
// كل صفحة مطبقة تستخدم المكوّن فعلياً
for (const f of ["src/pages/dashboard/Index.tsx", "src/components/projects/Projects.tsx",
  "src/components/finance/Finance.tsx", "src/components/payroll/Payroll.tsx"]) {
  const s = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.ok(s.includes("LiveKpi"), `${f} بلا LiveKpi`);
}

console.log("الأرقام الحية سليمة: ربح/خسارة بإشارة وسهم وكلمة، مقارنة صادقة، عتبة واتجاه، وعزل بصري LTR جدولي بلا قص.");
