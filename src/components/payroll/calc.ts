/* منطق رواتب نقي — مرحلة 3: مكونات وبدلات وخصومات، تأمينات اجتماعية
   سعودي/غير سعودي بنسب قابلة للتعديل، مكافأة نهاية خدمة، قيود استحقاق
   وسداد، وملف حماية أجور (مدد/WPS) تصديراً محلياً CSV/SIF فقط بلا إرسال.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { round2 } from "../finance/calc.ts";
import type { JournalLineInput } from "../accounting/ledger/calc.ts";

export { round2 };

/* ===== التأمينات الاجتماعية GOSI =====
   افتراضياً: السعودي 9.75% على الموظف (معاشات 9 + ساند 0.75) و11.75%
   على صاحب العمل (9 + 0.75 + أخطار مهنية 2)، وغير السعودي أخطار مهنية
   2% على صاحب العمل فقط. الأجر الخاضع = الأساسي + السكن بحد أدنى وأقصى.
   كلها قابلة للتعديل من إعدادات الرواتب عند تغير النظام. */
export interface GosiRates {
  saudiEmployee: number;   // % اشتراك سابق قبل 2024-07-03
  saudiEmployer: number;   // %
  saudiNewEmployee?: number;  // % مشترك جديد في النظام الجديد
  saudiNewEmployer?: number;
  nonSaudiEmployee: number;
  nonSaudiEmployer: number;
  wageFloor: number;       // حد أدنى للأجر الخاضع
  wageCeiling: number;     // حد أقصى للأجر الخاضع
}
export const DEFAULT_GOSI: GosiRates = {
  saudiEmployee: 9.75, saudiEmployer: 11.75,
  saudiNewEmployee: 10.75, saudiNewEmployer: 12.75,
  nonSaudiEmployee: 0, nonSaudiEmployer: 2,
  wageFloor: 1500, wageCeiling: 45000,
};

/** الأجر الخاضع للتأمينات: الأساسي + بدل السكن (+ مكونات خاضعة) ضمن الحدين. صفر يبقى صفراً. */
export function gosiWage(basic: number, housing: number, extraSubject = 0, rates: GosiRates = DEFAULT_GOSI): number {
  const wage = round2((Number(basic) || 0) + (Number(housing) || 0) + (Number(extraSubject) || 0));
  if (wage <= 0) return 0;
  return round2(Math.min(Math.max(wage, rates.wageFloor), rates.wageCeiling));
}

export function gosiContribution(isSaudi: boolean, wage: number, rates: GosiRates = DEFAULT_GOSI, newSystem = false) {
  const employeeRate = !isSaudi ? rates.nonSaudiEmployee
    : newSystem ? (rates.saudiNewEmployee ?? DEFAULT_GOSI.saudiNewEmployee!) : rates.saudiEmployee;
  const employerRate = !isSaudi ? rates.nonSaudiEmployer
    : newSystem ? (rates.saudiNewEmployer ?? DEFAULT_GOSI.saudiNewEmployer!) : rates.saudiEmployer;
  return {
    employeeRate, employerRate,
    employee: round2(wage * employeeRate / 100),
    employer: round2(wage * employerRate / 100),
  };
}

/* ===== مكونات الراتب ===== */
export type ComponentKind = "earning" | "deduction";
export type ComponentCalc = "fixed" | "percent_basic" | "percent_basic_housing";

export interface SalaryComponentInput {
  name: string;
  kind: ComponentKind;
  calc_type: ComponentCalc;
  amount?: number;   // للمبلغ الثابت
  percent?: number;  // للنسبة
  is_gosi_subject?: boolean;
}

export function componentAmount(c: SalaryComponentInput, basic: number, housing: number): number {
  if (c.calc_type === "percent_basic") return round2((Number(basic) || 0) * (Number(c.percent) || 0) / 100);
  if (c.calc_type === "percent_basic_housing") {
    return round2(((Number(basic) || 0) + (Number(housing) || 0)) * (Number(c.percent) || 0) / 100);
  }
  return round2(Number(c.amount) || 0);
}

/* ===== قسيمة راتب شهرية ===== */
export interface PayslipInput {
  isSaudi: boolean;
  gosiNewSystem?: boolean; // مشترك جديد بعد 2024-07-03: نسب أعلى بسنة الأساس
  basic: number;
  housing: number;
  transport: number;
  otherAllowances?: number;
  components?: SalaryComponentInput[];
  overtimeHours?: number;
  overtimeAmount?: number;      // إن حُسب خارجياً (من الحضور) يُقدَّم على الساعات
  overtimeMultiplier?: number;  // افتراضياً 1.5 (أجر الساعة + 50%)
  dailyHours?: number;          // افتراضياً 8
  absenceDays?: number;
  absenceDeduction?: number;    // إن حُسب خارجياً يُقدَّم على الأيام
  lateMinutes?: number;
  lateDeduction?: number;
  otherDeductions?: number;
  rates?: GosiRates;
}

export interface Payslip {
  basic: number; housing: number; transport: number; otherAllowances: number;
  earnings: { name: string; amount: number }[];
  deductionsList: { name: string; amount: number }[];
  allowancesTotal: number;
  overtimeHours: number; overtimeAmount: number;
  gross: number;
  gosiWage: number; gosiEmployee: number; gosiEmployer: number;
  absenceDays: number; absenceDeduction: number;
  lateMinutes: number; lateDeduction: number;
  otherDeductions: number;
  deductionsTotal: number; // شاملاً تأمينات الموظف والغياب والتأخير
  net: number;
}

/** أجر اليوم = (الأساسي + البدلات الثابتة) / 30، وأجر الساعة = اليومي / ساعات اليوم. */
export function dailyWage(basic: number, housing: number, transport: number, otherAllowances = 0): number {
  return round2(((Number(basic) || 0) + (Number(housing) || 0)
    + (Number(transport) || 0) + (Number(otherAllowances) || 0)) / 30);
}

export function computePayslip(input: PayslipInput): Payslip {
  const rates = input.rates ?? DEFAULT_GOSI;
  const basic = round2(input.basic), housing = round2(input.housing);
  const transport = round2(input.transport), otherAllowances = round2(input.otherAllowances ?? 0);
  const components = input.components ?? [];
  const earnings = components.filter((c) => c.kind === "earning")
    .map((c) => ({ name: c.name, amount: componentAmount(c, basic, housing) }));
  const deductionsList = components.filter((c) => c.kind === "deduction")
    .map((c) => ({ name: c.name, amount: componentAmount(c, basic, housing) }));
  const gosiSubjectExtra = components
    .filter((c) => c.kind === "earning" && c.is_gosi_subject)
    .reduce((s, c) => s + componentAmount(c, basic, housing), 0);

  // بلا تقريب وسيط: التقريب عند النتيجة فقط حتى لا ينحرف الإضافي هللة.
  const daily = (basic + housing + transport + otherAllowances) / 30;
  const hourly = daily / (input.dailyHours || 8);
  const overtimeHours = Number(input.overtimeHours) || 0;
  const overtimeAmount = input.overtimeAmount != null
    ? round2(input.overtimeAmount)
    : round2(overtimeHours * hourly * (input.overtimeMultiplier ?? 1.5));
  const absenceDays = Number(input.absenceDays) || 0;
  const absenceDeduction = input.absenceDeduction != null
    ? round2(input.absenceDeduction) : round2(absenceDays * daily);
  const lateMinutes = Number(input.lateMinutes) || 0;
  const lateDeduction = input.lateDeduction != null
    ? round2(input.lateDeduction) : round2(lateMinutes * hourly / 60);

  const allowancesTotal = round2(housing + transport + otherAllowances
    + earnings.reduce((s, e) => s + e.amount, 0));
  const gross = round2(basic + allowancesTotal + overtimeAmount);
  const wage = gosiWage(basic, housing, gosiSubjectExtra, rates);
  const gosi = gosiContribution(input.isSaudi, wage, rates, input.gosiNewSystem === true);
  const otherDeductions = round2(input.otherDeductions ?? 0);
  const deductionsTotal = round2(
    deductionsList.reduce((s, d) => s + d.amount, 0)
    + gosi.employee + absenceDeduction + lateDeduction + otherDeductions);
  return {
    basic, housing, transport, otherAllowances, earnings, deductionsList,
    allowancesTotal, overtimeHours, overtimeAmount, gross,
    gosiWage: wage, gosiEmployee: gosi.employee, gosiEmployer: gosi.employer,
    absenceDays, absenceDeduction, lateMinutes, lateDeduction,
    otherDeductions, deductionsTotal, net: round2(gross - deductionsTotal),
  };
}

export interface RunTotals {
  gross: number; deductions: number; gosiEmployee: number;
  gosiEmployer: number; otherDeductions: number; net: number; employees: number;
}

export function runTotals(lines: {
  gross: number; deductions_total: number; gosi_employee: number;
  gosi_employer: number; net: number;
}[]): RunTotals {
  const sum = (f: (l: typeof lines[number]) => number) =>
    round2(lines.reduce((s, l) => s + (Number(f(l)) || 0), 0));
  const deductions = sum((l) => l.deductions_total);
  const gosiEmployee = sum((l) => l.gosi_employee);
  return {
    gross: sum((l) => l.gross), deductions, gosiEmployee,
    gosiEmployer: sum((l) => l.gosi_employer),
    otherDeductions: round2(deductions - gosiEmployee),
    net: sum((l) => l.net), employees: lines.length,
  };
}

/* ===== قيود الرواتب =====
   الاستحقاق: مدين مصروف رواتب (الإجمالي + تأمينات صاحب العمل)
   / دائن رواتب مستحقة (الصافي) + تأمينات مستحقة (موظف+صاحب عمل)
   + خصومات مستحقة (باقي الخصومات). السداد: مدين المستحق / دائن البنك. */
export interface PayrollAccounts {
  expense: string; payable: string; gosiPayable: string; deductionsPayable: string;
}

export function accrualJournalLines(t: RunTotals, acc: PayrollAccounts): JournalLineInput[] {
  const lines: JournalLineInput[] = [
    { account_id: acc.expense, debit: round2(t.gross + t.gosiEmployer), credit: 0 },
    { account_id: acc.payable, debit: 0, credit: t.net },
  ];
  const gosiTotal = round2(t.gosiEmployee + t.gosiEmployer);
  if (gosiTotal > 0) lines.push({ account_id: acc.gosiPayable, debit: 0, credit: gosiTotal });
  if (t.otherDeductions > 0) {
    lines.push({ account_id: acc.deductionsPayable || acc.payable, debit: 0, credit: t.otherDeductions });
  }
  return lines.filter((l) => l.debit > 0 || l.credit > 0);
}

export function payrollPaymentJournalLines(amount: number, payable: string, bankLedger: string): JournalLineInput[] {
  const amt = round2(amount);
  return [
    { account_id: payable, debit: amt, credit: 0 },
    { account_id: bankLedger, debit: 0, credit: amt },
  ];
}

/* ===== مكافأة نهاية الخدمة (نظام العمل السعودي م84/85) =====
   نصف أجر شهر عن كل سنة من أول خمس، وأجر شهر عن كل سنة بعدها،
   والأجزاء من السنة بنسبة ما قضي منها. الاستقالة: أقل من سنتين لا شيء،
   2–5 ثلث، 5–10 ثلثان، 10 فأكثر كاملة. غيرها (إنهاء/انتهاء عقد/تقاعد) كاملة. */
export type EosReason = "resignation" | "termination" | "contract_end" | "retirement" | "death" | "other";

export function serviceYears(joiningDate: string, endDate: string): number {
  const start = new Date(joiningDate).getTime();
  const end = new Date(endDate).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.round(((end - start) / (365.25 * 86_400_000)) * 10000) / 10000;
}

export function eosAward(lastMonthlyWage: number, years: number, reason: EosReason) {
  const wage = round2(lastMonthlyWage);
  const y = Math.max(0, Number(years) || 0);
  const firstFive = Math.min(y, 5) * wage * 0.5;
  const afterFive = Math.max(y - 5, 0) * wage;
  const full = round2(firstFive + afterFive);
  let factor = 1;
  if (reason === "resignation") {
    factor = y < 2 ? 0 : y < 5 ? 1 / 3 : y < 10 ? 2 / 3 : 1;
  }
  return {
    years: Math.round(y * 100) / 100, wage, fullAward: full,
    factor: Math.round(factor * 10000) / 10000,
    payable: round2(full * factor),
  };
}

/* ===== ملف حماية الأجور مدد/WPS: تصدير محلي فقط =====
   CSV للمراجعة والرفع اليدوي، وSIF نصي بسجلات رأس/موظف/خاتمة للمراجعة
   مع البنك قبل الرفع؛ صيغ البنوك تختلف فلا ادعاء قبول أو إرسال من النظام. */
export interface WpsRow {
  employeeName: string; identityNumber: string; iban: string; bankName: string;
  basic: number; housing: number; otherEarnings: number; deductions: number; net: number;
}

export const normalizeIban = (iban: string) => (iban || "").replace(/\s+/g, "").toUpperCase();

/** تحقق آيبان سعودي: SA + 22 رقماً وفحص mod-97. */
export function isValidSaudiIban(iban: string): boolean {
  const v = normalizeIban(iban);
  if (!/^SA\d{22}$/.test(v)) return false;
  const rearranged = v.slice(4) + v.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of code) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

const csvCell = (v: string | number) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function wpsCsv(rows: WpsRow[], period: string): string {
  const header = ["period", "employee_name", "identity_number", "iban", "bank_name",
    "basic_salary", "housing_allowance", "other_earnings", "deductions", "net_salary"];
  const body = rows.map((r) => [period, r.employeeName, r.identityNumber, normalizeIban(r.iban),
    r.bankName, r.basic.toFixed(2), r.housing.toFixed(2), r.otherEarnings.toFixed(2),
    r.deductions.toFixed(2), r.net.toFixed(2)].map(csvCell).join(","));
  return [header.join(","), ...body].join("\n") + "\n";
}

export function wpsSif(rows: WpsRow[], period: string, companyName: string): string {
  const total = round2(rows.reduce((s, r) => s + r.net, 0));
  const clean = (s: string) => (s || "").replace(/[|\n\r]/g, " ").trim();
  const lines = [
    `HDR|${clean(companyName)}|${period}|${rows.length}|${total.toFixed(2)}|SAR`,
    ...rows.map((r) => ["EMP", clean(r.employeeName), clean(r.identityNumber),
      normalizeIban(r.iban), clean(r.bankName), r.basic.toFixed(2), r.housing.toFixed(2),
      r.otherEarnings.toFixed(2), r.deductions.toFixed(2), r.net.toFixed(2)].join("|")),
    `TRL|${rows.length}|${total.toFixed(2)}`,
  ];
  return lines.join("\n") + "\n";
}

/** أخطاء جاهزية ملف الأجور: آيبان مفقود/غير صالح أو صافي غير موجب. */
export function wpsProblems(rows: WpsRow[]): string[] {
  const problems: string[] = [];
  rows.forEach((r) => {
    if (!isValidSaudiIban(r.iban)) problems.push(`آيبان غير صالح أو مفقود: ${r.employeeName}`);
    if (!(r.net > 0)) problems.push(`صافي غير موجب: ${r.employeeName}`);
    if (!r.identityNumber.trim()) problems.push(`رقم هوية مفقود: ${r.employeeName}`);
  });
  return problems;
}

/* ===== جزاء غياب معتمد → بند خصم موثق في أول مسيّر =====
   مكوّن راتب ثابت بكود حتمي مشتق من حالة الغياب: إعادة الاعتماد تجد
   المكوّن/الإسناد نفسه فلا ازدواج، والإسناد يُعطَّل بعد دخوله مسيّراً
   فلا يتكرر شهرياً، واسمه يحمل المرجع القانوني وتاريخ الغياب. */
export const ABSENCE_PENALTY_PREFIX = "ABS-PEN-";
export function absencePenaltyCode(absenceCaseId: string): string {
  return ABSENCE_PENALTY_PREFIX + String(absenceCaseId).replace(/-/g, "").slice(0, 12).toUpperCase();
}
export interface AbsencePenaltyCase {
  id: string; absence_date: string; deduction_amount: number;
  deduction_days?: number; reference_code?: string | null; penalty_note?: string | null;
}
export function absencePenaltyComponent(c: AbsencePenaltyCase) {
  const ref = c.reference_code?.trim() || "لائحة الجزاءات المعتمدة";
  return {
    code: absencePenaltyCode(c.id),
    name_ar: `خصم جزاء غياب ${c.absence_date} (${c.deduction_days ?? ""} يوم أجر — ${ref})`,
    name_en: `Absence penalty deduction ${c.absence_date} (${ref})`,
    kind: "deduction" as const, calc_type: "fixed" as const,
    default_amount: round2(c.deduction_amount), default_percent: 0,
    is_gosi_subject: false, is_active: true,
  };
}
export const isAbsencePenaltyCode = (code: string) => String(code).startsWith(ABSENCE_PENALTY_PREFIX);

/**
 * حسم الغياب مرة واحدة: إن دخل بند جزاء غياب معتمد في مكونات
 * الموظف فهو الحسم الموثق، ويُلغى حسم أجر الغياب القادم من ملخص
 * الحضور لنفس الفترة حتى لا يُحسم الأجر مرتين. أيام الغياب تبقى
 * ظاهرة للمراجعة. بلا بند جزاء يبقى حسم الحضور كما هو.
 */
export function absenceDeductionOnce(
  components: SalaryComponentInput[], attendanceDeduction: number,
): { deduction: number; suppressed: boolean } {
  const hasPenalty = components.some((c) => c.kind === "deduction"
    && c.name.includes("خصم جزاء غياب"));
  return hasPenalty && attendanceDeduction > 0
    ? { deduction: 0, suppressed: true }
    : { deduction: round2(attendanceDeduction), suppressed: false };
}

/* ===== فحص رواتب قبل الاعتماد (نمط SAP مبسطاً بمحتوى سعودي) =====
   تنبيهات قابلة للمراجعة قبل اعتماد المسيّر: آيبان، إقامة منتهية/قريبة،
   تغير راتب عن المسيّر السابق بعتبة 5%، خصم غياب وخطر ازدواج حسم الأجر،
   حالات غياب غير معتمدة، وصافٍ غير موجب. لا تكامل خارجي يُدّعى. */
export interface PreCheckLine {
  employee_id: string; employee_name: string; iban?: string | null;
  basic_salary: number; gross: number; deductions_total: number; net: number;
  absence_deduction?: number;
}
export interface PreCheckWarning {
  level: "error" | "warning" | "info";
  code: "iban" | "iqama_expired" | "iqama_soon" | "salary_change"
    | "absence_deduction" | "absence_double" | "absence_unapproved" | "net_nonpositive";
  employeeName: string; detail: string;
}
export function payrollPreChecks(input: {
  lines: PreCheckLine[];
  employees: { id: string; iqama_expiry?: string | null }[];
  lineComponentNames: Record<string, string[]>; // employee_id -> أسماء مكونات السطر
  previousLines?: { employee_id: string; basic_salary: number }[];
  unapprovedAbsenceEmployeeIds?: string[];
  periodEnd: string; // YYYY-MM-DD
  salaryChangeThresholdPct?: number;
}): PreCheckWarning[] {
  const out: PreCheckWarning[] = [];
  const threshold = input.salaryChangeThresholdPct ?? 5;
  const soon = new Date(input.periodEnd); soon.setDate(soon.getDate() + 30);
  const soonStr = soon.toISOString().slice(0, 10);
  for (const l of input.lines) {
    const name = l.employee_name;
    if (!isValidSaudiIban(l.iban ?? "")) {
      out.push({ level: "error", code: "iban", employeeName: name, detail: "" });
    }
    const emp = input.employees.find((e) => e.id === l.employee_id);
    if (emp?.iqama_expiry) {
      if (emp.iqama_expiry < input.periodEnd) {
        out.push({ level: "error", code: "iqama_expired", employeeName: name, detail: emp.iqama_expiry });
      } else if (emp.iqama_expiry <= soonStr) {
        out.push({ level: "warning", code: "iqama_soon", employeeName: name, detail: emp.iqama_expiry });
      }
    }
    const prev = input.previousLines?.find((p) => p.employee_id === l.employee_id);
    if (prev && prev.basic_salary > 0) {
      const pct = Math.abs(l.basic_salary - prev.basic_salary) / prev.basic_salary * 100;
      if (pct > threshold) {
        out.push({ level: "warning", code: "salary_change", employeeName: name,
          detail: `أساسي ${prev.basic_salary} ← ${l.basic_salary} (${round2(pct)}%)` });
      }
    }
    const comps = input.lineComponentNames[l.employee_id] ?? [];
    const hasPenalty = comps.some((n) => n.includes("خصم جزاء غياب"));
    if (hasPenalty) {
      out.push({ level: "info", code: "absence_deduction", employeeName: name,
        detail: comps.filter((n) => n.includes("خصم جزاء غياب")).join("، ") });
      if ((l.absence_deduction ?? 0) > 0) {
        out.push({ level: "warning", code: "absence_double", employeeName: name,
          detail: "" });
      }
    } else if ((l.absence_deduction ?? 0) > 0) {
      out.push({ level: "info", code: "absence_deduction", employeeName: name,
        detail: String(round2(l.absence_deduction ?? 0)) });
    }
    if (input.unapprovedAbsenceEmployeeIds?.includes(l.employee_id)) {
      out.push({ level: "warning", code: "absence_unapproved", employeeName: name,
        detail: "" });
    }
    if (!(l.net > 0)) {
      out.push({ level: "error", code: "net_nonpositive", employeeName: name, detail: String(round2(l.net)) });
    }
  }
  return out;
}
