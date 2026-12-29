// مرحلة 4: فاتورة صالون مرتبطة، ضريبة حسب التسجيل، سقف إشعار وعودة
// مخزون، GOSI جديد للرواتب، حسم غياب مرة واحدة، استيراد Excel يحفظ،
// وهجرة آمنة بـRPC ذرية وحراس خادمية.
import assert from "node:assert";
import fs from "node:fs";
import {
  creditNoteCap, linesByVatRegistration, stockReturnCap,
  vatRateByRegistration,
} from "../src/components/finance/invoiceCompliance.ts";
import { invoiceTotals } from "../src/components/finance/calc.ts";
import { salonInvoiceTotals } from "../src/components/guided/calc.ts";
import {
  absenceDeductionOnce, computePayslip, DEFAULT_GOSI, gosiContribution,
} from "../src/components/payroll/calc.ts";
import { mapEmployeeImport } from "../src/components/hr/importCalc.ts";

// ضريبة حسب التسجيل: غير المسجل صفر والمسجل 15.
assert.equal(vatRateByRegistration(false), 0);
assert.equal(vatRateByRegistration(true), 15);
const lines = [{ description: "خدمة", quantity: 1, unit_price: 100, vat_rate: 15 }];
assert.equal(invoiceTotals(linesByVatRegistration(lines, false)).vat, 0);
assert.equal(invoiceTotals(linesByVatRegistration(lines, false)).total, 100);
assert.equal(invoiceTotals(linesByVatRegistration(lines, true)).total, 115);
assert.deepEqual(salonInvoiceTotals(115, true), { taxable: 100, vat: 15, total: 115, rate: 15 });
assert.deepEqual(salonInvoiceTotals(115, false), { taxable: 115, vat: 0, total: 115, rate: 0 });

// سقف إشعار دائن: جزئي ثم الباقي ثم منع التجاوز.
assert.equal(creditNoteCap(115, 0, 46).error, null);
assert.equal(creditNoteCap(115, 46, 69).remaining, 69);
assert.ok(creditNoteCap(115, 46, 70).error.includes("سقف"));
assert.ok(creditNoteCap(115, 115, 1).error);
assert.ok(creditNoteCap(115, 0, 0).error);

// عودة مخزون بسقف المباع.
assert.equal(stockReturnCap(10, 4, 6).error, null);
assert.ok(stockReturnCap(10, 4, 7).error.includes("المباع"));

// GOSI جديد يصل الرواتب: 10.75/12.75 مقابل 9.75/11.75 سابق.
assert.equal(DEFAULT_GOSI.saudiNewEmployee, 10.75);
assert.equal(DEFAULT_GOSI.saudiNewEmployer, 12.75);
assert.deepEqual(gosiContribution(true, 10000, DEFAULT_GOSI, true),
  { employeeRate: 10.75, employerRate: 12.75, employee: 1075, employer: 1275 });
const base = { isSaudi: true, basic: 8000, housing: 2000, transport: 500, otherAllowances: 300 };
const oldSlip = computePayslip(base);
const newSlip = computePayslip({ ...base, gosiNewSystem: true });
assert.equal(oldSlip.gosiEmployee, 975);
assert.equal(newSlip.gosiEmployee, 1075);
assert.equal(newSlip.gosiEmployer, 1275);
assert.equal(newSlip.net, oldSlip.net - 100);
// غير السعودي لا يتأثر بنظام الجديد.
assert.equal(computePayslip({ ...base, isSaudi: false, gosiNewSystem: true }).gosiEmployer, 200);

// حسم غياب مرة واحدة: بند جزاء يلغي حسم الحضور، وبدونه يبقى.
const penalty = [{ name: "خصم جزاء غياب 2026-12-26", kind: "deduction", calc_type: "fixed", amount: 675 }];
assert.deepEqual(absenceDeductionOnce(penalty, 450), { deduction: 0, suppressed: true });
assert.deepEqual(absenceDeductionOnce([], 450), { deduction: 450, suppressed: false });

// استيراد Excel: ترويسات عربية، بدلات ونظام تأمينات، تكرار وأخطاء صريحة.
const imported = mapEmployeeImport([
  { "الاسم": "موظف أول", "رقم الهوية": "1234567890", "الراتب الأساسي": 5000,
    "تاريخ الميلاد": "01/01/1990", "تاريخ المباشرة": "2026-01-01",
    "بدل السكن": 1000, "بدلات أخرى": 250, "مشترك جديد": "نعم" },
  { "الاسم": "مكرر", "رقم الهوية": "1234567890" },
  { "الاسم": "هوية خاطئة", "رقم الهوية": "123" },
  { "رقم الهوية": "2222222222" },
  { name: "Second", identity_number: "3333333333", base_salary: "4000", birth_date: "1995-05-05", joining_date: "05/01/2026" },
], ["9999999999"]);
assert.equal(imported.rows.length, 2);
assert.equal(imported.skippedDuplicates, 1);
assert.equal(imported.errors.length, 2);
assert.equal(imported.rows[0].gosi_new_system, true);
assert.equal(imported.rows[0].other_allowances_amount, 250);
assert.equal(imported.rows[0].salary, 6250);
assert.deepEqual(imported.rows[0].other_allowances, [{ name: "بدلات أخرى", amount: 250 }]);

// الهجرة: حراس وRPC ذرية، بلا حذف بيانات.
const sql = fs.readFileSync(
  "supabase/migrations/20261228120000_sales_purchase_payroll_phase4.sql", "utf8");
for (const needle of [
  "vat_registered", "gosi_new_system", "other_allowances_amount",
  "saudi_new_employee_rate", "absence_case_id",
  "invoices_guard_phase4", "stock_movements_guard_phase4",
  "payroll_absence_once_guard", "create_salon_invoice_atomic",
  "generate_payroll_run_atomic", "approve_payroll_run_atomic",
  "pay_payroll_run_atomic", "الإشعار الدائن يتجاوز سقف الفاتورة الأصلية",
  "عودة المخزون تتجاوز المباع", "لا يُحسم مرتين",
  "grant execute on function public.create_salon_invoice_atomic",
  "grant execute on function public.generate_payroll_run_atomic",
]) assert.ok(sql.includes(needle), needle);
assert.ok(!/delete\s+from\s+public\./i.test(sql));
assert.ok(!/drop\s+table/i.test(sql));

// الواجهة: ربط عميلة/خدمة بلا محاكاة، واستيراد يحفظ فعلياً.
const salon = fs.readFileSync("src/components/salon/SalonOperations.tsx", "utf8");
assert.ok(salon.includes("create_salon_invoice_atomic"));
assert.ok(salon.includes("العميلة المسجلة"));
assert.ok(salon.includes("الخدمة المسجلة"));
assert.ok(!salon.includes("Simulation simplified invoice"));
const imp = fs.readFileSync("src/components/hr/EmployeeImport.tsx", "utf8");
assert.ok(imp.includes('db.from("employees").insert'));
assert.ok(!imp.includes("console.log"));
const payroll = fs.readFileSync("src/components/payroll/Payroll.tsx", "utf8");
for (const needle of ["generate_payroll_run_atomic", "approve_payroll_run_atomic",
  "pay_payroll_run_atomic", "absenceDeductionOnce", "gosi_new_system"]) {
  assert.ok(payroll.includes(needle), needle);
}
const finance = fs.readFileSync("src/components/finance/Finance.tsx", "utf8");
for (const needle of ["creditNoteCap", "stockReturnCap", "linesByVatRegistration",
  "عودة مخزون إشعار دائن"]) assert.ok(finance.includes(needle), needle);

console.log("phase4 sales/purchase/payroll: ok");
