import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { projectKpis, tasksProgress } from "./calc";
import { statusLabel, percentText } from "@/lib/display";
import { logAudit } from "@/lib/audit";
import { LiveKpi } from "../live/LiveKpi";

const STATUS: Record<string, string> = {
  planned: "مخطط له", "in-progress": "قيد التنفيذ", completed: "مكتمل",
  on_hold: "متوقف مؤقتاً", cancelled: "ملغي",
};
const RECORD_KINDS: Record<string, string> = {
  risk: "خطر", issue: "مشكلة", decision: "قرار", meeting: "اجتماع",
  note: "ملاحظة", change_order: "أمر تغيير", document: "مستند", payment_milestone: "مرحلة دفع",
};

export default function Projects() {
  const { toast } = useToast();
  const [company, setCompany] = useState<Row | null>(null);
  const [projects, setProjects] = useState<Row[]>([]);
  const [tasks, setTasks] = useState<Row[]>([]);
  const [records, setRecords] = useState<Row[]>([]);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const [f, setF] = useState<Record<string, string>>({ status: "planned", priority: "medium", currency: "SAR", risk_level: "medium" });
  const [task, setTask] = useState<Record<string, string>>({ status: "todo" });
  const [rec, setRec] = useState<Record<string, string>>({ kind: "risk", status: "open" });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    setCompany(await fetchCurrentCompany());
    const [pr, ta, re] = await Promise.all([
      db.from("projects").select("*").order("created_at", { ascending: false }),
      db.from("project_tasks").select("*"),
      db.from("project_records").select("*"),
    ]);
    setProjects((pr.data ?? []).filter((p) => !p.deleted_at));
    setTasks(ta.data ?? []); setRecords(re.data ?? []);
    setMissing(isMissingTable(ta.error) || isMissingTable(re.error));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => projects.filter((p) =>
    !search || str(p.title).includes(search) || str(p.client_name).includes(search)), [projects, search]);
  const selTasks = tasks.filter((t) => str(t.project_id) === str(selected?.id) && !t.deleted_at);
  const selRecords = records.filter((r) => str(r.project_id) === str(selected?.id) && !r.deleted_at);

  async function createProject(asTemplate = false) {
    if (!f.title?.trim()) { toast({ title: tr("اكتب عنوان المشروع"), variant: "destructive" }); return; }
    const { data: auth } = await db.auth.getUser();
    const full: Row = {
      company_id: company?.id ?? null,
      title: f.title, description: f.description || null,
      client_name: f.client_name || null, contract_no: f.contract_no || null,
      contract_value: Number(f.contract_value) || 0, currency: f.currency || "SAR",
      manager_name: f.manager_name || null, team: f.team || null,
      start_date: f.start_date || null, end_date: f.end_date || null,
      budget: Number(f.planned_budget) || Number(f.contract_value) || 0,
      planned_budget: Number(f.planned_budget) || 0,
      actual_cost: Number(f.actual_cost) || 0,
      invoiced_amount: Number(f.invoiced_amount) || 0,
      collected_amount: Number(f.collected_amount) || 0,
      status: f.status, priority: f.priority, risk_level: f.risk_level,
      scope: f.scope || null, objectives: f.objectives || null,
      deliverables: f.deliverables || null, assumptions: f.assumptions || null,
      is_template: asTemplate, progress: 0, created_by: auth.user?.id ?? null,
    };
    let res = await db.from("projects").insert(full).select("id").single();
    if (res.error && /column|schema/i.test(res.error.message)) {
      // قبل تطبيق الهجرة: الأساسيات فقط، بصدق في الرسالة
      res = await db.from("projects").insert({
        company_id: company?.id ?? null,
        title: f.title, description: f.description || null,
        start_date: f.start_date || null, end_date: f.end_date || null,
        budget: full.budget, status: f.status, priority: f.priority,
        progress: 0, created_by: auth.user?.id ?? null,
      }).select("id").single();
      if (!res.error) toast({ title: tr("حُفظ الأساسي — التفاصيل الموسعة بعد تطبيق الهجرة") });
    }
    if (res.error) { toast({ title: tr("فشل إنشاء المشروع"), description: res.error.message, variant: "destructive" }); return; }
    await logAudit("المشاريع", "projects", "إنشاء مشروع", f.title);
    toast({ title: tr("تم إنشاء المشروع بنجاح") });
    setF({ status: "planned", priority: "medium", currency: "SAR", risk_level: "medium" });
    await load();
  }

  async function patchProject(p: Row, body: Row, msg: string) {
    const res = await db.from("projects").update(body).eq("id", str(p.id));
    if (res.error) { toast({ title: tr("فشل التحديث"), description: res.error.message, variant: "destructive" }); return; }
    toast({ title: msg }); await load();
  }

  async function copyProject(p: Row) {
    const { id: _id, created_at: _c, ...rest } = p;
    const res = await db.from("projects").insert({ ...rest, company_id: company?.id ?? rest.company_id ?? null, title: `${str(p.title)} — ${tr("نسخة")}`, status: "planned", progress: 0 }).select("id").single();
    if (res.error) { toast({ title: tr("فشل النسخ"), description: res.error.message, variant: "destructive" }); return; }
    await logAudit("المشاريع", "projects", "نسخ مشروع", str(p.title));
    toast({ title: tr("نُسخ المشروع") }); await load();
  }

  async function addTask() {
    if (!selected || !task.title?.trim()) return;
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("project_tasks").insert({
      company_id: company?.id ?? null, project_id: selected.id,
      created_by: auth.user?.id ?? null,
      phase: task.phase || null, title: task.title, assignee: task.assignee || null,
      start_date: task.start_date || null, due_date: task.due_date || null,
      status: task.status, progress: Number(task.progress) || 0,
      is_milestone: task.is_milestone === "yes",
      estimated_hours: Number(task.estimated_hours) || 0,
      estimated_cost: Number(task.estimated_cost) || 0,
    }).select("id").single();
    if (res.error) { toast({ title: tr("فشل إضافة المهمة"), description: res.error.message, variant: "destructive" }); return; }
    setTask({ status: "todo" }); await load();
  }

  async function addRecord() {
    if (!selected || !rec.title?.trim()) return;
    const res = await db.from("project_records").insert({
      company_id: company?.id ?? null, project_id: selected.id,
      kind: rec.kind, title: rec.title, detail: rec.detail || null,
      owner: rec.owner || null, due_date: rec.due_date || null,
      status: rec.status, amount: Number(rec.amount) || 0,
    }).select("id").single();
    if (res.error) { toast({ title: tr("فشل الإضافة"), description: res.error.message, variant: "destructive" }); return; }
    setRec({ kind: "risk", status: "open" }); await load();
  }

  const field = (label: string, key: string, type = "text") => (
    <div className="ds-field"><Label>{tr(label)}</Label>
      <Input type={type} value={f[key] ?? ""} onChange={(e) => set(key, e.target.value)} /></div>
  );

  return (
    <div className="space-y-4">
      {missing && <Alert><AlertTitle>{tr("جداول مهام وسجلات المشاريع لم تُطبق بعد")}</AlertTitle>
        <AlertDescription>{tr("القائمة والإنشاء الأساسي يعملان؛ المهام والمخاطر وأوامر التغيير تعمل بعد تطبيق هجرة 20261227010000 على Supabase.")}</AlertDescription></Alert>}
      <Tabs defaultValue="list">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="list">{tr("قائمة المشاريع")}</TabsTrigger>
          <TabsTrigger value="new">{tr("مشروع جديد")}</TabsTrigger>
          <TabsTrigger value="detail" disabled={!selected}>{tr("تفاصيل المشروع")}</TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-3">
          <p className="rounded-md border bg-muted/30 p-2 text-[12px] leading-relaxed text-muted-foreground">
            {tr("تعريفات الربح: ربح عقد متوقع = قيمة العقد − التكلفة المخططة (أو الفعلية إن لم تُخطط تكلفة)، ولا يتحقق إلا باكتمال التنفيذ والفوترة. ربح مفوتر = المفوتر − التكلفة الفعلية. ربح محصّل = المحصّل − التكلفة الفعلية.")}
          </p>
          <Input placeholder={tr("ابحث بالعنوان أو العميل…")} value={search} onChange={(e) => setSearch(e.target.value)} />
          {visible.length === 0 ? <div className="ds-empty">{tr("لا مشاريع بعد — أنشئ أول مشروع من تبويب مشروع جديد")}</div> : (
            <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full min-w-[1080px] text-[13px]">
              <thead><tr><th>{tr("المشروع")}</th><th>{tr("العميل")}</th><th>{tr("الحالة")}</th><th>{tr("التقدم")}</th>
                <th>{tr("قيمة العقد")}</th><th>{tr("التكلفة الفعلية")}</th><th>{tr("ربح عقد متوقع")}</th><th>{tr("ربح مفوتر")}</th><th>{tr("ربح محصّل")}</th><th>{tr("تنبيهات")}</th><th>{tr("إجراءات")}</th></tr></thead>
              <tbody>{visible.map((p) => {
                const k = projectKpis(p as never);
                const pt = tasks.filter((t) => str(t.project_id) === str(p.id));
                const prog = pt.length ? tasksProgress(pt as never) : num(p.progress);
                return (
                  <tr key={str(p.id)}>
                    <td className="min-w-40 break-words font-medium">{str(p.title)}{p.is_template ? <Badge variant="outline" className="ms-1">{tr("قالب")}</Badge> : null}
                      {p.archived_at ? <Badge variant="secondary" className="ms-1">{tr("مؤرشف")}</Badge> : null}</td>
                    <td>{str(p.client_name) || "—"}</td>
                    <td><Badge variant="outline">{tr(STATUS[str(p.status)] ?? "حالة أخرى")}</Badge></td>
                    <td><span className="bidi-num">{percentText(prog)}</span></td>
                    <td dir="ltr" className="whitespace-nowrap tabular-nums">{fmt(k.value)}</td>
                    <td dir="ltr" className="whitespace-nowrap tabular-nums">{fmt(k.actual)}</td>
<td>
                      <LiveKpi variant="inline" label={tr("ربح عقد متوقع")} value={k.expectedContractProfit}
                        alertText={k.expectedContractProfit < 0 ? tr("العقد خاسر بالتكلفة المخططة") : undefined}
                        source={{ title: tr("قيمة العقد − التكلفة المخططة (أو الفعلية إن لم تُخطط)"), lines: [
                          { label: tr("قيمة العقد"), value: fmt(k.value) },
                          { label: tr("التكلفة المعتمدة للمتوقع"), value: fmt(k.expectedCost) },
                          { label: tr("هامش متوقع"), value: percentText(k.expectedMarginPct) },
                        ] }} />
                    </td>
                    <td>
                      <LiveKpi variant="inline" label={tr("ربح مفوتر")} value={k.invoicedProfit}
                        previous={k.expectedContractProfit} previousLabel={tr("ربح عقد متوقع")}
                        source={{ title: tr("المفوتر − التكلفة الفعلية"), lines: [
                          { label: tr("المفوتر"), value: fmt(k.invoiced) },
                          { label: tr("التكلفة الفعلية"), value: fmt(k.actual) },
                          { label: tr("غير مفوتر بعد"), value: fmt(k.uninvoiced) },
                        ] }} />
                    </td>
                    <td>
                      <LiveKpi variant="inline" label={tr("ربح محصّل")} value={k.collectedProfit}
                        previous={k.invoicedProfit} previousLabel={tr("ربح مفوتر")}
                        source={{ title: tr("المحصّل − التكلفة الفعلية"), lines: [
                          { label: tr("المحصّل"), value: fmt(k.collected) },
                          { label: tr("التكلفة الفعلية"), value: fmt(k.actual) },
                          { label: tr("المستحق على العميل"), value: fmt(k.receivable) },
                        ] }} />
                    </td>
                    <td>{k.overdue ? <Badge variant="destructive">{tr("متأخر")}</Badge> : null}
                      {k.costOverrun ? <Badge variant="destructive" className="ms-1">{tr("تجاوز تكلفة")}</Badge> : null}</td>
                    <td><div className="flex flex-wrap gap-1">
                      <Button size="sm" onClick={() => setSelected(p)}>{tr("التفاصيل")}</Button>
                      <Button size="sm" variant="outline" onClick={() => copyProject(p)}>{tr("نسخ")}</Button>
                      <Button size="sm" variant="outline" onClick={() => patchProject(p, { archived_at: p.archived_at ? null : new Date().toISOString() }, tr("حُدثت الأرشفة"))}>{p.archived_at ? tr("إلغاء الأرشفة") : tr("أرشفة")}</Button>
                      <Button size="sm" variant="outline" onClick={() => patchProject(p, { deleted_at: new Date().toISOString(), delete_reason: "حذف ناعم من الواجهة" }, tr("حُذف حذفاً ناعماً قابلاً للاستعادة"))}>{tr("حذف ناعم")}</Button>
                    </div></td>
                  </tr>);
              })}</tbody></table></div>
          )}
        </TabsContent>

        <TabsContent value="new">
          <Card><CardContent className="pt-4 space-y-4">
            <h3 className="ds-section-title">{tr("بيانات العميل والعقد")}</h3>
            <div className="ds-grid">
              {field("عنوان المشروع", "title")}{field("العميل", "client_name")}
              {field("رقم العقد", "contract_no")}{field("قيمة العقد", "contract_value", "number")}
              {field("العملة", "currency")}{field("مدير المشروع", "manager_name")}
              {field("الفريق", "team")}{field("تاريخ البدء", "start_date", "date")}
              {field("تاريخ الانتهاء", "end_date", "date")}
              <div className="ds-field"><Label>{tr("الحالة")}</Label>
                <select value={f.status} onChange={(e) => set("status", e.target.value)}>
                  {Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
                </select></div>
              <div className="ds-field"><Label>{tr("الأولوية")}</Label>
                <select value={f.priority} onChange={(e) => set("priority", e.target.value)}>
                  <option value="low">{tr("منخفضة")}</option><option value="medium">{tr("متوسطة")}</option><option value="high">{tr("عالية")}</option>
                </select></div>
              <div className="ds-field"><Label>{tr("مستوى المخاطر")}</Label>
                <select value={f.risk_level} onChange={(e) => set("risk_level", e.target.value)}>
                  <option value="low">{tr("منخفضة")}</option><option value="medium">{tr("متوسطة")}</option><option value="high">{tr("عالية")}</option>
                </select></div>
            </div>
            <h3 className="ds-section-title">{tr("النطاق والأهداف والمخرجات")}</h3>
            <div className="ds-grid">
              {(["scope", "objectives", "deliverables", "assumptions", "description"] as const).map((k) => (
                <div key={k} className="ds-field"><Label>{tr({ scope: "النطاق", objectives: "الأهداف", deliverables: "المخرجات", assumptions: "الافتراضات", description: "وصف المشروع" }[k])}</Label>
                  <Textarea rows={2} value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} /></div>
              ))}
            </div>
            <h3 className="ds-section-title">{tr("الميزانية والمالية")}</h3>
            <div className="ds-grid">
              {field("الميزانية المخططة", "planned_budget", "number")}
              {field("التكلفة الفعلية", "actual_cost", "number")}
              {field("المفوتر", "invoiced_amount", "number")}
              {field("المحصّل", "collected_amount", "number")}
            </div>
            <div className="flex gap-2">
              <Button onClick={() => createProject(false)}>{tr("إنشاء المشروع")}</Button>
              <Button variant="outline" onClick={() => createProject(true)}>{tr("حفظ كقالب مشروع")}</Button>
            </div>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="detail" className="space-y-3">
          {selected && (() => {
            const k = projectKpis(selected as never);
            const stages = [k.expectedContractProfit, k.invoicedProfit, k.collectedProfit];
            const stageLabel = tr("مراحل الربح: متوقع ثم مفوتر ثم محصّل — ليست سلسلة زمنية");
            return (<>
              <p className="rounded-md border bg-muted/30 p-2 text-[12px] leading-relaxed text-muted-foreground">
                {tr("تعريفات الربح: ربح عقد متوقع = قيمة العقد − التكلفة المخططة (أو الفعلية إن لم تُخطط تكلفة)، ولا يتحقق إلا باكتمال التنفيذ والفوترة. ربح مفوتر = المفوتر − التكلفة الفعلية. ربح محصّل = المحصّل − التكلفة الفعلية.")}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <LiveKpi label={tr("ربح عقد متوقع")} value={k.expectedContractProfit}
                  series={stages} seriesLabel={stageLabel}
                  threshold={{ value: 0, when: "below" }}
                  alertText={k.expectedContractProfit < 0 ? tr("العقد خاسر بالتكلفة المخططة") : undefined}
                  reason={tr("قيمة العقد − التكلفة المخططة (أو الفعلية إن لم تُخطط)؛ ليس ربحاً محققاً")}
                  source={{ lines: [
                    { label: tr("قيمة العقد"), value: fmt(k.value) },
                    { label: tr("التكلفة المعتمدة للمتوقع"), value: fmt(k.expectedCost) },
                    { label: tr("هامش متوقع"), value: percentText(k.expectedMarginPct) },
                  ] }} />
                <LiveKpi label={tr("ربح مفوتر")} value={k.invoicedProfit}
                  previous={k.expectedContractProfit} previousLabel={tr("ربح عقد متوقع")}
                  series={stages} seriesLabel={stageLabel}
                  threshold={{ value: 0, when: "below" }}
                  alertText={k.invoicedProfit < 0 ? tr("المفوتر أقل من التكلفة الفعلية حتى الآن") : undefined}
                  reason={tr("المفوتر − التكلفة الفعلية")}
                  source={{ lines: [
                    { label: tr("المفوتر"), value: fmt(k.invoiced) },
                    { label: tr("التكلفة الفعلية"), value: fmt(k.actual) },
                    { label: tr("غير مفوتر بعد"), value: fmt(k.uninvoiced) },
                  ] }} />
                <LiveKpi label={tr("ربح محصّل")} value={k.collectedProfit}
                  previous={k.invoicedProfit} previousLabel={tr("ربح مفوتر")}
                  series={stages} seriesLabel={stageLabel}
                  threshold={{ value: 0, when: "below" }}
                  alertText={k.collectedProfit < 0 ? tr("المحصّل أقل من التكلفة الفعلية حتى الآن") : undefined}
                  reason={tr("المحصّل − التكلفة الفعلية")}
                  source={{ lines: [
                    { label: tr("المحصّل"), value: fmt(k.collected) },
                    { label: tr("التكلفة الفعلية"), value: fmt(k.actual) },
                    { label: tr("المستحق على العميل"), value: fmt(k.receivable) },
                  ] }} />
              </div>
              <div className="ds-grid">
                {[[tr("قيمة العقد"), k.value], [tr("الميزانية المخططة"), k.planned],
                  [tr("التكلفة الفعلية"), k.actual],
                  [tr("المفوتر"), k.invoiced],
                  [tr("المحصّل"), k.collected],
                  [tr("المستحق على العميل"), k.receivable],
                  [tr("غير مفوتر بعد"), k.uninvoiced],
                  [tr("تقدم المهام"), tasksProgress(selTasks as never)]].map(([l, v], i, arr) => (
                  <div key={i} className="ds-kpi"><div className="ds-kpi-label">{l}</div>
                    <div className="ds-kpi-value whitespace-nowrap tabular-nums" dir="ltr" style={{ unicodeBidi: "isolate" }}>{fmt(Number(v))}{i === arr.length - 1 ? "%" : ""}</div></div>
                ))}
              </div>
              <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{str(selected.title)} — {tr("المراحل والمهام")}</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <div className="ds-grid">
                    <div className="ds-field"><Label>{tr("المرحلة")}</Label><Input value={task.phase ?? ""} onChange={(e) => setTask({ ...task, phase: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("المهمة")}</Label><Input value={task.title ?? ""} onChange={(e) => setTask({ ...task, title: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("المسؤول")}</Label><Input value={task.assignee ?? ""} onChange={(e) => setTask({ ...task, assignee: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("الاستحقاق")}</Label><Input type="date" value={task.due_date ?? ""} onChange={(e) => setTask({ ...task, due_date: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("التقدم %")}</Label><Input type="number" min={0} max={100} value={task.progress ?? ""} onChange={(e) => setTask({ ...task, progress: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("معلم رئيسي")}</Label>
                      <select value={task.is_milestone ?? "no"} onChange={(e) => setTask({ ...task, is_milestone: e.target.value })}>
                        <option value="no">{tr("لا")}</option><option value="yes">{tr("نعم")}</option></select></div>
                  </div>
                  <Button size="sm" onClick={addTask} disabled={missing}>{tr("إضافة مهمة")}</Button>
                  {selTasks.length === 0 ? <div className="ds-empty">{tr("لا مهام بعد")}</div> : (
                    <div className="overflow-x-auto rounded-xl border"><table className="w-full text-[13px]">
                      <thead><tr><th>{tr("المرحلة")}</th><th>{tr("المهمة")}</th><th>{tr("المسؤول")}</th><th>{tr("الاستحقاق")}</th><th>{tr("الحالة")}</th><th>{tr("التقدم")}</th></tr></thead>
                      <tbody>{selTasks.map((t) => <tr key={str(t.id)}><td>{str(t.phase)}</td>
                        <td>{str(t.title)}{t.is_milestone ? <Badge className="ms-1">{tr("معلم")}</Badge> : null}</td>
                        <td>{str(t.assignee)}</td><td dir="ltr" className="whitespace-nowrap tabular-nums">{str(t.due_date)}</td>
                        <td>{tr(statusLabel(t.status))}</td><td><span className="bidi-num">{percentText(num(t.progress))}</span></td></tr>)}</tbody>
                    </table></div>)}
                </CardContent></Card>
              <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{tr("المخاطر والمشكلات والقرارات وأوامر التغيير ومراحل الدفع")}</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <div className="ds-grid">
                    <div className="ds-field"><Label>{tr("النوع")}</Label>
                      <select value={rec.kind} onChange={(e) => setRec({ ...rec, kind: e.target.value })}>
                        {Object.entries(RECORD_KINDS).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
                      </select></div>
                    <div className="ds-field"><Label>{tr("العنوان")}</Label><Input value={rec.title ?? ""} onChange={(e) => setRec({ ...rec, title: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("التفاصيل")}</Label><Input value={rec.detail ?? ""} onChange={(e) => setRec({ ...rec, detail: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("المسؤول")}</Label><Input value={rec.owner ?? ""} onChange={(e) => setRec({ ...rec, owner: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("المبلغ")}</Label><Input type="number" value={rec.amount ?? ""} onChange={(e) => setRec({ ...rec, amount: e.target.value })} /></div>
                    <div className="ds-field"><Label>{tr("الاستحقاق")}</Label><Input type="date" value={rec.due_date ?? ""} onChange={(e) => setRec({ ...rec, due_date: e.target.value })} /></div>
                  </div>
                  <Button size="sm" onClick={addRecord} disabled={missing}>{tr("إضافة سجل")}</Button>
                  {selRecords.length === 0 ? <div className="ds-empty">{tr("لا سجلات بعد")}</div> : (
                    <div className="overflow-x-auto rounded-xl border"><table className="w-full text-[13px]">
                      <thead><tr><th>{tr("النوع")}</th><th>{tr("العنوان")}</th><th>{tr("المسؤول")}</th><th>{tr("المبلغ")}</th><th>{tr("الحالة")}</th></tr></thead>
                      <tbody>{selRecords.map((r) => <tr key={str(r.id)}>
                        <td>{tr(RECORD_KINDS[str(r.kind)] ?? "ملاحظة")}</td><td>{str(r.title)}</td>
                        <td>{str(r.owner)}</td><td><span className="bidi-num">{fmt(num(r.amount))}</span></td><td>{tr(statusLabel(r.status))}</td></tr>)}</tbody>
                    </table></div>)}
                </CardContent></Card>
            </>);
          })()}
        </TabsContent>
      </Tabs>
    </div>
  );
}
