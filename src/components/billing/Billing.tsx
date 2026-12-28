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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  CORE_MODULES, MODULE_KEYS, countActiveEmployees, countLoginUsers,
  evaluateAgreement, resolveEntitlements, validateChangeRequest,
  type AgreementLimitKind, type AgreementLimits, type AgreementStatus,
  type CompanyAgreement, type CompanyEntitlement, type ModuleKey,
} from "./agreementLimits";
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
const AGREEMENT_KIND_LABEL: Record<AgreementLimitKind, string> = {
  loginUsers: "مستخدمو الدخول", activeEmployees: "الموظفون النشطون",
  branches: "الفروع/الوحدات",
};
const AGREEMENT_STATUS_LABEL: Record<string, string> = {
  draft: "مسودة", active: "نشط", suspended: "معلّق",
  expired: "منتهٍ", superseded: "مستبدلة", submitted: "مقدم",
  approved: "معتمد", rejected: "مرفوض",
};
const MODULE_LABEL: Record<ModuleKey, string> = {
  dashboard: "لوحة المعلومات", assistant: "مساعد النظام",
  accounting: "المحاسبة والدفاتر", financial_reports: "التقارير المالية",
  zakat_tax: "الزكاة والضرائب", fixed_assets: "الأصول الثابتة والإهلاك",
  period_closing: "إقفال الفترات", partners: "الشركاء والحصص",
  clients: "العملاء", crm: "علاقات العملاء CRM", projects: "المشاريع",
  inventory: "المخزون", purchasing: "المشتريات",
  salon: "عمليات الصالون الموجهة", hr: "الموارد البشرية",
  payroll: "الرواتب", attendance: "الحضور والانصراف",
  documents: "المستندات والتراخيص", investor_portal: "بوابة المستثمر",
  billing: "اشتراك الشركة والفوترة",
  governance: "الحوكمة والسياسات والصلاحيات", settings: "الأدوات والإعدادات",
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
  const [agreementRows, setAgreementRows] = useState<Row[]>([]);
  const [changeRows, setChangeRows] = useState<Row[]>([]);
  const [entitlementRows, setEntitlementRows] = useState<Row[]>([]);
  const [agreementMissing, setAgreementMissing] = useState(false);
  const [agreementUsage, setAgreementUsage] = useState(
    { loginUsers: 0, activeEmployees: 0, branches: null as number | null });
  const [reqLogin, setReqLogin] = useState("");
  const [reqEmployees, setReqEmployees] = useState("");
  const [reqBranches, setReqBranches] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [reqModules, setReqModules] = useState<string[]>([...MODULE_KEYS]);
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

  const agreements: CompanyAgreement[] = agreementRows.map((r) => ({
    id: str(r.id), companyId: str(r.company_id),
    limits: {
      maxLoginUsers: r.max_login_users == null ? null : num(r.max_login_users),
      maxActiveEmployees: r.max_active_employees == null
        ? null : num(r.max_active_employees),
      maxBranches: r.max_branches == null ? null : num(r.max_branches),
    },
    effectiveFrom: str(r.effective_from),
    effectiveTo: r.effective_to == null ? null : str(r.effective_to),
    status: str(r.status) as AgreementStatus,
    approvedBy: r.approved_by == null ? null : str(r.approved_by),
    approvedAt: r.approved_at == null ? null : str(r.approved_at),
    notes: r.notes == null ? null : str(r.notes),
    fullAccess: r.full_access === true,
  }));
  const agreementEval = evaluateAgreement(agreements, agreementUsage, today);
  const currentAgreement = agreementEval.agreement;
  const entitlements: CompanyEntitlement[] = entitlementRows.map((r) => ({
    companyId: str(r.company_id), moduleKey: str(r.module_key),
    featureKey: r.feature_key == null ? null : str(r.feature_key),
    enabled: r.enabled === true,
    effectiveFrom: r.effective_from == null ? null : str(r.effective_from),
    effectiveTo: r.effective_to == null ? null : str(r.effective_to),
  }));
  const resolvedEntitlements = resolveEntitlements(
    entitlements, companyId, today, currentAgreement?.fullAccess === true);

  // تعبئة نموذج طلب التعديل من الاتفاقية والأقسام الحالية عند تحميلها.
  const agreementKey = currentAgreement?.id ?? "";
  useEffect(() => {
    if (!agreementKey) return;
    const lim = currentAgreement?.limits;
    setReqLogin(lim?.maxLoginUsers == null ? "" : String(lim.maxLoginUsers));
    setReqEmployees(lim?.maxActiveEmployees == null
      ? "" : String(lim.maxActiveEmployees));
    setReqBranches(lim?.maxBranches == null ? "" : String(lim.maxBranches));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreementKey]);
  useEffect(() => {
    if (resolvedEntitlements.configured) {
      setReqModules(MODULE_KEYS.filter((k) => resolvedEntitlements.modules[k]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedEntitlements.configured, agreementKey]);

  const load = useCallback(async () => {
    setLoading(true);
    const comp = await fetchCurrentCompany();
    setCompany(comp);
    const cid = comp ? str(comp.id) : "";
    const [plansRes, subsRes, invRes, usersRes, empRes, finInvRes,
      agrRes, changeRes, entRes, branchesRes] =
      await Promise.all([
        db.from("subscription_plans").select("*"),
        db.from("company_subscriptions").select("*"),
        db.from("subscription_invoices").select("*"),
        db.from("users_companies").select("*"),
        db.from("employees").select("*"),
        db.from("invoices").select("id,company_id,issue_date"),
        db.from("company_agreements").select("*"),
        db.from("agreement_change_requests").select("*"),
        db.from("company_entitlements").select("*"),
        db.from("branches").select("id,company_id"),
      ]);
    setAgreementMissing(!!agrRes.error && isMissingTable(agrRes.error));
    setAgreementRows((agrRes.data ?? []).filter((r) => str(r.company_id) === cid));
    setChangeRows((changeRes.data ?? [])
      .filter((r) => str(r.company_id) === cid)
      .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at))));
    setEntitlementRows((entRes.data ?? [])
      .filter((r) => str(r.company_id) === cid));
    setAgreementUsage({
      loginUsers: countLoginUsers((usersRes.data ?? [])
        .filter((r) => str(r.company_id) === cid)),
      activeEmployees: countActiveEmployees((empRes.data ?? [])
        .filter((r) => str(r.company_id) === cid)),
      // لا جدول فروع بعد: العدّاد غير متاح بصدق، لا صفر مختلق.
      branches: branchesRes.error ? null
        : (branchesRes.data ?? []).filter((r) => str(r.company_id) === cid).length,
    });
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

  /** طلب تعديل اتفاقية (مسودة/مقدم): الاعتماد لجهة الاتفاقية الأخرى. */
  const submitChangeRequest = async (status: "draft" | "submitted") => {
    if (agreementMissing || !companyId) {
      fail(tr("طبّق هجرة حدود الاتفاقية أولاً لتقديم طلب تعديل."));
      return;
    }
    const parse = (v: string) => v.trim() === "" ? null : Number(v);
    const requested: AgreementLimits = {
      maxLoginUsers: parse(reqLogin),
      maxActiveEmployees: parse(reqEmployees),
      maxBranches: parse(reqBranches),
    };
    const errors = validateChangeRequest(requested, reqReason, agreementUsage);
    if (errors.length) {
      fail(tr(errors[0] === "reason_required"
        ? "سبب طلب التعديل مطلوب."
        : errors[0] === "below_current_usage"
          ? "الحد المطلوب أقل من الاستخدام الحالي."
          : "الحدود المطلوبة أعداد صحيحة موجبة أو فارغة لبلا حد."));
      return;
    }
    const sectionsChanged = resolvedEntitlements.configured ||
      reqModules.length !== MODULE_KEYS.length;
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("agreement_change_requests").insert({
      company_id: companyId,
      agreement_id: currentAgreement?.id || null,
      requested_max_login_users: requested.maxLoginUsers,
      requested_max_active_employees: requested.maxActiveEmployees,
      requested_max_branches: requested.maxBranches,
      reason: reqReason.trim(), status,
      requested_by: auth.user?.id ?? null,
      submitted_at: status === "submitted" ? new Date().toISOString() : null,
      requested_entitlements: sectionsChanged
        ? MODULE_KEYS.map((k) => ({
          module_key: k, feature_key: null,
          enabled: CORE_MODULES.includes(k) || reqModules.includes(k),
        }))
        : [],
    });
    setSaving(false);
    if (res.error) { fail(res.error.message); return; }
    toast({ title: status === "draft"
      ? tr("حُفظت مسودة طلب تعديل الاتفاقية")
      : tr("قُدم طلب تعديل الاتفاقية للاعتماد") });
    setReqReason("");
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
        <CardHeader><CardTitle>{tr("اتفاقية الشركة وحدودها والأقسام المفتوحة")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {tr("النظام واحد لكل الشركات؛ الاختلاف في حدود العدد والأقسام والميزات المفتوحة بحسب الاتفاقية.")}
          </p>
          {agreementMissing ? (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>{tr("هجرة حدود الاتفاقية غير مطبقة بعد")}</AlertTitle>
              <AlertDescription>
                {tr("العدّادات أدناه من البيانات الحالية بلا حدود مسجلة؛ لا إخفاء أقسام ولا منع حتى تُطبق الهجرة وتُسجل الاتفاقية.")}
              </AlertDescription>
            </Alert>
          ) : currentAgreement ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {tr(AGREEMENT_STATUS_LABEL[currentAgreement.status] ?? currentAgreement.status)}
              </Badge>
              {currentAgreement.fullAccess && (
                <Badge>{tr("استحقاق كامل: كل الأقسام والميزات مفتوحة")}</Badge>
              )}
              <span className="text-sm text-muted-foreground">
                {tr("سارية من")} <DateText value={currentAgreement.effectiveFrom} />
                {currentAgreement.effectiveTo && (
                  <> {tr("إلى")} <DateText value={currentAgreement.effectiveTo} /></>
                )}
              </span>
              {currentAgreement.notes && (
                <span className="text-sm text-muted-foreground">{currentAgreement.notes}</span>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {agreementEval.reason === "agreement_ended"
                ? tr("اتفاقية الشركة منتهية أو معلّقة؛ الإضافة الجديدة ممنوعة حتى التجديد.")
                : tr("لا اتفاقية مسجلة للشركة بعد؛ العدّادات بلا حدود حتى تُسجل.")}
            </p>
          )}
          {(Object.keys(AGREEMENT_KIND_LABEL) as AgreementLimitKind[]).map((kind) => {
            const meter = agreementEval.meters[kind];
            return (
              <div key={kind} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{tr(AGREEMENT_KIND_LABEL[kind])}</span>
                  <span dir="ltr">
                    {meter.used === null ? "—" : fmt(meter.used)}
                    {" / "}
                    {meter.limit === null ? tr("بلا حد") : fmt(meter.limit)}
                    {meter.percent !== null && ` (${fmt(meter.percent)}%)`}
                  </span>
                </div>
                {meter.limit !== null && meter.used !== null && (
                  <Progress value={Math.min(100, meter.percent ?? 0)} />
                )}
                {meter.used === null && (
                  <p className="text-xs text-muted-foreground">
                    {tr("عدّاد الفروع غير متاح بعد؛ الحد المسجل يظهر عند وجوده.")}
                  </p>
                )}
                {(meter.level === "warning" || meter.level === "critical") && (
                  <p className="text-xs text-amber-600">
                    {tr("اقترب الاستخدام من حد الاتفاقية؛ اطلب تعديلها قبل بلوغه.")}
                  </p>
                )}
                {meter.level === "full" && (
                  <p className="text-xs text-destructive">
                    {tr("بلغ حد الاتفاقية؛ الإضافة الجديدة ممنوعة حتى اعتماد تعديل الاتفاقية.")}
                  </p>
                )}
              </div>
            );
          })}
          <div className="space-y-2">
            <p className="text-sm font-medium">{tr("الأقسام المفتوحة بحسب الاتفاقية")}</p>
            {resolvedEntitlements.configured ? (
              <div className="flex flex-wrap gap-1.5">
                {MODULE_KEYS.map((k) => (
                  <Badge key={k}
                    variant={resolvedEntitlements.modules[k] ? "default" : "outline"}>
                    {tr(MODULE_LABEL[k])}
                    {resolvedEntitlements.modules[k] ? "" : ` · ${tr("مغلق")}`}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {tr("الأقسام غير مقيدة باتفاقية بعد؛ كل الأقسام ظاهرة.")}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {tr("القسم المغلق يختفي من التنقل ويُمنع خادمياً دون حذف بياناته، وفتحه لاحقاً يعيدها.")}
            </p>
          </div>

          <div className="space-y-3 border-t pt-3">
            <p className="text-sm font-medium">{tr("طلب تعديل الاتفاقية")}</p>
            <div className="grid gap-3 md:grid-cols-3">
              {([
                ["مستخدمو الدخول المطلوبون", reqLogin, setReqLogin],
                ["الموظفون النشطون المطلوبون", reqEmployees, setReqEmployees],
                ["الفروع/الوحدات المطلوبة", reqBranches, setReqBranches],
              ] as [string, string, (v: string) => void][]).map(([label, value, set]) => (
                <div key={label} className="space-y-1">
                  <Label>{tr(label)}</Label>
                  <Input type="number" min="1" dir="ltr" value={value}
                    placeholder={tr("فارغ = بلا حد")}
                    onChange={(e) => set(e.target.value)} />
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label>{tr("سبب طلب التعديل")}</Label>
              <Input value={reqReason} onChange={(e) => setReqReason(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{tr("الأقسام المطلوب فتحها")}</Label>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {MODULE_KEYS.map((k) => {
                  const core = CORE_MODULES.includes(k);
                  return (
                    <label key={k} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" disabled={core}
                        checked={core || reqModules.includes(k)}
                        onChange={(e) => setReqModules((prev) => e.target.checked
                          ? [...prev, k] : prev.filter((m) => m !== k))} />
                      {tr(MODULE_LABEL[k])}
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={saving || agreementMissing}
                onClick={() => void submitChangeRequest("draft")}>
                {tr("حفظ مسودة")}
              </Button>
              <Button disabled={saving || agreementMissing}
                onClick={() => void submitChangeRequest("submitted")}>
                {tr("تقديم طلب تعديل الاتفاقية")}
              </Button>
            </div>
            {changeRows.length > 0 && (
              <ul className="space-y-1 text-sm">
                {changeRows.slice(0, 5).map((r) => (
                  <li key={str(r.id)} className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {tr(AGREEMENT_STATUS_LABEL[str(r.status)] ?? str(r.status))}
                    </Badge>
                    <span dir="ltr">
                      {r.requested_max_login_users == null
                        ? "∞" : fmt(num(r.requested_max_login_users))}
                      {" / "}
                      {r.requested_max_active_employees == null
                        ? "∞" : fmt(num(r.requested_max_active_employees))}
                      {" / "}
                      {r.requested_max_branches == null
                        ? "∞" : fmt(num(r.requested_max_branches))}
                    </span>
                    <span className="text-muted-foreground">{str(r.reason)}</span>
                    {str(r.decision_reason) && (
                      <span className="text-destructive">{str(r.decision_reason)}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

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
          ) : currentAgreement ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge>{tr("اتفاقية سارية")}</Badge>
              <span>{tr("الفترة")}: <DateText value={currentAgreement.effectiveFrom} /> — {currentAgreement.effectiveTo ? <DateText value={currentAgreement.effectiveTo} /> : tr("بلا نهاية محددة")}</span>
              <span className="text-muted-foreground">{tr("مستخدمو الدخول")}: {currentAgreement.limits.maxLoginUsers ?? "∞"} · {tr("الموظفون النشطون")}: {currentAgreement.limits.maxActiveEmployees ?? "∞"}</span>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr("لا اشتراك حي للشركة بعد؛ ابدأ تجربة أو اشتراكاً سنوياً من الخطط.")}
            </p>
          )}
        </CardContent>
      </Card>

      {!currentAgreement && !liveSub && (<div className="grid gap-4 md:grid-cols-3">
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
      </div>)}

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
