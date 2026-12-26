import assert from "node:assert";
import { absenceProposal, absenceMessage, defaultPermission, employeeCost, endOfServiceAward, gosiRates, POLICY_REFERENCES } from "../src/components/governance/calc.ts";
import { projectKpis, tasksProgress } from "../src/components/projects/calc.ts";

// صلاحيات
assert.equal(defaultPermission("owner", "الزكاة والضرائب", "عكس/تصحيح"), true);
assert.equal(defaultPermission("viewer", "المشاريع", "عرض"), true);
assert.equal(defaultPermission("viewer", "المشاريع", "تعديل"), false);
assert.equal(defaultPermission("hr", "الموارد البشرية", "تعديل"), true);
assert.equal(defaultPermission("accountant", "الزكاة والضرائب", "ترحيل"), true);
assert.equal(defaultPermission("employee", "الرواتب", "عرض"), false);

// مراجع رسمية مربوطة
assert.ok(POLICY_REFERENCES.length >= 10);
assert.ok(POLICY_REFERENCES.every(p => p.source_url.startsWith("https://") && p.verified_at === "2026-12-27"));

// غياب: حسم أجر + غرامة لائحة، حد 5 أيام، اعتماد بشري
const a1 = absenceProposal(1, 1);
assert.equal(a1.wageDeductionDays, 1); assert.equal(a1.fineDays, 0.5); assert.equal(a1.totalDays, 1.5);
assert.equal(absenceProposal(3, 1).fineDays, 2);
assert.equal(absenceProposal(12, 1).fineDays, 5);
assert.ok(absenceProposal(16, 1).note.includes("80"));
assert.equal(a1.requiresHumanApproval, true);
assert.ok(absenceMessage("محاكاة", "2026-12-27").includes("هل أنت بخير"));

// GOSI رسمي 2026
assert.deepEqual(gosiRates(true, false), { employer: 11.75, employee: 9.75 });
assert.deepEqual(gosiRates(true, true), { employer: 12.75, employee: 10.75 });
assert.deepEqual(gosiRates(false, false), { employer: 2, employee: 0 });

// نهاية خدمة مادة 84/85
assert.equal(endOfServiceAward(10000, 5, "end"), 25000);
assert.equal(endOfServiceAward(10000, 7, "end"), 45000);
assert.equal(endOfServiceAward(10000, 1, "resignation"), 0);
assert.equal(endOfServiceAward(10000, 3, "resignation"), 5000);

// تكلفة موظف
const c = employeeCost({ isSaudi: true, gosiNewSystem: false, basic: 8000, housing: 2000,
  transport: 1000, otherAllowances: 0, medicalAnnual: 6000, ticketAnnual: 0, iqamaAnnual: 0,
  laborFeesMonthly: 0, transferFeeOnce: 0, trainingAnnual: 0, leaveDays: 21,
  dailyHours: 8, yearsOfService: 3, wageCeiling: 45000 });
assert.equal(c.grossMonthly, 11000);
assert.equal(c.gosiWage, 10000);
assert.equal(c.gosiEmployer, 1175);
assert.equal(c.gosiEmployee, 975);
assert.ok(c.totalMonthly > c.grossMonthly && c.totalAnnual === Math.round(c.totalMonthly * 12 * 100) / 100);

// مشاريع
const k = projectKpis({ contract_value: 100000, planned_budget: 70000, actual_cost: 80000,
  invoiced_amount: 50000, collected_amount: 30000, end_date: "2026-01-01", status: "in-progress" }, "2026-12-27");
assert.equal(k.profit, 20000); assert.equal(k.costOverrun, true);
// تعريفات ربح صريحة: متوقع على المخططة، مفوتر/محصّل على الفعلية
assert.equal(k.expectedContractProfit, 30000); // 100000-70000 مخططة
assert.equal(k.invoicedProfit, -30000);        // 50000-80000 فعلية
assert.equal(k.collectedProfit, -50000);       // 30000-80000
assert.equal(k.uninvoiced, 50000);
// مثال الإثبات الحي: قيمة 100000 ومفوتر 40000 وتكلفة فعلية 30000 بلا مخططة
const live = projectKpis({ contract_value: 100000, invoiced_amount: 40000,
  collected_amount: 0, actual_cost: 30000 });
assert.equal(live.expectedContractProfit, 70000); // متوقع فقط، لا محقق
assert.equal(live.invoicedProfit, 10000);         // 40000-30000
assert.equal(live.collectedProfit, -30000);
assert.equal(live.expectedMarginPct, 70); assert.equal(live.invoicedMarginPct, 25);
assert.equal(k.receivable, 20000); assert.equal(k.overdue, true);
assert.equal(tasksProgress([{ progress: 100, status: "done" }, { progress: 50 }]), 75);

console.log("test-governance: كل الاختبارات ناجحة");
