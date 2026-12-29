/* منطق حضور نقي — مرحلة 4: جداول دوام، تقييم يوم (تأخير/انصراف مبكر/
   إضافي)، ملخص شهري (حضور/غياب/تأخير/إضافي)، أثره المالي على مسير
   الرواتب، وحمولة QR. لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { round2 } from "../finance/calc.ts";

export interface WorkSchedule {
  workDays: number[];      // 0=الأحد … 6=السبت؛ الافتراضي السعودي أحد–خميس
  startTime: string;       // "08:00"
  endTime: string;         // "17:00"
  breakMinutes: number;
  graceMinutes: number;    // سماحية تأخير
  overtimeMultiplier: number;
}
export const DEFAULT_SCHEDULE: WorkSchedule = {
  workDays: [0, 1, 2, 3, 4], startTime: "08:00", endTime: "17:00",
  breakMinutes: 60, graceMinutes: 15, overtimeMultiplier: 1.5,
};

export const timeToMinutes = (t: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || "");
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 24 * 60 ? v : null;
};
export const minutesToTime = (v: number) =>
  `${String(Math.floor(v / 60) % 24).padStart(2, "0")}:${String(Math.round(v % 60)).padStart(2, "0")}`;

/** دقائق الدوام المجدولة صافية بعد الاستراحة؛ يدعم وردية تعبر منتصف الليل. */
export function scheduledMinutes(s: WorkSchedule): number {
  const start = timeToMinutes(s.startTime) ?? 0;
  let end = timeToMinutes(s.endTime) ?? 0;
  if (end <= start) end += 24 * 60;
  return Math.max(0, end - start - (Number(s.breakMinutes) || 0));
}

export type DayStatus = "present" | "absent" | "leave" | "holiday" | "weekend" | "incomplete";

export interface DayEvaluation {
  status: DayStatus;
  workedMinutes: number;
  lateMinutes: number;       // بعد السماحية
  earlyLeaveMinutes: number;
  overtimeMinutes: number;   // عمل بعد نهاية الدوام المجدولة
}

/**
 * تقييم يوم: الحضور/الانصراف "HH:MM" (أو ISO يُستخرج وقته المحلي كما هو).
 * التأخير بعد السماحية، والإضافي ما تجاوز نهاية الدوام المجدولة،
 * والعمل في يوم عطلة كله إضافي. انصراف قبل الحضور = وردية ليلية (+24 ساعة).
 */
export function evaluateDay(
  schedule: WorkSchedule, date: string,
  checkIn: string | null, checkOut: string | null,
  declared?: "absent" | "leave" | "holiday" | null,
): DayEvaluation {
  const zero = { workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0 };
  if (declared) return { status: declared, ...zero };
  const day = new Date(`${date}T00:00:00`).getDay();
  const isWorkDay = schedule.workDays.includes(day);
  const inMin = checkIn ? timeToMinutes(checkIn.slice(-5) === checkIn ? checkIn : checkIn.slice(11, 16)) : null;
  let outMin = checkOut ? timeToMinutes(checkOut.slice(-5) === checkOut ? checkOut : checkOut.slice(11, 16)) : null;
  if (inMin == null && outMin == null) {
    return { status: isWorkDay ? "absent" : "weekend", ...zero };
  }
  if (inMin == null || outMin == null) return { status: "incomplete", ...zero };
  if (outMin <= inMin) outMin += 24 * 60;
  const start = timeToMinutes(schedule.startTime) ?? 0;
  let end = timeToMinutes(schedule.endTime) ?? 0;
  if (end <= start) end += 24 * 60;
  const worked = Math.max(0, outMin - inMin - (Number(schedule.breakMinutes) || 0));
  if (!isWorkDay) {
    return { status: "present", workedMinutes: worked, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: worked };
  }
  const late = Math.max(0, inMin - start - (Number(schedule.graceMinutes) || 0));
  const early = Math.max(0, end - outMin);
  const overtime = Math.max(0, outMin - end);
  return {
    status: "present", workedMinutes: worked,
    lateMinutes: late, earlyLeaveMinutes: early, overtimeMinutes: overtime,
  };
}

export interface AttendanceRecordLike {
  employee_id: string;
  work_date: string; // YYYY-MM-DD
  status: string;    // present/absent/leave/holiday/weekend/incomplete
  worked_minutes: number;
  late_minutes: number;
  overtime_minutes: number;
}

export interface MonthlySummary {
  workDays: number; presentDays: number; absentDays: number;
  leaveDays: number; holidayDays: number; incompleteDays: number;
  lateMinutes: number; overtimeMinutes: number; overtimeHours: number;
  workedMinutes: number;
}

/**
 * ملخص شهر لموظف: الغياب = أيام عمل حتى throughDate بلا سجل أو بسجل غياب؛
 * الإجازة والعطلة الرسمية لا تُحسب غياباً، وأيام ما بعد throughDate لا تُحسب.
 */
export function monthlySummary(
  records: AttendanceRecordLike[], schedule: WorkSchedule,
  year: number, month: number, throughDate?: string,
): MonthlySummary {
  const lastDay = new Date(year, month, 0).getDate();
  const through = throughDate ?? `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  const byDate = new Map(records.map((r) => [r.work_date, r]));
  const s: MonthlySummary = {
    workDays: 0, presentDays: 0, absentDays: 0, leaveDays: 0, holidayDays: 0,
    incompleteDays: 0, lateMinutes: 0, overtimeMinutes: 0, overtimeHours: 0, workedMinutes: 0,
  };
  for (let d = 1; d <= lastDay; d++) {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (date > through) break;
    const weekday = new Date(`${date}T00:00:00`).getDay();
    const rec = byDate.get(date);
    if (schedule.workDays.includes(weekday)) s.workDays += 1;
    if (!rec) {
      if (schedule.workDays.includes(weekday)) s.absentDays += 1;
      continue;
    }
    if (rec.status === "present") s.presentDays += 1;
    else if (rec.status === "absent") s.absentDays += 1;
    else if (rec.status === "leave") s.leaveDays += 1;
    else if (rec.status === "holiday") s.holidayDays += 1;
    else if (rec.status === "incomplete") s.incompleteDays += 1;
    s.lateMinutes += Number(rec.late_minutes) || 0;
    s.overtimeMinutes += Number(rec.overtime_minutes) || 0;
    s.workedMinutes += Number(rec.worked_minutes) || 0;
  }
  s.overtimeHours = Math.round((s.overtimeMinutes / 60) * 100) / 100;
  return s;
}

export interface ApprovedLeaveDay { employee_id: string; work_date: string }

/** تُحوّل أيام الإجازة المعتمدة إلى حضور؛ لا تستبدل حضوراً فعلياً ولا أيام العطلة. */
export function applyApprovedLeaveDays(
  records: AttendanceRecordLike[], leaveDays: ApprovedLeaveDay[],
  employeeId: string, schedule: WorkSchedule,
): AttendanceRecordLike[] {
  const byDate = new Map(records
    .filter((r) => r.employee_id === employeeId)
    .map((r) => [r.work_date, r]));
  for (const leave of leaveDays) {
    if (leave.employee_id !== employeeId) continue;
    const weekday = new Date(`${leave.work_date}T00:00:00`).getDay();
    if (!schedule.workDays.includes(weekday)) continue;
    const existing = byDate.get(leave.work_date);
    if (existing && existing.status !== "absent") continue;
    byDate.set(leave.work_date, {
      employee_id: employeeId, work_date: leave.work_date, status: "leave",
      worked_minutes: 0, late_minutes: 0, overtime_minutes: 0,
    });
  }
  return [...byDate.values()];
}

export interface AttendanceImpact {
  overtimeAmount: number; absenceDeduction: number; lateDeduction: number;
}

/**
 * أثر الحضور مالياً: اليومي = الأجر الشهري الثابت/30، والساعة = اليومي/
 * ساعات اليوم؛ الإضافي بمعامله، والغياب بيوم كامل، والتأخير بالدقيقة.
 */
export function attendanceImpact(
  summary: Pick<MonthlySummary, "absentDays" | "lateMinutes" | "overtimeMinutes">,
  monthlyFixedWage: number, dailyHours = 8, overtimeMultiplier = 1.5,
): AttendanceImpact {
  const daily = (Number(monthlyFixedWage) || 0) / 30;
  const hourly = daily / (dailyHours || 8);
  return {
    overtimeAmount: round2((summary.overtimeMinutes / 60) * hourly * overtimeMultiplier),
    absenceDeduction: round2(summary.absentDays * daily),
    lateDeduction: round2(summary.lateMinutes * hourly / 60),
  };
}

/* ===== QR الحضور: حمولة نصية برمز سري لكل موظف ===== */
export const buildQrPayload = (employeeId: string, token: string) =>
  `PRO2-ATT|${employeeId}|${token}`;

export function parseQrPayload(payload: string): { employeeId: string; token: string } | null {
  const parts = (payload || "").trim().split("|");
  if (parts.length !== 3 || parts[0] !== "PRO2-ATT" || !parts[1] || !parts[2]) return null;
  return { employeeId: parts[1], token: parts[2] };
}

/** رمز عشوائي للعرض في QR؛ يُخزن ويُعطَّل عند التجديد، ولا يُشتق من بيانات الموظف. */
export function newQrToken(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
