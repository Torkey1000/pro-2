// اختبار منطق الرواتب: تأمينات سعودي/غير سعودي وحدودها، مكونات، إضافي
// وغياب وتأخير، مكافأة نهاية خدمة واستقالة، قيود، وملف مدد CSV/SIF وآيبان.
import assert from "node:assert";
import {
  accrualJournalLines, computePayslip, DEFAULT_GOSI, eosAward, gosiContribution,
  gosiWage, isValidSaudiIban, payrollPaymentJournalLines, runTotals,
  serviceYears, wpsCsv, wpsProblems, wpsSif,
} from "../src/components/payroll/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

// أجر خاضع: أساسي+سكن، حد أدنى 1500 وأقصى 45000، والصفر يبقى صفراً
assert.equal(gosiWage(6000, 1500), 7500);
assert.equal(gosiWage(1000, 0), 1500);
assert.equal(gosiWage(40000, 10000), 45000);
assert.equal(gosiWage(0, 0), 0);
// سعودي 9.75/11.75 وغير سعودي 0/2 على 7500
assert.deepEqual(gosiContribution(true, 7500), {
  employeeRate: 9.75, employerRate: 11.75, employee: 731.25, employer: 881.25,
});
assert.equal(gosiContribution(false, 7500).employee, 0);
assert.equal(gosiContribution(false, 7500).employer, 150);
// نسب قابلة للتعديل
const custom = { ...DEFAULT_GOSI, saudiEmployee: 10, wageCeiling: 10000 };
assert.equal(gosiContribution(true, gosiWage(20000, 0, 0, custom), custom).employee, 1000);

// قسيمة سعودي: أساسي 6000 سكن 1500 نقل 500 + بدل ثابت 300 + نسبة 10% من الأساسي
// خصم ثابت 200، إضافي 10 ساعات، غياب يوم، تأخير 60 دقيقة
const slip = computePayslip({
  isSaudi: true, basic: 6000, housing: 1500, transport: 500,
  components: [
    { name: "بدل اتصال", kind: "earning", calc_type: "fixed", amount: 300 },
    { name: "بدل طبيعة عمل", kind: "earning", calc_type: "percent_basic", percent: 10, is_gosi_subject: true },
    { name: "سلفة", kind: "deduction", calc_type: "fixed", amount: 200 },
  ],
  overtimeHours: 10, absenceDays: 1, lateMinutes: 60,
});
assert.equal(slip.allowancesTotal, 1500 + 500 + 300 + 600);
assert.equal(slip.gosiWage, 8100); // 6000+1500+600 خاضع
assert.equal(slip.gosiEmployee, 789.75);
assert.equal(slip.gosiEmployer, 951.75);
// يومي (6000+1500+500)/30=266.67، ساعة 33.333، إضافي 10×33.333×1.5
assert.equal(slip.overtimeAmount, 500);
assert.equal(slip.absenceDeduction, 266.67);
assert.equal(slip.lateDeduction, 33.33);
assert.equal(slip.gross, 6000 + 2900 + 500);
assert.equal(slip.deductionsTotal, 200 + 789.75 + 266.67 + 33.33);
assert.equal(slip.net, Math.round((slip.gross - slip.deductionsTotal) * 100) / 100);

// غير سعودي: لا خصم تأمينات من الموظف
const expat = computePayslip({ isSaudi: false, basic: 4000, housing: 1000, transport: 0 });
assert.equal(expat.gosiEmployee, 0);
assert.equal(expat.gosiEmployer, 100);
assert.equal(expat.net, 5000);

// إجماليات مسير وقيود متوازنة: استحقاق وسداد صافي وسداد تأمينات
const totals = runTotals([
  { gross: slip.gross, deductions_total: slip.deductionsTotal, gosi_employee: slip.gosiEmployee, gosi_employer: slip.gosiEmployer, net: slip.net },
  { gross: expat.gross, deductions_total: expat.deductionsTotal, gosi_employee: 0, gosi_employer: expat.gosiEmployer, net: expat.net },
]);
const accrual = accrualJournalLines(totals, {
  expense: "exp", payable: "pay", gosiPayable: "gosi", deductionsPayable: "ded",
});
assert.ok(isBalanced(accrual));
assert.equal(accrual.find((l) => l.account_id === "exp").debit,
  Math.round((totals.gross + totals.gosiEmployer) * 100) / 100);
assert.equal(accrual.find((l) => l.account_id === "pay").credit, totals.net);
assert.ok(isBalanced(payrollPaymentJournalLines(totals.net, "pay", "bank")));

// نهاية خدمة: أجر 10000، 7 سنوات إنهاء = 5×5000 + 2×10000
assert.equal(eosAward(10000, 7, "termination").payable, 45000);
// استقالة: سنة لا شيء، 3 سنوات ثلث (3×5000/3)، 6 سنوات ثلثان، 10 كاملة
assert.equal(eosAward(10000, 1, "resignation").payable, 0);
assert.equal(eosAward(10000, 3, "resignation").payable, 5000);
assert.equal(eosAward(10000, 6, "resignation").payable, 23333.33);
assert.equal(eosAward(10000, 10, "resignation").payable, 75000);
// جزء سنة بنسبة: 2.5 سنة إنهاء
assert.equal(eosAward(10000, 2.5, "contract_end").payable, 12500);
assert.ok(Math.abs(serviceYears("2020-01-01", "2027-01-01") - 7) < 0.01);
assert.equal(serviceYears("2027-01-01", "2020-01-01"), 0);

// آيبان سعودي صالح الشكل وmod-97 (مثال معروف البنية)
assert.equal(isValidSaudiIban("SA0380000000608010167519"), true);
assert.equal(isValidSaudiIban("SA03 8000 0000 6080 1016 7519"), true);
assert.equal(isValidSaudiIban("SA0380000000608010167518"), false);
assert.equal(isValidSaudiIban(""), false);

// ملف مدد CSV/SIF ومشاكل الجاهزية
const rows = [{
  employeeName: "موظف, أول", identityNumber: "1234567890",
  iban: "SA0380000000608010167519", bankName: "بنك",
  basic: 6000, housing: 1500, otherEarnings: 1400, deductions: 789.75, net: 8110.25,
}];
const csv = wpsCsv(rows, "2026-12");
assert.ok(csv.startsWith("period,employee_name,identity_number,iban"));
assert.ok(csv.includes('"موظف, أول"'));
assert.ok(csv.includes("8110.25"));
const sif = wpsSif(rows, "2026-12", "شركة");
assert.ok(sif.startsWith("HDR|شركة|2026-12|1|8110.25|SAR"));
assert.ok(sif.includes("EMP|موظف, أول|1234567890|SA0380000000608010167519"));
assert.ok(sif.trimEnd().endsWith("TRL|1|8110.25"));
assert.deepEqual(wpsProblems(rows), []);
assert.equal(wpsProblems([{ ...rows[0], iban: "", net: 0, identityNumber: "" }]).length, 3);

console.log("test-payroll: كل الاختبارات ناجحة");
