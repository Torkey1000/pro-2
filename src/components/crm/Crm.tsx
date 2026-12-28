import { t as tr, DateText } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { InvoiceLineInput } from "../finance/calc";
import {
  activityAlerts, deriveQuoteStatus, dueState, nextStage, pipelineSummary,
  quoteToInvoice, quoteToProject, quoteTotals, STAGES, STAGE_PROBABILITY,
  validateOpportunity, validateQuote, weightedValue, type OpportunityStage,
} from "./calc";

const STAGE_LABEL: Record<string, string> = {
  lead: "عميل محتمل", qualified: "مؤهلة", proposal: "عرض مقدم",
  negotiation: "تفاوض", won: "مكسوبة", lost: "خاسرة",
};
const QUOTE_LABEL: Record<string, string> = {
  draft: "مسودة", sent: "مرسل", accepted: "مقبول",
  rejected: "مرفوض", expired: "منتهي الصلاحية", converted: "محول",
};
const KIND_LABEL: Record<string, string> = {
  follow_up: "متابعة", task: "مهمة", call: "مكالمة", meeting: "اجتماع", email: "بريد",
};

export default function Crm() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [opps, setOpps] = useState<Row[]>([]);
  const [quotes, setQuotes] = useState<Row[]>([]);
  const [quoteLines, setQuoteLines] = useState<Row[]>([]);
  const [activities, setActivities] = useState<Row[]>([]);
  const [clients, setClients] = useState<Row[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const [oppTitle, setOppTitle] = useState("");
  const [oppClientId, setOppClientId] = useState(""); const [oppClientName, setOppClientName] = useState("");
  const [oppStage, setOppStage] = useState<OpportunityStage>("lead");
  const [oppValue, setOppValue] = useState(0); const [oppProb, setOppProb] = useState(10);
  const [oppClose, setOppClose] = useState(""); const [oppSource, setOppSource] = useState("");

  const [qClientId, setQClientId] = useState(""); const [qClientName, setQClientName] = useState("");
  const [qOppId, setQOppId] = useState("");
  const [qValidUntil, setQValidUntil] = useState("");
  const [draftLines, setDraftLines] = useState<InvoiceLineInput[]>([
    { description: "", quantity: 1, unit_price: 0, discount_percent: 0, vat_rate: 15 }]);

  const [actKind, setActKind] = useState("follow_up");
  const [actTitle, setActTitle] = useState("");
  const [actOppId, setActOppId] = useState("");
  const [actDue, setActDue] = useState(today);
  const [actPriority, setActPriority] = useState("medium");

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [op, qu, ql, ac, cl, comp] = await Promise.all([
      q("crm_opportunities", "expected_close_date"), q("crm_quotes", "issue_date"),
      q("crm_quote_lines"), q("crm_activities", "due_date"),
      db.from("clients").select("*").order("name", { ascending: true }),
      fetchCurrentCompany(),
    ]);
    if (op.error) {
      setMissing(isMissingTable(op.error));
      setError(isMissingTable(op.error) ? null : op.error.message);
    } else {
      setMissing(false); setError(null);
      setOpps(op.data ?? []); setQuotes(qu.data ?? []);
      setQuoteLines(ql.data ?? []); setActivities(ac.data ?? []);
    }
    if (!cl.error) setClients(cl.data ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const summary = useMemo(() => pipelineSummary(opps.map((o) => ({
    stage: str(o.stage), value: num(o.value), probability: num(o.probability),
  }))), [opps]);
  const alerts = useMemo(() => activityAlerts(activities.map((a) => ({
    due_date: str(a.due_date) || null, status: str(a.status),
  })), today), [activities, today]);
  const totals = quoteTotals(draftLines);
  const clientNameOf = (id: string, fallback: string) =>
    str(clients.find((c) => str(c.id) === id)?.name) || fallback;
  const linesOfQuote = useCallback((quoteId: string): InvoiceLineInput[] =>
    quoteLines.filter((l) => str(l.quote_id) === quoteId).map((l) => ({
      description: str(l.description), quantity: num(l.quantity),
      unit_price: num(l.unit_price), discount_percent: num(l.discount_percent),
      vat_rate: num(l.vat_rate),
    })), [quoteLines]);

  const clientSelect = (value: string, setId: (v: string) => void,
    name: string, setName: (v: string) => void) => (
    <>
      <div className="space-y-1"><Label>{tr("العميل")}</Label>
        <select className="h-10 w-full rounded-md border bg-background px-2" value={value}
          onChange={(e) => setId(e.target.value)}>
          <option value="">{tr("عميل جديد بالاسم…")}</option>
          {clients.map((c) => <option key={str(c.id)} value={str(c.id)}>{str(c.name)}</option>)}
        </select></div>
      <div className="space-y-1"><Label>{tr("اسم العميل إن لم يكن مسجلاً")}</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} /></div>
    </>
  );

  async function createOpportunity() {
    const errors = validateOpportunity({ title: oppTitle, value: oppValue, probability: oppProb });
    if (errors.length) {
      toast({ title: tr("لا يمكن حفظ الفرصة"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("crm_opportunities").insert({
      company_id: company?.id ?? null, title: oppTitle.trim(),
      client_id: oppClientId || null,
      client_name: clientNameOf(oppClientId, oppClientName.trim()),
      stage: oppStage, value: oppValue, probability: oppProb,
      expected_close_date: oppClose || null, source: oppSource.trim() || null,
      owner_id: auth.user?.id ?? null, created_by: auth.user?.id ?? null,
    });
    setSaving(false);
    if (res.error) {
      toast({ title: tr("فشل حفظ الفرصة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("حُفظت الفرصة") });
    setOppTitle(""); setOppValue(0);
    await load();
  }

  async function moveStage(opp: Row, stage: OpportunityStage) {
    const res = await db.from("crm_opportunities").update({
      stage, probability: STAGE_PROBABILITY[stage],
      updated_at: new Date().toISOString(),
    }).eq("id", str(opp.id));
    if (res.error) {
      toast({ title: tr("فشل تحديث مرحلة الفرصة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("نُقلت الفرصة إلى مرحلة {0}", tr(STAGE_LABEL[stage])) });
    await load();
  }

  async function createQuote() {
    const name = clientNameOf(qClientId, qClientName.trim());
    const clean = draftLines.filter((l) => l.description.trim());
    const errors = validateQuote(name, clean);
    if (errors.length) {
      toast({ title: tr("لا يمكن حفظ عرض السعر"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const number = `Q-${new Date().getFullYear()}-${String(quotes.length + 1).padStart(4, "0")}`;
    const t = quoteTotals(clean);
    const res = await db.from("crm_quotes").insert({
      company_id: company?.id ?? null, number,
      opportunity_id: qOppId || null, client_id: qClientId || null, client_name: name,
      issue_date: today, valid_until: qValidUntil || null, status: "draft",
      subtotal: t.subtotal, discount: t.discount, taxable: t.taxable,
      vat: t.vat, total: t.total, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ عرض السعر"), description: res.error?.message, variant: "destructive" });
      return;
    }
    const le = await db.from("crm_quote_lines").insert(clean.map((l) => ({
      company_id: company?.id ?? null, quote_id: str(res.data.id),
      description: l.description.trim(), quantity: Number(l.quantity) || 0,
      unit_price: Number(l.unit_price) || 0,
      discount_percent: Number(l.discount_percent) || 0, vat_rate: l.vat_rate ?? 15,
      line_total: quoteTotals([l]).total,
    })));
    setSaving(false);
    if (le.error) {
      toast({ title: tr("حُفظ العرض وفشلت بنوده"), description: le.error.message, variant: "destructive" });
    } else {
      toast({ title: tr("حُفظ عرض السعر {0} بإجمالي {1}", number, fmt(t.total)) });
      setDraftLines([{ description: "", quantity: 1, unit_price: 0, discount_percent: 0, vat_rate: 15 }]);
    }
    await load();
  }

  async function setQuoteStatus(quote: Row, status: string) {
    const res = await db.from("crm_quotes")
      .update({ status, updated_at: new Date().toISOString() }).eq("id", str(quote.id));
    if (res.error) {
      toast({ title: tr("فشل تحديث عرض السعر"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("حُدّث عرض السعر إلى {0}", tr(QUOTE_LABEL[status] ?? status)) });
    await load();
  }

  /** تحويل العرض إلى فاتورة مبيعات مسودة تُصدر لاحقاً من المالية بقيودها. */
  async function convertToInvoice(quote: Row) {
    if (str(quote.converted_invoice_id)) {
      toast({ title: tr("هذا العرض محول إلى فاتورة أصلاً"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const conv = quoteToInvoice({
      number: str(quote.number), client_id: str(quote.client_id) || null,
      client_name: str(quote.client_name),
    }, linesOfQuote(str(quote.id)), today);
    const res = await db.from("invoices").insert({
      company_id: company?.id ?? null, ...conv.invoice, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل تحويل العرض إلى فاتورة"), description: res.error?.message, variant: "destructive" });
      return;
    }
    const le = await db.from("invoice_lines").insert(conv.lines.map((l) => ({
      company_id: company?.id ?? null, invoice_id: str(res.data.id), ...l,
    })));
    if (le.error) {
      setSaving(false);
      toast({ title: tr("أُنشئت الفاتورة وفشلت بنودها"), description: le.error.message, variant: "destructive" });
      await load(); return;
    }
    await db.from("crm_quotes").update({
      status: "converted", converted_invoice_id: str(res.data.id),
      updated_at: new Date().toISOString(),
    }).eq("id", str(quote.id));
    if (str(quote.opportunity_id)) {
      await db.from("crm_opportunities").update({
        stage: "won", probability: 100, updated_at: new Date().toISOString(),
      }).eq("id", str(quote.opportunity_id));
    }
    setSaving(false);
    toast({ title: tr("حُوّل العرض إلى فاتورة مبيعات مسودة {0}؛ أصدرها من المالية", conv.invoice.number) });
    await load();
  }

  /** تحويل العرض إلى مشروع بميزانية إجماليه. */
  async function convertToProject(quote: Row) {
    if (str(quote.converted_project_id)) {
      toast({ title: tr("هذا العرض محول إلى مشروع أصلاً"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    if (!auth.user?.id) {
      setSaving(false);
      toast({ title: tr("يلزم تسجيل الدخول لإنشاء مشروع"), variant: "destructive" }); return;
    }
    const project = quoteToProject({
      number: str(quote.number), client_id: str(quote.client_id) || null,
      client_name: str(quote.client_name),
    }, linesOfQuote(str(quote.id)), today);
    const res = await db.from("projects").insert({
      ...project, company_id: company?.id ?? null, created_by: auth.user.id,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل تحويل العرض إلى مشروع"), description: res.error?.message, variant: "destructive" });
      return;
    }
    await db.from("crm_quotes").update({
      status: "converted", converted_project_id: str(res.data.id),
      updated_at: new Date().toISOString(),
    }).eq("id", str(quote.id));
    if (str(quote.opportunity_id)) {
      await db.from("crm_opportunities").update({
        stage: "won", probability: 100, updated_at: new Date().toISOString(),
      }).eq("id", str(quote.opportunity_id));
    }
    setSaving(false);
    toast({ title: tr("حُوّل العرض إلى مشروع بميزانية {0}", fmt(project.budget)) });
    await load();
  }

  async function createActivity() {
    if (!actTitle.trim()) {
      toast({ title: tr("اكتب عنوان المتابعة أو المهمة"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const opp = opps.find((o) => str(o.id) === actOppId);
    const res = await db.from("crm_activities").insert({
      company_id: company?.id ?? null, kind: actKind, title: actTitle.trim(),
      opportunity_id: actOppId || null,
      client_id: opp ? str(opp.client_id) || null : null,
      client_name: opp ? str(opp.client_name) : "",
      due_date: actDue || null, status: "open", priority: actPriority,
      created_by: auth.user?.id ?? null,
    });
    setSaving(false);
    if (res.error) {
      toast({ title: tr("فشل حفظ المتابعة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("حُفظت المتابعة") });
    setActTitle("");
    await load();
  }

  async function setActivityStatus(activity: Row, status: string) {
    const res = await db.from("crm_activities").update({
      status, completed_at: status === "done" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", str(activity.id));
    if (res.error) {
      toast({ title: tr("فشل تحديث المتابعة"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: status === "done" ? tr("أُنجزت المتابعة") : tr("أُلغيت المتابعة") });
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (missing) return (
    <Alert>
      <AlertTitle>{tr("جداول CRM غير موجودة بعد")}</AlertTitle>
      <AlertDescription>
        {tr("طبّق هجرة مرحلة CRM 7 على قاعدة البيانات ثم أعد تحميل الصفحة.")}
        {" "}<span dir="ltr">20261226140000_crm_phase7.sql</span>
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );
  if (error) return (
    <Alert variant="destructive">
      <AlertTitle>{tr("تعذر تحميل CRM")}</AlertTitle>
      <AlertDescription>{error}
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );

  const sortedActivities = [...activities].sort((a, b) =>
    (str(a.status) === "open" ? 0 : 1) - (str(b.status) === "open" ? 0 : 1)
    || str(a.due_date).localeCompare(str(b.due_date)));

  return (
    <div className="space-y-4">
      {(alerts.overdue > 0 || alerts.today > 0) && (
        <Alert variant={alerts.overdue > 0 ? "destructive" : "default"}>
          <AlertTitle>{tr("تنبيه متابعات ومهام")}</AlertTitle>
          <AlertDescription>
            {tr("متأخرة {0} ومستحقة اليوم {1} وقادمة {2} من أصل {3} مفتوحة.",
              alerts.overdue, alerts.today, alerts.upcoming, alerts.open)}
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          [tr("فرص مفتوحة"), fmt(summary.openCount)],
          [tr("قيمة المفتوحة"), fmt(summary.openValue)],
          [tr("القيمة المرجحة"), fmt(summary.weightedValue)],
          [tr("قيمة المكسوبة"), fmt(summary.wonValue)],
          [tr("نسبة الكسب %"), fmt(summary.winRate)],
        ].map(([label, value]) => (
          <Card key={label}><CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-xl font-bold">{value}</p>
          </CardContent></Card>
        ))}
      </div>

      <Tabs defaultValue="opportunities">
        <TabsList>
          <TabsTrigger value="opportunities">{tr("الفرص")}</TabsTrigger>
          <TabsTrigger value="quotes">{tr("عروض الأسعار")}</TabsTrigger>
          <TabsTrigger value="activities">{tr("المتابعات والمهام")}</TabsTrigger>
        </TabsList>

        <TabsContent value="opportunities" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("فرصة جديدة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1"><Label>{tr("عنوان الفرصة")}</Label>
                  <Input value={oppTitle} onChange={(e) => setOppTitle(e.target.value)} /></div>
                {clientSelect(oppClientId, setOppClientId, oppClientName, setOppClientName)}
                <div className="space-y-1"><Label>{tr("المرحلة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={oppStage}
                    onChange={(e) => {
                      const s = e.target.value as OpportunityStage;
                      setOppStage(s); setOppProb(STAGE_PROBABILITY[s]);
                    }}>
                    {STAGES.map((s) => <option key={s} value={s}>{tr(STAGE_LABEL[s])}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("القيمة المتوقعة")}</Label>
                  <Input type="number" step="0.01" value={oppValue}
                    onChange={(e) => setOppValue(Number(e.target.value) || 0)} /></div>
                <div className="space-y-1"><Label>{tr("الاحتمالية %")}</Label>
                  <Input type="number" step="1" min="0" max="100" value={oppProb}
                    onChange={(e) => setOppProb(Number(e.target.value) || 0)} /></div>
                <div className="space-y-1"><Label>{tr("الإغلاق المتوقع")}</Label>
                  <Input type="date" value={oppClose} onChange={(e) => setOppClose(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("المصدر")}</Label>
                  <Input value={oppSource} onChange={(e) => setOppSource(e.target.value)} /></div>
              </div>
              <Button onClick={() => void createOpportunity()} disabled={saving}>{tr("حفظ الفرصة")}</Button>
            </CardContent></Card>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {summary.byStage.map((col) => (
              <Card key={col.stage}>
                <CardHeader><CardTitle className="text-base">
                  {tr(STAGE_LABEL[col.stage])} ({fmt(col.count)}) — {fmt(col.value)}
                </CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {opps.filter((o) => str(o.stage) === col.stage).map((o) => {
                    const next = nextStage(str(o.stage));
                    return (
                      <div key={str(o.id)} className="rounded-lg border p-3 text-sm">
                        <p className="font-semibold">{str(o.title)}</p>
                        <p className="text-muted-foreground">{str(o.client_name)}</p>
                        <p>{tr("القيمة {0} باحتمالية {1}% ومرجحة {2}",
                          fmt(num(o.value)), num(o.probability),
                          fmt(weightedValue(num(o.value), num(o.probability), str(o.stage))))}</p>
                        {str(o.expected_close_date) &&
                          <p className="text-muted-foreground">{tr("إغلاق متوقع {0}", str(o.expected_close_date))}</p>}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {next && <Button variant="outline" size="sm"
                            onClick={() => void moveStage(o, next)}>
                            {tr("نقل إلى {0}", tr(STAGE_LABEL[next]))}</Button>}
                          {str(o.stage) !== "lost" && str(o.stage) !== "won" &&
                            <Button variant="ghost" size="sm"
                              onClick={() => void moveStage(o, "lost")}>{tr("خاسرة")}</Button>}
                        </div>
                      </div>
                    );
                  })}
                  {!col.count && <p className="text-sm text-muted-foreground">{tr("لا فرص في هذه المرحلة")}</p>}
                </CardContent></Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="quotes" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("عرض سعر جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {clientSelect(qClientId, setQClientId, qClientName, setQClientName)}
                <div className="space-y-1"><Label>{tr("الفرصة المرتبطة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={qOppId}
                    onChange={(e) => setQOppId(e.target.value)}>
                    <option value="">{tr("بلا فرصة")}</option>
                    {opps.map((o) => <option key={str(o.id)} value={str(o.id)}>
                      {str(o.title)} — {str(o.client_name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("صالح حتى")}</Label>
                  <Input type="date" value={qValidUntil} onChange={(e) => setQValidUntil(e.target.value)} /></div>
              </div>
              <div className="space-y-2">
                {draftLines.map((l, i) => (
                  <div key={i} className="grid items-end gap-2 md:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
                    <div className="space-y-1"><Label>{tr("وصف البند")}</Label>
                      <Input value={l.description} onChange={(e) => setDraftLines((p) =>
                        p.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("الكمية")}</Label>
                      <Input type="number" step="0.001" value={l.quantity} onChange={(e) => setDraftLines((p) =>
                        p.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("سعر الوحدة")}</Label>
                      <Input type="number" step="0.01" value={l.unit_price} onChange={(e) => setDraftLines((p) =>
                        p.map((x, j) => j === i ? { ...x, unit_price: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("خصم %")}</Label>
                      <Input type="number" step="0.01" value={l.discount_percent ?? 0} onChange={(e) => setDraftLines((p) =>
                        p.map((x, j) => j === i ? { ...x, discount_percent: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("ضريبة %")}</Label>
                      <Input type="number" step="0.01" value={l.vat_rate ?? 15} onChange={(e) => setDraftLines((p) =>
                        p.map((x, j) => j === i ? { ...x, vat_rate: Number(e.target.value) || 0 } : x))} /></div>
                    <Button variant="ghost" size="sm" onClick={() => setDraftLines((p) =>
                      p.length > 1 ? p.filter((_, j) => j !== i) : p)}>{tr("حذف البند")}</Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setDraftLines((p) =>
                  [...p, { description: "", quantity: 1, unit_price: 0, discount_percent: 0, vat_rate: 15 }])}>
                  {tr("إضافة بند")}</Button>
              </div>
              <p className="text-sm">
                {tr("قبل الضريبة {0} والضريبة {1} والإجمالي {2}",
                  fmt(totals.taxable), fmt(totals.vat), fmt(totals.total))}
              </p>
              <Button onClick={() => void createQuote()} disabled={saving}>{tr("حفظ عرض السعر")}</Button>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("عروض الأسعار")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  {[tr("الرقم"), tr("العميل"), tr("الإصدار"), tr("صالح حتى"),
                    tr("الإجمالي"), tr("الحالة"), tr("إجراءات")].map((h) => (
                    <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {quotes.map((quote) => {
                    const status = deriveQuoteStatus(str(quote.status), str(quote.valid_until) || null, today);
                    return (
                      <tr key={str(quote.id)} className="border-b">
                        <td className="px-2 py-2">{str(quote.number)}</td>
                        <td className="px-2 py-2">{str(quote.client_name)}</td>
                        <td className="px-2 py-2">{str(quote.issue_date)}</td>
                        <td className="px-2 py-2">{str(quote.valid_until) || "—"}</td>
                        <td className="px-2 py-2">{fmt(num(quote.total))}</td>
                        <td className="px-2 py-2"><Badge variant="secondary">{tr(QUOTE_LABEL[status])}</Badge></td>
                        <td className="px-2 py-2">
                          <div className="flex flex-wrap gap-1">
                            {status === "draft" && <Button variant="outline" size="sm"
                              onClick={() => void setQuoteStatus(quote, "sent")}>{tr("إرسال")}</Button>}
                            {(status === "sent" || status === "draft") && <>
                              <Button variant="outline" size="sm"
                                onClick={() => void setQuoteStatus(quote, "accepted")}>{tr("قبول")}</Button>
                              <Button variant="ghost" size="sm"
                                onClick={() => void setQuoteStatus(quote, "rejected")}>{tr("رفض")}</Button>
                            </>}
                            {status !== "converted" && status !== "rejected" && <>
                              <Button variant="outline" size="sm" disabled={saving}
                                onClick={() => void convertToInvoice(quote)}>{tr("تحويل فاتورة")}</Button>
                              <Button variant="outline" size="sm" disabled={saving}
                                onClick={() => void convertToProject(quote)}>{tr("تحويل مشروع")}</Button>
                            </>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!quotes.length && <tr><td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا عروض أسعار بعد")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="activities" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("متابعة أو مهمة جديدة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1"><Label>{tr("النوع")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={actKind}
                    onChange={(e) => setActKind(e.target.value)}>
                    {Object.keys(KIND_LABEL).map((k) => <option key={k} value={k}>{tr(KIND_LABEL[k])}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("العنوان")}</Label>
                  <Input value={actTitle} onChange={(e) => setActTitle(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الفرصة المرتبطة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={actOppId}
                    onChange={(e) => setActOppId(e.target.value)}>
                    <option value="">{tr("بلا فرصة")}</option>
                    {opps.map((o) => <option key={str(o.id)} value={str(o.id)}>
                      {str(o.title)} — {str(o.client_name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("تاريخ الاستحقاق")}</Label>
                  <Input type="date" value={actDue} onChange={(e) => setActDue(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الأولوية")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={actPriority}
                    onChange={(e) => setActPriority(e.target.value)}>
                    <option value="low">{tr("منخفضة")}</option>
                    <option value="medium">{tr("متوسطة")}</option>
                    <option value="high">{tr("عالية")}</option>
                  </select></div>
              </div>
              <Button onClick={() => void createActivity()} disabled={saving}>{tr("حفظ المتابعة")}</Button>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("المتابعات والمهام")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  {[tr("النوع"), tr("العنوان"), tr("العميل"), tr("الاستحقاق"),
                    tr("التنبيه"), tr("إجراءات")].map((h) => (
                    <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {sortedActivities.map((a) => {
                    const due = dueState(str(a.due_date) || null, str(a.status), today);
                    const dueLabel = due === "overdue" ? "متأخرة" : due === "today" ? "مستحقة اليوم"
                      : due === "upcoming" ? "قادمة" : due === "done" ? "منتهية" : "بلا تاريخ";
                    return (
                      <tr key={str(a.id)} className="border-b">
                        <td className="px-2 py-2">{tr(KIND_LABEL[str(a.kind)] ?? str(a.kind))}</td>
                        <td className="px-2 py-2">{str(a.title)}</td>
                        <td className="px-2 py-2">{str(a.client_name)}</td>
                        <td className="px-2 py-2">{str(a.due_date) ? <DateText value={str(a.due_date)} /> : "—"}</td>
                        <td className="px-2 py-2">
                          <Badge variant={due === "overdue" ? "destructive" : "secondary"}>
                            {tr(dueLabel)}</Badge></td>
                        <td className="px-2 py-2">
                          {str(a.status) === "open" && (
                            <div className="flex gap-1">
                              <Button variant="outline" size="sm"
                                onClick={() => void setActivityStatus(a, "done")}>{tr("إنجاز")}</Button>
                              <Button variant="ghost" size="sm"
                                onClick={() => void setActivityStatus(a, "cancelled")}>{tr("إلغاء")}</Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!activities.length && <tr><td colSpan={6} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا متابعات أو مهام بعد")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
