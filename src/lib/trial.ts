/* تجربة ذاتية 14 يوماً ولوحة مالك النظام (طلب تركي 2026-12-28).
   منطق نقي: مستأجر مستقل لكل شركة، لا إسناد لشركة أخرى، انتهاء
   التجربة قراءة/تصدير فقط بلا حذف، وفتح/تمديد بموافقة مالك المنصة. */
export const TRIAL_DAYS = 14;
export const TRIAL_LIMITS = { maxLoginUsers: 3, maxActiveEmployees: 10, maxBranches: 1 } as const;
export type TrialStatus = "trial" | "active" | "expired" | "suspended";
export interface TrialInput { companyName: string; email: string; password: string; tenantType: string; }
export function validateTrialSignup(i: TrialInput): string[] {
  const e: string[] = [];
  if (i.companyName.trim().length < 2 || i.companyName.trim().length > 120) e.push("company_name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email.trim())) e.push("email");
  if (i.password.length < 12) e.push("password_12");
  if (!["company", "salon"].includes(i.tenantType)) e.push("tenant_type");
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
