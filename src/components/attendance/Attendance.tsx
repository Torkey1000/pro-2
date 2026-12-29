import { t as tr } from "../../i18n";
import { renderSVG } from "uqr";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { callAtomic, db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  applyApprovedLeaveDays, attendanceImpact, buildQrPayload, DEFAULT_SCHEDULE, evaluateDay,
  monthlySummary, newQrToken, parseQrPayload, scheduledMinutes,
  type ApprovedLeaveDay, type WorkSchedule,
} from "./calc";

const DAY_LABEL = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const STATUS_LABEL: Record<string, string> = {
  present: "حاضر", absent: "غائب", leave: "إجازة", holiday: "عطلة رسمية",
  weekend: "عطلة أسبوعية", incomplete: "غير مكتمل",
};

const toSchedule = (r: Row | undefined): WorkSchedule => r ? {
  workDays: Array.isArray(r.work_days) ? (r.work_days as number[]).map(Number) : DEFAULT_SCHEDULE.workDays,
  startTime: str(r.start_time).slice(0, 5) || "08:00",
  endTime: str(r.end_time).slice(0, 5) || "17:00",
  breakMinutes: num(r.break_minutes), graceMinutes: num(r.grace_minutes),
  overtimeMultiplier: num(r.overtime_multiplier) || 1.5,
} : DEFAULT_SCHEDULE;

export default function Attendance() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [schedules, setSchedules] = useState<Row[]>([]);
  const [empSchedules, setEmpSchedules] = useState<Row[]>([]);
  const [records, setRecords] = useState<Row[]>([]);
  const [tokens, setTokens] = useState<Row[]>([]);
  const [summaries, setSummaries] = useState<Row[]>([]);
  const [structures, setStructures] = useState<Row[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const [editSchedule, setEditSchedule] = useState("");
  const [schName, setSchName] = useState("");
  const [schDays, setSchDays] = useState<number[]>(DEFAULT_SCHEDULE.workDays);
  const [schStart, setSchStart] = useState("08:00"); const [schEnd, setSchEnd] = useState("17:00");
  const [schBreak, setSchBreak] = useState(60); const [schGrace, setSchGrace] = useState(15);
  const [schMultiplier, setSchMultiplier] = useState(1.5);
  const [asEmployee, setAsEmployee] = useState(""); const [asSchedule, setAsSchedule] = useState("");

  const [recEmployee, setRecEmployee] = useState(""); const [recDate, setRecDate] = useState(today);
  const [recIn, setRecIn] = useState("08:00"); const [recOut, setRecOut] = useState("17:00");
  const [recDeclared, setRecDeclared] = useState("auto"); const [recNotes, setRecNotes] = useState("");
  const [filterDate, setFilterDate] = useState(today);

  const [qrEmployee, setQrEmployee] = useState(""); const [qrValidDays, setQrValidDays] = useState(365);
  const [scanPayload, setScanPayload] = useState(""); const [scanMode, setScanMode] = useState("auto");
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const now = new Date();
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [emp, sch, es, rec, tok, sum, st, comp] = await Promise.all([
      db.from("employees").select("*").order("name", { ascending: true }),
      q("work_schedules"), q("employee_schedules", "effective_from"),
      q("attendance_records", "work_date"), q("attendance_qr_tokens"),
      q("attendance_monthly_summaries", "period_year"),
      db.from("employee_salary_structures").select("*"), fetchCurrentCompany(),
    ]);
    const firstError = sch.error || rec.error || sum.error;
    if (firstError) {
      setMissing(isMissingTable(firstError));
      setError(isMissingTable(firstError) ? null : firstError.message);
    } else {
      setMissing(false); setError(null);
      setSchedules(sch.data ?? []); setEmpSchedules(es.data ?? []);
      setRecords(rec.data ?? []); setTokens(tok.data ?? []); setSummaries(sum.data ?? []);
    }
    if (!emp.error) setEmployees(emp.data ?? []);
    if (!st.error) setStructures(st.data ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);

  const employeeName = (id: string) => str(employees.find((e) => str(e.id) === id)?.name) || id;
  const scheduleRowFor = useCallback((employeeId: string): Row | undefined => {
    const assignment = empSchedules
      .filter((a) => str(a.employee_id) === employeeId && a.is_active !== false)
      .sort((a, b) => str(b.effective_from).localeCompare(str(a.effective_from)))[0];
    return schedules.find((s) => str(s.id) === str(assignment?.schedule_id) && s.is_active !== false)
      ?? schedules.find((s) => s.is_active !== false);
  }, [empSchedules, schedules]);
  const scheduleFor = useCallback((employeeId: string) => toSchedule(scheduleRowFor(employeeId)),
    [scheduleRowFor]);

  const employeeSelect = (value: string, set: (v: string) => void, label: string) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value}
        onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الموظف…")}</option>
        {employees.map((e) => <option key={str(e.id)} value={str(e.id)}>{str(e.name)}</option>)}
      </select></div>
  );
  const numField = (label: string, value: number, set: (n: number) => void, step = "1") => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <Input type="number" min="0" step={step} value={value || ""}
        onChange={(e) => set(Number(e.target.value) || 0)} /></div>
  );

  async function saveSchedule() {
    if (!schName.trim() || !schDays.length) {
      toast({ title: tr("اكتب اسم الجدول واختر يوم عمل واحداً على الأقل"), variant: "destructive" }); return;
    }
    const body: Row = {
      company_id: company?.id ?? null, name: schName.trim(), work_days: schDays,
      start_time: schStart, end_time: schEnd, break_minutes: schBreak,
      grace_minutes: schGrace, overtime_multiplier: schMultiplier,
      updated_at: new Date().toISOString(),
    };
    const res = editSchedule
      ? await db.from("work_schedules").update(body).eq("id", editSchedule)
      : await db.from("work_schedules").insert(body).select("id").single();
    if (res.error) toast({ title: tr("فشل حفظ جدول الدوام"), description: res.error.message, variant: "destructive" });
    else { toast({ title: tr("حُفظ جدول الدوام") }); setEditSchedule(""); setSchName(""); }
    await load();
  }

  async function assignSchedule() {
    if (!asEmployee || !asSchedule) {
      toast({ title: tr("اختر الموظف وجدول الدوام"), variant: "destructive" }); return;
    }
    for (const old of empSchedules.filter((a) =>
      str(a.employee_id) === asEmployee && a.is_active !== false)) {
      await db.from("employee_schedules")
        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(old.id));
    }
    const res = await db.from("employee_schedules").insert({
      company_id: company?.id ?? null, employee_id: asEmployee, schedule_id: asSchedule,
      effective_from: today, is_active: true,
    }).select("id").single();
    if (res.error) toast({ title: tr("فشل إسناد جدول الدوام"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("أُسند جدول الدوام للموظف") });
    await load();
  }

  const recPreview = useMemo(() => recEmployee ? evaluateDay(
    scheduleFor(recEmployee), recDate,
    recDeclared === "auto" ? recIn : null,
    recDeclared === "auto" ? recOut : null,
    recDeclared === "auto" ? null : recDeclared as "absent" | "leave" | "holiday",
  ) : null, [recEmployee, recDate, recIn, recOut, recDeclared, scheduleFor]);

  async function upsertRecord(employeeId: string, date: string, checkIn: string | null,
    checkOut: string | null, source: "manual" | "qr",
    declared: "absent" | "leave" | "holiday" | null, notes: string) {
    const schedule = scheduleFor(employeeId);
    const ev = evaluateDay(schedule, date, checkIn, checkOut, declared);
    const { data: auth } = await db.auth.getUser();
    const body: Row = {
      company_id: company?.id ?? null, employee_id: employeeId,
      schedule_id: str(scheduleRowFor(employeeId)?.id) || null, work_date: date,
      check_in: checkIn, check_out: checkOut, source, status: ev.status,
      worked_minutes: ev.workedMinutes, late_minutes: ev.lateMinutes,
      early_leave_minutes: ev.earlyLeaveMinutes, overtime_minutes: ev.overtimeMinutes,
      notes: notes.trim() || null, created_by: auth.user?.id ?? null,
      updated_at: new Date().toISOString(),
    };
    const existing = records.find((r) => str(r.employee_id) === employeeId && str(r.work_date) === date);
    return existing
      ? db.from("attendance_records").update(body).eq("id", str(existing.id))
      : db.from("attendance_records").insert(body).select("id").single();
  }

  async function saveRecord() {
    if (!recEmployee) { toast({ title: tr("اختر الموظف"), variant: "destructive" }); return; }
    setSaving(true);
    const res = await upsertRecord(recEmployee, recDate,
      recDeclared === "auto" ? recIn || null : null,
      recDeclared === "auto" ? recOut || null : null, "manual",
      recDeclared === "auto" ? null : recDeclared as "absent" | "leave" | "holiday", recNotes);
    setSaving(false);
    if (res.error) toast({ title: tr("فشل حفظ سجل الحضور"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("حُفظ سجل الحضور") });
    await load();
  }

  const activeToken = tokens.find((t) => str(t.employee_id) === qrEmployee && t.is_active !== false
    && (!t.valid_until || str(t.valid_until) > new Date().toISOString()));

  async function generateToken() {
    if (!qrEmployee) { toast({ title: tr("اختر الموظف"), variant: "destructive" }); return; }
    for (const old of tokens.filter((t) => str(t.employee_id) === qrEmployee && t.is_active !== false)) {
      await db.from("attendance_qr_tokens")
        .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", str(old.id));
    }
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("attendance_qr_tokens").insert({
      company_id: company?.id ?? null, employee_id: qrEmployee, token: newQrToken(),
      valid_until: new Date(Date.now() + qrValidDays * 86_400_000).toISOString(),
      is_active: true, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) toast({ title: tr("فشل توليد رمز QR"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("وُلِّد رمز QR جديد وعُطِّل السابق") });
    await load();
  }

  async function submitScan(payload: string) {
    const parsed = parseQrPayload(payload);
    if (!parsed) {
      toast({ title: tr("رمز QR غير معروف؛ امسح رمز حضور الموظف"), variant: "destructive" }); return;
    }
    const tokenRow = tokens.find((t) => str(t.token) === parsed.token
      && str(t.employee_id) === parsed.employeeId && t.is_active !== false);
    if (!tokenRow || (tokenRow.valid_until && str(tokenRow.valid_until) <= new Date().toISOString())) {
      toast({ title: tr("رمز QR معطّل أو منتهي الصلاحية"), variant: "destructive" }); return;
    }
    const timeNow = new Date().toTimeString().slice(0, 5);
    const existing = records.find((r) =>
      str(r.employee_id) === parsed.employeeId && str(r.work_date) === today);
    let checkIn = str(existing?.check_in).slice(0, 5) || null;
    let checkOut = str(existing?.check_out).slice(0, 5) || null;
    if (scanMode === "in" || (scanMode === "auto" && !checkIn)) checkIn = timeNow;
    else if (scanMode === "out" || (scanMode === "auto" && !checkOut)) checkOut = timeNow;
    else {
      toast({ title: tr("حضور وانصراف اليوم مسجلان بالفعل لهذا الموظف"), variant: "destructive" }); return;
    }
    setSaving(true);
    const res = await upsertRecord(parsed.employeeId, today, checkIn, checkOut, "qr", null, "");
    if (!res.error) {
      await db.from("attendance_qr_tokens").update({
        last_used_at: new Date().toISOString(), use_count: num(tokenRow.use_count) + 1,
        updated_at: new Date().toISOString(),
      }).eq("id", str(tokenRow.id));
    }
    setSaving(false);
    if (res.error) toast({ title: tr("فشل تسجيل الحضور بالرمز"), description: res.error.message, variant: "destructive" });
    else toast({ title: tr("سُجل {0} للموظف {1} الساعة {2}",
      checkOut === timeNow && scanMode !== "in" ? tr("الانصراف") : tr("الحضور"),
      employeeName(parsed.employeeId), timeNow) });
    setScanPayload("");
    await load();
  }

  async function startCamera() {
    const Detector = (window as unknown as { BarcodeDetector?: new (o: object) => {
      detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
    } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      toast({ title: tr("كاميرا المسح غير مدعومة في هذا المتصفح؛ الصق حمولة الرمز يدوياً"), variant: "destructive" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraOn(true);
      requestAnimationFrame(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        const detector = new Detector({ formats: ["qr_code"] });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          const codes = await detector.detect(videoRef.current).catch(() => []);
          if (codes.length) {
            stopCamera();
            await submitScan(codes[0].rawValue);
            return;
          }
          setTimeout(() => void tick(), 400);
        };
        void tick();
      });
    } catch {
      toast({ title: tr("تعذر فتح الكاميرا؛ الصق حمولة الرمز يدوياً"), variant: "destructive" });
    }
  }
  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  async function generateSummaries() {
    const lastDay = new Date(periodYear, periodMonth, 0).getDate();
    const monthEnd = `${periodYear}-${String(periodMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    const through = monthEnd > today ? today : monthEnd;
    setSaving(true);
    if (!company?.id) {
      setSaving(false);
      toast({ title: tr("تعذر تحميل الحضور"), variant: "destructive" });
      return;
    }
    const leaveResult = await callAtomic<ApprovedLeaveDay[]>("attendance_approved_leave_days", {
      p_company_id: str(company.id), p_year: periodYear, p_month: periodMonth,
    });
    if (leaveResult.missingRpc) {
      setSaving(false);
      toast({ title: tr("ميزة ربط الإجازات بالحضور غير مفعّلة بعد"),
        description: tr("طبّق هجرة ربط الإجازات بالحضور قبل توليد الملخص. لم يُحفظ أي ملخص؛ تسجيل الحضور اليومي ما زال متاحاً."),
        variant: "destructive" });
      return;
    }
    if (leaveResult.error) {
      setSaving(false);
      toast({ title: tr("تعذر تحميل الحضور"), description: leaveResult.error, variant: "destructive" });
      return;
    }
    const approvedLeaveDays = leaveResult.data ?? [];
    let saved = 0; let lockedSkipped = 0;
    const { data: auth } = await db.auth.getUser();
    for (const emp of employees) {
      const employeeId = str(emp.id);
      const schedule = scheduleFor(employeeId);
      const recordedDays = records
        .filter((r) => str(r.employee_id) === employeeId
          && str(r.work_date).startsWith(`${periodYear}-${String(periodMonth).padStart(2, "0")}`))
        .map((r) => ({
          employee_id: employeeId, work_date: str(r.work_date), status: str(r.status),
          worked_minutes: num(r.worked_minutes), late_minutes: num(r.late_minutes),
          overtime_minutes: num(r.overtime_minutes),
        }));
      const empRecords = applyApprovedLeaveDays(recordedDays, approvedLeaveDays, employeeId, schedule);
      const summary = monthlySummary(empRecords, schedule, periodYear, periodMonth, through);
      const existing = summaries.find((s) => str(s.employee_id) === employeeId
        && num(s.period_year) === periodYear && num(s.period_month) === periodMonth);
      if (existing?.status === "locked") { lockedSkipped += 1; continue; }
      const body: Row = {
        company_id: company?.id ?? null, employee_id: employeeId,
        schedule_id: str(scheduleRowFor(employeeId)?.id) || null,
        period_year: periodYear, period_month: periodMonth,
        work_days: summary.workDays, present_days: summary.presentDays,
        absent_days: summary.absentDays, leave_days: summary.leaveDays,
        holiday_days: summary.holidayDays, incomplete_days: summary.incompleteDays,
        late_minutes: summary.lateMinutes, overtime_minutes: summary.overtimeMinutes,
        overtime_hours: summary.overtimeHours, worked_minutes: summary.workedMinutes,
        status: "draft", generated_by: auth.user?.id ?? null,
        generated_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      const res = existing
        ? await db.from("attendance_monthly_summaries").update(body).eq("id", str(existing.id))
        : await db.from("attendance_monthly_summaries").insert(body).select("id").single();
      if (!res.error) saved += 1;
    }
    setSaving(false);
    toast({ title: tr("وُلِّد ملخص الحضور الشهري لعدد {0} موظفاً{1}", fmt(saved),
      lockedSkipped ? tr("، وتُخطي {0} ملخص مقفل", fmt(lockedSkipped)) : "") });
    await load();
  }

  async function setSummaryStatus(row: Row, status: "draft" | "locked") {
    if (status === "draft" && row.payroll_run_id) {
      toast({ title: tr("الملخص غذّى مسير رواتب بالفعل؛ لا يُفتح بعد التغذية"), variant: "destructive" }); return;
    }
    await db.from("attendance_monthly_summaries").update({
      status, locked_at: status === "locked" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", str(row.id));
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (error) return (
    <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل الحضور")}</AlertTitle>
      <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block"
        onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
  );
  if (missing) return (
    <Alert><AlertTitle>{tr("الحضور غير مفعّل بعد")}</AlertTitle>
      <AlertDescription>{tr("جداول جداول الدوام وسجلات الحضور والملخص الشهري لم تُطبَّق على قاعدة البيانات بعد. بعد تطبيق هجرة الحضور ستظهر هنا الدورة كاملة حتى تغذية مسير الرواتب.")}</AlertDescription></Alert>
  );

  const todayRecords = records.filter((r) => str(r.work_date) === today);
  const periodSummaries = summaries.filter((s) =>
    num(s.period_year) === periodYear && num(s.period_month) === periodMonth);
  const structureWage = (employeeId: string) => {
    const st = structures.filter((s) => str(s.employee_id) === employeeId && s.is_active !== false)
      .sort((a, b) => str(b.effective_from).localeCompare(str(a.effective_from)))[0];
    return st ? num(st.basic_salary) + num(st.housing_allowance)
      + num(st.transportation_allowance) + num(st.other_allowances) : 0;
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("جداول دوام نشطة")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">
            {fmt(schedules.filter((s) => s.is_active !== false).length)}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("سجلات حضور اليوم")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(todayRecords.length)}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("متأخرون اليوم")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">
            {fmt(todayRecords.filter((r) => num(r.late_minutes) > 0).length)}</p></CardContent></Card>
      </div>

      <Tabs defaultValue="records">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="schedules">{tr("جداول الدوام")}</TabsTrigger>
          <TabsTrigger value="records">{tr("تسجيل الحضور")}</TabsTrigger>
          <TabsTrigger value="qr">{tr("الحضور برمز QR")}</TabsTrigger>
          <TabsTrigger value="summary">{tr("الملخص الشهري")}</TabsTrigger>
        </TabsList>

        <TabsContent value="schedules" className="space-y-4">
          <Card><CardHeader><CardTitle>{editSchedule ? tr("تعديل جدول دوام") : tr("جدول دوام جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("اسم الجدول")}</Label>
                  <Input value={schName} onChange={(e) => setSchName(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("بداية الدوام")}</Label>
                  <Input type="time" value={schStart} onChange={(e) => setSchStart(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("نهاية الدوام")}</Label>
                  <Input type="time" value={schEnd} onChange={(e) => setSchEnd(e.target.value)} /></div>
                {numField("دقائق الاستراحة", schBreak, setSchBreak)}
                {numField("سماحية التأخير بالدقائق", schGrace, setSchGrace)}
                {numField("معامل العمل الإضافي", schMultiplier, setSchMultiplier, "0.01")}
              </div>
              <div className="flex flex-wrap gap-2">
                {DAY_LABEL.map((label, day) => (
                  <Button key={day} type="button" size="sm"
                    variant={schDays.includes(day) ? "default" : "outline"}
                    onClick={() => setSchDays(schDays.includes(day)
                      ? schDays.filter((d) => d !== day) : [...schDays, day].sort())}>
                    {tr(label)}</Button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                {tr("دقائق الدوام الصافية يومياً: {0}", fmt(scheduledMinutes({
                  workDays: schDays, startTime: schStart, endTime: schEnd,
                  breakMinutes: schBreak, graceMinutes: schGrace, overtimeMultiplier: schMultiplier,
                })))}
              </p>
              <div className="flex gap-2">
                <Button onClick={() => void saveSchedule()}>{tr("حفظ الجدول")}</Button>
                {editSchedule && <Button variant="outline" onClick={() => {
                  setEditSchedule(""); setSchName("");
                }}>{tr("إلغاء التعديل")}</Button>}
              </div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("الجداول المعرفة وإسنادها")}</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-sm">
              {schedules.length === 0 && <p className="text-muted-foreground">{tr("لا جداول دوام بعد.")}</p>}
              {schedules.map((s) => (
                <div key={str(s.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(s.name)}</span>
                  <span dir="ltr">{str(s.start_time).slice(0, 5)}–{str(s.end_time).slice(0, 5)}</span>
                  <span>{(Array.isArray(s.work_days) ? s.work_days as number[] : [])
                    .map((d) => tr(DAY_LABEL[Number(d)])).join("، ")}</span>
                  <Badge variant={s.is_active === false ? "outline" : "secondary"}>
                    {s.is_active === false ? tr("معطّل") : tr("نشط")}</Badge>
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => {
                    const sch = toSchedule(s);
                    setEditSchedule(str(s.id)); setSchName(str(s.name)); setSchDays(sch.workDays);
                    setSchStart(sch.startTime); setSchEnd(sch.endTime); setSchBreak(sch.breakMinutes);
                    setSchGrace(sch.graceMinutes); setSchMultiplier(sch.overtimeMultiplier);
                  }}>{tr("تعديل")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void (async () => {
                    await db.from("work_schedules")
                      .update({ is_active: s.is_active === false, updated_at: new Date().toISOString() })
                      .eq("id", str(s.id));
                    await load();
                  })()}>{s.is_active === false ? tr("تفعيل") : tr("تعطيل")}</Button>
                </div>
              ))}
              <div className="grid gap-4 md:grid-cols-3">
                {employeeSelect(asEmployee, setAsEmployee, "الموظف")}
                <div className="space-y-1"><Label>{tr("جدول الدوام")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={asSchedule}
                    onChange={(e) => setAsSchedule(e.target.value)}>
                    <option value="">{tr("اختر الجدول…")}</option>
                    {schedules.filter((s) => s.is_active !== false).map((s) =>
                      <option key={str(s.id)} value={str(s.id)}>{str(s.name)}</option>)}
                  </select></div>
                <div className="flex items-end">
                  <Button onClick={() => void assignSchedule()}>{tr("إسناد الجدول")}</Button></div>
              </div>
              {employees.map((e) => (
                <div key={str(e.id)} className="flex flex-wrap gap-2 border-b py-1">
                  <span className="font-semibold">{str(e.name)}</span>
                  <span className="text-muted-foreground">
                    {str(scheduleRowFor(str(e.id))?.name) || tr("الجدول الافتراضي")}</span>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="records" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("تسجيل يدوي")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                {employeeSelect(recEmployee, setRecEmployee, "الموظف")}
                <div className="space-y-1"><Label>{tr("التاريخ")}</Label>
                  <Input type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الحالة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={recDeclared}
                    onChange={(e) => setRecDeclared(e.target.value)}>
                    <option value="auto">{tr("حضور وانصراف بالوقت")}</option>
                    <option value="absent">{tr("غائب")}</option>
                    <option value="leave">{tr("إجازة")}</option>
                    <option value="holiday">{tr("عطلة رسمية")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("وقت الحضور")}</Label>
                  <Input type="time" value={recIn} disabled={recDeclared !== "auto"}
                    onChange={(e) => setRecIn(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("وقت الانصراف")}</Label>
                  <Input type="time" value={recOut} disabled={recDeclared !== "auto"}
                    onChange={(e) => setRecOut(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("ملاحظات")}</Label>
                  <Input value={recNotes} onChange={(e) => setRecNotes(e.target.value)} /></div>
              </div>
              {recPreview && (
                <p className="text-sm text-muted-foreground">
                  {tr("المعاينة: {0}، عمل {1} دقيقة، تأخير {2}، انصراف مبكر {3}، إضافي {4} دقيقة",
                    tr(STATUS_LABEL[recPreview.status]), fmt(recPreview.workedMinutes),
                    fmt(recPreview.lateMinutes), fmt(recPreview.earlyLeaveMinutes),
                    fmt(recPreview.overtimeMinutes))}
                </p>
              )}
              <Button disabled={saving || !recEmployee} onClick={() => void saveRecord()}>{tr("حفظ سجل الحضور")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("سجل واحد لكل موظف في اليوم؛ الحفظ على يوم موجود يصحح السجل نفسه ولا يكرره.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("سجلات يوم")}</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="max-w-xs space-y-1"><Label>{tr("التاريخ")}</Label>
                <Input type="date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} /></div>
              {records.filter((r) => str(r.work_date) === filterDate).length === 0 &&
                <p className="text-muted-foreground">{tr("لا سجلات في هذا اليوم.")}</p>}
              {records.filter((r) => str(r.work_date) === filterDate).map((r) => (
                <div key={str(r.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{employeeName(str(r.employee_id))}</span>
                  <Badge variant={r.status === "absent" ? "destructive" : "secondary"}>
                    {tr(STATUS_LABEL[str(r.status)] ?? str(r.status))}</Badge>
                  <Badge variant="outline">{r.source === "qr" ? "QR" : tr("يدوي")}</Badge>
                  <span dir="ltr">{str(r.check_in).slice(0, 5) || "—"}–{str(r.check_out).slice(0, 5) || "—"}</span>
                  <span>{tr("تأخير")}: {fmt(num(r.late_minutes))}</span>
                  <span>{tr("إضافي")}: {fmt(num(r.overtime_minutes))} {tr("دقيقة")}</span>
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => {
                    setRecEmployee(str(r.employee_id)); setRecDate(str(r.work_date));
                    setRecIn(str(r.check_in).slice(0, 5) || "08:00");
                    setRecOut(str(r.check_out).slice(0, 5) || "17:00");
                    setRecDeclared(["absent", "leave", "holiday"].includes(str(r.status))
                      ? str(r.status) : "auto");
                    setRecNotes(str(r.notes));
                  }}>{tr("تصحيح")}</Button>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="qr" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card><CardHeader><CardTitle>{tr("رمز QR للموظف")}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  {employeeSelect(qrEmployee, setQrEmployee, "الموظف")}
                  {numField("صلاحية الرمز بالأيام", qrValidDays, setQrValidDays)}
                </div>
                <Button onClick={() => void generateToken()}>
                  {activeToken ? tr("تجديد الرمز وتعطيل السابق") : tr("توليد رمز QR")}</Button>
                {qrEmployee && activeToken && (
                  <figure className="w-56 rounded-md border bg-white p-3 text-center text-black">
                    <div aria-label={tr("رمز QR لحضور الموظف")}
                      dangerouslySetInnerHTML={{ __html: renderSVG(
                        buildQrPayload(qrEmployee, str(activeToken.token)), { ecc: "M", border: 2 }) }} />
                    <figcaption className="mt-2 text-xs">
                      {employeeName(qrEmployee)} · {tr("صالح حتى {0}", str(activeToken.valid_until).slice(0, 10))}
                    </figcaption>
                  </figure>
                )}
                <p className="text-sm text-muted-foreground">
                  {tr("اطبع الرمز أو اعرضه للموظف؛ كل تجديد يعطّل الرمز السابق فوراً.")}
                </p>
              </CardContent></Card>
            <Card><CardHeader><CardTitle>{tr("مسح رمز الحضور")}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1"><Label>{tr("نوع التسجيل")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={scanMode}
                    onChange={(e) => setScanMode(e.target.value)}>
                    <option value="auto">{tr("تلقائي: أول مسح حضور وثانيه انصراف")}</option>
                    <option value="in">{tr("حضور")}</option>
                    <option value="out">{tr("انصراف")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("حمولة الرمز الممسوح")}</Label>
                  <Input dir="ltr" value={scanPayload} onChange={(e) => setScanPayload(e.target.value)}
                    placeholder="PRO2-ATT|…" /></div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={saving || !scanPayload}
                    onClick={() => void submitScan(scanPayload)}>{tr("تسجيل بالرمز")}</Button>
                  {!cameraOn
                    ? <Button variant="outline" onClick={() => void startCamera()}>{tr("مسح بالكاميرا")}</Button>
                    : <Button variant="outline" onClick={stopCamera}>{tr("إيقاف الكاميرا")}</Button>}
                </div>
                {cameraOn && <video ref={videoRef} className="w-full rounded-md border" muted playsInline />}
                <p className="text-sm text-muted-foreground">
                  {tr("المسح بالكاميرا يعمل حيث يدعم المتصفح قراءة QR؛ وإلا الصق حمولة الرمز من أي قارئ.")}
                </p>
              </CardContent></Card>
          </div>
        </TabsContent>

        <TabsContent value="summary" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("الملخص الشهري وتغذية الرواتب")}</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-4 md:grid-cols-3">
                {numField("السنة", periodYear, setPeriodYear)}
                <div className="space-y-1"><Label>{tr("الشهر")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={periodMonth}
                    onChange={(e) => setPeriodMonth(Number(e.target.value))}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) =>
                      <option key={m} value={m}>{m}</option>)}
                  </select></div>
                <div className="flex items-end">
                  <Button disabled={saving} onClick={() => void generateSummaries()}>
                    {tr("توليد ملخص الشهر")}</Button></div>
              </div>
              {periodSummaries.length === 0 &&
                <p className="text-muted-foreground">{tr("لا ملخص لهذا الشهر بعد.")}</p>}
              {periodSummaries.map((s) => {
                const wage = structureWage(str(s.employee_id));
                const impact = attendanceImpact({
                  absentDays: num(s.absent_days), lateMinutes: num(s.late_minutes),
                  overtimeMinutes: num(s.overtime_minutes),
                }, wage, 8, scheduleFor(str(s.employee_id)).overtimeMultiplier);
                return (
                  <div key={str(s.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                    <span className="font-semibold">{employeeName(str(s.employee_id))}</span>
                    <Badge variant={s.status === "locked" ? "default" : "secondary"}>
                      {s.status === "locked" ? tr("مقفل") : tr("مسودة")}</Badge>
                    {s.payroll_run_id != null && <Badge variant="outline">{tr("غذّى مسير الرواتب")}</Badge>}
                    <span>{tr("حضور")}: {fmt(num(s.present_days))}/{fmt(num(s.work_days))}</span>
                    <span>{tr("غياب")}: {fmt(num(s.absent_days))}</span>
                    <span>{tr("تأخير")}: {fmt(num(s.late_minutes))} {tr("دقيقة")}</span>
                    <span>{tr("إضافي")}: {fmt(num(s.overtime_hours))} {tr("ساعة")}</span>
                    {wage > 0 && <span className="text-muted-foreground">
                      {tr("أثر الرواتب: إضافي {0}، خصم غياب {1}، خصم تأخير {2} ريال",
                        fmt(impact.overtimeAmount), fmt(impact.absenceDeduction), fmt(impact.lateDeduction))}
                    </span>}
                    <span className="flex-1" />
                    {s.status !== "locked"
                      ? <Button size="sm" variant="outline"
                          onClick={() => void setSummaryStatus(s, "locked")}>{tr("قفل الملخص")}</Button>
                      : <Button size="sm" variant="ghost"
                          onClick={() => void setSummaryStatus(s, "draft")}>{tr("فتح للتصحيح")}</Button>}
                  </div>
                );
              })}
              <p className="text-muted-foreground">
                {tr("عند توليد مسير رواتب الشهر نفسه يقرأ النظام ملخص الحضور ويضيف الإضافي ويخصم الغياب والتأخير على سطر كل موظف، ويربط السطر بملخصه. اقفل الملخص قبل توليد المسير حتى لا يتغير بعده.")}
              </p>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
