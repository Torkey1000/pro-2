import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, insertJournal, isMissingTable, num, str, type Row } from "@/lib/ops";
import { defaultAccount, selectorOptions, sourceKey } from "@/lib/accountRoles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Account, JournalEntry, JournalLine } from "../accounting/ledger/calc";
import {
  annualClosing, monthPeriod, periodReport, validatePeriod, type AccountingPeriod,
} from "./calc";

export default function Periods() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [periods, setPeriods] = useState<Row[]>([]);
  const [closings, setClosings] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [lines, setLines] = useState<JournalLine[]>([]);
  const [company, setCompany] = useState<Row | null>(null);

  const now = new Date();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [monthYear, setMonthYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [reopenReason, setReopenReason] = useState("");
  const [reportPeriodId, setReportPeriodId] = useState("");
  const [closingYear, setClosingYear] = useState(now.getFullYear());
  const [retainedAcc, setRetainedAcc] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [per, clo, acc, ent, lin, comp] = await Promise.all([
      db.from("accounting_periods").select("*").order("start_date", { ascending: true }),
      db.from("period_closings").select("*").order("fiscal_year", { ascending: true }),
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      db.from("journal_entries_v2").select("*").order("entry_no", { ascending: true }),
      db.from("journal_lines").select("*"),
      fetchCurrentCompany(),
    ]);
    if (per.error) {
      setMissing(isMissingTable(per.error));
      setError(isMissingTable(per.error) ? null : per.error.message);
    } else {
      setMissing(false); setError(null);
      setPeriods(per.data ?? []); setClosings(clo.data ?? []);
    }
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    if (!ent.error) setEntries((ent.data as unknown as JournalEntry[]) ?? []);
    if (!lin.error) setLines((lin.data as unknown as JournalLine[]) ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    setRetainedAcc((v) => v || defaultAccount(accounts, "retained_earnings"));
  }, [accounts]);

  const asPeriods = useMemo<AccountingPeriod[]>(() => periods.map((p) => ({
    id: str(p.id), name: str(p.name), start_date: str(p.start_date),
    end_date: str(p.end_date), status: str(p.status),
  })), [periods]);
  const reportPeriod = asPeriods.find((p) => p.id === reportPeriodId);
  const report = useMemo(() => (reportPeriod
    ? periodReport(accounts, entries, lines, reportPeriod.start_date, reportPeriod.end_date)
    : null), [reportPeriod, accounts, entries, lines]);
  const closingPreview = useMemo(
    () => annualClosing(accounts, entries, lines, closingYear, retainedAcc),
    [accounts, entries, lines, closingYear, retainedAcc]);
  const alreadyClosed = closings.some((c) => num(c.fiscal_year) === closingYear);

  async function createPeriod(candidate: AccountingPeriod) {
    const errors = validatePeriod(candidate, asPeriods);
    if (errors.length) {
      toast({ title: tr("لا يمكن إنشاء الفترة"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("accounting_periods").insert({
      company_id: company?.id ?? null, name: candidate.name.trim(),
      start_date: candidate.start_date, end_date: candidate.end_date,
      status: "open", created_by: auth.user?.id ?? null,
    });
    setSaving(false);
    if (res.error) {
      toast({ title: tr("فشل إنشاء الفترة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("أُنشئت الفترة مفتوحة") });
    setName(""); setStartDate(""); setEndDate("");
    await load();
  }

  async function togglePeriod(period: Row) {
    const locked = str(period.status) === "locked";
    if (locked && !reopenReason.trim()) {
      toast({ title: tr("اكتب سبب إعادة فتح الفترة أولاً"), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const body: Row = locked
      ? { status: "open", reopened_by: auth.user?.id ?? null,
          reopened_at: new Date().toISOString(), reopen_reason: reopenReason.trim(),
          updated_at: new Date().toISOString() }
      : { status: "locked", locked_by: auth.user?.id ?? null,
          locked_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const res = await db.from("accounting_periods").update(body).eq("id", str(period.id));
    setSaving(false);
    if (res.error) {
      toast({ title: tr("فشل تحديث الفترة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: locked
      ? tr("أُعيد فتح الفترة «{0}»", str(period.name))
      : tr("أُقفلت الفترة «{0}» ولن تُرحَّل قيود بتاريخ داخلها", str(period.name)) });
    if (locked) setReopenReason("");
    await load();
  }

  /** إقفال سنوي اختياري: قيد تصفير إيرادات/مصروفات السنة إلى المحتجزة. */
  async function runAnnualClosing() {
    if (!retainedAcc) {
      toast({ title: tr("اختر حساب الأرباح المحتجزة"), variant: "destructive" }); return;
    }
    if (alreadyClosed) {
      toast({ title: tr("سنة {0} مقفلة سنوياً أصلاً", closingYear), variant: "destructive" }); return;
    }
    if (!closingPreview.lines.length) {
      toast({ title: tr("لا حركة إيرادات أو مصروفات في سنة {0} لإقفالها", closingYear) }); return;
    }
    setSaving(true);
    // قيد الإقفال نفسه مستثنى من حارس الفترة لأنه جزء من عملية الإقفال.
    const journal = await insertJournal(
      `${tr("إقفال سنوي")} ${closingYear}`, `${closingYear}-12-31`,
      `CLOSE-${closingYear}`, closingPreview.lines,
      { allowLockedPeriod: true, idempotencyKey: sourceKey("annual-close", String(closingYear)) });
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل قيد الإقفال السنوي"), description: journal.error ? tr(journal.error) : undefined, variant: "destructive" });
      return;
    }
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("period_closings").insert({
      company_id: company?.id ?? null, closing_type: "annual",
      fiscal_year: closingYear, revenue_total: closingPreview.revenue,
      expense_total: closingPreview.expenses, net_profit: closingPreview.netProfit,
      retained_earnings_account_id: retainedAcc, journal_entry_id: journal.id,
      closed_by: auth.user?.id ?? null,
    });
    setSaving(false);
    if (res.error) {
      toast({ title: tr("رُحِّل قيد الإقفال وفشل حفظ سجله"), description: res.error.message, variant: "destructive" });
    } else {
      toast({ title: closingPreview.netProfit >= 0
        ? tr("أُقفلت سنة {0} بربح {1} إلى الأرباح المحتجزة", closingYear, fmt(closingPreview.netProfit))
        : tr("أُقفلت سنة {0} بخسارة {1} من الأرباح المحتجزة", closingYear, fmt(-closingPreview.netProfit)) });
    }
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (missing) return (
    <Alert>
      <AlertTitle>{tr("جداول الفترات غير موجودة بعد")}</AlertTitle>
      <AlertDescription>
        {tr("طبّق هجرة مرحلة إقفال الفترات 6 على قاعدة البيانات ثم أعد تحميل الصفحة.")}
        {" "}<span dir="ltr">20261226130000_period_closing_phase6.sql</span>
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );
  if (error) return (
    <Alert variant="destructive">
      <AlertTitle>{tr("تعذر تحميل الفترات")}</AlertTitle>
      <AlertDescription>{error}
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );

  return (
    <div className="space-y-4">
      <Alert>
        <AlertTitle>{tr("أثر قفل الفترة")}</AlertTitle>
        <AlertDescription>
          {tr("الفترة المقفلة تمنع في الكود ترحيل أي قيد بتاريخ داخلها من الدفاتر والمالية والمخزون والمشتريات والرواتب والأصول، مع تحذير ظاهر عند اختيار تاريخ مقفل. المسودة ممكنة ولا تؤثر في الأرصدة.")}
        </AlertDescription>
      </Alert>

      <Tabs defaultValue="periods">
        <TabsList>
          <TabsTrigger value="periods">{tr("الفترات")}</TabsTrigger>
          <TabsTrigger value="report">{tr("تقرير فترة")}</TabsTrigger>
          <TabsTrigger value="annual">{tr("إقفال سنوي")}</TabsTrigger>
        </TabsList>

        <TabsContent value="periods" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("فتح فترة جديدة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1"><Label>{tr("سنة الفترة الشهرية")}</Label>
                  <Input type="number" step="1" value={monthYear}
                    onChange={(e) => setMonthYear(Number(e.target.value) || now.getFullYear())} /></div>
                <div className="space-y-1"><Label>{tr("الشهر")}</Label>
                  <Input type="number" step="1" min="1" max="12" value={month}
                    onChange={(e) => setMonth(Number(e.target.value) || 1)} /></div>
                <div className="flex items-end">
                  <Button onClick={() => void createPeriod(monthPeriod(monthYear, month))} disabled={saving}>
                    {tr("فتح فترة الشهر")}</Button></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1"><Label>{tr("اسم فترة مخصصة")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("من تاريخ")}</Label>
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("إلى تاريخ")}</Label>
                  <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
                <div className="flex items-end">
                  <Button variant="outline" disabled={saving}
                    onClick={() => void createPeriod({
                      name, start_date: startDate, end_date: endDate, status: "open" })}>
                    {tr("فتح فترة مخصصة")}</Button></div>
              </div>
              <div className="max-w-md space-y-1"><Label>{tr("سبب إعادة الفتح (عند فتح فترة مقفلة)")}</Label>
                <Input value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} /></div>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("الفترات المحاسبية")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  {[tr("الفترة"), tr("من"), tr("إلى"), tr("الحالة"), tr("أُقفلت في"), ""].map((h, i) => (
                    <th key={i} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {periods.map((p) => (
                    <tr key={str(p.id)} className="border-b">
                      <td className="px-2 py-2">{str(p.name)}</td>
                      <td className="px-2 py-2">{str(p.start_date)}</td>
                      <td className="px-2 py-2">{str(p.end_date)}</td>
                      <td className="px-2 py-2">
                        <Badge variant={str(p.status) === "locked" ? "destructive" : "secondary"}>
                          {tr(str(p.status) === "locked" ? "مقفلة" : "مفتوحة")}</Badge></td>
                      <td className="px-2 py-2">{str(p.locked_at).slice(0, 10) || "—"}</td>
                      <td className="px-2 py-2">
                        <Button variant="outline" size="sm" disabled={saving}
                          onClick={() => void togglePeriod(p)}>
                          {tr(str(p.status) === "locked" ? "إعادة فتح" : "قفل الفترة")}</Button></td>
                    </tr>
                  ))}
                  {!periods.length && <tr><td colSpan={6} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا فترات معرفة بعد؛ الترحيل مسموح في كل التواريخ حتى تُقفل فترة")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="report">
          <Card><CardHeader><CardTitle>{tr("تقرير فترة من الدفاتر")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-md space-y-1"><Label>{tr("الفترة")}</Label>
                <select className="h-10 w-full rounded-md border bg-background px-2" value={reportPeriodId}
                  onChange={(e) => setReportPeriodId(e.target.value)}>
                  <option value="">{tr("اختر الفترة…")}</option>
                  {asPeriods.map((p) => <option key={p.id} value={p.id}>
                    {p.name} ({p.start_date} — {p.end_date})</option>)}
                </select></div>
              {report && reportPeriod ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {[
                      [tr("قيود مرحلة"), fmt(report.entryCount)],
                      [tr("مسودات"), fmt(report.draftCount)],
                      [tr("إيرادات الفترة"), fmt(report.revenue)],
                      [tr("مصروفات الفترة"), fmt(report.expenses)],
                      [tr("صافي الفترة"), fmt(report.netProfit)],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border p-3">
                        <p className="text-sm text-muted-foreground">{label}</p>
                        <p className="text-lg font-bold">{value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead><tr className="border-b">
                        {[tr("الحساب"), tr("مدين"), tr("دائن"), tr("الرصيد")].map((h) => (
                          <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                      </tr></thead>
                      <tbody>
                        {report.rows.map((r) => (
                          <tr key={r.account.id} className="border-b">
                            <td className="px-2 py-1.5">{r.account.account_number} — {r.account.name_ar}</td>
                            <td className="px-2 py-1.5">{fmt(r.debit)}</td>
                            <td className="px-2 py-1.5">{fmt(r.credit)}</td>
                            <td className="px-2 py-1.5">{fmt(r.balance)}</td>
                          </tr>
                        ))}
                        {!report.rows.length && <tr><td colSpan={4} className="px-2 py-6 text-center text-muted-foreground">
                          {tr("لا حركة مرحلة في هذه الفترة")}</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : <p className="text-sm text-muted-foreground">{tr("اختر فترة لعرض حركتها وإيراداتها ومصروفاتها وصافيها")}</p>}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="annual" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("إقفال سنوي اختياري إلى الأرباح المحتجزة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {tr("يُصفِّر قيد الإقفال حسابات الإيرادات والمصروفات بحركتها في السنة ويحوّل صافي الربح أو الخسارة إلى الأرباح المحتجزة. اختياري ولا يُنفَّذ إلا بضغط الزر، وسنة واحدة مرة واحدة.")}
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1"><Label>{tr("السنة المالية")}</Label>
                  <Input type="number" step="1" value={closingYear}
                    onChange={(e) => setClosingYear(Number(e.target.value) || now.getFullYear())} /></div>
                <div className="space-y-1"><Label>{tr("حساب الأرباح المحتجزة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={retainedAcc}
                    onChange={(e) => setRetainedAcc(e.target.value)}>
                    <option value="">{tr("اختر الحساب…")}</option>
                    {selectorOptions(accounts, "retained_earnings").map((a) => <option key={a.id} value={a.id}>
                      {a.account_number} — {a.name_ar}</option>)}
                  </select></div>
              </div>
              <Alert variant={alreadyClosed ? "destructive" : "default"}>
                <AlertTitle>{tr("معاينة إقفال سنة {0}", closingYear)}</AlertTitle>
                <AlertDescription>
                  {alreadyClosed
                    ? tr("هذه السنة مقفلة سنوياً أصلاً ولا تُقفل مرة ثانية.")
                    : tr("إيرادات {0} ومصروفات {1} وصافي {2} في {3} سطر قيد.",
                        fmt(closingPreview.revenue), fmt(closingPreview.expenses),
                        fmt(closingPreview.netProfit), closingPreview.lines.length)}
                </AlertDescription>
              </Alert>
              <Button onClick={() => void runAnnualClosing()} disabled={saving || alreadyClosed}>
                {tr("تنفيذ الإقفال السنوي")}</Button>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("سجل الإقفالات السنوية")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  {[tr("السنة"), tr("الإيرادات"), tr("المصروفات"), tr("الصافي"), tr("تاريخ الإقفال")].map((h) => (
                    <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {closings.map((c) => (
                    <tr key={str(c.id)} className="border-b">
                      <td className="px-2 py-1.5">{num(c.fiscal_year)}</td>
                      <td className="px-2 py-1.5">{fmt(num(c.revenue_total))}</td>
                      <td className="px-2 py-1.5">{fmt(num(c.expense_total))}</td>
                      <td className="px-2 py-1.5">{fmt(num(c.net_profit))}</td>
                      <td className="px-2 py-1.5">{str(c.closed_at).slice(0, 10)}</td>
                    </tr>
                  ))}
                  {!closings.length && <tr><td colSpan={5} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا إقفالات سنوية منفذة بعد")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
