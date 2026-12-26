/** رسالة تحقق بمفاتيح عربية تُترجم في الواجهة، مع تعويض {0}. */
function msg(source: string, ...vars: unknown[]): string {
  let text = source;
  vars.forEach((v, i) => { text = text.split(`{${i}}`).join(String(v ?? "")); });
  return text;
}
// منطق نقي لحساب الإجازات والتنبيهات ومهام التهيئة — قابل للاختبار دون قاعدة بيانات.

export interface LeaveRequestLike {
  employee_id: string;
  leave_type: string;
  days: number;
  status: string;
  start_date: string;
  end_date: string;
}

export interface DocumentLike {
  employee_id: string;
  title: string;
  expiry_date: string | null;
}

const DAY_MS = 86_400_000;

/** سنوات الخدمة الكسرية بين تاريخين. */
export function yearsOfService(joiningDate: string, asOf: Date = new Date()): number {
  const start = new Date(joiningDate).getTime();
  if (Number.isNaN(start) || asOf.getTime() <= start) return 0;
  return (asOf.getTime() - start) / (365.25 * DAY_MS);
}

/**
 * رصيد الإجازة السنوية المستحق تراكمياً من تاريخ البداية:
 * 21 يوماً سنوياً قبل خمس سنوات خدمة، و30 يوماً بعدها، باستحقاق تدريجي.
 */
export function accruedAnnualLeave(joiningDate: string, asOf: Date = new Date()): number {
  const years = yearsOfService(joiningDate, asOf);
  const firstFive = Math.min(years, 5) * 21;
  const afterFive = Math.max(years - 5, 0) * 30;
  return Math.round((firstFive + afterFive) * 100) / 100;
}

/** أيام الإجازة السنوية المستخدمة فعلياً (المعتمدة فقط). */
export function usedAnnualLeave(requests: LeaveRequestLike[], employeeId: string): number {
  return requests
    .filter((r) => r.employee_id === employeeId && r.leave_type === "annual" && r.status === "approved")
    .reduce((sum, r) => sum + Number(r.days || 0), 0);
}

export interface LeaveBalance {
  accrued: number;
  used: number;
  remaining: number;
  years: number;
}

export function leaveBalance(
  joiningDate: string,
  requests: LeaveRequestLike[],
  employeeId: string,
  asOf: Date = new Date(),
): LeaveBalance {
  const accrued = accruedAnnualLeave(joiningDate, asOf);
  const used = usedAnnualLeave(requests, employeeId);
  return {
    accrued,
    used,
    remaining: Math.round((accrued - used) * 100) / 100,
    years: Math.round(yearsOfService(joiningDate, asOf) * 100) / 100,
  };
}

/** أيام بين تاريخين شاملة الطرفين. */
export function inclusiveDays(startDate: string, endDate: string): number {
  const diff = new Date(endDate).getTime() - new Date(startDate).getTime();
  if (Number.isNaN(diff) || diff < 0) return 0;
  return Math.floor(diff / DAY_MS) + 1;
}

export interface ExpiryAlert<T> {
  item: T;
  daysLeft: number;
  level: "expired" | "urgent" | "soon";
}

/** تنبيهات انتهاء المستندات خلال عدد أيام قادمة (افتراضياً 30). */
export function expiryAlerts<T extends DocumentLike>(
  documents: T[],
  withinDays = 30,
  asOf: Date = new Date(),
): ExpiryAlert<T>[] {
  return documents
    .filter((d) => d.expiry_date)
    .map((d) => {
      const daysLeft = Math.ceil((new Date(d.expiry_date as string).getTime() - asOf.getTime()) / DAY_MS);
      const level: ExpiryAlert<T>["level"] = daysLeft < 0 ? "expired" : daysLeft <= 7 ? "urgent" : "soon";
      return { item: d, daysLeft, level };
    })
    .filter((a) => a.daysLeft <= withinDays)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export interface OnboardingTaskTemplate {
  title: string;
  responsible: "owner" | "hr" | "manager" | "employee";
  dueInDays: number;
}

/** مهام التهيئة الافتراضية عند تسجيل موظف جديد. */
export function defaultOnboardingTasks(): OnboardingTaskTemplate[] {
  return [
    { title: ("توثيق العقد في منصة قوى"), responsible: "hr", dueInDays: 3 },
    { title: ("تسجيل الموظف في التأمينات الاجتماعية"), responsible: "hr", dueInDays: 7 },
    { title: ("استكمال مستندات الملف (هوية/إقامة وشهادات)"), responsible: "employee", dueInDays: 7 },
    { title: ("فتح حساب بنكي وتسجيل الآيبان"), responsible: "employee", dueInDays: 14 },
    { title: ("تجهيز البريد وأدوات العمل"), responsible: "hr", dueInDays: 3 },
    { title: ("التعريف بالوصف الوظيفي والمسؤوليات"), responsible: "manager", dueInDays: 7 },
    { title: ("تقييم نهاية فترة التجربة"), responsible: "manager", dueInDays: 85 },
  ];
}

export function dueDateFrom(joiningDate: string, dueInDays: number): string {
  const d = new Date(joiningDate);
  d.setDate(d.getDate() + dueInDays);
  return d.toISOString().slice(0, 10);
}
