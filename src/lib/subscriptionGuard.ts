import { db, num, str, type Row } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import {
  checkLimit, planByCode, type LimitKind, type Subscription,
  type SubscriptionStatus,
} from "@/components/billing/calc";

/**
 * حارس حدود الاشتراك في الواجهة: مرآة قفل الخادم مرحلة 1. لا اتفاقية
 * سارية أو اشتراك منتهٍ/معلّق/ملغى = قراءة وتصدير فقط وطلب ترقية.
 * اتفاقية سارية بلا اشتراك (داخلية) تعمل بحدودها. بلا جداول مطبقة
 * بعد يتدهور بصدق ولا يكسر ما قبل الهجرة.
 */
export async function subscriptionLimitError(kind: LimitKind): Promise<string | null> {
  const company = await fetchCurrentCompany();
  const companyId = company ? str(company.id) : "";
  if (!companyId) return null;
  const [subRes, agrRes] = await Promise.all([
    db.from("company_subscriptions").select("*"),
    db.from("company_agreements").select("*"),
  ]);
  if (subRes.error || agrRes.error) return null; // هجرة غير مطبقة بعد
  const today0 = new Date().toISOString().slice(0, 10);
  const governing = (agrRes.data ?? [])
    .filter((a) => str(a.company_id) === companyId &&
      ["active", "suspended", "expired"].includes(str(a.status)) &&
      str(a.effective_from) <= today0)
    .sort((a, b) => str(b.effective_from).localeCompare(str(a.effective_from)) ||
      str(b.created_at).localeCompare(str(a.created_at)))[0];
  const hasAgreement = !!governing && str(governing.status) === "active" &&
    (governing.effective_to == null || str(governing.effective_to) >= today0);
  if (!hasAgreement) {
    return "انتهى الاشتراك أو عُلّق؛ الحساب قراءة وتصدير فقط حتى اعتماد الترقية.";
  }
  const latest = (subRes.data ?? [])
    .filter((s) => str(s.company_id) === companyId)
    .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))[0];
  if (!latest) return null; // اتفاقية سارية بلا اشتراك: حدود الاتفاقية تحكم
  const live = ["trial", "active", "past_due", "suspended"]
    .includes(str(latest.status)) ? latest : null;
  if (!live) {
    return "انتهى الاشتراك أو عُلّق؛ الحساب قراءة وتصدير فقط حتى اعتماد الترقية.";
  }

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
    : "انتهى الاشتراك أو عُلّق؛ الحساب قراءة وتصدير فقط حتى اعتماد الترقية.";
}
