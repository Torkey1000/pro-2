/* تجربة ذاتية 14 يوماً ولوحة مالك النظام (طلب تركي 2026-12-28).
   منطق نقي: مستأجر مستقل لكل شركة، لا إسناد لشركة أخرى، انتهاء
   التجربة قراءة/تصدير فقط بلا حذف، وفتح/تمديد بموافقة مالك المنصة. */
export const TRIAL_DAYS = 14;
export const TRIAL_LIMITS = { maxLoginUsers: 3, maxActiveEmployees: 10, maxBranches: 1 } as const;
export type TrialStatus = "trial" | "active" | "expired" | "suspended";
/** أشكال المنشأة كما في نظام الشركات السعودي (المادة الرابعة: تضامن،
    توصية بسيطة، مساهمة، مساهمة مبسطة، ذات مسؤولية محدودة؛ والمهنية
    صفة تضاف لأحدها) إضافة إلى المؤسسة الفردية بسجل تجاري.
    النشاط (سوبر ماركت/حلويات/نقل...) يكتبه صاحب الحساب حسب سجله،
    ولا يظهر «صالون» نوعاً في القائمة. */
export const LEGAL_FORMS = [
  { v: "sole_establishment", ar: "مؤسسة فردية" },
  { v: "llc", ar: "شركة ذات مسؤولية محدودة" },
  { v: "jsc", ar: "شركة مساهمة" },
  { v: "sjsc", ar: "شركة مساهمة مبسطة" },
  { v: "general_partnership", ar: "شركة تضامن" },
  { v: "limited_partnership", ar: "شركة توصية بسيطة" },
  { v: "professional", ar: "شركة مهنية" },
] as const;
export const legalFormLabel = (v: unknown): string =>
  LEGAL_FORMS.find((f) => f.v === v)?.ar ?? "";
/** tenant_type داخلي فقط لفتح قسم العمليات الموجهة، لا يظهر للمستخدم. */
export const internalTenantType = (activity: string): "company" | "salon" =>
  /صالون|حلاقة|حلاق|barber|salon/i.test(activity) ? "salon" : "company";
export interface TrialInput {
  companyName: string; email: string; password: string;
  legalForm: string; activity: string;
}
export function validateTrialSignup(i: TrialInput): string[] {
  const e: string[] = [];
  if (i.companyName.trim().length < 2 || i.companyName.trim().length > 120) e.push("company_name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email.trim())) e.push("email");
  if (i.password.length < 6) e.push("password_6");
  if (!LEGAL_FORMS.some((f) => f.v === i.legalForm)) e.push("legal_form");
  if (i.activity.trim().length < 2 || i.activity.trim().length > 120) e.push("activity");
  return e;
}
export const trialEndsAt = (createdAt: string): string =>
  new Date(Date.parse(createdAt) + TRIAL_DAYS * 86400000).toISOString();
export function trialState(status: string, endsAt: string | null, now: string):
  { status: TrialStatus; daysLeft: number | null; readOnly: boolean; alert: boolean } {
  const expired = status === "expired" || (status === "trial" && !!endsAt && Date.parse(endsAt) < Date.parse(now));
  const eff: TrialStatus = expired ? "expired"
    : status === "active" ? "active" : status === "suspended" ? "suspended" : "trial";
  const daysLeft = endsAt ? Math.ceil((Date.parse(endsAt) - Date.parse(now)) / 86400000) : null;
  return { status: eff, daysLeft, readOnly: eff === "expired" || eff === "suspended",
    alert: eff === "expired" || eff === "suspended" || (eff === "trial" && daysLeft !== null && daysLeft <= 3) };
}
/** حماية إساءة: تجربة واحدة لكل مالك، وحد إنشاء يومي لكل حساب. */
export const canStartTrial = (ownedTrials: number, createdToday: number): boolean =>
  ownedTrials < 1 && createdToday < 3;
export type PlatformAction = "extend_trial" | "activate_paid" | "suspend" | "resume";
export function platformTransition(status: TrialStatus, action: PlatformAction): TrialStatus | null {
  if (action === "extend_trial" && ["trial", "expired"].includes(status)) return "trial";
  if (action === "activate_paid" && ["trial", "expired", "suspended"].includes(status)) return "active";
  if (action === "suspend" && ["trial", "active"].includes(status)) return "suspended";
  if (action === "resume" && status === "suspended") return "active";
  return null;
}
export const isPlatformOwner = (flag: unknown): boolean => flag === true;
