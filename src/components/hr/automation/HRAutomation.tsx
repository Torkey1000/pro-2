import { DateText } from "@/i18n";
import { t as tr, currentLocale } from '../../../i18n';
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  defaultOnboardingTasks,
  dueDateFrom,
  expiryAlerts,
  inclusiveDays,
  leaveBalance,
} from "./calc";

const LEAVE_TYPES: Record<string, string> = {
  annual: tr("سنوية"), sick: tr("مرضية"), marriage: tr("زواج"), birth: tr("ولادة"),
  bereavement: tr("وفاة قريب"), hajj: tr("حج"), unpaid: tr("بدون أجر"), other: tr("أخرى"),
};
const STATUS_LABEL: Record<string, string> = {
  pending: tr("بانتظار الاعتماد"), approved: tr("معتمدة"), rejected: tr("مرفوضة"),
  open: tr("مفتوحة"), done: tr("منجزة"), cancelled: tr("ملغاة"),
};
const RESPONSIBLE_LABEL: Record<string, string> = {
  owner: tr("المالك"), hr: tr("الموارد البشرية"), manager: tr("المدير المباشر"), employee: tr("الموظف"),
};

interface EmployeeRow { id: string; name: string; joining_date: string; department: string }
interface LeaveRow {
  id: string; employee_id: string; leave_type: string; start_date: string;
  end_date: string; days: number; status: string; reason: string | null;
}
interface DocRow { id: string; employee_id: string; title: string; expiry_date: string | null }
interface TaskRow {
  id: string; employee_id: string; title: string; responsible: string;
  due_date: string | null; status: string;
}

/* الجداول الجديدة ليست في أنواع Supabase المولدة بعد، فنستخدم عميلاً غير مقيد بالأنواع. */
type LooseClient = {
  from: (table: string) => {
    select: (cols: string) => {
      order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
    insert: (values: Record<string, unknown> | Record<string, unknown>[]) => Promise<{ error: { message: string } | null }>;
    update: (values: Record<string, unknown>) => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
const db = supabase as unknown as LooseClient;
const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });

export default function HRAutomation() {
  const { toast } = useToast();
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [employeeId, setEmployeeId] = useState("");
  const [leaveType, setLeaveType] = useState("annual");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [emp, lv, dc, tk] = await Promise.all([
        db.from("employees").select("id,name,joining_date,department").order("name", { ascending: true }),
        db.from("leave_requests").select("*").order("start_date", { ascending: false }),
        db.from("employee_documents").select("*").order("expiry_date", { ascending: true }),
        db.from("onboarding_tasks").select("*").order("due_date", { ascending: true }),
      ]);
      if (emp.data) setEmployees(emp.data as EmployeeRow[]);
      if (lv.error || dc.error || tk.error) {
        setTablesMissing(true);
      } else {
        setTablesMissing(false);
        setLeaves((lv.data ?? []) as LeaveRow[]);
        setDocs((dc.data ?? []) as DocRow[]);
        setTasks((tk.data ?? []) as TaskRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const empName = useCallback(
    (id: string) => employees.find((e) => e.id === id)?.name ?? tr("موظف"),
    [employees],
  );

  const upcomingLeaves = useMemo(
    () => leaves.filter((l) => l.status === "approved" && l.end_date >= today),
    [leaves, today],
  );
  const alerts = useMemo(() => expiryAlerts(docs, 90), [docs]);
  const openTasks = useMemo(() => tasks.filter((t) => t.status === "open"), [tasks]);
  const selectedEmployee = employees.find((e) => e.id === employeeId);
  const selectedBalance = selectedEmployee
    ? leaveBalance(selectedEmployee.joining_date, leaves, selectedEmployee.id)
    : null;
  const requestedDays = inclusiveDays(startDate, endDate);

  const submitLeave = async () => {
    if (!employeeId || requestedDays <= 0) {
      toast({ title: tr("أكمل البيانات"), description: tr("اختر الموظف وتواريخ صحيحة."), variant: "destructive" });
      return;
    }
    if (leaveType === "annual" && selectedBalance && requestedDays > selectedBalance.remaining) {
      toast({
        title: tr("الطلب فوق الرصيد"),
        description: tr("المتبقي {0} يوم والمطلوب {1} يوم.", fmt(selectedBalance.remaining), fmt(requestedDays)),
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    const { error } = await db.from("leave_requests").insert({
      company_id: await fetchCurrentCompanyId(),
      employee_id: employeeId, leave_type: leaveType,
      start_date: startDate, end_date: endDate, days: requestedDays,
      reason: reason || null,
    });
    setSaving(false);
    if (error) {
      toast({ title: tr("تعذر حفظ الطلب"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("سُجّل طلب الإجازة"), description: tr("بانتظار اعتماد المدير.") });
    setReason("");
    void load();
  };

  const decideLeave = async (leave: LeaveRow, status: "approved" | "rejected") => {
    const { data } = await db.auth.getUser();
    const { error } = await db.from("leave_requests").update({
      status, approved_by: data.user?.id ?? null, approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", leave.id);
    if (error) {
      toast({ title: tr("تعذر تحديث الطلب"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: status === "approved" ? tr("اعتُمدت الإجازة") : tr("رُفض الطلب") });
    void load();
  };

  const seedTasks = async () => {
    if (!selectedEmployee) return;
    // منع التكرار: لا ننشئ إلا المهام غير الموجودة لهذا الموظف.
    const existing = new Set(tasks.filter((t) => t.employee_id === selectedEmployee.id).map((t) => t.title));
    const missing = defaultOnboardingTasks().filter((t) => !existing.has(t.title));
    if (missing.length === 0) {
      toast({ title: tr("مهام التهيئة موجودة بالفعل"), description: tr("لن تُكرَّر المهام لهذا الموظف.") });
      return;
    }
    setSaving(true);
    const companyId = await fetchCurrentCompanyId();
    const rows = missing.map((t) => ({
      company_id: companyId,
      employee_id: selectedEmployee.id,
      title: t.title,
      responsible: t.responsible,
      due_date: dueDateFrom(selectedEmployee.joining_date, t.dueInDays),
    }));
    const { error } = await db.from("onboarding_tasks").insert(rows);
    setSaving(false);
    if (error) {
      toast({ title: tr("تعذر إنشاء المهام"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("أُنشئت مهام التهيئة"), description: tr("{0} مهام للموظف {1}.", rows.length, selectedEmployee.name) });
    void load();
  };

  const completeTask = async (task: TaskRow) => {
    const { error } = await db.from("onboarding_tasks").update({
      status: "done", done_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", task.id);
    if (error) {
      toast({ title: tr("تعذر تحديث المهمة"), description: error.message, variant: "destructive" });
      return;
    }
    void load();
  };

  if (loading) return <p className="text-sm text-muted-foreground">{tr("جارٍ تحميل الموارد البشرية المؤتمتة…")}</p>;

  return (
    <div className="space-y-4">
      {tablesMissing && (
        <Alert>
          <AlertTitle>{tr("جداول الأتمتة غير مطبقة بعد")}</AlertTitle>
          <AlertDescription>
            {' '}{tr("طبّق هجرة supabase/migrations/20261226040000_hr_automation_phase1.sql على قاعدة البيانات ثم حدّث الصفحة.")}{' '}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: tr("عدد الموظفين"), value: fmt(employees.length) },
          { label: tr("إجازات معتمدة قادمة"), value: fmt(upcomingLeaves.length) },
          { label: tr("مستندات تنتهي خلال 90 يوماً"), value: fmt(alerts.length) },
          { label: tr("مهام تهيئة مفتوحة"), value: fmt(openTasks.length) },
        ].map((kpi) => (
          <Card key={kpi.label}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{kpi.label}</CardTitle></CardHeader>
            <CardContent><p className="text-xl font-bold">{kpi.value}</p></CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>{tr("طلب إجازة ورصيد الموظف")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label>{tr("الموظف")}</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
              >
                <option value="">{tr("اختر موظفاً")}</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{tr("نوع الإجازة")}</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value)}
              >
                {Object.entries(LEAVE_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{tr("من")}</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{tr("إلى")}</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          {selectedBalance && (
            <p className="text-sm text-muted-foreground">
              {' '}{tr("خدمة")}{' '}{fmt(selectedBalance.years)} {' '}{tr("سنة — المستحق")}{' '}{fmt(selectedBalance.accrued)} {' '}{tr("يوم،\n              المستخدم")}{' '}{fmt(selectedBalance.used)}{tr("، المتبقي")}{' '}{fmt(selectedBalance.remaining)} {' '}{tr("يوم.\n              الطلب الحالي")}{' '}{fmt(requestedDays)} {' '}{tr("يوم.")}{' '}</p>
          )}
          <div className="space-y-1">
            <Label>{tr("السبب (اختياري)")}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("سبب الإجازة")} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={submitLeave} disabled={saving || tablesMissing}>{tr("تسجيل طلب الإجازة")}</Button>
            <Button variant="outline" onClick={seedTasks} disabled={saving || tablesMissing || !employeeId}>
              {' '}{tr("إنشاء مهام تهيئة للموظف")}{' '}</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("طلبات الإجازة")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {leaves.length === 0 && <p className="text-sm text-muted-foreground">{tr("لا طلبات بعد.")}</p>}
          {leaves.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
              <div className="text-sm">
                <span className="font-medium">{empName(l.employee_id)}</span>
                {" — "}{LEAVE_TYPES[l.leave_type] ?? l.leave_type}
                {" — "}<DateText value={l.start_date} /> {' '}{tr("إلى")}{' '}<DateText value={l.end_date} /> ({fmt(l.days)} {' '}{tr("يوم)")}{' '}</div>
              <div className="flex items-center gap-2">
                <Badge variant={l.status === "approved" ? "default" : l.status === "rejected" ? "destructive" : "secondary"}>
                  {STATUS_LABEL[l.status] ?? l.status}
                </Badge>
                {l.status === "pending" && l.leave_type === "annual" && (() => {
                  const emp = employees.find((e) => e.id === l.employee_id);
                  if (!emp) return null;
                  const bal = leaveBalance(emp.joining_date, leaves, emp.id);
                  return (
                    <span className="text-[12px] text-muted-foreground">
                      {tr("الرصيد")}: {tr("قبل")} <bdi className="bidi-num">{fmt(bal.remaining)}</bdi>
                      {" ← "}{tr("بعد")} <bdi className="bidi-num">{fmt(bal.remaining - l.days)}</bdi> {tr("يوم")}
                    </span>
                  );
                })()}
                {l.status === "pending" && (
                  <>
                    <Button size="sm" onClick={() => decideLeave(l, "approved")}>{tr("اعتماد")}</Button>
                    <Button size="sm" variant="outline" onClick={() => decideLeave(l, "rejected")}>{tr("رفض")}</Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{tr("تنبيهات انتهاء المستندات")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {alerts.length === 0 && <p className="text-sm text-muted-foreground">{tr("لا مستندات تنتهي خلال 90 يوماً.")}</p>}
            {alerts.map((a) => (
              <div key={a.item.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                <span>{empName(a.item.employee_id)} — {a.item.title}</span>
                <Badge variant={a.level === "soon" ? "secondary" : "destructive"}>
                  {a.daysLeft < 0 ? tr("منتهٍ منذ {0} يوم", fmt(-a.daysLeft)) : `${tr(a.daysLeft <= 30 ? "خلال 30 يوماً" : a.daysLeft <= 60 ? "خلال 60 يوماً" : "خلال 90 يوماً")} — ${tr("متبقٍ {0} يوم", fmt(a.daysLeft))}`}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{tr("مهام التهيئة")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {tasks.length === 0 && <p className="text-sm text-muted-foreground">{tr("لا مهام بعد. اختر موظفاً وأنشئ مهامه.")}</p>}
            {tasks.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                <div>
                  <span className="font-medium">{t.title}</span>
                  <span className="text-muted-foreground">
                    {" — "}{empName(t.employee_id)} — {RESPONSIBLE_LABEL[t.responsible] ?? t.responsible}
                    {t.due_date ? tr(" — يستحق {0}", t.due_date) : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={t.status === "done" ? "default" : "secondary"}>{STATUS_LABEL[t.status] ?? t.status}</Badge>
                  {t.status === "open" && (
                    <Button size="sm" variant="outline" onClick={() => completeTask(t)}>{tr("إنجاز")}</Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
