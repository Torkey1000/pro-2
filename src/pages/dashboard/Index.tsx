import { t as tr, Bi, currentLocale, formatCurrency, formatDate, formatNumber, toLatinDigits, DateText } from "../../i18n";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowUpLeft, Banknote, Briefcase, CalendarClock, CheckCircle2,
  ClipboardList, FileWarning, FolderKanban, Landmark, Package,
  PieChart, RefreshCw, Scale, Target, TrendingUp, Users,
  type LucideIcon,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import PageHeader from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { db, str, type Row } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import {
  buildDashboard, type DashboardInput, type DashboardModel,
} from "@/components/dashboard/calc";
import type { AgingBuckets } from "@/components/finance/calc";
import { LiveKpi } from "@/components/live/LiveKpi";
import StartHere from "@/components/dashboard/StartHere";

/* مصادر اللوحة: كل جدول يُجلب مستقلاً، وفشله خطأ صريح في قسمه لا فراغ صامت. */
const SOURCES: { key: keyof Omit<DashboardInput, "companyId">; table: string }[] = [
  { key: "accounts", table: "chart_of_accounts" },
  { key: "entries", table: "journal_entries_v2" },
  { key: "journalLines", table: "journal_lines" },
  { key: "bankAccounts", table: "bank_accounts" },
  { key: "bankTransactions", table: "bank_transactions" },
  { key: "invoices", table: "invoices" },
  { key: "invoicePayments", table: "invoice_payments" },
  { key: "projects", table: "projects" },
  { key: "crmActivities", table: "crm_activities" },
  { key: "onboardingTasks", table: "onboarding_tasks" },
  { key: "companyDocuments", table: "company_documents" },
  { key: "employeeDocuments", table: "employee_documents" },
  { key: "partners", table: "company_partners" },
  { key: "ownershipEvents", table: "ownership_events" },
  { key: "ownershipLines", table: "ownership_event_lines" },
  { key: "employees", table: "employees" },
  { key: "attendanceRecords", table: "attendance_records" },
  { key: "leaveRequests", table: "leave_requests" },
  { key: "products", table: "products" },
  { key: "stockMovements", table: "stock_movements" },
  { key: "opportunities", table: "crm_opportunities" },
  { key: "subscriptions", table: "company_subscriptions" },
  { key: "subscriptionPlans", table: "subscription_plans" },
  { key: "subscriptionInvoices", table: "subscription_invoices" },
];

interface Loaded {
  model: DashboardModel;
  start: { profile: boolean; accounts: number; partners: number; partnersSkipped: boolean; employees: number; products: number; banks: number; firstOp: number; salon: boolean };
  agreement: { from: string; to: string } | null;
  errors: Partial<Record<keyof DashboardInput, string>>;
  companyName: string;
  today: string;
}

async function loadDashboard(): Promise<Loaded> {
  const today = new Date().toISOString().slice(0, 10);
  const [company, agreementsRes, internalRes, ...results] = await Promise.all([
    fetchCurrentCompany().catch(() => null),
    db.from("company_agreements").select("*"),
    db.from("internal_partners").select("id,company_id"),
    ...SOURCES.map((s) => db.from(s.table).select("*")),
  ]);
  const input = { companyId: company ? str(company.id) : "" } as DashboardInput;
  const errors: Loaded["errors"] = {};
  SOURCES.forEach((s, i) => {
    const res = results[i] as { data: Row[] | null; error: { message: string } | null };
    if (res.error) {
      input[s.key] = null;
      errors[s.key] = res.error.message;
    } else {
      input[s.key] = res.data ?? [];
    }
  });
  const cid = company ? str(company.id) : "";
  const scopedCount = (rows: Row[] | null | undefined) =>
    (rows ?? []).filter((r) => !r.company_id || str(r.company_id) === cid).length;
  const agr = ((agreementsRes as {data: Row[]|null}).data ?? [])
    .filter((r) => str(r.company_id) === cid && str(r.status) === "active"
      && str(r.effective_from) <= today && (!r.effective_to || str(r.effective_to) >= today))
    .sort((a,b)=>str(b.effective_from).localeCompare(str(a.effective_from)))[0];
  return {
    start: {
      profile: Boolean(company && (str(company.cr_number) || str(company.activity) || str(company.city) || str(company.tax_number))),
      accounts: scopedCount(input.accounts),
      partnersSkipped: Boolean((company?.onboarding_skipped as Record<string,unknown>|undefined)?.partners),
      partners: scopedCount(input.partners) + scopedCount((internalRes as {data: Row[]|null}).data),
      employees: scopedCount(input.employees),
      products: scopedCount(input.products),
      banks: scopedCount(input.bankAccounts),
      firstOp: scopedCount(input.invoices) + scopedCount(input.entries),
      salon: str(company?.tenant_type) === "salon" || /حلاقة|صالون/.test(str(company?.activity)),
    },
    agreement: agr ? { from: str(agr.effective_from), to: str(agr.effective_to) } : null,
    model: buildDashboard(input, today),
    errors,
    companyName: company ? str(company.name) : "",
    today,
  };
}

const money = (n: number) => formatCurrency(n);
const count = (n: number) => formatNumber(n);
const pct = (n: number) => `${formatNumber(n, { maximumFractionDigits: 1 })}%`;
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat(currentLocale(), { month: "short", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));

const STAGE_LABEL: Record<string, string> = {
  lead: "عميل محتمل", qualified: "مؤهلة", proposal: "عرض مقدم",
  negotiation: "تفاوض", won: "مكسوبة", lost: "خاسرة",
};
const SUB_STATUS_LABEL: Record<string, string> = {
  trial: "تجربة", active: "نشط", past_due: "متأخر السداد",
  cancelled: "ملغى", expired: "منتهٍ", suspended: "معلّق",
};
const PROJECT_STATUS_LABEL: Record<string, string> = {
  active: "نشط", "in-progress": "قيد التنفيذ", in_progress: "قيد التنفيذ",
  planned: "مخطط له", planning: "مخطط له", on_hold: "متوقف مؤقتاً",
  "on-hold": "متوقف مؤقتاً", completed: "مكتمل", cancelled: "ملغي",
};

/* ===== قطع عرض مشتركة: خطأ صريح وحالة فارغة مصممة لكل قسم ===== */
function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-[13px]">
      <p className="flex items-center gap-1.5 font-semibold text-destructive">
        <AlertTriangle className="h-4 w-4 shrink-0" />{tr("تعذر تحميل هذا القسم")}
      </p>
      <p dir="ltr" className="break-all text-start text-[12px] text-muted-foreground">{toLatinDigits(message)}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RefreshCw className="me-1.5 h-3.5 w-3.5" />{tr("إعادة المحاولة")}
      </Button>
    </div>
  );
}

function EmptyState({ icon: Icon, text, route, cta }: {
  icon: LucideIcon; text: string; route?: string; cta?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed bg-muted/30 px-3 py-5 text-center">
      <Icon className="h-5 w-5 text-muted-foreground/70" />
      <p className="text-[13px] text-muted-foreground">{text}</p>
      {route && cta && (
        <Link to={route} className="text-[12px] font-semibold text-primary hover:underline">{cta}</Link>
      )}
    </div>
  );
}

function Section({ title, icon: Icon, route, children, className = "" }: {
  title: string; icon: LucideIcon; route?: string;
  children: React.ReactNode; className?: string;
}) {
  return (
    <Card className={`min-w-0 ${className}`}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex min-w-0 items-center gap-2 break-words text-[14px] leading-snug">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
            <Icon className="h-4 w-4" />
          </span>
          <Bi ar={title} />
        </CardTitle>
        {route && (
          <Link to={route} aria-label={tr("فتح الصفحة")}
            className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <ArrowUpLeft className="h-4 w-4 rtl:-scale-x-100" />
          </Link>
        )}
      </CardHeader>
      <CardContent className="space-y-2.5 text-[13px]">{children}</CardContent>
    </Card>
  );
}

function RowLine({ label, value, tone = "" }: { label: React.ReactNode; value: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <span className="min-w-0 break-words leading-snug text-muted-foreground">{label}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}

/* شريط توزيع أفقي من قيم حقيقية فقط. */
function DistributionBar({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (total <= 0) return null;
  return (
    <div className="space-y-1.5">
      <div dir="ltr" className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
        {segments.filter((s) => s.value > 0).map((s) => (
          <div key={s.label} title={`${s.label}: ${money(s.value)}`}
            style={{ width: `${(s.value / total) * 100}%`, backgroundColor: s.color }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />
            {s.label} <b className="tabular-nums text-foreground">{money(s.value)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function AgingBlock({ title, buckets }: { title: string; buckets: AgingBuckets }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-[15px] font-bold tabular-nums">{money(buckets.total)}</span>
      </div>
      <DistributionBar segments={[
        { label: tr("جارية"), value: buckets.current, color: "hsl(174 72% 32%)" },
        { label: "1–30", value: buckets.d1_30, color: "hsl(160 55% 45%)" },
        { label: "31–60", value: buckets.d31_60, color: "hsl(42 85% 50%)" },
        { label: "61–90", value: buckets.d61_90, color: "hsl(24 85% 52%)" },
        { label: "+90", value: buckets.over90, color: "hsl(0 72% 48%)" },
      ]} />
    </div>
  );
}

export default function DashboardPage() {
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["executive_dashboard"],
    queryFn: loadDashboard,
  });
  const retry = () => { void refetch(); };
  const m = data?.model;
  const err = (...keys: (keyof DashboardInput)[]) =>
    keys.map((k) => data?.errors[k]).find(Boolean) ?? tr("تعذر تحميل البيانات");

  /* مؤشرات قرار حية: كل رقم زر يعرض مصدره ومكوناته، والربح ملون دلالياً
     بإشارة وسهم وكلمة، والمقارنة بالشهر السابق من سلسلة الدفاتر فقط
     (شهر سابق بلا قيود إيراد/مصروف = لا مقارنة بعد، لا صفر مخترع). */
  const prevMonth = m?.ledger?.monthly[m.ledger.monthly.length - 2];
  const prevLedger = prevMonth && (prevMonth.revenue !== 0 || prevMonth.expenses !== 0)
    ? prevMonth : null;
  const failedCard = (label: string, route: string) => (
    <Link key={label} to={route}
      className="block min-w-0 rounded-lg border bg-card p-3 transition-colors hover:border-primary/50">
      <span className="block break-words text-[12px] font-medium leading-snug text-muted-foreground">{label}</span>
      <span className="mt-1 block text-[19px] font-bold text-destructive">—</span>
      <span className="block text-[11px] text-muted-foreground">{tr("تعذر التحميل")}</span>
    </Link>
  );
  const overdueSalesTotal = m?.invoices
    ? m.invoices.overdueSales.reduce((s, i) => s + i.remaining, 0) : 0;
  const overduePurchasesTotal = m?.invoices
    ? m.invoices.overduePurchases.reduce((s, i) => s + i.remaining, 0) : 0;
  const kpiCards: React.ReactNode[] = m ? [
    m.cashBank ? (
      <LiveKpi key="cash" label={tr("النقد والبنوك")} value={m.cashBank.total} mode="neutral"
        threshold={{ value: 0, when: "below" }} alertText={m.cashBank.total < 0 ? tr("النقد والبنوك تحت الصفر") : undefined}
        reason={tr("{0} حساب بنكي نشط", count(m.cashBank.banks.length))}
        source={{
          href: "/financial",
          lines: [
            { label: tr("نقدية الدفاتر (1110)"), value: m.cashBank.cash == null ? tr("لا رصيد مرحل") : money(m.cashBank.cash) },
            { label: tr("أرصدة البنوك"), value: money(m.cashBank.banksTotal) },
            ...m.cashBank.banks.slice(0, 4).map((b) => ({ label: toLatinDigits(b.label), value: money(b.balance) })),
          ],
        }} />
    ) : failedCard(tr("النقد والبنوك"), "/financial"),
    m.invoices ? (
      <LiveKpi key="recv" label={tr("ذمم مدينة")} value={m.invoices.receivable.total} mode="neutral" direction="lower-better"
        alertText={overdueSalesTotal > 0 ? tr("متأخر منها {0}", money(overdueSalesTotal)) : undefined}
        reason={tr("لنا عند العملاء بعد الدفعات المسجلة")}
        source={{
          href: "/financial",
          lines: [
            { label: tr("جارية"), value: money(m.invoices.receivable.current) },
            { label: "1–30", value: money(m.invoices.receivable.d1_30) },
            { label: "31–60", value: money(m.invoices.receivable.d31_60) },
            { label: "61–90", value: money(m.invoices.receivable.d61_90) },
            { label: "+90", value: money(m.invoices.receivable.over90) },
            { label: tr("فواتير متأخرة التحصيل"), value: count(m.invoices.overdueSales.length) },
          ],
        }} />
    ) : failedCard(tr("ذمم مدينة"), "/financial"),
    m.invoices ? (
      <LiveKpi key="pay" label={tr("ذمم دائنة")} value={m.invoices.payable.total} mode="neutral" direction="lower-better"
        alertText={overduePurchasesTotal > 0 ? tr("متأخر منها {0}", money(overduePurchasesTotal)) : undefined}
        reason={tr("علينا للموردين بعد الدفعات المسجلة")}
        source={{
          href: "/financial",
          lines: [
            { label: tr("جارية"), value: money(m.invoices.payable.current) },
            { label: "1–30", value: money(m.invoices.payable.d1_30) },
            { label: "31–60", value: money(m.invoices.payable.d31_60) },
            { label: "61–90", value: money(m.invoices.payable.d61_90) },
            { label: "+90", value: money(m.invoices.payable.over90) },
            { label: tr("فواتير متأخرة السداد"), value: count(m.invoices.overduePurchases.length) },
          ],
        }} />
    ) : failedCard(tr("ذمم دائنة"), "/financial"),
    m.ledger ? (
      <LiveKpi key="net" label={tr("ربح الشهر الحالي")} value={m.ledger.period.net} mode="signed"
        previous={prevLedger ? prevLedger.net : null} previousLabel={tr("الشهر السابق")}
        series={m.ledger.hasMonthlyData ? m.ledger.monthly.map((x) => x.net) : undefined}
        seriesLabel={tr("صافي كل شهر — آخر 6 أشهر من القيود المرحلة")}
        threshold={{ value: 0, when: "below" }}
        alertText={m.ledger.period.net < 0 ? tr("الشهر خسارة: المصروفات أعلى من الإيرادات") : undefined}
        reason={tr("هامش {0} من قيود مرحلة", pct(m.ledger.period.margin))}
        source={{
          href: "/accounting",
          lines: [
            { label: tr("إيرادات الشهر"), value: money(m.ledger.period.revenue) },
            { label: tr("مصروفات الشهر"), value: money(m.ledger.period.expenses) },
            { label: tr("قيود مرحلة في الدفاتر"), value: count(m.ledger.postedCount) },
            { label: tr("قيود مسودة لا تؤثر"), value: count(m.ledger.draftCount) },
          ],
        }} />
    ) : failedCard(tr("ربح الشهر الحالي"), "/accounting"),
    m.crm ? (
      <LiveKpi key="crm" label={tr("قيمة الفرص المرجحة")} value={m.crm.summary.weightedValue} mode="neutral"
        reason={tr("{0} فرصة مفتوحة", count(m.crm.summary.openCount))}
        source={{
          href: "/crm",
          lines: [
            { label: tr("قيمة مفتوحة"), value: money(m.crm.summary.openValue) },
            { label: tr("مكسوبة"), value: `${count(m.crm.summary.wonCount)} — ${money(m.crm.summary.wonValue)}` },
            ...(m.crm.topOpen[0] ? [{ label: tr("أكبر فرصة مرجحة"), value: money(m.crm.topOpen[0].weighted) }] : []),
          ],
        }} />
    ) : failedCard(tr("قيمة الفرص المرجحة"), "/crm"),
    m.projects ? (
      <LiveKpi key="projects" label={tr("مشاريع نشطة")} value={m.projects.activeCount} mode="neutral" format="number"
        alertText={m.projects.overdueCount > 0 ? tr("{0} مشروع تجاوز موعده", count(m.projects.overdueCount)) : undefined}
        reason={tr("متوسط التقدم {0}", pct(m.projects.avgProgress))}
        source={{
          href: "/projects",
          lines: [
            { label: tr("إجمالي المشاريع المسجلة"), value: count(m.projects.totalCount) },
            { label: tr("متوسط التقدم"), value: pct(m.projects.avgProgress) },
            { label: tr("تجاوزت الموعد"), value: count(m.projects.overdueCount) },
          ],
        }} />
    ) : failedCard(tr("مشاريع نشطة"), "/projects"),
  ] : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("لوحة التحكم التنفيذية")}
        description={data?.companyName
          ? `${toLatinDigits(data.companyName)} — ${tr("كل رقم من بيانات النظام الحقيقية، والمال من القيود المرحلة فقط")}`
          : tr("كل رقم من بيانات النظام الحقيقية، والمال من القيود المرحلة فقط")}
        action={(
          <div className="flex items-center gap-2">
            {data && <Badge variant="secondary"><DateText value={data.today} /></Badge>}
            <Button size="sm" variant="outline" onClick={retry} disabled={isFetching}>
              <RefreshCw className={`me-1.5 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
              {tr("تحديث")}
            </Button>
          </div>
        )}
      />

      {data && <StartHere st={data.start} />}
      {isLoading || !m ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
          </div>
          <div className="grid gap-4 lg:grid-cols-12">
            <Skeleton className="h-64 lg:col-span-4" />
            <Skeleton className="h-64 lg:col-span-8" />
          </div>
          <p className="text-[13px] text-muted-foreground">{tr("جارٍ التحميل…")}</p>
        </div>
      ) : (
        <>
          {/* مؤشرات القرار */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kpiCards}
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* يحتاج قرارك */}
            <Section title="يحتاج انتباهك" icon={ClipboardList} className="lg:col-span-4">
              <div className="flex flex-wrap gap-1.5" aria-label={tr("يحتاج انتباهك")}>
                <Badge variant={m.decisions.some((d) => d.severity === "high") ? "destructive" : "secondary"}>
                  {tr("عاجل")}: <bdi className="bidi-num">{count(m.decisions.filter((d) => d.severity === "high").reduce((a, d) => a + d.count, 0))}</bdi>
                </Badge>
                <Badge variant="secondary">
                  {tr("يحتاج قرارك")}: <bdi className="bidi-num">{count(m.decisions.reduce((a, d) => a + d.count, 0))}</bdi>
                </Badge>
              </div>
              {m.decisions.length === 0 ? (
                <EmptyState icon={CheckCircle2}
                  text={tr("لا شيء عاجلاً الآن: لا متأخرات ولا تنبيهات مفتوحة في البيانات المحملة.")} />
              ) : (
                <ul className="divide-y divide-border/60">
                  {m.decisions.map((d) => (
                    <li key={d.id}>
                      <Link to={d.route}
                        className="flex items-center gap-2.5 py-2 transition-colors hover:text-primary">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${d.severity === "high" ? "bg-destructive" : "bg-amber-500"}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-medium leading-snug">{tr(d.labelKey)}</span>
                          {d.amount != null && d.amount > 0 && (
                            <span className="block text-[11px] tabular-nums text-muted-foreground">{money(d.amount)}</span>
                          )}
                        </span>
                        <Badge variant={d.severity === "high" ? "destructive" : "secondary"}>
                          {count(d.count)}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* إيرادات ومصروفات شهرية من الدفاتر */}
            <Section title="إيرادات ومصروفات شهرية" icon={TrendingUp} route="/accounting" className="lg:col-span-8">
              {!m.ledger ? (
                <SectionError message={err("accounts", "entries", "journalLines")} onRetry={retry} />
              ) : !m.ledger.hasMonthlyData ? (
                <EmptyState icon={TrendingUp} route="/accounting" cta={tr("فتح المحاسبة والدفاتر")}
                  text={tr("لا قيود مرحلة بإيرادات أو مصروفات في آخر 6 أشهر بعد؛ الرسم يظهر من أول قيد مرحل.")} />
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <LiveKpi label={tr("إيرادات الشهر")} value={m.ledger.period.revenue} mode="inflow"
                      previous={prevLedger ? prevLedger.revenue : null} previousLabel={tr("الشهر السابق")}
                      series={m.ledger.monthly.map((x) => x.revenue)}
                      seriesLabel={tr("إيرادات كل شهر — آخر 6 أشهر")}
                      reason={tr("من حسابات الإيراد في القيود المرحلة فقط")}
                      source={{ href: "/accounting", lines: [
                        { label: tr("مصروفات الشهر"), value: money(m.ledger.period.expenses) },
                        { label: tr("ربح الشهر الحالي"), value: money(m.ledger.period.net) },
                        { label: tr("قيود مرحلة في الدفاتر"), value: count(m.ledger.postedCount) },
                      ] }} />
                    <LiveKpi label={tr("مصروفات الشهر")} value={m.ledger.period.expenses} mode="outflow" direction="lower-better"
                      previous={prevLedger ? prevLedger.expenses : null} previousLabel={tr("الشهر السابق")}
                      series={m.ledger.monthly.map((x) => x.expenses)}
                      seriesLabel={tr("مصروفات كل شهر — آخر 6 أشهر")}
                      alertText={m.ledger.period.expenses > m.ledger.period.revenue && m.ledger.period.expenses > 0
                        ? tr("المصروفات أعلى من إيرادات الشهر") : undefined}
                      reason={tr("من حسابات المصروف في القيود المرحلة فقط")}
                      source={{ href: "/accounting", lines: [
                        { label: tr("إيرادات الشهر"), value: money(m.ledger.period.revenue) },
                        { label: tr("ربح الشهر الحالي"), value: money(m.ledger.period.net) },
                        { label: tr("قيود مرحلة في الدفاتر"), value: count(m.ledger.postedCount) },
                      ] }} />
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    {tr("{0} قيد مرحل في الدفاتر", count(m.ledger.postedCount))}
                  </p>
                  <div dir="ltr" className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={m.ledger.monthly} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} width={52}
                          tickFormatter={(v: number) => formatNumber(v, { notation: "compact" })} />
                        <Tooltip
                          formatter={(value: number, name: string) => [money(value), name]}
                          labelFormatter={(label: string) => monthLabel(label)} />
                        <Bar dataKey="revenue" name={tr("الإيرادات")} fill="hsl(174 72% 32%)" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="expenses" name={tr("المصروفات")} fill="hsl(24 85% 52%)" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </Section>

            {/* النقد والبنوك */}
            <Section title="النقد والبنوك" icon={Landmark} route="/financial" className="lg:col-span-5">
              {!m.cashBank ? (
                <SectionError message={err("bankAccounts", "bankTransactions", "accounts")} onRetry={retry} />
              ) : m.cashBank.banks.length === 0 && m.cashBank.cash == null ? (
                <EmptyState icon={Landmark} route="/financial" cta={tr("إضافة حساب بنكي")}
                  text={tr("لا حسابات بنكية مسجلة ولا رصيد نقدية في الدفاتر بعد.")} />
              ) : (
                <>
                  <RowLine label={tr("إجمالي النقد والبنوك")}
                    value={<span className="text-[15px]">{money(m.cashBank.total)}</span>} />
                  <RowLine label={tr("نقدية الدفاتر (1110)")}
                    value={m.cashBank.cash == null ? tr("لا رصيد مرحل") : money(m.cashBank.cash)} />
                  {m.cashBank.banks.map((b) => (
                    <RowLine key={b.id}
                      label={(
                        <span className="inline-flex items-center gap-1.5">
                          {toLatinDigits(b.label)}
                          {b.unreconciled > 0 && (
                            <Badge variant="secondary">{tr("{0} غير مسواة", count(b.unreconciled))}</Badge>
                          )}
                        </span>
                      )}
                      value={money(b.balance)} />
                  ))}
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {tr("أرصدة البنوك من حركات النظام المسجلة، والنقدية من القيود المرحلة؛ ليست كشف بنك فعلياً.")}
                  </p>
                </>
              )}
            </Section>

            {/* أعمار الذمم */}
            <Section title="الذمم وأعمارها" icon={Scale} route="/financial" className="lg:col-span-7">
              {!m.invoices ? (
                <SectionError message={err("invoices", "invoicePayments")} onRetry={retry} />
              ) : m.invoices.receivable.total === 0 && m.invoices.payable.total === 0 ? (
                <EmptyState icon={Scale} route="/financial" cta={tr("فتح الفواتير والذمم")}
                  text={tr("لا ذمم قائمة: كل الفواتير المصدرة مسددة أو لا فواتير بعد.")} />
              ) : (
                <div className="space-y-4">
                  <AgingBlock title={tr("ذمم مدينة — لنا عند العملاء")} buckets={m.invoices.receivable} />
                  <AgingBlock title={tr("ذمم دائنة — علينا للموردين")} buckets={m.invoices.payable} />
                  <p className="text-[11px] text-muted-foreground">
                    {tr("الأعمار بالأيام من تاريخ الاستحقاق، والمتبقي بعد الدفعات المسجلة.")}
                  </p>
                </div>
              )}
            </Section>

            {/* فواتير مستحقة */}
            <Section title="فواتير مستحقة" icon={CalendarClock} route="/financial" className="lg:col-span-5">
              {!m.invoices ? (
                <SectionError message={err("invoices", "invoicePayments")} onRetry={retry} />
              ) : m.invoices.dueSoon.length === 0 ? (
                <EmptyState icon={CalendarClock}
                  text={tr("لا فواتير متأخرة ولا مستحقة خلال 14 يوماً.")} />
              ) : (
                <ul className="divide-y divide-border/60">
                  {m.invoices.dueSoon.slice(0, 6).map((i) => (
                    <li key={i.id} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {toLatinDigits(i.partner)}
                          <span className="ms-1.5 text-[11px] font-normal text-muted-foreground" dir="ltr">
                            {toLatinDigits(i.number)}
                          </span>
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {i.kind === "sales" ? tr("تحصيل") : tr("سداد")} — <DateText value={i.dueDate} />
                          {i.overdueDays > 0 && (
                            <span className="font-semibold text-destructive">
                              {" "}({tr("متأخرة {0} يوم", count(i.overdueDays))})
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{money(i.remaining)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* المشاريع */}
            <Section title="المشاريع النشطة وتقدمها" icon={FolderKanban} route="/projects" className="lg:col-span-7">
              {!m.projects ? (
                <SectionError message={err("projects")} onRetry={retry} />
              ) : m.projects.active.length === 0 ? (
                <EmptyState icon={FolderKanban} route="/projects" cta={tr("فتح المشاريع")}
                  text={m.projects.totalCount === 0
                    ? tr("لا مشاريع مسجلة بعد.")
                    : tr("لا مشاريع نشطة حالياً؛ المسجل مكتمل أو ملغي.")} />
              ) : (
                <ul className="space-y-2.5">
                  {m.projects.active.slice(0, 5).map((p) => (
                    <li key={p.id} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{toLatinDigits(p.title)}</span>
                        {p.overdue && <Badge variant="destructive">{tr("تجاوز الموعد")}</Badge>}
                        <Badge variant="secondary">{tr(PROJECT_STATUS_LABEL[p.status] ?? "حالة أخرى")}</Badge>
                        <span className="shrink-0 font-semibold tabular-nums">{pct(p.progress)}</span>
                      </div>
                      <Progress value={p.progress} className="h-1.5" />
                      <p className="text-[11px] text-muted-foreground">
                        {p.budget > 0 && <>{tr("الميزانية")} <span className="tabular-nums">{money(p.budget)}</span></>}
                        {p.endDate && <> — {tr("الانتهاء")} <DateText value={p.endDate} /></>}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* المهام */}
            <Section title="المهام المستحقة والمتأخرة" icon={ClipboardList} route="/crm" className="lg:col-span-5">
              {!m.tasks ? (
                <SectionError message={err("crmActivities", "onboardingTasks")} onRetry={retry} />
              ) : m.tasks.open.length === 0 ? (
                <EmptyState icon={CheckCircle2}
                  text={tr("لا مهام أو متابعات مفتوحة؛ كل شيء منجز.")} />
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={m.tasks.overdueCount ? "destructive" : "secondary"}>
                      {tr("متأخرة {0}", count(m.tasks.overdueCount))}
                    </Badge>
                    <Badge variant="secondary">{tr("اليوم {0}", count(m.tasks.todayCount))}</Badge>
                    <Badge variant="secondary">{tr("قادمة {0}", count(m.tasks.upcomingCount))}</Badge>
                  </div>
                  <ul className="divide-y divide-border/60">
                    {m.tasks.open.slice(0, 6).map((t) => (
                      <li key={`${t.source}-${t.id}`} className="flex items-center gap-2 py-1.5">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${t.overdue ? "bg-destructive" : t.dueToday ? "bg-amber-500" : "bg-muted-foreground/40"}`} />
                        <span className="min-w-0 flex-1 truncate">{toLatinDigits(t.title)}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {t.dueDate ? <DateText value={t.dueDate} /> : tr("بلا تاريخ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Section>

            {/* المستندات */}
            <Section title="تنبيهات المستندات" icon={FileWarning} route="/documents" className="lg:col-span-4">
              {!m.documents ? (
                <SectionError message={err("companyDocuments", "employeeDocuments")} onRetry={retry} />
              ) : m.documents.expired.length === 0 && m.documents.expiringSoon.length === 0 ? (
                <EmptyState icon={FileWarning} route="/documents" cta={tr("فتح المستندات")}
                  text={m.documents.totalCount === 0
                    ? tr("لا مستندات مسجلة بعد.")
                    : tr("لا مستندات منتهية ولا تنتهي خلال 30 يوماً.")} />
              ) : (
                <ul className="divide-y divide-border/60">
                  {[...m.documents.expired, ...m.documents.expiringSoon].slice(0, 6).map((d) => (
                    <li key={`${d.source}-${d.id}`} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{toLatinDigits(d.title)}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {d.source === "company" ? tr("مستند شركة") : tr("مستند موظف")} — <DateText value={d.expiryDate} />
                        </span>
                      </span>
                      <Badge variant={d.daysLeft < 0 ? "destructive" : "secondary"}>
                        {d.daysLeft < 0
                          ? tr("منتهٍ منذ {0} يوم", count(-d.daysLeft))
                          : tr("باقي {0} يوم", count(d.daysLeft))}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* الموظفون والحضور والإجازات */}
            <Section title="الموظفون وحضور اليوم" icon={Users} route="/hr" className="lg:col-span-4">
              {!m.people ? (
                <SectionError message={err("employees")} onRetry={retry} />
              ) : m.people.employeesCount === 0 ? (
                <EmptyState icon={Users} route="/hr" cta={tr("فتح الموارد البشرية")}
                  text={tr("لا موظفين مسجلين بعد.")} />
              ) : (
                <>
                  <RowLine label={tr("إجمالي الموظفين")} value={count(m.people.employeesCount)} />
                  <RowLine label={tr("الأقسام")} value={count(m.people.departmentsCount)} />
                  {m.people.attendanceToday ? (
                    <>
                      <RowLine label={tr("حاضر اليوم")} value={count(m.people.attendanceToday.present)} />
                      <RowLine label={tr("غائب اليوم")} value={count(m.people.attendanceToday.absent)}
                        tone={m.people.attendanceToday.absent ? "text-destructive" : ""} />
                      <RowLine label={tr("في إجازة اليوم")} value={count(m.people.attendanceToday.leave)} />
                      <RowLine label={tr("لم يُسجل حضورهم")} value={count(m.people.attendanceToday.notRecorded)} />
                    </>
                  ) : (
                    <p className="flex items-center gap-1.5 text-[12px] text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {tr("تعذر تحميل حضور اليوم")}: {toLatinDigits(err("attendanceRecords"))}
                    </p>
                  )}
                  {m.people.leaves ? (
                    <>
                      <RowLine label={tr("طلبات إجازة بانتظار الاعتماد")} value={count(m.people.leaves.pending)} />
                      <RowLine label={tr("إجازات معتمدة قادمة")} value={count(m.people.leaves.upcomingApproved)} />
                    </>
                  ) : (
                    <p className="flex items-center gap-1.5 text-[12px] text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {tr("تعذر تحميل الإجازات")}: {toLatinDigits(err("leaveRequests"))}
                    </p>
                  )}
                </>
              )}
            </Section>

            {/* الاشتراك */}
            <Section title="الاشتراك" icon={Briefcase} route="/billing" className="lg:col-span-4">
              {m.subscription === null ? (
                <SectionError message={err("subscriptions", "subscriptionPlans", "subscriptionInvoices")} onRetry={retry} />
              ) : m.subscription === undefined && data?.agreement ? (
                <>
                  <RowLine label={tr("الحالة")} value={<Badge>{tr("اتفاقية سارية")}</Badge>} />
                  <RowLine label={tr("الفترة")} value={<span><DateText value={data.agreement.from} /> — {data.agreement.to ? <DateText value={data.agreement.to} /> : "—"}</span>} />
                </>
              ) : m.subscription === undefined ? (
                <EmptyState icon={Briefcase} route="/billing" cta={tr("فتح الاشتراك والفوترة")}
                  text={tr("لا اشتراك مسجلاً للشركة بعد.")} />
              ) : (
                <>
                  <RowLine label={tr("الخطة")} value={tr(m.subscription.planName)} />
                  <RowLine label={tr("الحالة")}
                    value={(
                      <Badge variant={["active", "trial"].includes(m.subscription.status) ? "default" : "destructive"}>
                        {tr(SUB_STATUS_LABEL[m.subscription.status] ?? m.subscription.status)}
                      </Badge>
                    )} />
                  <RowLine label={tr("نهاية الفترة")} value={m.subscription.periodEnd ? <DateText value={m.subscription.periodEnd} /> : "—"} />
                  <RowLine label={tr("الأيام المتبقية")}
                    value={count(m.subscription.daysLeft)}
                    tone={m.subscription.daysLeft <= 30 ? "text-destructive" : ""} />
                  <RowLine label={tr("فواتير اشتراك غير مسددة")}
                    value={m.subscription.unpaidInvoices
                      ? `${count(m.subscription.unpaidInvoices)} — ${money(m.subscription.unpaidTotal)}`
                      : count(0)} />
                </>
              )}
            </Section>

            {/* الملكية والشركاء */}
            <Section title="الملكية والشركاء" icon={PieChart} route="/partners" className="lg:col-span-4">
              {!m.ownership ? (
                <SectionError message={err("partners")} onRetry={retry} />
              ) : m.ownership.partnersCount === 0 ? (
                <EmptyState icon={PieChart} route="/partners" cta={tr("فتح الشركاء والحصص")}
                  text={tr("لا شركاء مسجلين بعد.")} />
              ) : m.ownership.rows.length === 0 ? (
                <EmptyState icon={PieChart} route="/partners" cta={tr("فتح الشركاء والحصص")}
                  text={tr("{0} شريك مسجل بلا حصص معتمدة أو نسب مدخلة بعد.", count(m.ownership.partnersCount))} />
              ) : (
                <>
                  <ul className="space-y-2">
                    {m.ownership.rows.slice(0, 5).map((r) => (
                      <li key={r.id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate font-medium">{toLatinDigits(r.name)}</span>
                          <span className="shrink-0 tabular-nums">
                            {r.shares > 0 && <span className="me-2 text-muted-foreground">{tr("{0} حصة", count(r.shares))}</span>}
                            <b><bdi className="bidi-num">{pct(r.percentage)}</bdi></b>
                          </span>
                        </div>
                        <Progress value={Math.min(100, r.percentage)} className="h-1.5" />
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-muted-foreground">
                    {m.ownership.fromLedger
                      ? tr("من سجل الملكية المعتمد؛ مجموع النسب {0}.", pct(m.ownership.percentageSum))
                      : tr("من النسب المدخلة على الشركاء (لا أحداث ملكية معتمدة بعد)؛ مجموعها {0}.", pct(m.ownership.percentageSum))}
                  </p>
                </>
              )}
            </Section>

            {/* المخزون المنخفض */}
            <Section title="مخزون منخفض" icon={Package} route="/inventory" className="lg:col-span-4">
              {!m.inventory ? (
                <SectionError message={err("products", "stockMovements")} onRetry={retry} />
              ) : m.inventory.productsCount === 0 ? (
                <EmptyState icon={Package} route="/inventory" cta={tr("فتح المخزون")}
                  text={tr("لا منتجات مسجلة بعد.")} />
              ) : (
                <>
                  <RowLine label={tr("قيمة المخزون (متوسط مرجح)")} value={money(m.inventory.stockValue)} />
                  <RowLine label={tr("منتجات نشطة")} value={count(m.inventory.productsCount)} />
                  {m.inventory.low.length === 0 ? (
                    <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      {tr("لا منتج عند حدّه الأدنى أو دونه.")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-border/60">
                      {m.inventory.low.slice(0, 6).map((p) => (
                        <li key={p.id} className="flex items-center gap-2 py-1.5">
                          <span className="min-w-0 flex-1 truncate font-medium">{toLatinDigits(p.name)}</span>
                          <span className="shrink-0 tabular-nums">
                            <b className="text-destructive">{formatNumber(p.quantity)}</b>
                            <span className="text-muted-foreground"> / {formatNumber(p.minStock)} {toLatinDigits(p.unit)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Section>

            {/* فرص CRM */}
            <Section title="فرص CRM وقيمتها المرجحة" icon={Target} route="/crm" className="lg:col-span-4">
              {!m.crm ? (
                <SectionError message={err("opportunities")} onRetry={retry} />
              ) : m.crm.summary.openCount === 0 && m.crm.summary.wonCount === 0 && m.crm.summary.lostCount === 0 ? (
                <EmptyState icon={Target} route="/crm" cta={tr("فتح إدارة العلاقات")}
                  text={tr("لا فرص مسجلة بعد.")} />
              ) : (
                <>
                  <RowLine label={tr("قيمة مفتوحة")} value={money(m.crm.summary.openValue)} />
                  <RowLine label={tr("مرجحة بالاحتمالية")} value={money(m.crm.summary.weightedValue)} />
                  <RowLine label={tr("مكسوبة")} value={`${count(m.crm.summary.wonCount)} — ${money(m.crm.summary.wonValue)}`} />
                  <div className="space-y-1.5 pt-1">
                    {m.crm.summary.byStage.filter((s) => s.count > 0 && s.stage !== "lost").map((s) => {
                      const max = Math.max(...m.crm!.summary.byStage.map((x) => x.value), 1);
                      return (
                        <div key={s.stage} className="flex items-center gap-2 text-[12px]">
                          <span className="w-20 shrink-0 truncate text-muted-foreground">
                            {tr(STAGE_LABEL[s.stage] ?? s.stage)}
                          </span>
                          <div dir="ltr" className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary"
                              style={{ width: `${Math.max(2, (s.value / max) * 100)}%` }} />
                          </div>
                          <span className="shrink-0 tabular-nums">{count(s.count)} — {money(s.weighted)}</span>
                        </div>
                      );
                    })}
                  </div>
                  {m.crm.topOpen.length > 0 && (
                    <p className="truncate text-[11px] text-muted-foreground">
                      {tr("أكبر فرصة مرجحة:")} {toLatinDigits(m.crm.topOpen[0].title)}
                      {" — "}<span className="tabular-nums">{money(m.crm.topOpen[0].weighted)}</span>
                    </p>
                  )}
                </>
              )}
            </Section>
          </div>

          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Banknote className="h-3.5 w-3.5" />
            {tr("المسودات لا تؤثر في أي رقم مالي هنا؛ كل قسم يعرض مصدره، وفشل تحميله يظهر خطأً صريحاً لا صفراً.")}
          </p>
        </>
      )}
    </div>
  );
}
