import { t as tr, formatCurrency, formatDate, DateText } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BadgeCheck, CreditCard, ShieldAlert } from "lucide-react";
import { db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  PLANS, annualPeriodEnd, checkLimit, daysRemaining, effectiveStatus,
  invoiceEffectiveStatus, invoiceTotals, nextInvoiceNumber, planByCode,
  trialEnd, usagePercent, type LimitKind, type Plan, type Subscription,
  type SubscriptionStatus, type Usage,
} from "./calc";

const STATUS_LABEL: Record<string, string> = {
  trial: "تجربة", active: "نشط", past_due: "متأخر السداد",
  cancelled: "ملغى", expired: "منتهٍ", suspended: "معلّق",
  draft: "مسودة", issued: "صادرة", paid: "مدفوعة",
  overdue: "متأخرة", void: "مبطلة",
};
const LIMIT_LABEL: Record<LimitKind, string> = {
  users: "المستخدمون", employees: "الموظفون", invoices: "فواتير الفترة",
};

/**
 * فوترة اشتراكات مرحلة 12: خطط سنوية وتجربة 14 يوماً واشتراك شركة
 * وفواتير اشتراك وحدود، بلا بوابة دفع حقيقية — التفعيل والسداد يدويان
 * موثقان وبوسم ظاهر. قبل تطبيق الهجرة تعرض الخطط للمعاينة فقط.
 */
export default function Billing() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [company, setCompany] = useState<Row | null>(null);
  const [planRows, setPlanRows] = useState<Row[]>([]);
  const [subs, setSubs] = useState<Row[]>([]);
  const [invoices, setInvoices] = useState<Row[]>([]);
  const [usage, setUsage] = useState<Usage>({ users: 0, employees: 0, invoices: 0 });
  const [saving, setSaving] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const companyId = company ? str(company.id) : "";

  const plans: (Plan & { id: string })[] = useMemo(() => PLANS.map((p) => {
    const row = planRows.find((r) => str(r.code) === p.code);
    return row ? {
      ...p, id: str(row.id),
      annualPrice: num(row.annual_price) || p.annualPrice,
      trialDays: num(row.trial_days) || p.trialDays,
      maxUsers: num(row.max_users) || p.maxUsers,
      maxEmployees: num(row.max_employees) || p.maxEmployees,
      maxInvoicesPerPeriod: num(row.max_invoices_per_period) || p.maxInvoicesPerPeriod,
    } : { ...p, id: "" };
  }), [planRows]);

  const liveSub = subs
    .filter((s) => ["trial", "active", "past_due", "suspended"].includes(str(s.status)))
    .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))[0] ?? null;
  const currentPlan = liveSub
    ? plans.find((p) => p.id === str(liveSub.plan_id)) ??
      { ...planByCode("starter"), id: "" }
    : null;
  const subCalc: Subscription | null = liveSub ? {
    status: str(liveSub.status) as SubscriptionStatus,
    trialEndsAt: liveSub.trial_ends_at == null ? null : str(liveSub.trial_ends_at),
    periodStart: str(liveSub.current_period_start),
    periodEnd: str(liveSub.current_period_end),
    cancelAtPeriodEnd: liveSub.cancel_at_period_end === true,
  } : null;
  const effStatus = subCalc ? effectiveStatus(subCalc, today) : null;

  const load = useCallback(async () => {
    setLoading(true);
    const comp = await fetchCurrentCompany();
    setCompany(comp);
    const cid = comp ? str(comp.id) : "";
    const [plansRes, subsRes, invRes, usersRes, empRes, finInvRes] =
      await Promise.all([
        db.from("subscription_plans").select("*"),
        db.from("company_subscriptions").select("*"),
        db.from("subscription_invoices").select("*"),
        db.from("users_companies").select("*"),
        db.from("employees").select("id,company_id"),
        db.from("invoices").select("id,company_id,issue_date"),
      ]);
    setMissing(!!plansRes.error && isMissingTable(plansRes.error));
    setError(plansRes.error && !isMissingTable(plansRes.error)
      ? plansRes.error.message : null);
    setPlanRows(plansRes.data ?? []);
    const mySubs = (subsRes.data ?? []).filter((s) => str(s.company_id) === cid);
    setSubs(mySubs);
    setInvoices((invRes.data ?? [])
      .filter((i) => str(i.company_id) === cid)
      .sort((a, b) => str(b.issued_at).localeCompare(str(a.issued_at))));
    const live = mySubs
      .filter((s) => ["trial", "active", "past_due", "suspended"].includes(str(s.status)))
      .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))[0];
    setUsage({
      users: (usersRes.data ?? []).filter((r) =>
        str(r.company_id) === cid && str(r.status) === "active").length,
      employees: (empRes.data ?? []).filter((r) => str(r.company_id) === cid).length,
      invoices: (finInvRes.data ?? []).filter((r) =>
        str(r.company_id) === cid && (!live ||
          (str(r.issue_date) >= str(live.current_period_start) &&
           str(r.issue_date) <= str(live.current_period_end)))).length,
    });
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const fail = (message: string) =>
    toast({ title: tr("تعذر تنفيذ العملية"), description: message, variant: "destructive" });

  /** بدء تجربة أو اشتراك سنوي يدوي: اشتراك + فاتورة اشتراك عند السنوي. */
  const startPlan = async (plan: Plan & { id: string }, mode: "trial" | "annual") => {
    if (missing || !plan.id || !companyId) {
      fail(tr("طبّق هجرة مرحلة 12 أولاً لتفعيل الاشتراكات."));
      return;
    }
    if (liveSub && effStatus && ["trial", "active", "past_due"].includes(effStatus)) {
      fail(tr("يوجد اشتراك حي قائم؛ ألغه أو انتظر انتهاءه قبل بدء آخر."));
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const periodEnd = annualPeriodEnd(today);
    const res = await db.from("company_subscriptions").insert({
      company_id: companyId, plan_id: plan.id,
      status: mode === "trial" ? "trial" : "active",
      trial_ends_at: mode === "trial" ? `${trialEnd(today, plan)}T23:59:59Z` : null,
      current_period_start: today, current_period_end: periodEnd,
      payment_provider: "manual_no_gateway", gateway_status: "not_connected",
      created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      fail(res.error?.message ?? tr("تعذر تنفيذ العملية"));
      return;
    }
    if (mode === "annual") {
      const totals = invoiceTotals(plan);
      const inv = await db.from("subscription_invoices").insert({
        company_id: companyId, subscription_id: str(res.data.id),
        number: nextInvoiceNumber(invoices.length, today),
        period_start: today, period_end: periodEnd,
        subtotal: totals.subtotal, vat_rate: totals.vatRate,
        vat_amount: totals.vatAmount, total: totals.total,
        status: "issued", due_date: today,
        gateway_status: "not_connected",
        notes: tr("سداد يدوي بلا بوابة دفع"),
        created_by: auth.user?.id ?? null,
      });
      if (inv.error) fail(inv.error.message);
    }
    setSaving(false);
    toast({ title: mode === "trial" ? tr("بدأت التجربة") : tr("فُعّل الاشتراك السنوي يدوياً") });
    await load();
  };

  const updateSub = async (patch: Row, done: string) => {
    if (!liveSub) return;
    setSaving(true);
    const res = await db.from("company_subscriptions")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", str(liveSub.id));
    setSaving(false);
    if (res.error) { fail(res.error.message); return; }
    toast({ title: tr(done) });
    await load();
  };

  const markPaid = async (invoice: Row) => {
    setSaving(true);
    const res = await db.from("subscription_invoices").update({
      status: "paid", paid_at: new Date().toISOString(),
      payment_method: "bank_transfer", updated_at: new Date().toISOString(),
    }).eq("id", str(invoice.id));
    setSaving(false);
    if (res.error) { fail(res.error.message); return; }
    toast({ title: tr("سُجل سداد فاتورة الاشتراك يدوياً") });
    await load();
  };

  if (loading) return <p className="text-sm text-muted-foreground">{tr("جارٍ التحميل…")}</p>;

  return (
    <div className="space-y-4">
      <Alert>
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>{tr("بلا بوابة دفع — سداد يدوي فقط")}</AlertTitle>
        <AlertDescription>
          {tr("لا يتم خصم أي مبلغ ولا تُطلب بطاقة؛ التفعيل والسداد يوثقان يدوياً حتى تتصل بوابة دفع لاحقاً.")}
        </AlertDescription>
      </Alert>
      {missing && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{tr("هجرة الاشتراكات غير مطبقة بعد")}</AlertTitle>
          <AlertDescription>
            {tr("الخطط معروضة للمعاينة؛ طبّق هجرة مرحلة 12 بعد مرحلة 11 لتفعيل الاشتراك والحدود.")}
          </AlertDescription>
        </Alert>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader><CardTitle>{tr("اشتراك الشركة الحالي")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {liveSub && currentPlan && subCalc && effStatus ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{tr(currentPlan.nameAr)}</Badge>
                <Badge variant="outline">{tr(STATUS_LABEL[effStatus] ?? effStatus)}</Badge>
                <Badge variant="secondary">{tr("بوابة الدفع غير متصلة")}</Badge>
                <span className="text-sm text-muted-foreground">
                  {tr("الفترة")}: <DateText value={subCalc.periodStart} /> — <DateText value={subCalc.periodEnd} />
                  {" · "}{tr("المتبقي")} {fmt(Math.max(0, daysRemaining(subCalc, today)))} {tr("يوم")}
                </span>
              </div>
              {(Object.keys(LIMIT_LABEL) as LimitKind[]).map((kind) => {
                const check = checkLimit(subCalc, currentPlan, usage, kind, today);
                return (
                  <div key={kind} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span>{tr(LIMIT_LABEL[kind])}</span>
                      <span dir="ltr">{fmt(check.used)} / {fmt(check.limit)}</span>
                    </div>
                    <Progress value={usagePercent(check.used, check.limit)} />
                    {!check.allowed && (
                      <p className="text-xs text-destructive">
                        {tr("بلغ الحد أو انتهى الاشتراك؛ الإضافة الجديدة ممنوعة في الواجهة والقاعدة.")}
                      </p>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-2">
                {!subCalc.cancelAtPeriodEnd && effStatus !== "cancelled" && (
                  <Button variant="outline" disabled={saving}
                    onClick={() => void updateSub(
                      { cancel_at_period_end: true }, "سيُلغى الاشتراك بنهاية الفترة")}>
                    {tr("إلغاء بنهاية الفترة")}
                  </Button>
                )}
                {effStatus !== "cancelled" && (
                  <Button variant="destructive" disabled={saving}
                    onClick={() => void updateSub(
                      { status: "cancelled", cancelled_at: new Date().toISOString() },
                      "أُلغي الاشتراك")}>
                    {tr("إلغاء فوري")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr("لا اشتراك حي للشركة بعد؛ ابدأ تجربة أو اشتراكاً سنوياً من الخطط.")}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const totals = invoiceTotals(plan);
          return (
            <Card key={plan.code}>
              <CardHeader><CardTitle>{tr(plan.nameAr)}</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-xl font-bold">{formatCurrency(plan.annualPrice)}
                  <span className="text-sm font-normal text-muted-foreground"> {tr("سنوياً قبل الضريبة")}</span></p>
                <p>{tr("شامل الضريبة")}: {formatCurrency(totals.total)}</p>
                <ul className="space-y-1 text-muted-foreground">
                  <li>{tr("المستخدمون")}: {fmt(plan.maxUsers)}</li>
                  <li>{tr("الموظفون")}: {fmt(plan.maxEmployees)}</li>
                  <li>{tr("فواتير الفترة")}: {fmt(plan.maxInvoicesPerPeriod)}</li>
                  <li>{tr("التجربة")}: {fmt(plan.trialDays)} {tr("يوم")}</li>
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={saving || missing}
                    onClick={() => void startPlan(plan, "trial")}>
                    <BadgeCheck className="me-1 h-4 w-4" />{tr("بدء التجربة")}
                  </Button>
                  <Button disabled={saving || missing}
                    onClick={() => void startPlan(plan, "annual")}>
                    <CreditCard className="me-1 h-4 w-4" />{tr("اشتراك سنوي يدوي")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader><CardTitle>{tr("فواتير الاشتراك")}</CardTitle></CardHeader>
        <CardContent>
          {invoices.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-start">
                  <th className="p-2 text-start">{tr("الرقم")}</th>
                  <th className="p-2 text-start">{tr("الفترة")}</th>
                  <th className="p-2 text-start">{tr("قبل الضريبة")}</th>
                  <th className="p-2 text-start">{tr("الضريبة")}</th>
                  <th className="p-2 text-start">{tr("الإجمالي")}</th>
                  <th className="p-2 text-start">{tr("الحالة")}</th>
                  <th className="p-2 text-start">{tr("إجراء")}</th>
                </tr></thead>
                <tbody>
                  {invoices.map((inv) => {
                    const st = invoiceEffectiveStatus(
                      str(inv.status),
                      inv.due_date == null ? null : str(inv.due_date), today);
                    return (
                      <tr key={str(inv.id)} className="border-b">
                        <td className="p-2" dir="ltr">{str(inv.number)}</td>
                        <td className="p-2"><DateText value={str(inv.period_start)} /> — <DateText value={str(inv.period_end)} /></td>
                        <td className="p-2">{formatCurrency(num(inv.subtotal))}</td>
                        <td className="p-2">{formatCurrency(num(inv.vat_amount))}</td>
                        <td className="p-2 font-semibold">{formatCurrency(num(inv.total))}</td>
                        <td className="p-2"><Badge variant="outline">{tr(STATUS_LABEL[st] ?? st)}</Badge></td>
                        <td className="p-2">
                          {st !== "paid" && st !== "void" && (
                            <Button size="sm" variant="outline" disabled={saving}
                              onClick={() => void markPaid(inv)}>
                              {tr("تسجيل سداد يدوي")}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("لا فواتير اشتراك بعد.")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
