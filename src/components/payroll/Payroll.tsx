import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { callAtomic, db, fmt, insertJournal, isMissingTable, num, str, type Row } from "@/lib/ops";
import { defaultAccount, selectorOptions, sourceKey, type AccountRole } from "@/lib/accountRoles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Account } from "../accounting/ledger/calc";
import { adaptInsertBody, bankLabel, bankLedgerAccountId } from "../finance/bank";
import {
  absenceDeductionOnce, accrualJournalLines, computePayslip, DEFAULT_GOSI, eosAward, isAbsencePenaltyCode, payrollPreChecks,
  payrollPaymentJournalLines, runTotals, serviceYears, wpsCsv, wpsProblems, wpsSif,
  type ComponentCalc, type ComponentKind, type EosReason, type GosiRates,
  type Payslip, type SalaryComponentInput, type WpsRow,
} from "./calc";
import { attendanceImpact } from "../attendance/calc";
import { LiveKpi } from "../live/LiveKpi";

const RUN_LABEL: Record<string, string> = {
  draft: "مسودة", pending_approval: "بانتظار الاعتماد", approved: "معتمد",
  rejected: "مرفوض", paid: "مسدد", cancelled: "ملغى",
};
const EOS_LABEL: Record<EosReason, string> = {
  resignation: "استقالة", termination: "إنهاء من صاحب العمل", contract_end: "انتهاء العقد",
  retirement: "تقاعد", death: "وفاة", other: "أخرى",
};

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export default function Payroll() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [structures, setStructures] = useState<Row[]>([]);
  const [components, setComponents] = useState<Row[]>([]);
  const [assignments, setAssignments] = useState<Row[]>([]);
  const [runs, setRuns] = useState<Row[]>([]);
  const [lines, setLines] = useState<Row[]>([]);
  const [lineComponents, setLineComponents] = useState<Row[]>([]);
  const [eosRows, setEosRows] = useState<Row[]>([]);
  const [exportsRows, setExportsRows] = useState<Row[]>([]);
  const [attendanceSummaries, setAttendanceSummaries] = useState<Row[]>([]);
  const [absenceCases, setAbsenceCases] = useState<Row[]>([]);
  const [preCheckReviewed, setPreCheckReviewed] = useState<Record<string, boolean>>({});
  const [banks, setBanks] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const [settingsRow, setSettingsRow] = useState<Row | null>(null);
  const [rates, setRates] = useState<GosiRates>(DEFAULT_GOSI);
  const [overtimeMultiplier, setOvertimeMultiplier] = useState(1.5);
  const [dailyHours, setDailyHours] = useState(8);
  const today = new Date().toISOString().slice(0, 10);

  // هيكل راتب
  const [stEmployee, setStEmployee] = useState("");
  const [stSaudi, setStSaudi] = useState(true);
  const [stGosiNew, setStGosiNew] = useState(false);
  const [stBasic, setStBasic] = useState(0); const [stHousing, setStHousing] = useState(0);
  const [stTransport, setStTransport] = useState(0); const [stOther, setStOther] = useState(0);
  const [stIban, setStIban] = useState(""); const [stBank, setStBank] = useState("");
  const [stGosiNo, setStGosiNo] = useState(""); const [stFrom, setStFrom] = useState(today);
  // مكون
  const [editComponent, setEditComponent] = useState("");
  const [compCode, setCompCode] = useState(""); const [compName, setCompName] = useState("");
  const [compKind, setCompKind] = useState<ComponentKind>("earning");
  const [compCalc, setCompCalc] = useState<ComponentCalc>("fixed");
  const [compAmount, setCompAmount] = useState(0); const [compPercent, setCompPercent] = useState(0);
  const [compGosi, setCompGosi] = useState(false);
  // إسناد مكون لموظف
  const [asEmployee, setAsEmployee] = useState(""); const [asComponent, setAsComponent] = useState("");
  const [asAmount, setAsAmount] = useState(0); const [asPercent, setAsPercent] = useState(0);
  // مسير
  const now = new Date();
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [openRun, setOpenRun] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [adjust, setAdjust] = useState<Record<string, { ot: number; abs: number; late: number; other: number }>>({});
  const [expenseAcc, setExpenseAcc] = useState(""); const [payableAcc, setPayableAcc] = useState("");
  const [gosiAcc, setGosiAcc] = useState(""); const [dedAcc, setDedAcc] = useState("");
  const [payBank, setPayBank] = useState("");
  // نهاية خدمة
  const [eosEmployee, setEosEmployee] = useState(""); const [eosEnd, setEosEnd] = useState(today);
  const [eosReason, setEosReason] = useState<EosReason>("termination");
  const [eosWage, setEosWage] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [emp, st, comp, asg, rn, ln, lc, eos, exp, bk, acc, set, compRow, attSum, absCases] = await Promise.all([
      db.from("employees").select("*").order("name", { ascending: true }),
      q("employee_salary_structures", "effective_from"), q("salary_components", "sort_order"),
      q("employee_component_assignments"), q("payroll_runs", "period_year"),
      q("payroll_lines"), q("payroll_line_components"), q("end_of_service_calculations"),
      q("wps_exports", "exported_at"), db.from("bank_accounts").select("*"),
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      db.from("payroll_settings").select("*"), fetchCurrentCompany(),
      db.from("attendance_monthly_summaries").select("*"),
      db.from("absence_cases").select("*"),
    ]);
    const firstError = st.error || comp.error || rn.error || ln.error;
    if (firstError) {
      setMissing(isMissingTable(firstError));
      setError(isMissingTable(firstError) ? null : firstError.message);
    } else {
      setMissing(false); setError(null);
      setStructures(st.data ?? []); setComponents(comp.data ?? []);
      setAssignments(asg.data ?? []); setRuns(rn.data ?? []); setLines(ln.data ?? []);
      setLineComponents(lc.data ?? []); setEosRows(eos.data ?? []); setExportsRows(exp.data ?? []);
    }
    if (!emp.error) setEmployees(emp.data ?? []);
    if (!bk.error) setBanks(bk.data ?? []);
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    if (!set.error && set.data?.length) {
      const s = set.data[0];
      setSettingsRow(s);
      setRates({
        saudiEmployee: num(s.saudi_employee_rate), saudiEmployer: num(s.saudi_employer_rate),
        saudiNewEmployee: num(s.saudi_new_employee_rate) || DEFAULT_GOSI.saudiNewEmployee,
        saudiNewEmployer: num(s.saudi_new_employer_rate) || DEFAULT_GOSI.saudiNewEmployer,
        nonSaudiEmployee: num(s.non_saudi_employee_rate), nonSaudiEmployer: num(s.non_saudi_employer_rate),
        wageFloor: num(s.gosi_wage_floor), wageCeiling: num(s.gosi_wage_ceiling),
      });
      setOvertimeMultiplier(num(s.overtime_multiplier) || 1.5);
      setDailyHours(num(s.daily_hours) || 8);
    }
    setCompany(compRow);
    // ملخص الحضور اختياري: غياب هجرة الحضور لا يعطل الرواتب.
    if (!attSum.error) setAttendanceSummaries(attSum.data ?? []);
    if (!absCases.error) setAbsenceCases(absCases.data ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    setExpenseAcc((v) => v || defaultAccount(accounts, "salaries_expense"));
    setPayableAcc((v) => v || defaultAccount(accounts, "salaries_payable"));
    setGosiAcc((v) => v || defaultAccount(accounts, "gosi_payable"));
    setDedAcc((v) => v || defaultAccount(accounts, "deductions_payable"));
  }, [accounts]);

  const employeeName = (id: string) => str(employees.find((e) => str(e.id) === id)?.name) || id;
  const activeStructure = useCallback((employeeId: string) =>
    structures.filter((s) => str(s.employee_id) === employeeId && s.is_active !== false)
      .sort((a, b) => str(b.effective_from).localeCompare(str(a.effective_from)))[0],
  [structures]);
  const linesOfRun = useCallback((runId: string) =>
    lines.filter((l) => str(l.payroll_run_id) === runId), [lines]);

  const componentsFor = useCallback((employeeId: string): SalaryComponentInput[] =>
    assignments
      .filter((a) => str(a.employee_id) === employeeId && a.is_active !== false)
      .flatMap((a) => {
        const c = components.find((x) => str(x.id) === str(a.component_id) && x.is_active !== false);
        if (!c) return [];
        return [{
          name: str(c.name_ar), kind: str(c.kind) as ComponentKind,
          calc_type: str(c.calc_type) as ComponentCalc,
          amount: a.amount != null ? num(a.amount) : num(c.default_amount),
          percent: a.percent != null ? num(a.percent) : num(c.default_percent),
          is_gosi_subject: c.is_gosi_subject === true,
        }];
      }), [assignments, components]);

  const accountSelect = (value: string, set: (v: string) => void, label: string, role: AccountRole) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value}
        onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الحساب…")}</option>
        {selectorOptions(accounts, role).map((a) => <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>)}
      </select></div>
  );
  const employeeSelect = (value: string, set: (v: string) => void, label: string) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value}
        onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الموظف…")}</option>
        {employees.map((e) => <option key={str(e.id)} value={str(e.id)}>{str(e.name)}</option>)}
      </select></div>
  );
  const numField = (label: string, value: number, set: (n: number) => void, step = "0.01") => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <Input type="number" min="0" step={step} value={value || ""}
        onChange={(e) => set(Number(e.target.value) || 0)} /></div>
  );

  function pickStructureEmployee(id: string) {
    setStEmployee(id);
    const emp = employees.find((e) => str(e.id) === id);
    const st = activeStructure(id);
    setStSaudi(st ? st.is_saudi !== false : str(emp?.nationality).includes("سعود"));
    setStGosiNew(st ? st.gosi_new_system === true : emp?.gosi_new_system === true);
    setStBasic(st ? num(st.basic_salary) : num(emp?.base_salary) || num(emp?.salary));
    setStHousing(st ? num(st.housing_allowance) : num(emp?.housing_allowance));
    setStTransport(st ? num(st.transportation_allowance) : num(emp?.transportation_allowance));
    setStOther(st ? num(st.other_allowances) : num(emp?.other_allowances_amount));
    setStIban(str(st?.iban) || str(emp?.iban)); setStBank(str(st?.bank_name) || str(emp?.bank_name)); setStGosiNo(str(st?.gosi_number));
  }

  async function saveStructure() {
    if (!stEmployee) { toast({ title: tr("اختر الموظف"), variant: "destructive" }); return; }
    if (!(stBasic > 0)) { toast({ title: tr("الراتب الأساسي يجب أن يكون أكبر من صفر"), variant: "destructive" }); return; }
    setSaving(true);
    for (const old of structures.filter((s) => str(s.employee_id) === stEmployee && s.is_active !== false)) {
      await db.from("employee_salary_structures")
        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(old.id));
    }
    const { data: auth } = await db.auth.getUser();
    const structureBody: Row = {
      company_id: company?.id ?? null, employee_id: stEmployee, effective_from: stFrom,
      is_saudi: stSaudi, gosi_new_system: stGosiNew,
      basic_salary: stBasic, housing_allowance: stHousing,
      transportation_allowance: stTransport, other_allowances: stOther,
      iban: stIban.trim() || null, bank_name: stBank.trim() || null,
      gosi_number: stGosiNo.trim() || null, is_active: true,
      created_by: auth.user?.id ?? null,
    };
    let res = await db.from("employee_salary_structures").insert(structureBody).select("id").single();
    if (res.error && /column|schema/i.test(res.error.message)) {
      const { gosi_new_system: _drop, ...legacy } = structureBody;
      res = await db.from("employee_salary_structures").insert(legacy).select("id").single();
      if (!res.error) toast({ title: tr("حُفظ الهيكل — نظام التأمينات الجديد يُحفظ بعد هجرة مرحلة 4") });
    }
    setSaving(false);
    if (res.error) toast({ title: tr("فشل حفظ هيكل الراتب"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("حُفظ هيكل الراتب") });
    await load();
  }

  async function saveComponent() {
    if (!compCode.trim() || !compName.trim()) {
      toast({ title: tr("اكتب رمز المكون واسمه"), variant: "destructive" }); return;
    }
    const body: Row = {
      company_id: company?.id ?? null, code: compCode.trim(), name_ar: compName.trim(),
      kind: compKind, calc_type: compCalc, default_amount: compAmount,
      default_percent: compPercent, is_gosi_subject: compGosi,
      updated_at: new Date().toISOString(),
    };
    const res = editComponent
      ? await db.from("salary_components").update(body).eq("id", editComponent)
      : await db.from("salary_components").insert(body).select("id").single();
    if (res.error) toast({ title: tr("فشل حفظ المكون"), description: res.error.message, variant: "destructive" });
    else { toast({ title: tr("حُفظ المكون") }); setEditComponent(""); setCompCode(""); setCompName(""); }
    await load();
  }

  async function saveAssignment() {
    if (!asEmployee || !asComponent) {
      toast({ title: tr("اختر الموظف والمكون"), variant: "destructive" }); return;
    }
    const existing = assignments.find((a) =>
      str(a.employee_id) === asEmployee && str(a.component_id) === asComponent);
    const body: Row = {
      company_id: company?.id ?? null, employee_id: asEmployee, component_id: asComponent,
      amount: asAmount || null, percent: asPercent || null, is_active: true,
      updated_at: new Date().toISOString(),
    };
    const res = existing
      ? await db.from("employee_component_assignments").update(body).eq("id", str(existing.id))
      : await db.from("employee_component_assignments").insert(body).select("id").single();
    if (res.error) toast({ title: tr("فشل إسناد المكون"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("أُسند المكون للموظف") });
    await load();
  }

  async function saveSettings() {
    const body: Row = {
      company_id: company?.id ?? null,
      saudi_employee_rate: rates.saudiEmployee, saudi_employer_rate: rates.saudiEmployer,
      saudi_new_employee_rate: rates.saudiNewEmployee ?? DEFAULT_GOSI.saudiNewEmployee,
      saudi_new_employer_rate: rates.saudiNewEmployer ?? DEFAULT_GOSI.saudiNewEmployer,
      non_saudi_employee_rate: rates.nonSaudiEmployee, non_saudi_employer_rate: rates.nonSaudiEmployer,
      gosi_wage_floor: rates.wageFloor, gosi_wage_ceiling: rates.wageCeiling,
      overtime_multiplier: overtimeMultiplier, daily_hours: dailyHours,
      updated_at: new Date().toISOString(),
    };
    let res = settingsRow
      ? await db.from("payroll_settings").update(body).eq("id", str(settingsRow.id))
      : await db.from("payroll_settings").insert(body).select("id").single();
    if (res.error && /column|schema/i.test(res.error.message)) {
      const { saudi_new_employee_rate: _a, saudi_new_employer_rate: _b, ...legacy } = body;
      res = settingsRow
        ? await db.from("payroll_settings").update(legacy).eq("id", str(settingsRow.id))
        : await db.from("payroll_settings").insert(legacy).select("id").single();
    }
    if (res.error) toast({ title: tr("فشل حفظ إعدادات الرواتب"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("حُفظت نسب التأمينات والإعدادات") });
    await load();
  }

  const payslipFor = useCallback((employeeId: string, extra?: Partial<Parameters<typeof computePayslip>[0]>): Payslip | null => {
    const st = activeStructure(employeeId);
    if (!st) return null;
    return computePayslip({
      isSaudi: st.is_saudi !== false, gosiNewSystem: st.gosi_new_system === true,
      basic: num(st.basic_salary),
      housing: num(st.housing_allowance), transport: num(st.transportation_allowance),
      otherAllowances: num(st.other_allowances), components: componentsFor(employeeId),
      overtimeMultiplier, dailyHours, rates, ...extra,
    });
  }, [activeStructure, componentsFor, overtimeMultiplier, dailyHours, rates]);

  async function generateRun() {
    const existing = runs.find((r) => num(r.period_year) === periodYear
      && num(r.period_month) === periodMonth && r.status !== "cancelled");
    if (existing) {
      toast({ title: tr("يوجد مسير لهذه الفترة بالفعل: {0}", str(existing.number)), variant: "destructive" });
      return;
    }
    const withStructure = employees.filter((e) => activeStructure(str(e.id)));
    if (!withStructure.length) {
      toast({ title: tr("لا هياكل رواتب نشطة؛ عرّف هيكلاً لموظف واحد على الأقل أولاً"), variant: "destructive" });
      return;
    }
    setSaving(true);
    const slips = withStructure.map((e) => {
      const summary = attendanceSummaries.find((x) => str(x.employee_id) === str(e.id)
        && num(x.period_year) === periodYear && num(x.period_month) === periodMonth);
      const st = activeStructure(str(e.id))!;
      const fixedWage = num(st.basic_salary) + num(st.housing_allowance)
        + num(st.transportation_allowance) + num(st.other_allowances);
      const impact = summary ? attendanceImpact({
        absentDays: num(summary.absent_days), lateMinutes: num(summary.late_minutes),
        overtimeMinutes: num(summary.overtime_minutes),
      }, fixedWage, dailyHours, overtimeMultiplier) : null;
      // حسم الغياب مرة واحدة: بند جزاء معتمد يلغي حسم حضور الفترة.
      const once = impact
        ? absenceDeductionOnce(componentsFor(str(e.id)), impact.absenceDeduction)
        : { deduction: 0, suppressed: false };
      return {
        emp: e, summary, absenceSuppressed: once.suppressed,
        slip: payslipFor(str(e.id), summary && impact ? {
          overtimeHours: num(summary.overtime_hours), overtimeAmount: impact.overtimeAmount,
          absenceDays: num(summary.absent_days), absenceDeduction: once.deduction,
          lateMinutes: num(summary.late_minutes), lateDeduction: impact.lateDeduction,
        } : undefined)!,
      };
    });
    const totals = runTotals(slips.map(({ slip }) => ({
      gross: slip.gross, deductions_total: slip.deductionsTotal,
      gosi_employee: slip.gosiEmployee, gosi_employer: slip.gosiEmployer, net: slip.net,
    })));
    const { data: auth } = await db.auth.getUser();
    const number = `PAY-${periodYear}-${String(periodMonth).padStart(2, "0")}`;
    // بنود جزاء الغياب الداخلة هذا المسير: تُعطَّل إسناداتها معه ذرياً.
    const penaltyAssignments = slips.flatMap(({ emp }) =>
      assignments.filter((x) => str(x.employee_id) === str(emp.id) && x.is_active !== false)
        .filter((x) => isAbsencePenaltyCode(
          str(components.find((c) => str(c.id) === str(x.component_id))?.code)))
        .map((x) => ({ assignment: x, emp })));
    const linePayload = slips.map(({ emp, slip, summary }) => {
      const st = activeStructure(str(emp.id))!;
      const compIdByName = new Map(components.map((c) => [str(c.name_ar), str(c.id)]));
      return {
        employee_id: str(emp.id), employee_name: str(emp.name),
        identity_number: str(emp.identity_number) || null,
        is_saudi: st.is_saudi !== false, gosi_new_system: st.gosi_new_system === true,
        iban: str(st.iban) || null, bank_name: str(st.bank_name) || null,
        basic_salary: slip.basic, housing_allowance: slip.housing,
        transportation_allowance: slip.transport, other_allowances: slip.otherAllowances,
        allowances_total: slip.allowancesTotal, overtime_hours: slip.overtimeHours,
        overtime_amount: slip.overtimeAmount, gross: slip.gross,
        gosi_wage: slip.gosiWage, gosi_employee: slip.gosiEmployee, gosi_employer: slip.gosiEmployer,
        absence_days: slip.absenceDays, absence_deduction: slip.absenceDeduction,
        late_minutes: slip.lateMinutes, late_deduction: slip.lateDeduction,
        other_deductions: slip.otherDeductions, deductions_total: slip.deductionsTotal,
        net: slip.net,
        attendance_summary_id: summary ? str(summary.id) : null,
        components: [
          ...slip.earnings.map((e2) => ({ name: e2.name, kind: "earning", amount: e2.amount,
            component_id: compIdByName.get(e2.name) || null })),
          ...slip.deductionsList.map((d) => ({ name: d.name, kind: "deduction", amount: d.amount,
            component_id: compIdByName.get(d.name) || null })),
        ],
      };
    });
    /* ذرياً: مسير + سطور + مكونات + تعطيل جزاء الغياب + ربط ملخص
       الحضور في معاملة واحدة؛ فترة موجودة تعيد المسير نفسه. */
    const rpc = await callAtomic<Row>("generate_payroll_run_atomic", {
      p_company_id: company?.id ?? null, p_number: number,
      p_period_year: periodYear, p_period_month: periodMonth,
      p_totals: {
        total_gross: totals.gross, total_deductions: totals.deductions,
        total_gosi_employee: totals.gosiEmployee, total_gosi_employer: totals.gosiEmployer,
        total_net: totals.net, employee_count: totals.employees,
      },
      p_lines: linePayload,
      p_penalty_assignment_ids: penaltyAssignments.map(({ assignment }) => str(assignment.id)),
    });
    if (!rpc.missingRpc) {
      setSaving(false);
      if (rpc.error) {
        toast({ title: tr("فشل توليد المسير ذرياً؛ لم يُكتب شيء جزئي"), description: rpc.error, variant: "destructive" });
        return;
      }
      const runId = str(rpc.data?.run_id);
      toast({ title: rpc.data?.already
        ? tr("يوجد مسير لهذه الفترة بالفعل؛ لم يُكرر")
        : tr("أُنشئ مسير الرواتب مسودة ذرياً") });
      if (runId) setOpenRun(runId);
      await load();
      return;
    }
    // ما قبل هجرة مرحلة 4: مسار قديم معلن، بلا ادعاء ذرية.
    const res = await db.from("payroll_runs").insert({
      company_id: company?.id ?? null, number,
      period_year: periodYear, period_month: periodMonth, status: "draft",
      total_gross: totals.gross, total_deductions: totals.deductions,
      total_gosi_employee: totals.gosiEmployee, total_gosi_employer: totals.gosiEmployer,
      total_net: totals.net, employee_count: totals.employees,
      created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل إنشاء المسير"), description: res.error?.message, variant: "destructive" });
      return;
    }
    const runId = str(res.data.id);
    let failedLines = 0;
    for (const line of linePayload) {
      const { components: comps, attendance_summary_id, gosi_new_system: _g, ...lineBody } = line;
      const lr = await db.from("payroll_lines").insert({
        company_id: company?.id ?? null, payroll_run_id: runId, ...lineBody,
        ...(attendance_summary_id ? { attendance_summary_id } : {}),
      }).select("id").single();
      if (lr.error || !lr.data) { failedLines += 1; continue; }
      if (comps.length) {
        await db.from("payroll_line_components").insert(comps.map((c) => ({
          company_id: company?.id ?? null, payroll_line_id: str(lr.data?.id),
          component_id: c.component_id, name: c.name, kind: c.kind, amount: c.amount,
        })));
      }
    }
    for (const { assignment, emp } of penaltyAssignments) {
      await db.from("employee_component_assignments")
        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(assignment.id));
      await db.from("audit_log").insert({
        company_id: company?.id ?? null, actor_id: auth.user?.id ?? null,
        module: "الرواتب", entity: "employee_component_assignments",
        entity_id: str(assignment.id),
        action: `طُبق بند خصم جزاء غياب في مسيّر ${number} وعُطّل إسناده`,
        reason: str(emp.name), source: "web",
      }).select("id").single();
    }
    for (const { summary } of slips) {
      if (summary) {
        await db.from("attendance_monthly_summaries")
          .update({ payroll_run_id: runId, updated_at: new Date().toISOString() })
          .eq("id", str(summary.id));
      }
    }
    setSaving(false);
    toast({ title: failedLines
      ? tr("أُنشئ المسير لكن فشل {0} سطر؛ طبّق هجرة مرحلة 4 للذرية وراجع المسير", failedLines)
      : tr("أُنشئ مسير الرواتب مسودة (مسار ما قبل هجرة مرحلة 4)") });
    setOpenRun(runId);
    await load();
  }

  async function refreshRunTotals(runId: string, freshLines: Row[]) {
    const totals = runTotals(freshLines.map((l) => ({
      gross: num(l.gross), deductions_total: num(l.deductions_total),
      gosi_employee: num(l.gosi_employee), gosi_employer: num(l.gosi_employer), net: num(l.net),
    })));
    await db.from("payroll_runs").update({
      total_gross: totals.gross, total_deductions: totals.deductions,
      total_gosi_employee: totals.gosiEmployee, total_gosi_employer: totals.gosiEmployer,
      total_net: totals.net, employee_count: totals.employees,
      updated_at: new Date().toISOString(),
    }).eq("id", runId);
    return totals;
  }

  /** تعديل إضافي/غياب/تأخير/خصم آخر على سطر مسودة وإعادة حسابه. */
  async function saveLineAdjust(line: Row) {
    const a = adjust[str(line.id)] ?? {
      ot: num(line.overtime_hours), abs: num(line.absence_days),
      late: num(line.late_minutes), other: num(line.other_deductions),
    };
    const comps: SalaryComponentInput[] = lineComponents
      .filter((c) => str(c.payroll_line_id) === str(line.id))
      .map((c) => ({
        name: str(c.name), kind: str(c.kind) as ComponentKind, calc_type: "fixed",
        amount: num(c.amount),
        is_gosi_subject: components.find((x) => str(x.name_ar) === str(c.name))?.is_gosi_subject === true,
      }));
    const slip = computePayslip({
      isSaudi: line.is_saudi !== false,
      gosiNewSystem: line.gosi_new_system === true
        || activeStructure(str(line.employee_id))?.gosi_new_system === true,
      basic: num(line.basic_salary),
      housing: num(line.housing_allowance), transport: num(line.transportation_allowance),
      otherAllowances: num(line.other_allowances), components: comps,
      overtimeHours: a.ot, absenceDays: a.abs, lateMinutes: a.late,
      otherDeductions: a.other, overtimeMultiplier, dailyHours, rates,
    });
    if (slip.net < 0) {
      toast({ title: tr("الصافي سالب بعد الخصومات؛ راجع خصومات {0}", str(line.employee_name)), variant: "destructive" });
      return;
    }
    const body: Row = {
      allowances_total: slip.allowancesTotal, overtime_hours: slip.overtimeHours,
      overtime_amount: slip.overtimeAmount, gross: slip.gross, gosi_wage: slip.gosiWage,
      gosi_employee: slip.gosiEmployee, gosi_employer: slip.gosiEmployer,
      absence_days: slip.absenceDays, absence_deduction: slip.absenceDeduction,
      late_minutes: slip.lateMinutes, late_deduction: slip.lateDeduction,
      other_deductions: slip.otherDeductions, deductions_total: slip.deductionsTotal,
      net: slip.net, updated_at: new Date().toISOString(),
    };
    const res = await db.from("payroll_lines").update(body).eq("id", str(line.id));
    if (res.error) {
      toast({ title: tr("فشل تحديث سطر المسير"), description: res.error.message, variant: "destructive" });
      return;
    }
    const fresh = linesOfRun(str(line.payroll_run_id))
      .map((l) => (str(l.id) === str(line.id) ? { ...l, ...body } : l));
    await refreshRunTotals(str(line.payroll_run_id), fresh);
    toast({ title: tr("أُعيد حساب سطر الموظف") });
    await load();
  }

  /** فحص رواتب قبل الاعتماد على نمط SAP: آيبان/إقامة/تغير راتب/غياب. */
  const preChecksFor = useCallback((run: Row) => {
    const runLines = linesOfRun(str(run.id));
    const prevRun = [...runs]
      .filter((r) => str(r.id) !== str(run.id) && r.status !== "cancelled"
        && (num(r.period_year) < num(run.period_year)
          || (num(r.period_year) === num(run.period_year) && num(r.period_month) < num(run.period_month))))
      .sort((a, b) => (num(b.period_year) * 12 + num(b.period_month))
        - (num(a.period_year) * 12 + num(a.period_month)))[0];
    const names: Record<string, string[]> = {};
    for (const l of runLines) {
      names[str(l.employee_id)] = lineComponents
        .filter((c) => str(c.payroll_line_id) === str(l.id)).map((c) => str(c.name));
    }
    return payrollPreChecks({
      lines: runLines.map((l) => ({
        employee_id: str(l.employee_id), employee_name: str(l.employee_name),
        iban: str(l.iban) || null, basic_salary: num(l.basic_salary),
        gross: num(l.gross), deductions_total: num(l.deductions_total),
        net: num(l.net), absence_deduction: num(l.absence_deduction),
      })),
      employees: employees.map((e) => ({ id: str(e.id), iqama_expiry: str(e.iqama_expiry) || null })),
      lineComponentNames: names,
      previousLines: prevRun ? linesOfRun(str(prevRun.id)).map((l) => ({
        employee_id: str(l.employee_id), basic_salary: num(l.basic_salary),
      })) : undefined,
      unapprovedAbsenceEmployeeIds: absenceCases
        .filter((c) => ["detected", "notified", "excuse_submitted", "unexcused"].includes(str(c.status)))
        .map((c) => str(c.employee_id)),
      periodEnd: `${num(run.period_year)}-${String(num(run.period_month)).padStart(2, "0")}-28`,
    });
  }, [runs, linesOfRun, lineComponents, employees, absenceCases]);

  async function transitionRun(run: Row, status: string) {
    const { data: auth } = await db.auth.getUser();
    const body: Row = { status, updated_at: new Date().toISOString() };
    if (status === "pending_approval") body.submitted_by = auth.user?.id ?? null;
    if (status === "rejected") body.rejection_reason = rejectReason.trim() || null;
    if (status === "approved") {
      const warnings = preChecksFor(run).filter((w) => w.level !== "info");
      if (warnings.length && !preCheckReviewed[str(run.id)]) {
        toast({ title: tr("راجع تنبيهات فحص الرواتب قبل الاعتماد وعلّم تأكيد المراجعة في تفاصيل المسيّر"), variant: "destructive" });
        setOpenRun(str(run.id));
        return;
      }
      if (!expenseAcc || !payableAcc || !gosiAcc) {
        toast({ title: tr("اربط حسابات مصروف الرواتب والرواتب المستحقة والتأمينات من خريطة الحسابات قبل الاعتماد"), variant: "destructive" });
        return;
      }
      const totals = runTotals(linesOfRun(str(run.id)).map((l) => ({
        gross: num(l.gross), deductions_total: num(l.deductions_total),
        gosi_employee: num(l.gosi_employee), gosi_employer: num(l.gosi_employer), net: num(l.net),
      })));
      if (totals.net < 0) {
        toast({ title: tr("صافي المسير سالب؛ صحح الخصومات قبل الاعتماد"), variant: "destructive" }); return;
      }
      setSaving(true);
      const periodEnd = `${num(run.period_year)}-${String(num(run.period_month)).padStart(2, "0")}-28`;
      const accrualLines = accrualJournalLines(totals, {
        expense: expenseAcc, payable: payableAcc, gosiPayable: gosiAcc,
        deductionsPayable: dedAcc || payableAcc,
      });
      /* ذرياً: قيد الاستحقاق + حالة الاعتماد والحسابات معاً. */
      const rpc = await callAtomic<Row>("approve_payroll_run_atomic", {
        p_run_id: str(run.id), p_journal_date: periodEnd,
        p_journal_description: `${tr("استحقاق رواتب")} ${str(run.number)}`,
        p_journal_lines: accrualLines,
        p_expense_account_id: expenseAcc, p_payable_account_id: payableAcc,
        p_gosi_payable_account_id: gosiAcc,
        p_deductions_payable_account_id: dedAcc || null,
      });
      if (!rpc.missingRpc) {
        setSaving(false);
        if (rpc.error) {
          toast({ title: tr("فشل اعتماد المسير ذرياً"), description: rpc.error, variant: "destructive" });
          return;
        }
        toast({ title: tr("اعتُمد المسير ورُحِّل قيد الاستحقاق") });
        await load();
        return;
      }
      const journal = await insertJournal(
        `${tr("استحقاق رواتب")} ${str(run.number)}`, periodEnd, str(run.number),
        accrualLines, { idempotencyKey: sourceKey("payroll-accrual", str(run.id)) });
      setSaving(false);
      if (!journal.id) {
        toast({ title: tr("فشل ترحيل قيد استحقاق الرواتب"), description: journal.error ?? undefined, variant: "destructive" });
        return;
      }
      body.accrual_journal_entry_id = journal.id;
      body.expense_account_id = expenseAcc; body.payable_account_id = payableAcc;
      body.gosi_payable_account_id = gosiAcc; body.deductions_payable_account_id = dedAcc || null;
      body.approved_by = auth.user?.id ?? null; body.approved_at = new Date().toISOString();
    }
    const res = await db.from("payroll_runs").update(body).eq("id", str(run.id));
    if (res.error) toast({ title: tr("فشل تحديث المسير"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("حُدّث المسير") });
    await load();
  }

  async function recordBankOut(amount: number, reference: string, description: string) {
    if (!payBank) return;
    let body: Row = {
      company_id: company?.id ?? null, bank_account_id: payBank, txn_date: today,
      transaction_date: today, description, amount: -amount, reference,
      reconciled: true, reconciled_at: new Date().toISOString(),
    };
    for (let attempt = 0; attempt < 12; attempt++) {
      const bt = await db.from("bank_transactions").insert(body).select("id").single();
      if (!bt.error) return;
      const next = adaptInsertBody(body, bt.error.message || "");
      if (!next) {
        toast({ title: tr("سُجل السداد لكن فشل قيده في حركة البنك"), description: bt.error.message, variant: "destructive" });
        return;
      }
      body = next;
    }
  }

  async function payRun(run: Row, kind: "net" | "gosi") {
    const bank = banks.find((b) => str(b.id) === payBank);
    const bankLedger = bankLedgerAccountId(bank) || defaultAccount(accounts, "cash");
    if (!bankLedger) { toast({ title: tr("اختر حساباً بنكياً للسداد"), variant: "destructive" }); return; }
    const amount = kind === "net" ? num(run.total_net)
      : Math.round((num(run.total_gosi_employee) + num(run.total_gosi_employer)) * 100) / 100;
    const payable = kind === "net"
      ? str(run.payable_account_id) || payableAcc
      : str(run.gosi_payable_account_id) || gosiAcc;
    if (!payable || !(amount > 0)) {
      toast({ title: tr("لا مبلغ مستحقاً للسداد أو حساب المستحق غير محدد"), variant: "destructive" }); return;
    }
    setSaving(true);
    const payLines = payrollPaymentJournalLines(amount, payable, bankLedger);
    /* ذرياً: قيد + حركة بنك + حالة سداد، وإعادة النداء لا تكرر. */
    const rpc = await callAtomic<Row>("pay_payroll_run_atomic", {
      p_run_id: str(run.id), p_kind: kind, p_amount: amount,
      p_bank_account_id: payBank || null, p_payment_date: today,
      p_journal_description: `${kind === "net" ? tr("سداد رواتب") : tr("سداد تأمينات اجتماعية")} ${str(run.number)}`,
      p_journal_lines: payLines,
    });
    if (!rpc.missingRpc) {
      setSaving(false);
      if (rpc.error) {
        toast({ title: tr("فشل سداد المسير ذرياً"), description: rpc.error, variant: "destructive" });
        return;
      }
      toast({ title: rpc.data?.already
        ? tr("هذا السداد مسجل بالفعل؛ لم يُكرر")
        : kind === "net" ? tr("سُددت الرواتب ورُحِّل قيدها") : tr("سُددت التأمينات ورُحِّل قيدها") });
      await load();
      return;
    }
    const journal = await insertJournal(
      `${kind === "net" ? tr("سداد رواتب") : tr("سداد تأمينات اجتماعية")} ${str(run.number)}`,
      today, str(run.number), payLines,
      { idempotencyKey: sourceKey(`payroll-pay-${kind}`, str(run.id)) });
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل ترحيل قيد السداد"), description: journal.error ?? undefined, variant: "destructive" });
      return;
    }
    await recordBankOut(amount, str(run.number),
      `${kind === "net" ? tr("سداد رواتب") : tr("سداد تأمينات")} ${str(run.number)}`);
    const body: Row = kind === "net"
      ? { status: "paid", paid_at: new Date().toISOString(),
          payment_journal_entry_id: journal.id, bank_account_id: payBank || null,
          updated_at: new Date().toISOString() }
      : { gosi_paid_at: new Date().toISOString(),
          gosi_payment_journal_entry_id: journal.id, updated_at: new Date().toISOString() };
    await db.from("payroll_runs").update(body).eq("id", str(run.id));
    setSaving(false);
    toast({ title: kind === "net" ? tr("سُددت الرواتب ورُحِّل قيدها") : tr("سُددت التأمينات ورُحِّل قيدها") });
    await load();
  }

  async function exportWps(run: Row, format: "csv" | "sif") {
    const rows: WpsRow[] = linesOfRun(str(run.id)).map((l) => ({
      employeeName: str(l.employee_name), identityNumber: str(l.identity_number),
      iban: str(l.iban), bankName: str(l.bank_name),
      basic: num(l.basic_salary), housing: num(l.housing_allowance),
      otherEarnings: Math.round((num(l.gross) - num(l.basic_salary) - num(l.housing_allowance)) * 100) / 100,
      deductions: num(l.deductions_total), net: num(l.net),
    }));
    const problems = wpsProblems(rows);
    if (problems.length) {
      toast({ title: tr("ملف الأجور غير جاهز: {0}", problems[0]), variant: "destructive" });
      return;
    }
    const period = `${num(run.period_year)}-${String(num(run.period_month)).padStart(2, "0")}`;
    const companyName = str(company?.name) || str(company?.company_name) || "Company";
    const content = format === "csv" ? wpsCsv(rows, period) : wpsSif(rows, period, companyName);
    const fileName = `wps-${period}.${format}`;
    download(fileName, content);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("wps_exports").insert({
      company_id: company?.id ?? null, payroll_run_id: str(run.id), format,
      file_name: fileName, employee_count: rows.length,
      total_net: num(run.total_net), status: "exported_not_submitted",
      exported_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) toast({ title: tr("صُدِّر الملف لكن فشل تسجيل التصدير"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("صُدِّر ملف حماية الأجور للرفع اليدوي في مدد أو البنك؛ لم يُرسل من النظام") });
    await load();
  }

  const eosPreview = useMemo(() => {
    const emp = employees.find((e) => str(e.id) === eosEmployee);
    if (!emp) return null;
    const years = serviceYears(str(emp.joining_date), eosEnd);
    return { years, ...eosAward(eosWage, years, eosReason) };
  }, [employees, eosEmployee, eosEnd, eosWage, eosReason]);

  async function saveEos() {
    const emp = employees.find((e) => str(e.id) === eosEmployee);
    if (!emp || !eosPreview) { toast({ title: tr("اختر الموظف"), variant: "destructive" }); return; }
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("end_of_service_calculations").insert({
      company_id: company?.id ?? null, employee_id: eosEmployee,
      employee_name: str(emp.name), joining_date: str(emp.joining_date), end_date: eosEnd,
      reason: eosReason, last_monthly_wage: eosWage, service_years: eosPreview.years,
      full_award: eosPreview.fullAward, factor: eosPreview.factor, payable: eosPreview.payable,
      status: "draft", created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) toast({ title: tr("فشل حفظ حساب نهاية الخدمة"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("حُفظ حساب مكافأة نهاية الخدمة") });
    await load();
  }

  async function transitionEos(row: Row, action: "approve" | "pay" | "cancel") {
    if (action === "cancel") {
      await db.from("end_of_service_calculations")
        .update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", str(row.id));
      await load(); return;
    }
    const amount = num(row.payable);
    if (action === "approve") {
      if (!expenseAcc || !payableAcc) {
        toast({ title: tr("اختر حسابي المصروف والمستحق قبل الاعتماد"), variant: "destructive" }); return;
      }
      const journal = amount > 0 ? await insertJournal(
        `${tr("مكافأة نهاية خدمة")} — ${str(row.employee_name)}`, str(row.end_date) || today,
        `EOS-${str(row.id).slice(0, 8)}`,
        payrollPaymentJournalLines(amount, expenseAcc, payableAcc),
        { idempotencyKey: sourceKey("eos-accrual", str(row.id)) })
        : { id: null, error: null };
      if (amount > 0 && !journal.id) {
        toast({ title: tr("فشل ترحيل قيد نهاية الخدمة"), description: journal.error ?? undefined, variant: "destructive" });
        return;
      }
      const { data: auth } = await db.auth.getUser();
      await db.from("end_of_service_calculations").update({
        status: "approved", accrual_journal_entry_id: journal.id,
        approved_by: auth.user?.id ?? null, approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", str(row.id));
    } else {
      const bank = banks.find((b) => str(b.id) === payBank);
      const bankLedger = bankLedgerAccountId(bank) || defaultAccount(accounts, "cash");
      if (!bankLedger || !payableAcc) {
        toast({ title: tr("اختر حساباً بنكياً وحساب المستحق للسداد"), variant: "destructive" }); return;
      }
      const journal = amount > 0 ? await insertJournal(
        `${tr("سداد مكافأة نهاية خدمة")} — ${str(row.employee_name)}`, today,
        `EOS-${str(row.id).slice(0, 8)}`,
        payrollPaymentJournalLines(amount, payableAcc, bankLedger),
        { idempotencyKey: sourceKey("eos-pay", str(row.id)) })
        : { id: null, error: null };
      if (amount > 0 && !journal.id) {
        toast({ title: tr("فشل ترحيل قيد سداد نهاية الخدمة"), description: journal.error ?? undefined, variant: "destructive" });
        return;
      }
      if (amount > 0) await recordBankOut(amount, `EOS-${str(row.id).slice(0, 8)}`, tr("سداد مكافأة نهاية خدمة"));
      await db.from("end_of_service_calculations").update({
        status: "paid", payment_journal_entry_id: journal.id,
        bank_account_id: payBank || null, paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", str(row.id));
    }
    toast({ title: tr("حُدّث حساب نهاية الخدمة") });
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (error) return (
    <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل الرواتب")}</AlertTitle>
      <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block"
        onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
  );
  if (missing) return (
    <Alert><AlertTitle>{tr("الرواتب غير مفعّلة بعد")}</AlertTitle>
      <AlertDescription>{tr("جداول هياكل الرواتب والمكونات والمسير لم تُطبَّق على قاعدة البيانات بعد. بعد تطبيق هجرة الرواتب ستظهر هنا الدورة كاملة من الهيكل إلى السداد وملف حماية الأجور.")}</AlertDescription></Alert>
  );

  const activeStructures = structures.filter((s) => s.is_active !== false);
  /* مسيرات مرتبة بالفترة: الأخير مقابل السابق الحقيقي، وسلسلة آخر 6 مسيرات. */
  const runsByPeriod = [...runs].filter((r) => r.status !== "cancelled")
    .sort((a, b) => (num(a.period_year) * 12 + num(a.period_month))
      - (num(b.period_year) * 12 + num(b.period_month))
      || str(a.created_at).localeCompare(str(b.created_at)));
  const latestRun = runsByPeriod[runsByPeriod.length - 1];
  const prevRun = runsByPeriod[runsByPeriod.length - 2];
  const runSeries = (key: string) => runsByPeriod.slice(-6).map((r) => num(r[key]));
  const runPeriod = (r: Row) => `${num(r.period_year)}-${String(num(r.period_month)).padStart(2, "0")}`;
  const runSource = (extra: { label: string; value: string }[]) => latestRun ? ({
    title: tr("مصدره مسير الرواتب {0}", str(latestRun.number) || runPeriod(latestRun)),
    lines: [
      { label: tr("فترة المسير"), value: runPeriod(latestRun) },
      { label: tr("حالة المسير"), value: tr(RUN_LABEL[str(latestRun.status)] ?? "حالة أخرى") },
      { label: tr("عدد الموظفين في المسير"), value: fmt(num(latestRun.employee_count)) },
      { label: tr("الإجمالي"), value: fmt(num(latestRun.total_gross)) },
      { label: tr("الخصومات"), value: fmt(num(latestRun.total_deductions)) },
      { label: tr("الصافي"), value: fmt(num(latestRun.total_net)) },
      ...extra,
    ],
  }) : undefined;
  const previewSlip = stEmployee ? computePayslip({
    isSaudi: stSaudi, gosiNewSystem: stGosiNew, basic: stBasic, housing: stHousing, transport: stTransport,
    otherAllowances: stOther, components: componentsFor(stEmployee),
    overtimeMultiplier, dailyHours, rates,
  }) : null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("هياكل رواتب نشطة")}</CardTitle></CardHeader>
          <CardContent><p dir="ltr" style={{ unicodeBidi: "isolate" }} className="whitespace-nowrap text-xl font-bold tabular-nums">{fmt(activeStructures.length)}</p></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("مسيرات بانتظار الاعتماد")}</CardTitle></CardHeader>
          <CardContent><p dir="ltr" style={{ unicodeBidi: "isolate" }} className="whitespace-nowrap text-xl font-bold tabular-nums">
            {fmt(runs.filter((r) => r.status === "pending_approval").length)}</p></CardContent></Card>
        {latestRun ? (
          <LiveKpi label={tr("آخر مسير: إجمالي الرواتب")} value={num(latestRun.total_gross)} mode="inflow"
            previous={prevRun ? num(prevRun.total_gross) : null} previousLabel={tr("المسير السابق")}
            series={runSeries("total_gross")} seriesLabel={tr("إجمالي كل مسير — آخر 6 مسيرات")}
            reason={tr("قبل الخصومات والتأمينات، لفترة {0}", runPeriod(latestRun))}
            source={runSource([])} />
        ) : (
          <Card><CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("آخر مسير: صافي الرواتب")}</CardTitle></CardHeader>
            <CardContent><p className="text-xl font-bold">—</p>
              <p className="text-[12px] text-muted-foreground">{tr("لا مسيرات رواتب بعد.")}</p></CardContent></Card>
        )}
        {latestRun && (
          <LiveKpi label={tr("آخر مسير: الخصومات")} value={num(latestRun.total_deductions)} mode="outflow" direction="lower-better"
            previous={prevRun ? num(prevRun.total_deductions) : null} previousLabel={tr("المسير السابق")}
            series={runSeries("total_deductions")} seriesLabel={tr("خصومات كل مسير — آخر 6 مسيرات")}
            threshold={{ value: num(latestRun.total_gross), when: "above" }}
            alertText={num(latestRun.total_deductions) > num(latestRun.total_gross)
              ? tr("الخصومات أعلى من إجمالي المسير") : undefined}
            reason={tr("تُطرح من الإجمالي للوصول إلى الصافي")}
            source={runSource([
              { label: tr("تأمينات الموظف"), value: fmt(num(latestRun.total_gosi_employee)) },
              { label: tr("تأمينات صاحب العمل"), value: fmt(num(latestRun.total_gosi_employer)) },
            ])} />
        )}
        {latestRun && (
          <LiveKpi label={tr("آخر مسير: صافي الرواتب")} value={num(latestRun.total_net)} mode="inflow"
            previous={prevRun ? num(prevRun.total_net) : null} previousLabel={tr("المسير السابق")}
            series={runSeries("total_net")} seriesLabel={tr("صافي كل مسير — آخر 6 مسيرات")}
            threshold={{ value: 0, when: "below" }}
            alertText={num(latestRun.total_net) < 0 ? tr("صافي المسير سالب؛ صحح الخصومات قبل الاعتماد") : undefined}
            reason={tr("الإجمالي − الخصومات، لفترة {0}", runPeriod(latestRun))}
            source={runSource([
              { label: tr("تأمينات الموظف"), value: fmt(num(latestRun.total_gosi_employee)) },
              { label: tr("تأمينات صاحب العمل"), value: fmt(num(latestRun.total_gosi_employer)) },
            ])} />
        )}
      </div>

      <Tabs defaultValue="runs">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="structures">{tr("هياكل الرواتب")}</TabsTrigger>
          <TabsTrigger value="components">{tr("المكونات والبدلات والخصومات")}</TabsTrigger>
          <TabsTrigger value="runs">{tr("المسير الشهري")}</TabsTrigger>
          <TabsTrigger value="eos">{tr("مكافأة نهاية الخدمة")}</TabsTrigger>
          <TabsTrigger value="settings">{tr("إعدادات التأمينات")}</TabsTrigger>
        </TabsList>

        <TabsContent value="structures" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("هيكل راتب موظف")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {employeeSelect(stEmployee, pickStructureEmployee, "الموظف")}
                <div className="space-y-1"><Label>{tr("الجنسية للتأمينات")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2"
                    value={stSaudi ? "saudi" : "non_saudi"}
                    onChange={(e) => setStSaudi(e.target.value === "saudi")}>
                    <option value="saudi">{tr("سعودي")}</option>
                    <option value="non_saudi">{tr("غير سعودي")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("ساري من")}</Label>
                  <Input type="date" value={stFrom} onChange={(e) => setStFrom(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("نظام التأمينات")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2"
                    value={stGosiNew ? "new" : "old"}
                    onChange={(e) => setStGosiNew(e.target.value === "new")}>
                    <option value="old">{tr("اشتراك سابق قبل 2024-07-03")}</option>
                    <option value="new">{tr("مشترك جديد في النظام الجديد")}</option>
                  </select></div>
                {numField("الراتب الأساسي", stBasic, setStBasic)}
                {numField("بدل السكن", stHousing, setStHousing)}
                {numField("بدل النقل", stTransport, setStTransport)}
                {numField("بدلات أخرى ثابتة", stOther, setStOther)}
                <div className="space-y-1"><Label>{tr("الآيبان")}</Label>
                  <Input dir="ltr" value={stIban} onChange={(e) => setStIban(e.target.value)}
                    placeholder="SA00 0000 0000 0000 0000 0000" /></div>
                <div className="space-y-1"><Label>{tr("اسم البنك")}</Label>
                  <Input value={stBank} onChange={(e) => setStBank(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("رقم التأمينات الاجتماعية")}</Label>
                  <Input value={stGosiNo} onChange={(e) => setStGosiNo(e.target.value)} /></div>
              </div>
              {previewSlip && (
                <p className="text-sm text-muted-foreground">
                  {tr("معاينة: الإجمالي {0}، تأمينات الموظف {1}، تأمينات صاحب العمل {2}، الصافي {3} ريال",
                    fmt(previewSlip.gross), fmt(previewSlip.gosiEmployee),
                    fmt(previewSlip.gosiEmployer), fmt(previewSlip.net))}
                </p>
              )}
              <Button disabled={saving} onClick={() => void saveStructure()}>{tr("حفظ الهيكل")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("حفظ هيكل جديد يعطّل الهيكل النشط السابق للموظف ويبقيه موثقاً، ولا يحذفه.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("الهياكل النشطة")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {activeStructures.length === 0 && <p className="text-muted-foreground">{tr("لا هياكل رواتب بعد.")}</p>}
              {activeStructures.map((s) => {
                const slip = payslipFor(str(s.employee_id));
                return (
                  <div key={str(s.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                    <span className="font-semibold">{employeeName(str(s.employee_id))}</span>
                    <Badge variant="secondary">{s.is_saudi !== false ? tr("سعودي") : tr("غير سعودي")}</Badge>
                    {s.gosi_new_system === true && <Badge variant="outline">{tr("تأمينات نظام جديد")}</Badge>}
                    <span>{tr("الأساسي")}: {fmt(num(s.basic_salary))}</span>
                    <span>{tr("السكن")}: {fmt(num(s.housing_allowance))}</span>
                    <span>{tr("النقل")}: {fmt(num(s.transportation_allowance))}</span>
                    {slip && <span className="font-semibold">{tr("الصافي التقديري")}: {fmt(slip.net)} {tr("ريال")}</span>}
                    <span className="flex-1" />
                    <Button size="sm" variant="outline"
                      onClick={() => pickStructureEmployee(str(s.employee_id))}>{tr("تعديل")}</Button>
                  </div>
                );
              })}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="components" className="space-y-4">
          <Card><CardHeader><CardTitle>{editComponent ? tr("تعديل مكون") : tr("مكون راتب جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("رمز المكون")}</Label>
                  <Input value={compCode} onChange={(e) => setCompCode(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("اسم المكون")}</Label>
                  <Input value={compName} onChange={(e) => setCompName(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("النوع")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={compKind}
                    onChange={(e) => setCompKind(e.target.value as ComponentKind)}>
                    <option value="earning">{tr("بدل / استحقاق")}</option>
                    <option value="deduction">{tr("خصم")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("طريقة الحساب")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={compCalc}
                    onChange={(e) => setCompCalc(e.target.value as ComponentCalc)}>
                    <option value="fixed">{tr("مبلغ ثابت")}</option>
                    <option value="percent_basic">{tr("نسبة من الأساسي")}</option>
                    <option value="percent_basic_housing">{tr("نسبة من الأساسي والسكن")}</option>
                  </select></div>
                {numField("المبلغ الافتراضي", compAmount, setCompAmount)}
                {numField("النسبة الافتراضية %", compPercent, setCompPercent, "0.001")}
                <div className="space-y-1"><Label>{tr("خاضع للتأمينات")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2"
                    value={compGosi ? "yes" : "no"} onChange={(e) => setCompGosi(e.target.value === "yes")}>
                    <option value="no">{tr("لا")}</option><option value="yes">{tr("نعم")}</option>
                  </select></div>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void saveComponent()}>{tr("حفظ المكون")}</Button>
                {editComponent && <Button variant="outline" onClick={() => {
                  setEditComponent(""); setCompCode(""); setCompName("");
                }}>{tr("إلغاء التعديل")}</Button>}
              </div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("المكونات المعرفة")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {components.length === 0 && <p className="text-muted-foreground">{tr("لا مكونات معرفة بعد.")}</p>}
              {components.map((c) => (
                <div key={str(c.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(c.code)}</span><span>{str(c.name_ar)}</span>
                  <Badge variant={c.kind === "deduction" ? "destructive" : "secondary"}>
                    {c.kind === "deduction" ? tr("خصم") : tr("بدل / استحقاق")}</Badge>
                  <Badge variant={c.is_active === false ? "outline" : "secondary"}>
                    {c.is_active === false ? tr("معطّل") : tr("نشط")}</Badge>
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => {
                    setEditComponent(str(c.id)); setCompCode(str(c.code)); setCompName(str(c.name_ar));
                    setCompKind(str(c.kind) as ComponentKind); setCompCalc(str(c.calc_type) as ComponentCalc);
                    setCompAmount(num(c.default_amount)); setCompPercent(num(c.default_percent));
                    setCompGosi(c.is_gosi_subject === true);
                  }}>{tr("تعديل")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void (async () => {
                    await db.from("salary_components")
                      .update({ is_active: c.is_active === false, updated_at: new Date().toISOString() })
                      .eq("id", str(c.id));
                    await load();
                  })()}>{c.is_active === false ? tr("تفعيل") : tr("تعطيل")}</Button>
                </div>
              ))}
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("إسناد مكون لموظف")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {employeeSelect(asEmployee, setAsEmployee, "الموظف")}
                <div className="space-y-1"><Label>{tr("المكون")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={asComponent}
                    onChange={(e) => setAsComponent(e.target.value)}>
                    <option value="">{tr("اختر المكون…")}</option>
                    {components.filter((c) => c.is_active !== false).map((c) =>
                      <option key={str(c.id)} value={str(c.id)}>{str(c.name_ar)}</option>)}
                  </select></div>
                {numField("مبلغ خاص بالموظف (اختياري)", asAmount, setAsAmount)}
                {numField("نسبة خاصة بالموظف % (اختياري)", asPercent, setAsPercent, "0.001")}
              </div>
              <Button onClick={() => void saveAssignment()}>{tr("إسناد المكون")}</Button>
              <div className="space-y-2 text-sm">
                {assignments.filter((a) => a.is_active !== false).map((a) => (
                  <div key={str(a.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                    <span className="font-semibold">{employeeName(str(a.employee_id))}</span>
                    <span>{str(components.find((c) => str(c.id) === str(a.component_id))?.name_ar)}</span>
                    <span>{a.amount != null ? fmt(num(a.amount)) : a.percent != null ? `${fmt(num(a.percent))}%` : tr("الافتراضي")}</span>
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => void (async () => {
                      await db.from("employee_component_assignments")
                        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(a.id));
                      await load();
                    })()}>{tr("إيقاف الإسناد")}</Button>
                  </div>
                ))}
              </div>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="runs" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("إنشاء مسير شهري")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {numField("السنة", periodYear, setPeriodYear, "1")}
                <div className="space-y-1"><Label>{tr("الشهر")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={periodMonth}
                    onChange={(e) => setPeriodMonth(Number(e.target.value))}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) =>
                      <option key={m} value={m}>{m}</option>)}
                  </select></div>
                {accountSelect(expenseAcc, setExpenseAcc, "حساب مصروف الرواتب", "salaries_expense")}
                {accountSelect(payableAcc, setPayableAcc, "حساب الرواتب المستحقة", "salaries_payable")}
                {accountSelect(gosiAcc, setGosiAcc, "حساب التأمينات المستحقة", "gosi_payable")}
                {accountSelect(dedAcc, setDedAcc, "حساب الخصومات المستحقة", "deductions_payable")}
                <div className="space-y-1"><Label>{tr("الحساب البنكي للسداد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={payBank}
                    onChange={(e) => setPayBank(e.target.value)}>
                    <option value="">{tr("اختر الحساب البنكي…")}</option>
                    {banks.map((b) => <option key={str(b.id)} value={str(b.id)}>{bankLabel(b)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("سبب الرفض (عند الرفض)")}</Label>
                  <Input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></div>
              </div>
              <Button disabled={saving} onClick={() => void generateRun()}>{tr("توليد المسير من الهياكل النشطة")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("المسير يولّد مسودة من الهياكل والمكونات المسندة؛ عدّل الإضافي والغياب والتأخير على السطر قبل الاعتماد، والاعتماد يرحّل قيد الاستحقاق، والسداد يرحّل قيد البنك.")}
              </p>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("المسيرات")}</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-sm">
              {runs.length === 0 && <p className="text-muted-foreground">{tr("لا مسيرات رواتب بعد.")}</p>}
              {[...runs].sort((a, b) => str(b.created_at).localeCompare(str(a.created_at))).map((run) => {
                const status = str(run.status);
                const runLines = linesOfRun(str(run.id));
                const gosiTotal = Math.round((num(run.total_gosi_employee) + num(run.total_gosi_employer)) * 100) / 100;
                return (
                  <div key={str(run.id)} className="space-y-2 border-b py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{str(run.number)}</span>
                      <Badge variant={status === "paid" ? "default"
                        : status === "rejected" || status === "cancelled" ? "destructive" : "secondary"}>
                        {tr(RUN_LABEL[status] ?? status)}</Badge>
                      <span>{tr("الإجمالي")}: {fmt(num(run.total_gross))}</span>
                      <span>{tr("الخصومات")}: {fmt(num(run.total_deductions))}</span>
                      <span>{tr("التأمينات")}: {fmt(gosiTotal)}</span>
                      <span className="font-semibold">{tr("الصافي")}: {fmt(num(run.total_net))} {tr("ريال")}</span>
                      {run.gosi_paid_at != null && <Badge variant="outline">{tr("التأمينات مسددة")}</Badge>}
                      <span className="flex-1" />
                      <Button size="sm" variant="outline"
                        onClick={() => setOpenRun(openRun === str(run.id) ? "" : str(run.id))}>
                        {openRun === str(run.id) ? tr("إخفاء التفاصيل") : tr("التفاصيل")}</Button>
                      {status === "draft" && <Button size="sm"
                        onClick={() => void transitionRun(run, "pending_approval")}>{tr("إرسال للاعتماد")}</Button>}
                      {status === "pending_approval" && <Button size="sm" disabled={saving}
                        onClick={() => void transitionRun(run, "approved")}>{tr("اعتماد وترحيل الاستحقاق")}</Button>}
                      {status === "pending_approval" && <Button size="sm" variant="outline"
                        onClick={() => void transitionRun(run, "rejected")}>{tr("رفض")}</Button>}
                      {status === "rejected" && <Button size="sm" variant="outline"
                        onClick={() => void transitionRun(run, "draft")}>{tr("إعادة للمسودة")}</Button>}
                      {status === "approved" && <Button size="sm" disabled={saving}
                        onClick={() => void payRun(run, "net")}>{tr("سداد الرواتب")}</Button>}
                      {["approved", "paid"].includes(status) && run.gosi_paid_at == null && gosiTotal > 0 &&
                        <Button size="sm" variant="secondary" disabled={saving}
                          onClick={() => void payRun(run, "gosi")}>{tr("سداد التأمينات")}</Button>}
                      {["approved", "paid"].includes(status) && <>
                        <Button size="sm" variant="outline"
                          onClick={() => void exportWps(run, "csv")}>{tr("تصدير مدد CSV")}</Button>
                        <Button size="sm" variant="outline"
                          onClick={() => void exportWps(run, "sif")}>{tr("تصدير مدد SIF")}</Button>
                      </>}
                      {["draft", "pending_approval", "rejected"].includes(status) &&
                        <Button size="sm" variant="ghost"
                          onClick={() => void transitionRun(run, "cancelled")}>{tr("إلغاء")}</Button>}
                    </div>
                    {str(run.rejection_reason) && (
                      <p className="text-muted-foreground">{tr("سبب الرفض")}: {str(run.rejection_reason)}</p>)}
                    {openRun === str(run.id) && (
                      <div className="space-y-2 rounded-md border p-3">
                        {(() => {
                          const checks = preChecksFor(run);
                          return (
                            <div className="space-y-1 rounded-md bg-muted/50 p-2">
                              <p className="font-semibold">{tr("فحص الرواتب قبل الاعتماد")}</p>
                              {checks.length === 0
                                ? <p className="text-muted-foreground">{tr("لا تنبيهات: آيبان وإقامة وتغير راتب وغياب ضمن الحدود.")}</p>
                                : checks.map((w, i) => (
                                  <p key={i} className={w.level === "error" ? "text-destructive" : ""}>
                                    <Badge variant={w.level === "error" ? "destructive" : w.level === "warning" ? "secondary" : "outline"}>
                                      {w.level === "error" ? tr("خطأ") : w.level === "warning" ? tr("تنبيه") : tr("معلومة")}
                                    </Badge>{" "}
                                    {w.employeeName}: {tr({
                                      iban: "آيبان مفقود أو غير صالح",
                                      iqama_expired: "إقامة منتهية",
                                      iqama_soon: "إقامة تنتهي خلال 30 يوماً",
                                      salary_change: "تغير الأساسي عن المسيّر السابق فوق 5%",
                                      absence_deduction: "خصم غياب في هذا المسيّر",
                                      absence_double: "حسم أجر غياب من الحضور وبند جزاء معاً — تحقق ألا يُحسم الأجر مرتين",
                                      absence_unapproved: "حالة غياب بلا قرار/اعتماد جزاء بعد",
                                      net_nonpositive: "صافٍ غير موجب",
                                    }[w.code])}{w.detail ? ` — ${w.detail}` : ""}
                                  </p>
                                ))}
                              {checks.some((w) => w.level !== "info") && status === "pending_approval" && (
                                <label className="flex items-center gap-2 pt-1">
                                  <input type="checkbox" checked={!!preCheckReviewed[str(run.id)]}
                                    onChange={(e) => setPreCheckReviewed((p) => ({ ...p, [str(run.id)]: e.target.checked }))} />
                                  {tr("راجعت تنبيهات فحص الرواتب وأتحمل اعتماد المسيّر رغمها")}
                                </label>
                              )}
                            </div>
                          );
                        })()}
                        {runLines.map((l) => {
                          const a = adjust[str(l.id)] ?? {
                            ot: num(l.overtime_hours), abs: num(l.absence_days),
                            late: num(l.late_minutes), other: num(l.other_deductions),
                          };
                          const setA = (patch: Partial<typeof a>) =>
                            setAdjust((p) => ({ ...p, [str(l.id)]: { ...a, ...patch } }));
                          return (
                            <div key={str(l.id)} className="space-y-1 border-b py-2">
                              <div className="flex flex-wrap gap-2">
                                <span className="font-semibold">{str(l.employee_name)}</span>
                                <Badge variant="secondary">{l.is_saudi !== false ? tr("سعودي") : tr("غير سعودي")}</Badge>
                                <span>{tr("الأساسي")}: {fmt(num(l.basic_salary))}</span>
                                <span>{tr("البدلات")}: {fmt(num(l.allowances_total))}</span>
                                <span>{tr("الإضافي")}: {fmt(num(l.overtime_amount))}</span>
                                <span>{tr("الإجمالي")}: {fmt(num(l.gross))}</span>
                                <span>{tr("تأمينات الموظف")}: {fmt(num(l.gosi_employee))}</span>
                                <span>{tr("تأمينات صاحب العمل")}: {fmt(num(l.gosi_employer))}</span>
                                <span>{tr("الخصومات")}: {fmt(num(l.deductions_total))}</span>
                                <span className="font-semibold">{tr("الصافي")}: {fmt(num(l.net))} {tr("ريال")}</span>
                              </div>
                              <p className="text-muted-foreground">
                                {lineComponents.filter((c) => str(c.payroll_line_id) === str(l.id))
                                  .map((c) => `${str(c.name)}: ${fmt(num(c.amount))}`).join(" · ")}
                              </p>
                              {status === "draft" && (
                                <div className="grid items-end gap-2 md:grid-cols-5">
                                  {numField("ساعات إضافي", a.ot, (n) => setA({ ot: n }), "0.01")}
                                  {numField("أيام غياب", a.abs, (n) => setA({ abs: n }), "0.01")}
                                  {numField("دقائق تأخير", a.late, (n) => setA({ late: n }), "1")}
                                  {numField("خصم آخر", a.other, (n) => setA({ other: n }))}
                                  <Button size="sm" onClick={() => void saveLineAdjust(l)}>
                                    {tr("إعادة حساب السطر")}</Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {exportsRows.filter((x) => str(x.payroll_run_id) === str(run.id)).map((x) => (
                          <p key={str(x.id)} className="text-muted-foreground">
                            {tr("تصدير ملف أجور")}: {str(x.file_name)} · {str(x.exported_at).slice(0, 10)}
                            {" · "}{tr("مصدَّر للرفع اليدوي، غير مرسل من النظام")}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="text-muted-foreground">
                {tr("ملف حماية الأجور يُصدَّر محلياً CSV أو SIF للرفع اليدوي في منصة مدد أو البنك بعد مراجعة صيغة البنك؛ النظام لا يرسله ولا يدّعي قبوله.")}
              </p>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="eos" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("حساب مكافأة نهاية الخدمة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {employeeSelect(eosEmployee, (id) => {
                  setEosEmployee(id);
                  const slip = payslipFor(id);
                  if (slip) setEosWage(slip.gross);
                }, "الموظف")}
                <div className="space-y-1"><Label>{tr("تاريخ انتهاء الخدمة")}</Label>
                  <Input type="date" value={eosEnd} onChange={(e) => setEosEnd(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("سبب انتهاء الخدمة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={eosReason}
                    onChange={(e) => setEosReason(e.target.value as EosReason)}>
                    {(Object.keys(EOS_LABEL) as EosReason[]).map((r) =>
                      <option key={r} value={r}>{tr(EOS_LABEL[r])}</option>)}
                  </select></div>
                {numField("آخر أجر شهري", eosWage, setEosWage)}
                {accountSelect(expenseAcc, setExpenseAcc, "حساب مصروف الرواتب", "salaries_expense")}
                {accountSelect(payableAcc, setPayableAcc, "حساب الرواتب المستحقة", "salaries_payable")}
                <div className="space-y-1"><Label>{tr("الحساب البنكي للسداد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={payBank}
                    onChange={(e) => setPayBank(e.target.value)}>
                    <option value="">{tr("اختر الحساب البنكي…")}</option>
                    {banks.map((b) => <option key={str(b.id)} value={str(b.id)}>{bankLabel(b)}</option>)}
                  </select></div>
              </div>
              {eosPreview && (
                <p className="text-sm text-muted-foreground">
                  {tr("سنوات الخدمة {0}، المكافأة الكاملة {1}، نسبة الاستحقاق {2}، المستحق {3} ريال",
                    fmt(eosPreview.years), fmt(eosPreview.fullAward),
                    fmt(eosPreview.factor * 100) + "%", fmt(eosPreview.payable))}
                </p>
              )}
              <Button onClick={() => void saveEos()}>{tr("حفظ الحساب")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("نصف أجر شهر عن كل سنة من أول خمس سنوات وأجر شهر عن كل سنة بعدها، والاستقالة بنسب نظام العمل: أقل من سنتين لا شيء، ثم الثلث فالثلثان فالكاملة عند عشر سنوات.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("حسابات نهاية الخدمة")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {eosRows.length === 0 && <p className="text-muted-foreground">{tr("لا حسابات نهاية خدمة بعد.")}</p>}
              {eosRows.map((r) => (
                <div key={str(r.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(r.employee_name)}</span>
                  <span>{tr(EOS_LABEL[str(r.reason) as EosReason] ?? str(r.reason))}</span>
                  <span>{str(r.joining_date)} ← {str(r.end_date)}</span>
                  <span>{tr("المستحق")}: {fmt(num(r.payable))} {tr("ريال")}</span>
                  <Badge variant={r.status === "paid" ? "default"
                    : r.status === "cancelled" ? "destructive" : "secondary"}>
                    {tr(RUN_LABEL[str(r.status)] ?? str(r.status))}</Badge>
                  <span className="flex-1" />
                  {r.status === "draft" && <Button size="sm"
                    onClick={() => void transitionEos(r, "approve")}>{tr("اعتماد وترحيل الاستحقاق")}</Button>}
                  {r.status === "approved" && <Button size="sm"
                    onClick={() => void transitionEos(r, "pay")}>{tr("سداد المكافأة")}</Button>}
                  {r.status === "draft" && <Button size="sm" variant="ghost"
                    onClick={() => void transitionEos(r, "cancel")}>{tr("إلغاء")}</Button>}
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("نسب التأمينات الاجتماعية القابلة للتعديل")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {numField("سعودي: نسبة الموظف %", rates.saudiEmployee,
                  (n) => setRates({ ...rates, saudiEmployee: n }), "0.001")}
                {numField("سعودي: نسبة صاحب العمل %", rates.saudiEmployer,
                  (n) => setRates({ ...rates, saudiEmployer: n }), "0.001")}
                {numField("سعودي نظام جديد: نسبة الموظف %", rates.saudiNewEmployee ?? DEFAULT_GOSI.saudiNewEmployee!,
                  (n) => setRates({ ...rates, saudiNewEmployee: n }), "0.001")}
                {numField("سعودي نظام جديد: نسبة صاحب العمل %", rates.saudiNewEmployer ?? DEFAULT_GOSI.saudiNewEmployer!,
                  (n) => setRates({ ...rates, saudiNewEmployer: n }), "0.001")}
                {numField("غير سعودي: نسبة الموظف %", rates.nonSaudiEmployee,
                  (n) => setRates({ ...rates, nonSaudiEmployee: n }), "0.001")}
                {numField("غير سعودي: نسبة صاحب العمل %", rates.nonSaudiEmployer,
                  (n) => setRates({ ...rates, nonSaudiEmployer: n }), "0.001")}
                {numField("الحد الأدنى للأجر الخاضع", rates.wageFloor,
                  (n) => setRates({ ...rates, wageFloor: n }))}
                {numField("الحد الأقصى للأجر الخاضع", rates.wageCeiling,
                  (n) => setRates({ ...rates, wageCeiling: n }))}
                {numField("معامل العمل الإضافي", overtimeMultiplier, setOvertimeMultiplier, "0.01")}
                {numField("ساعات اليوم", dailyHours, setDailyHours, "0.01")}
              </div>
              <Button onClick={() => void saveSettings()}>{tr("حفظ الإعدادات")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("الافتراضي: السعودي باشتراك سابق 9.75% على الموظف و11.75% على صاحب العمل، والمشترك الجديد في النظام الجديد 10.75% و12.75%، شاملاً ساند والأخطار المهنية، وغير السعودي 2% أخطار مهنية على صاحب العمل فقط، والأجر الخاضع الأساسي والسكن بين 1500 و45000. عدّلها عند تغير النظام.")}
              </p>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
