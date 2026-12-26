/* منطق ملف الموظف 360 النقي: تجميع أقسام الموظف من جداولها الحقيقية فقط.
   كل مصدر إما صفوف أو null (فشل تحميله) فيبقى قسمه خطأً صريحاً في الواجهة،
   ولا تُخترع بيانات لأقسام بلا مصدر (وصف وظيفي/مهارات/تقييمات).
   النصوص العربية هنا مفاتيح قاموس تُترجم في الواجهة عبر tr(). */
import {
  fromEmployeeDocument, fromEmployeeJsonDocuments, mergeDocuments,
  type UnifiedDocument,
} from "../../documents/calc.ts";
import { eosAward, serviceYears } from "../../payroll/calc.ts";
import { leaveBalance, yearsOfService, type LeaveBalance } from "../automation/calc.ts";

export type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => Number(v) || 0;
const dayOf = (v: unknown) => {
  const s = str(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
};
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Employee360Sources {
  employeeDocuments: Row[] | null;
  salaryStructures: Row[] | null;
  payrollLines: Row[] | null;
  payrollRuns: Row[] | null;
  salaryRecords: Row[] | null;
  eosCalculations: Row[] | null;
  onboardingTasks: Row[] | null;
  projectTasks: Row[] | null;
  projects: Row[] | null;
  attendanceRecords: Row[] | null;
  attendanceSummaries: Row[] | null;
  leaveRequests: Row[] | null;
}

export interface SalaryComponent { label: string; amount: number }
export interface SalaryModel {
  source: "structure" | "employee";
  effectiveFrom: string;
  components: SalaryComponent[];
  total: number;
  recordedSalary: number;
  difference: number; // الهيكل ناقص الراتب المسجل في صف الموظف
  iban: string; bankName: string; gosiNumber: string;
  employeeGosi: number; companyGosi: number; medicalCost: number;
}
export interface PayrollLineModel {
  id: string; period: string; runStatus: string; gross: number;
  deductions: number; gosiEmployee: number; net: number; paidAt: string;
}
export interface TaskModel {
  id: string; title: string; status: string; dueDate: string;
  responsible: string; source: "onboarding" | "project"; projectId: string;
}
export interface ProjectModel {
  id: string; title: string; status: string; progress: number | null;
  startDate: string; endDate: string; role: string; openTasks: number;
}
export interface TimelineEvent {
  date: string; kind: string; label: string; detail: string; upcoming: boolean;
}

export interface Employee360Model {
  age: number | null;
  serviceYears: number;
  documents: UnifiedDocument[] | null; // null = فشل مصدر مستندات الموظف
  salary: SalaryModel;
  payroll: { lines: PayrollLineModel[]; runsFailed: boolean; totalNetPaid: number } | null;
  legacySalaryRecords: Row[] | null;
  eos: {
    calculations: Row[];
    estimate: { wage: number; years: number; fullPayable: number; resignationPayable: number };
  } | null;
  tasks: { items: TaskModel[]; partialFailure: boolean } | null;
  projects: ProjectModel[] | null;
  attendance: {
    records: Row[]; summaries: Row[]; partialFailure: boolean;
    currentMonth: { present: number; absent: number; leave: number; lateMinutes: number; overtimeMinutes: number; recordedDays: number };
  } | null;
  leaves: { requests: Row[]; balance: LeaveBalance; approvedByType: { type: string; days: number }[]; pending: number } | null;
  contracts: UnifiedDocument[] | null;
  jobDescription: string;
  skills: string[];
  evaluations: Row[] | null; // null = لا مصدر تقييمات في النظام بعد
  timeline: TimelineEvent[];
}

const mine = (rows: Row[] | null, employeeId: string) =>
  rows === null ? null : rows.filter((r) => str(r.employee_id) === employeeId);

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
}
function textList(value: unknown): string[] {
  const parsed = parseJson(value);
  if (Array.isArray(parsed)) {
    return parsed.map((v) => (typeof v === "string" ? v : str((v as Row)?.name ?? (v as Row)?.title))).filter(Boolean);
  }
  if (typeof parsed === "string" && parsed.trim()) {
    return parsed.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function salaryModel(employee: Row, structures: Row[] | null, today: string): SalaryModel {
  const rows = (structures ?? []).filter((r) => str(r.employee_id) === str(employee.id));
  const active = rows.filter((r) => r.is_active !== false)
    .sort((a, b) => dayOf(b.effective_from).localeCompare(dayOf(a.effective_from)));
  const current = active.find((r) => !dayOf(r.effective_from) || dayOf(r.effective_from) <= today) ?? active[0];
  const recordedSalary = num(employee.salary);
  const gosi = {
    employeeGosi: num(employee.employee_gosi_contribution),
    companyGosi: num(employee.company_gosi_contribution),
    medicalCost: num(employee.medical_insurance_cost),
  };
  if (current) {
    const components: SalaryComponent[] = [
      { label: "الراتب الأساسي", amount: num(current.basic_salary) },
      { label: "بدل السكن", amount: num(current.housing_allowance) },
      { label: "بدل النقل", amount: num(current.transportation_allowance) },
      { label: "بدلات أخرى", amount: num(current.other_allowances) },
    ];
    const total = round2(components.reduce((s, c) => s + c.amount, 0));
    return {
      source: "structure", effectiveFrom: dayOf(current.effective_from), components, total,
      recordedSalary, difference: round2(total - recordedSalary),
      iban: str(current.iban), bankName: str(current.bank_name), gosiNumber: str(current.gosi_number),
      ...gosi,
    };
  }
  const other = parseJson(employee.other_allowances);
  const otherList: SalaryComponent[] = Array.isArray(other)
    ? other.map((o) => ({ label: str((o as Row).name) || "بدلات أخرى", amount: num((o as Row).amount) }))
    : [];
  const components: SalaryComponent[] = [
    { label: "الراتب الأساسي", amount: num(employee.base_salary) },
    { label: "بدل السكن", amount: num(employee.housing_allowance) },
    { label: "بدل النقل", amount: num(employee.transportation_allowance) },
    ...otherList,
  ];
  const total = round2(components.reduce((s, c) => s + c.amount, 0)) || recordedSalary;
  return {
    source: "employee", effectiveFrom: "", components, total, recordedSalary,
    difference: round2(total - recordedSalary), iban: "", bankName: "", gosiNumber: "", ...gosi,
  };
}

function projectRole(project: Row, employee: Row, taskProjectIds: Set<string>): string {
  if (str(project.manager_id) === str(employee.id)) return "مدير المشروع";
  const members = textList(project.team_members);
  const memberRows = parseJson(project.team_members);
  const inTeam = members.includes(str(employee.name))
    || (Array.isArray(memberRows) && memberRows.some((m) =>
      m && typeof m === "object" && str((m as Row).id ?? (m as Row).employee_id) === str(employee.id)));
  if (inTeam) return "عضو فريق";
  if (taskProjectIds.has(str(project.id))) return "مسندة إليه مهام فيه";
  return "";
}

export function buildEmployee360(employee: Row, sources: Employee360Sources, today: string): Employee360Model {
  const id = str(employee.id);
  const joining = dayOf(employee.joining_date);
  const birth = dayOf(employee.birth_date);
  const age = birth ? (() => {
    const [by, bm, bd] = birth.split("-").map(Number);
    const [ty, tm, td] = today.split("-").map(Number);
    return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  })() : null;

  const empDocs = mine(sources.employeeDocuments, id);
  const documents = empDocs === null ? null : mergeDocuments([
    ...empDocs.map((r) => fromEmployeeDocument(r, str(employee.name))),
    ...fromEmployeeJsonDocuments(employee),
  ]);

  const salary = salaryModel(employee, sources.salaryStructures, today);

  const lines = mine(sources.payrollLines, id);
  const runById = new Map((sources.payrollRuns ?? []).map((r) => [str(r.id), r]));
  const payroll = lines === null ? null : {
    runsFailed: sources.payrollRuns === null,
    lines: lines.map((l) => {
      const run = runById.get(str(l.payroll_run_id));
      const period = run
        ? `${num(run.period_year)}-${String(num(run.period_month)).padStart(2, "0")}` : "";
      return {
        id: str(l.id), period, runStatus: str(run?.status),
        gross: num(l.gross), deductions: num(l.deductions_total),
        gosiEmployee: num(l.gosi_employee), net: num(l.net), paidAt: dayOf(run?.paid_at),
      };
    }).sort((a, b) => b.period.localeCompare(a.period)),
    totalNetPaid: round2(lines
      .filter((l) => str(runById.get(str(l.payroll_run_id))?.status) === "paid")
      .reduce((s, l) => s + num(l.net), 0)),
  };

  const eosRows = mine(sources.eosCalculations, id);
  const years = joining ? serviceYears(joining, today) : 0;
  const eos = eosRows === null ? null : {
    calculations: [...eosRows].sort((a, b) => dayOf(b.end_date).localeCompare(dayOf(a.end_date))),
    estimate: {
      wage: salary.total, years: Math.round(years * 100) / 100,
      fullPayable: eosAward(salary.total, years, "termination").payable,
      resignationPayable: eosAward(salary.total, years, "resignation").payable,
    },
  };

  const onboarding = mine(sources.onboardingTasks, id);
  const projectTaskRows = sources.projectTasks === null ? null
    : sources.projectTasks.filter((t) => str(t.assignee_id) === id);
  const tasks = onboarding === null && projectTaskRows === null ? null : {
    partialFailure: onboarding === null || projectTaskRows === null,
    items: [
      ...(onboarding ?? []).map((t): TaskModel => ({
        id: str(t.id), title: str(t.title), status: str(t.status), dueDate: dayOf(t.due_date),
        responsible: str(t.responsible), source: "onboarding", projectId: "",
      })),
      ...(projectTaskRows ?? []).map((t): TaskModel => ({
        id: str(t.id), title: str(t.title), status: str(t.status), dueDate: dayOf(t.due_date),
        responsible: "", source: "project", projectId: str(t.project_id),
      })),
    ].sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999")),
  };

  const taskProjectIds = new Set((projectTaskRows ?? []).map((t) => str(t.project_id)).filter(Boolean));
  const projects = sources.projects === null ? null : sources.projects
    .map((p) => ({ p, role: projectRole(p, employee, taskProjectIds) }))
    .filter((x) => x.role)
    .map(({ p, role }): ProjectModel => ({
      id: str(p.id), title: str(p.title), status: str(p.status),
      progress: p.progress == null ? null : num(p.progress),
      startDate: dayOf(p.start_date), endDate: dayOf(p.end_date), role,
      openTasks: (projectTaskRows ?? []).filter((t) => str(t.project_id) === str(p.id)
        && !["completed", "done", "cancelled"].includes(str(t.status))).length,
    }));

  const attRecords = mine(sources.attendanceRecords, id);
  const attSummaries = mine(sources.attendanceSummaries, id);
  const monthPrefix = today.slice(0, 7);
  const monthRecords = (attRecords ?? []).filter((r) => dayOf(r.work_date).startsWith(monthPrefix));
  const attendance = attRecords === null && attSummaries === null ? null : {
    partialFailure: attRecords === null || attSummaries === null,
    records: [...(attRecords ?? [])].sort((a, b) => dayOf(b.work_date).localeCompare(dayOf(a.work_date))),
    summaries: [...(attSummaries ?? [])].sort((a, b) =>
      `${num(b.period_year)}-${num(b.period_month)}`.localeCompare(`${num(a.period_year)}-${num(a.period_month)}`)),
    currentMonth: {
      present: monthRecords.filter((r) => str(r.status) === "present").length,
      absent: monthRecords.filter((r) => str(r.status) === "absent").length,
      leave: monthRecords.filter((r) => str(r.status) === "leave").length,
      lateMinutes: monthRecords.reduce((s, r) => s + num(r.late_minutes), 0),
      overtimeMinutes: monthRecords.reduce((s, r) => s + num(r.overtime_minutes), 0),
      recordedDays: monthRecords.length,
    },
  };

  const leaveRows = mine(sources.leaveRequests, id);
  const leaves = leaveRows === null ? null : {
    requests: [...leaveRows].sort((a, b) => dayOf(b.start_date).localeCompare(dayOf(a.start_date))),
    balance: leaveBalance(joining, leaveRows as never, id, new Date(`${today}T00:00:00Z`)),
    approvedByType: Object.entries(leaveRows
      .filter((r) => str(r.status) === "approved")
      .reduce<Record<string, number>>((acc, r) => {
        acc[str(r.leave_type)] = round2((acc[str(r.leave_type)] ?? 0) + num(r.days));
        return acc;
      }, {})).map(([type, days]) => ({ type, days })),
    pending: leaveRows.filter((r) => str(r.status) === "pending").length,
  };

  const evaluationsRaw = parseJson(employee.evaluations ?? employee.performance_reviews);
  const evaluations = Array.isArray(evaluationsRaw) ? evaluationsRaw as Row[] : null;

  /* ===== سجل أحداث زمني موحد ===== */
  const events: TimelineEvent[] = [];
  const push = (date: string, kind: string, label: string, detail = "") => {
    if (date) events.push({ date, kind, label, detail, upcoming: date > today });
  };
  push(joining, "joining", "التعيين والالتحاق", str(employee.position));
  push(dayOf(employee.created_at), "created", "إنشاء ملف الموظف في النظام");
  for (const d of documents ?? []) {
    push(d.issueDate, d.kind === "contract" ? "contract" : "document",
      d.kind === "contract" ? "عقد" : "إصدار مستند", d.title);
    push(d.expiryDate, "document_expiry", "انتهاء مستند", d.title);
  }
  for (const r of leaves?.requests ?? []) {
    push(dayOf(r.start_date), "leave", "إجازة", `${str(r.leave_type)} — ${num(r.days)} — ${str(r.status)}`);
  }
  for (const l of payroll?.lines ?? []) {
    push(l.paidAt || (l.period ? `${l.period}-28` : ""), "payroll", "مسير راتب",
      `${l.period} — ${l.net}${l.runStatus ? ` — ${l.runStatus}` : ""}`);
  }
  for (const r of mine(sources.salaryRecords, id) ?? []) {
    push(dayOf(r.payment_date), "payroll", "صرف راتب مسجل", `${num(r.total_salary)} — ${str(r.status)}`);
  }
  for (const t of tasks?.items ?? []) {
    push(t.dueDate, "task", "مهمة", `${t.title} — ${t.status}`);
  }
  for (const s of attendance?.summaries ?? []) {
    const y = num(s.period_year); const m = num(s.period_month);
    if (y && m) push(`${y}-${String(m).padStart(2, "0")}-28`, "attendance", "ملخص حضور شهري",
      `${y}-${String(m).padStart(2, "0")} — ${num(s.present_days)}/${num(s.absent_days)}`);
  }
  for (const r of attendance?.records ?? []) {
    if (str(r.status) === "absent") push(dayOf(r.work_date), "attendance", "غياب مسجل");
    else if (num(r.late_minutes) > 0) push(dayOf(r.work_date), "attendance", "تأخير مسجل", `${num(r.late_minutes)}`);
  }
  for (const c of eos?.calculations ?? []) {
    push(dayOf(c.end_date), "eos", "حساب نهاية خدمة", `${str(c.reason)} — ${num(c.payable)} — ${str(c.status)}`);
  }
  if (salary.source === "structure") push(salary.effectiveFrom, "salary", "سريان هيكل الراتب الحالي", `${salary.total}`);
  events.sort((a, b) => b.date.localeCompare(a.date));

  return {
    age, serviceYears: Math.round(yearsOfService(joining, new Date(`${today}T00:00:00Z`)) * 100) / 100,
    documents, salary, payroll,
    legacySalaryRecords: mine(sources.salaryRecords, id),
    eos, tasks, projects, attendance, leaves,
    contracts: documents === null ? null : documents.filter((d) => d.kind === "contract"),
    jobDescription: str(employee.job_description ?? employee.description ?? employee.responsibilities),
    skills: [...textList(employee.skills), ...textList(employee.competencies), ...textList(employee.qualifications)],
    evaluations,
    timeline: events.slice(0, 300),
  };
}

/** مفاتيح القاموس التي ينتجها هذا الملف (لاختبار اكتمال الترجمة). */
export function employee360DictKeys(): string[] {
  return [
    "الراتب الأساسي", "بدل السكن", "بدل النقل", "بدلات أخرى",
    "مدير المشروع", "عضو فريق", "مسندة إليه مهام فيه",
    "التعيين والالتحاق", "إنشاء ملف الموظف في النظام", "عقد", "إصدار مستند",
    "انتهاء مستند", "إجازة", "مسير راتب", "صرف راتب مسجل", "مهمة",
    "ملخص حضور شهري", "غياب مسجل", "تأخير مسجل", "حساب نهاية خدمة",
    "سريان هيكل الراتب الحالي",
  ];
}
