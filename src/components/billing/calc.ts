/* منطق فوترة الاشتراكات النقي — مرحلة 12: خطط سنوية وتجربة وحالات
   وحدود مستخدمين/موظفين/فواتير وفواتير اشتراك بضريبة، بلا بوابة دفع:
   كل دفع يدوي موثق ووسمه not_connected. مرآة بذرة هجرة 20261226170000. */

export type PlanCode = "starter" | "growth" | "professional";
export type SubscriptionStatus =
  "trial" | "active" | "past_due" | "cancelled" | "expired" | "suspended";
export type LimitKind = "users" | "employees" | "invoices";

export interface Plan {
  code: PlanCode;
  nameAr: string;
  annualPrice: number;
  trialDays: number;
  maxUsers: number;
  maxEmployees: number;
  maxInvoicesPerPeriod: number;
}

export const PLANS: Plan[] = [
  { code: "starter", nameAr: "الأساسية", annualPrice: 1200, trialDays: 14,
    maxUsers: 3, maxEmployees: 10, maxInvoicesPerPeriod: 500 },
  { code: "growth", nameAr: "النمو", annualPrice: 3000, trialDays: 14,
    maxUsers: 10, maxEmployees: 50, maxInvoicesPerPeriod: 5000 },
  { code: "professional", nameAr: "الاحترافية", annualPrice: 6000, trialDays: 14,
    maxUsers: 25, maxEmployees: 200, maxInvoicesPerPeriod: 50000 },
];

export const planByCode = (code: string): Plan =>
  PLANS.find((p) => p.code === code) ?? PLANS[0];

export interface Subscription {
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  periodStart: string;
  periodEnd: string;
  cancelAtPeriodEnd?: boolean;
}

const day = (iso: string) => iso.slice(0, 10);

/** حالة فعلية: تجربة/نشط تجاوزا النهاية منتهيان ولو لم يُحدَّث الصف. */
export function effectiveStatus(sub: Subscription, today: string): SubscriptionStatus {
  if (sub.status === "trial" && sub.trialEndsAt && day(sub.trialEndsAt) < today) {
    return "expired";
  }
  if ((sub.status === "active" || sub.status === "past_due") &&
      day(sub.periodEnd) < today) {
    return "expired";
  }
  return sub.status;
}

export const isLive = (sub: Subscription | null, today: string): boolean =>
  !!sub && ["trial", "active", "past_due"].includes(effectiveStatus(sub, today));

export function daysRemaining(sub: Subscription, today: string): number {
  const end = sub.status === "trial" && sub.trialEndsAt
    ? day(sub.trialEndsAt) : day(sub.periodEnd);
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${day(iso)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** نهاية فترة سنوية: نفس اليوم بعد سنة ناقص يوم (فترة شاملة البداية). */
export function annualPeriodEnd(start: string): string {
  const d = new Date(`${day(start)}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const trialEnd = (start: string, plan: Plan): string =>
  addDays(start, plan.trialDays);

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SubscriptionInvoiceTotals {
  subtotal: number; vatRate: number; vatAmount: number; total: number;
}

export function invoiceTotals(plan: Plan, vatRate = 15): SubscriptionInvoiceTotals {
  const subtotal = round2(plan.annualPrice);
  const vatAmount = round2(subtotal * vatRate / 100);
  return { subtotal, vatRate, vatAmount, total: round2(subtotal + vatAmount) };
}

/** حالة فاتورة اشتراك فعلية: صادرة تجاوزت استحقاقها متأخرة. */
export function invoiceEffectiveStatus(
  status: string, dueDate: string | null, today: string,
): string {
  if (status === "issued" && dueDate && day(dueDate) < today) return "overdue";
  return status;
}

export interface Usage { users: number; employees: number; invoices: number; }

export const limitFor = (plan: Plan, kind: LimitKind): number =>
  kind === "users" ? plan.maxUsers
    : kind === "employees" ? plan.maxEmployees
    : plan.maxInvoicesPerPeriod;

export interface LimitCheck {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  reason: "ok" | "no_subscription" | "not_live" | "limit_reached";
}

/**
 * فحص حد قبل إضافة: بلا اشتراك يُسمح (وضع قائم قبل بدء التجربة،
 * كما في مشغّل الهجرة)، واشتراك غير حي يمنع، وبلوغ الحد يمنع.
 */
export function checkLimit(
  sub: Subscription | null, plan: Plan, usage: Usage,
  kind: LimitKind, today: string,
): LimitCheck {
  const limit = limitFor(plan, kind);
  const used = usage[kind];
  const remaining = Math.max(0, limit - used);
  if (!sub) return { allowed: true, used, limit, remaining, reason: "no_subscription" };
  if (!isLive(sub, today)) {
    return { allowed: false, used, limit, remaining, reason: "not_live" };
  }
  if (used >= limit) {
    return { allowed: false, used, limit, remaining: 0, reason: "limit_reached" };
  }
  return { allowed: true, used, limit, remaining, reason: "ok" };
}

export const usagePercent = (used: number, limit: number): number =>
  limit <= 0 ? 100 : Math.min(100, Math.round(used / limit * 100));

/** رقم فاتورة اشتراك سنوي متسلسل داخل الشركة من عدد القائم. */
export const nextInvoiceNumber = (existingCount: number, today: string): string =>
  `SUB-${today.slice(0, 4)}-${String(existingCount + 1).padStart(4, "0")}`;
