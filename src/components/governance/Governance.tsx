import { t as tr } from "../../i18n";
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
import {
  ACTIONS, MODULES, POLICY_REFERENCES, ROLE_LABEL, VERIFIED_AT,
  absenceMessage, absenceProposal, defaultPermission, type Role,
} from "./calc";
import { absencePenaltyCode, absencePenaltyComponent } from "../payroll/calc";
import { formatRiyadhDateTime, statusLabel } from "@/lib/display";

const ROLES = Object.keys(ROLE_LABEL) as Role[];

export default function Governance() {
  const { toast } = useToast();
  const [company, setCompany] = useState<Row | null>(null);
  const [missing, setMissing] = useState(false);
  const [policies, setPolicies] = useState<Row[]>([]);
  const [cases, setCases] = useState<Row[]>([]);
  const [outbox, setOutbox] = useState<Row[]>([]);
  const [audit, setAudit] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [channel, setChannel] = useState("in_app");
  const [grace, setGrace] = useState(60);
  const [channelApproved, setChannelApproved] = useState(false);
  const [empId, setEmpId] = useState("");
  const [absDate, setAbsDate] = useState(new Date().toISOString().slice(0, 10));
  const [absDays, setAbsDays] = useState(1);
  const [occurrence, setOccurrence] = useState(1);
  const [excuse, setExcuse] = useState("");
  const [repairTable, setRepairTable] = useState("projects");
  const proposal = useMemo(() => absenceProposal(absDays, occurrence), [absDays, occurrence]);

  const load = useCallback(async () => {
    const comp = await fetchCurrentCompany();
    setCompany(comp);
    const [pol, cs, ob, au, emp, set] = await Promise.all([
      db.from("policy_references").select("*"),
      db.from("absence_cases").select("*"),
      db.from("notification_outbox").select("*"),
      db.from("audit_log").select("*").order("created_at", { ascending: false }),
      db.from("employees").select("*"),
      db.from("communication_settings").select("*"),
    ]);
    setMissing(isMissingTable(pol.error));
    setPolicies(pol.data?.length ? pol.data : POLICY_REFERENCES as unknown as Row[]);
    setCases(cs.data ?? []); setOutbox(ob.data ?? []); setAudit(au.data ?? []);
    setEmployees(emp.data ?? []);
    const s = set.data?.[0];
    if (s) {
      setChannel(str(s.absence_channel) || "in_app");
      setGrace(num(s.grace_minutes) || 60);
      setChannelApproved(s.channel_approved === true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function logAudit(module: string, entity: string, action: string, reason?: string, entityId?: string) {
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("audit_log").insert({
      company_id: company?.id ?? null, actor_id: auth.user?.id ?? null,
      module, entity, entity_id: entityId ?? null, action,
      reason: reason ?? null, source: "web",
    }).select("id").single();
    if (res.error) toast({ title: tr("تعذر كتابة سجل التدقيق"), description: res.error.message, variant: "destructive" });
  }

  async function seedPolicies() {
    for (const p of POLICY_REFERENCES) {
      await db.from("policy_references").insert({ company_id: company?.id ?? null, ...p });
    }
    await logAudit("الحوكمة", "policy_references", "بذر مراجع رسمية");
    toast({ title: tr("حُفظت المراجع الرسمية في النظام") });
    await load();
  }

  async function saveSettings() {
    const body = {
      company_id: company?.id ?? null, absence_channel: channel,
      grace_minutes: grace, channel_approved: channelApproved,
      updated_at: new Date().toISOString(),
    };
    const existing = await db.from("communication_settings").select("*");
    const res = existing.data?.length
      ? await db.from("communication_settings").update(body).eq("id", str(existing.data[0].id))
      : await db.from("communication_settings").insert(body).select("id").single();
    if (res.error) { toast({ title: tr("فشل الحفظ"), description: res.error.message, variant: "destructive" }); return; }
    await logAudit("الحوكمة", "communication_settings", "تعديل قناة التواصل");
    toast({ title: tr("حُفظت إعدادات التواصل") });
    await load();
  }

  /** كشف غياب يدوي/محاكاة: ينشئ حالة وطابور إشعار فقط، لا إرسال فعلياً. */
  async function detectAbsence() {
    const emp = employees.find((e) => str(e.id) === empId);
    if (!emp) { toast({ title: tr("اختر الموظف أولاً"), variant: "destructive" }); return; }
    const name = str(emp.name);
    const address = channel === "email" ? str(emp.email) : channel === "whatsapp" ? str(emp.phone) : "";
    const ob = await db.from("notification_outbox").insert({
      company_id: company?.id ?? null, channel,
      recipient_label: name, recipient_address: address || null,
      template_code: "ABSENCE_INQUIRY", subject: tr("استفسار عن غياب"),
      body: absenceMessage(name, absDate),
      status: channelApproved && address ? "approved" : "awaiting_channel",
      related_entity: "absence_cases",
    }).select("id").single();
    if (ob.error) { toast({ title: tr("فشل إنشاء الإشعار"), description: ob.error.message, variant: "destructive" }); return; }
    const daily = (num(emp.base_salary) + num(emp.housing_allowance) + num(emp.transportation_allowance)) / 30;
    const cs = await db.from("absence_cases").insert({
      company_id: company?.id ?? null, employee_id: empId, employee_name: name,
      absence_date: absDate, status: "notified", channel,
      deduction_days: proposal.wageDeductionDays,
      deduction_amount: Math.round(daily * proposal.totalDays * 100) / 100,
      penalty_note: proposal.note, reference_code: proposal.referenceCode,
      outbox_id: ob.data?.id ?? null,
    }).select("id").single();
    if (cs.error) { toast({ title: tr("فشل تسجيل حالة الغياب"), description: cs.error.message, variant: "destructive" }); return; }
    await logAudit("الحضور", "absence_cases", "كشف غياب وإشعار", name);
    toast({ title: tr("سُجل الغياب وأُنشئ إشعار في الطابور — لم يُرسل شيء فعلياً") });
    await load();
  }

  /* اعتماد الجزاء يربطه بالرواتب فعلياً: هيكل راتب للموظف إن غاب، وبند
     خصم موثق بكود حتمي من حالة الغياب مسند للموظف فيظهر في أول مسيّر
     يولَّد له ثم يُعطَّل الإسناد. إعادة الاعتماد لا تكرر البند، والعذر
     المقبول قبل دخوله مسيّراً يعطّل الإسناد المعلق. */
  async function linkPenaltyToPayroll(c: Row): Promise<string | null> {
    const employeeId = str(c.employee_id);
    const emp = employees.find((e) => str(e.id) === employeeId);
    if (!employeeId || !emp) return tr("لا موظف مربوطاً بحالة الغياب");
    if (!(num(c.deduction_amount) > 0)) return tr("مبلغ الخصم صفر؛ لا بند يُنشأ");
    // هيكل راتب نشط أو إنشاؤه من بيانات الموظف حتى يدخل المسيّر أصلاً
    const structures = await db.from("employee_salary_structures").select("*");
    if (structures.error) return structures.error.message;
    const hasStructure = (structures.data ?? []).some(
      (x) => str(x.employee_id) === employeeId && x.is_active !== false);
    if (!hasStructure) {
      const st = await db.from("employee_salary_structures").insert({
        company_id: company?.id ?? null, employee_id: employeeId,
        effective_from: str(c.absence_date) || new Date().toISOString().slice(0, 10),
        is_saudi: str(emp.nationality).includes("سعود"),
        gosi_new_system: emp.gosi_new_system === true,
        basic_salary: num(emp.base_salary) || num(emp.salary),
        housing_allowance: num(emp.housing_allowance),
        transportation_allowance: num(emp.transportation_allowance),
        other_allowances: num(emp.other_allowances_amount), iban: str(emp.iban) || null,
        bank_name: str(emp.bank_name) || null, is_active: true,
      }).select("id").single();
      if (st.error && /column|schema/i.test(st.error.message)) {
        const retry = await db.from("employee_salary_structures").insert({
          company_id: company?.id ?? null, employee_id: employeeId,
          effective_from: str(c.absence_date) || new Date().toISOString().slice(0, 10),
          is_saudi: str(emp.nationality).includes("سعود"),
          basic_salary: num(emp.base_salary) || num(emp.salary),
          housing_allowance: num(emp.housing_allowance),
          transportation_allowance: num(emp.transportation_allowance),
          other_allowances: num(emp.other_allowances_amount),
          iban: str(emp.iban) || null, bank_name: str(emp.bank_name) || null, is_active: true,
        }).select("id").single();
        if (retry.error) return retry.error.message;
      } else if (st.error) return st.error.message;
      await logAudit("الرواتب", "employee_salary_structures",
        "إنشاء هيكل راتب لربط جزاء غياب", str(c.employee_name), str(st.data?.id));
    }
    // مكوّن الخصم بكود حتمي: موجود يعني سبق إنشاؤه
    const code = absencePenaltyCode(str(c.id));
    const comps = await db.from("salary_components").select("*");
    if (comps.error) return comps.error.message;
    let comp = (comps.data ?? []).find((x) => str(x.code) === code);
    if (!comp) {
      const body = absencePenaltyComponent({
        id: str(c.id), absence_date: str(c.absence_date),
        deduction_amount: num(c.deduction_amount), deduction_days: num(c.deduction_days),
        reference_code: str(c.reference_code) || null,
      });
      let ins = await db.from("salary_components")
        .insert({ company_id: company?.id ?? null, ...body, absence_case_id: str(c.id) })
        .select("id").single();
      if (ins.error && /column|schema/i.test(ins.error.message)) {
        ins = await db.from("salary_components")
          .insert({ company_id: company?.id ?? null, ...body }).select("id").single();
      }
      if (ins.error) return ins.error.message;
      comp = { id: ins.data?.id, code };
    }
    const assigns = await db.from("employee_component_assignments").select("*");
    if (assigns.error) return assigns.error.message;
    const existing = (assigns.data ?? []).find(
      (a) => str(a.employee_id) === employeeId && str(a.component_id) === str(comp?.id));
    if (existing && existing.is_active !== false) return null; // معلق بالفعل، لا ازدواج
    if (existing) {
      // معطّل: إن ظهر اسمه في بنود مسيّر فقد طُبق ولا يُعاد؛ وإلا كان
      // تعطيل عذر مقبول فيُعاد تفعيله عند اعتماد جديد دون بند ثانٍ.
      const lineComps = await db.from("payroll_line_components").select("*");
      const applied = (lineComps.data ?? []).some((x) => str(x.name) === str(comp?.name_ar));
      if (applied) return tr("بند الخصم دخل مسيّراً سابقاً؛ لا يُعاد تفعيله حتى لا يتكرر");
      const re = await db.from("employee_component_assignments")
        .update({ is_active: true, amount: num(c.deduction_amount), updated_at: new Date().toISOString() })
        .eq("id", str(existing.id)).select("id");
      if (re.error) return re.error.message;
      if (!re.data?.length) return tr("لم يتأثر أي سجل؛ قد يكون لشركة أخرى أو خارج صلاحيتك");
      await logAudit("الرواتب", "employee_component_assignments",
        `إعادة تفعيل بند خصم جزاء غياب ${code}`, str(c.employee_name), str(existing.id));
      return null;
    }
    const asg = await db.from("employee_component_assignments").insert({
      company_id: company?.id ?? null, employee_id: employeeId,
      component_id: str(comp.id), amount: num(c.deduction_amount), is_active: true,
    }).select("id").single();
    if (asg.error) return asg.error.message;
    await logAudit("الرواتب", "employee_component_assignments",
      `بند خصم جزاء غياب ${code} بمبلغ ${num(c.deduction_amount)}`,
      str(c.penalty_note) || str(c.reference_code), str(asg.data?.id));
    return null;
  }

  async function unlinkPendingPenalty(c: Row) {
    const code = absencePenaltyCode(str(c.id));
    const comps = await db.from("salary_components").select("*");
    const comp = (comps.data ?? []).find((x) => str(x.code) === code);
    if (!comp) return;
    const assigns = await db.from("employee_component_assignments").select("*");
    const existing = (assigns.data ?? []).find(
      (a) => str(a.employee_id) === str(c.employee_id) && str(a.component_id) === str(comp.id));
    if (existing && existing.is_active !== false) {
      await db.from("employee_component_assignments")
        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(existing.id));
      await logAudit("الرواتب", "employee_component_assignments",
        `تعطيل بند خصم جزاء غياب ${code} قبل دخوله مسيّراً`, str(c.employee_name), str(existing.id));
    } else if (existing) {
      toast({ title: tr("بند الخصم دخل مسيّراً بالفعل؛ عكسه يكون بتصحيح موثق في الرواتب لا تلقائياً"), variant: "destructive" });
    }
  }

  async function decideCase(c: Row, status: string) {
    if (status === "penalty_approved") {
      const err = await linkPenaltyToPayroll(c);
      if (err) {
        toast({ title: tr("تعذر ربط الجزاء بالرواتب — لم يُعتمد"), description: err, variant: "destructive" });
        return;
      }
    }
    if (status === "excused") await unlinkPendingPenalty(c);
    const res = await db.from("absence_cases").update({
      status, excuse_text: excuse || str(c.excuse_text) || null,
      updated_at: new Date().toISOString(),
    }).eq("id", str(c.id)).select("id");
    if (res.error) { toast({ title: tr("فشل القرار"), description: res.error.message, variant: "destructive" }); return; }
    if (!res.data?.length) {
      toast({ title: tr("لم يتأثر أي سجل؛ قد يكون لشركة أخرى أو خارج صلاحيتك"), variant: "destructive" });
      return;
    }
    await logAudit("الحضور", "absence_cases", `قرار غياب: ${status}`, str(c.employee_name), str(c.id));
    toast({ title: status === "penalty_approved"
      ? tr("اعتُمد الجزاء وأُنشئ بند خصم موثق يظهر في أول مسيّر للموظف")
      : tr("حُفظ القرار في سجل الموظف") });
    await load();
  }

  async function exportBackup() {
    const res = await db.from(repairTable).select("*");
    if (res.error) { toast({ title: tr("فشل التصدير"), description: res.error.message, variant: "destructive" }); return; }
    const blob = new Blob([JSON.stringify(res.data ?? [], null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `backup-${repairTable}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    await logAudit("الحوكمة", repairTable, "تصدير نسخة احتياطية قبل إصلاح");
    toast({ title: tr("نُزّلت نسخة احتياطية JSON") });
  }

  return (
    <div className="space-y-4">
      {missing && (
        <Alert>
          <AlertTitle>{tr("هجرة الحوكمة لم تُطبق بعد على قاعدة البيانات")}</AlertTitle>
          <AlertDescription>
            {tr("المراجع والمصفوفة معروضة من الكود، والحفظ والأتمتة يعملان بعد تطبيق هجرة 20261227010000 على Supabase.")}
          </AlertDescription>
        </Alert>
      )}
      <Tabs defaultValue="policies">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="policies">{tr("السياسات والمراجع")}</TabsTrigger>
          <TabsTrigger value="permissions">{tr("الصلاحيات: من يصلح ماذا")}</TabsTrigger>
          <TabsTrigger value="absence">{tr("أتمتة الغياب والإشعارات")}</TabsTrigger>
          <TabsTrigger value="audit">{tr("سجل التدقيق وإصلاح البيانات")}</TabsTrigger>
        </TabsList>

        <TabsContent value="policies" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="ds-hint">{tr("كل قاعدة مربوطة بمادتها ومصدرها الرسمي. آخر تحقق")}: <span dir="ltr">{VERIFIED_AT}</span>.
              {tr("النص النظامي ملزم، وجدول الجزاءات الفعلي هو لائحة المنشأة المعتمدة، وسياسة الشركة لا تخالف النظام.")}</p>
            <Button size="sm" variant="outline" onClick={seedPolicies} disabled={missing}>{tr("حفظ المراجع في قاعدة البيانات")}</Button>
          </div>
          <div className="ds-grid">
            {policies.map((p, i) => (
              <Card key={str(p.id) || i}><CardHeader className="pb-2">
                <CardTitle className="text-[15px]">{str(p.title)} <Badge variant="outline">{str(p.article)}</Badge></CardTitle>
              </CardHeader><CardContent className="space-y-2 text-[13px]">
                <p>{str(p.summary)}</p>
                <p className="ds-hint">{str(p.category)} — {str(p.source_name)} — {tr("تحقق")} <span dir="ltr">{str(p.verified_at) || VERIFIED_AT}</span></p>
                {str(p.source_url) && <a className="text-primary underline" href={str(p.source_url)} target="_blank" rel="noreferrer">{tr("المصدر الرسمي")}</a>}
              </CardContent></Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="permissions" className="space-y-3">
          <p className="ds-hint">{tr("المسودة تُضاف وتُعدل وتُحذف حذفاً ناعماً بسبب موثق. المرحّل أو المقدم رسمياً لا يُحذف لأحد: عكس أو تصحيح موثق ونسخة جديدة. التفويض المؤقت بمدة وسبب من مدير النظام، وكل إجراء في سجل التدقيق.")}</p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-[13px]">
              <thead><tr><th>{tr("القسم")}</th>{ROLES.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
              <tbody>
                {MODULES.map((m) => (
                  <tr key={m}><td className="font-medium">{m}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="min-w-28 break-words text-xs leading-relaxed">
                        {ACTIONS.filter((a) => defaultPermission(r, m, a)).join("، ") || "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="absence" className="space-y-3">
          <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{tr("إعدادات القناة والمهلة")}</CardTitle></CardHeader>
            <CardContent className="ds-grid">
              <div className="ds-field"><Label>{tr("وسيلة التواصل بقرار الإدارة")}</Label>
                <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                  <option value="in_app">{tr("داخل النظام")}</option>
                  <option value="email">{tr("بريد إلكتروني")}</option>
                  <option value="whatsapp">{tr("واتساب")}</option>
                </select></div>
              <div className="ds-field"><Label>{tr("مهلة كشف الغياب (دقيقة)")}</Label>
                <Input type="number" value={grace} onChange={(e) => setGrace(Number(e.target.value))} /></div>
              <div className="ds-field"><Label>{tr("القناة معتمدة ومربوطة فعلياً")}</Label>
                <select value={channelApproved ? "yes" : "no"} onChange={(e) => setChannelApproved(e.target.value === "yes")}>
                  <option value="no">{tr("لا — طابور فقط، لا إرسال")}</option>
                  <option value="yes">{tr("نعم — معتمدة من الإدارة")}</option>
                </select></div>
              <div className="flex items-end"><Button onClick={saveSettings} disabled={missing}>{tr("حفظ الإعدادات")}</Button></div>
            </CardContent></Card>

          <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{tr("كشف غياب وتسجيل حالة")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="ds-grid">
                <div className="ds-field"><Label>{tr("الموظف")}</Label>
                  <select value={empId} onChange={(e) => setEmpId(e.target.value)}>
                    <option value="">{tr("اختر الموظف…")}</option>
                    {employees.map((e) => <option key={str(e.id)} value={str(e.id)}>{str(e.name)}</option>)}
                  </select></div>
                <div className="ds-field"><Label>{tr("تاريخ الغياب")}</Label>
                  <Input type="date" value={absDate} onChange={(e) => setAbsDate(e.target.value)} /></div>
                <div className="ds-field"><Label>{tr("أيام متصلة")}</Label>
                  <Input type="number" min={1} value={absDays} onChange={(e) => setAbsDays(Number(e.target.value))} /></div>
                <div className="ds-field"><Label>{tr("مرة المخالفة في السنة العقدية")}</Label>
                  <Input type="number" min={1} max={4} value={occurrence} onChange={(e) => setOccurrence(Number(e.target.value))} /></div>
              </div>
              <Alert><AlertTitle>{tr("الاقتراح النظامي — لا تنفيذ دون تحقيق واعتماد بشري")}</AlertTitle>
                <AlertDescription>
                  {tr("حسم أجر الغياب")}: <b dir="ltr">{proposal.wageDeductionDays}</b> {tr("يوم")} + {tr("غرامة مقترحة")}: <b dir="ltr">{proposal.fineDays}</b> {tr("يوم")}
                  {" = "}<b dir="ltr">{proposal.totalDays}</b> {tr("يوم أجر")}. {proposal.note}
                </AlertDescription></Alert>
              <Button onClick={detectAbsence} disabled={missing}>{tr("تسجيل الغياب وإنشاء إشعار في الطابور")}</Button>
              <div className="ds-field"><Label>{tr("عذر الموظف / إثباته")}</Label>
                <Input value={excuse} onChange={(e) => setExcuse(e.target.value)} placeholder={tr("اكتب العذر أو مرجع الإثبات")} /></div>
              {cases.length === 0 ? <div className="ds-empty">{tr("لا حالات غياب مسجلة بعد")}</div> : (
                <div className="overflow-x-auto rounded-xl border"><table className="w-full text-[13px]">
                  <thead><tr><th>{tr("الموظف")}</th><th>{tr("التاريخ")}</th><th>{tr("الحالة")}</th><th>{tr("الخصم المقترح")}</th><th>{tr("القرار")}</th></tr></thead>
                  <tbody>{cases.map((c) => (
                    <tr key={str(c.id)}><td>{str(c.employee_name)}</td>
                      <td dir="ltr" className="tabular-nums">{str(c.absence_date)}</td>
                      <td><Badge variant="outline">{tr(statusLabel(c.status))}</Badge></td>
                      <td dir="ltr" className="tabular-nums">{fmt(num(c.deduction_amount))}</td>
                      <td><div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => decideCase(c, "excused")}>{tr("عذر مقبول")}</Button>
                        <Button size="sm" variant="outline" onClick={() => decideCase(c, "unexcused")}>{tr("دون عذر")}</Button>
                        <Button size="sm" onClick={() => decideCase(c, "penalty_approved")}>{tr("اعتماد الجزاء للرواتب")}</Button>
                      </div></td></tr>
                  ))}</tbody></table></div>
              )}
              <h3 className="ds-section-title">{tr("طابور الإشعارات")}</h3>
              {outbox.length === 0 ? <div className="ds-empty">{tr("الطابور فارغ — لن يخرج بريد أو واتساب دون قناة معتمدة")}</div> : (
                <div className="overflow-x-auto rounded-xl border"><table className="w-full text-[13px]">
                  <thead><tr><th>{tr("القناة")}</th><th>{tr("إلى")}</th><th>{tr("الحالة")}</th><th>{tr("النص")}</th></tr></thead>
                  <tbody>{outbox.map((o) => (
                    <tr key={str(o.id)}><td>{tr(statusLabel(o.channel))}</td><td>{str(o.recipient_label)}</td>
                      <td><Badge variant="outline">{tr(statusLabel(o.status))}</Badge></td>
                      <td className="max-w-md">{str(o.body)}</td></tr>
                  ))}</tbody></table></div>
              )}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="audit" className="space-y-3">
          <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{tr("مركز إصلاح البيانات — للمالك ومدير النظام")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="ds-hint">{tr("قبل أي تصحيح خطير: صدّر نسخة احتياطية، ثم صحّح بسبب موثق، ويُسجل قبل/بعد ومن ومتى في سجل التدقيق. الحذف ناعم وقابل للاستعادة، والمرحّل يُعكس ولا يُمحى.")}</p>
              <div className="flex flex-wrap gap-2">
                <select value={repairTable} onChange={(e) => setRepairTable(e.target.value)}>
                  {["projects","employees","products","purchase_orders","zakat_calculations","absence_cases","policy_references"].map((t) =>
                    <option key={t} value={t}>{t}</option>)}
                </select>
                <Button variant="outline" onClick={exportBackup}>{tr("تصدير نسخة احتياطية JSON")}</Button>
              </div>
            </CardContent></Card>
          {audit.length === 0 ? <div className="ds-empty">{tr("سجل التدقيق فارغ بعد — يمتلئ مع أول إجراء موثق")}</div> : (
            <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full text-[13px]">
              <thead><tr><th>{tr("متى")} ({tr("بتوقيت الرياض")})</th><th>{tr("القسم")}</th><th>{tr("الكيان")}</th><th>{tr("الإجراء")}</th><th>{tr("السبب")}</th></tr></thead>
              <tbody>{audit.slice(0, 50).map((a) => (
                <tr key={str(a.id)}><td><span className="bidi-num">{formatRiyadhDateTime(str(a.created_at))}</span></td>
                  <td>{str(a.module)}</td><td>{str(a.entity)}</td><td>{str(a.action)}</td><td>{str(a.reason)}</td></tr>
              ))}</tbody></table></div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
