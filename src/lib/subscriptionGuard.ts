import { db, num, str, type Row } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import {
  checkLimit, planByCode, type LimitKind, type Subscription,
  type SubscriptionStatus,
} from "@/components/billing/calc";

/**
 * حارس حدود الاشتراك في الواجهة (مرحلة 12): قبل إضافة موظف/مستخدم/
 * فاتورة يقرأ اشتراك الشركة وخطتها واستهلاكها ويمنع عند بلوغ الحد أو
 * انتهاء الاشتراك، مرآة لمشغّل الهجرة. بلا هجرة مطبقة أو بلا اشتراك
 * يسمح (وضع قائم) ولا يكسر ما قبل مرحلة 12. رسائل بمفاتيح قاموس.
 */
export async function subscriptionLimitError(kind: LimitKind): Promise<string | null> {
  const company = await fetchCurrentCompany();
  const companyId = company ? str(company.id) : "";
  if (!companyId) return null;
  const subRes = await db.from("company_subscriptions").select("*");
  if (subRes.error) return null; // هجرة غير مطبقة بعد: لا كسر للوضع القائم
  const live = (subRes.data ?? [])
    .filter((s) => str(s.company_id) === companyId &&
      ["trial", "active", "past_due", "suspended"].includes(str(s.status)))
    .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))[0];
  if (!live) return null;

  const planRes = await db.from("subscription_plans").select("*");
  const planRow: Row | undefined = (planRes.data ?? [])
    .find((p) => str(p.id) === str(live.plan_id));
  const base = planByCode(str(planRow?.code));
  const plan = planRow ? {
    ...base,
    annualPrice: num(planRow.annual_price) || base.annualPrice,
    maxUsers: num(planRow.max_users) || base.maxUsers,
    maxEmployees: num(planRow.max_employees) || base.maxEmployees,
    maxInvoicesPerPeriod:
      num(planRow.max_invoices_per_period) || base.maxInvoicesPerPeriod,
  } : base;

  const count = async (table: string, keep: (r: Row) => boolean) => {
    const res = await db.from(table).select("*");
    if (res.error || !res.data) return 0;
    return res.data.filter(keep).length;
  };
  const periodStart = str(live.current_period_start);
  const periodEnd = str(live.current_period_end);
  const usage = {
    users: await count("users_companies", (r) =>
      str(r.company_id) === companyId && str(r.status) === "active"),
    employees: await count("employees", (r) => str(r.company_id) === companyId),
    invoices: await count("invoices", (r) =>
      str(r.company_id) === companyId &&
      str(r.issue_date) >= periodStart && str(r.issue_date) <= periodEnd),
  };
  const sub: Subscription = {
    status: str(live.status) as SubscriptionStatus,
    trialEndsAt: live.trial_ends_at == null ? null : str(live.trial_ends_at),
    periodStart, periodEnd,
  };
  const today = new Date().toISOString().slice(0, 10);
  const check = checkLimit(sub, plan, usage, kind, today);
  if (check.allowed) return null;
  return check.reason === "limit_reached"
    ? "بلغت الشركة حد الخطة الحالي؛ رقِّ الاشتراك قبل الإضافة."
    : "اشتراك الشركة غير نشط؛ جدّد الاشتراك قبل الإضافة.";
}
