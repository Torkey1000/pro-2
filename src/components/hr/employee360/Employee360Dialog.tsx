import { t as tr, Bi, formatCurrency, formatDate, formatNumber, toLatinDigits, DateText } from "../../../i18n";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle, Briefcase, CalendarDays, ClipboardList, FileText, History,
  Landmark, RefreshCw, ScrollText, Star, User, Wallet, type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db, num, str, type Row } from "@/lib/ops";
import { documentStatus, renewalGuide, type UnifiedDocument } from "@/components/documents/calc";
import DocumentDetailDialog, { DocumentStatusBadge } from "@/components/documents/DocumentDetailDialog";
import { daysLeftText } from "@/components/documents/shared";
import { buildEmployee360, type Employee360Sources } from "./calc";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { logAudit } from "@/lib/audit";
import { expiryBucket, EXPIRY_BUCKET_LABEL } from "@/lib/display";

const SOURCES: { key: keyof Employee360Sources; table: string }[] = [
  { key: "employeeDocuments", table: "employee_documents" },
  { key: "salaryStructures", table: "employee_salary_structures" },
  { key: "payrollLines", table: "payroll_lines" },
  { key: "payrollRuns", table: "payroll_runs" },
  { key: "salaryRecords", table: "salary_records" },
  { key: "eosCalculations", table: "end_of_service_calculations" },
  { key: "onboardingTasks", table: "onboarding_tasks" },
  { key: "projectTasks", table: "project_tasks" },
  { key: "projects", table: "projects" },
  { key: "attendanceRecords", table: "attendance_records" },
  { key: "attendanceSummaries", table: "attendance_monthly_summaries" },
  { key: "leaveRequests", table: "leave_requests" },
];

const STATUS_LABEL: Record<string, string> = {
  pending: "قيد الانتظار", approved: "معتمد", rejected: "مرفوض", paid: "مدفوع",
  draft: "مسودة", open: "مفتوحة", done: "منجزة", completed: "مكتمل", cancelled: "ملغي",
  active: "نشط", present: "حاضر", absent: "غائب", leave: "إجازة", holiday: "عطلة رسمية",
  weekend: "عطلة أسبوعية", incomplete: "غير مكتمل", locked: "مقفل",
  "full-time": "دوام كامل", "part-time": "دوام جزئي", contract: "عقد مؤقت",
  saudi: "سعودي", expat: "وافد",
  annual: "سنوية", sick: "مرضية", marriage: "زواج", birth: "ولادة",
  bereavement: "وفاة", hajj: "حج", unpaid: "بدون راتب", other: "أخرى",
  resignation: "استقالة", termination: "إنهاء خدمة", contract_end: "انتهاء عقد",
  retirement: "تقاعد", death: "وفاة",
  owner: "المالك", hr: "الموارد البشرية", manager: "المدير", employee: "الموظف",
  inactive: "غير نشط", terminated: "منتهية خدمته", resigned: "مستقيل",
  suspended: "موقوف", on_leave: "في إجازة", probation: "تحت التجربة",
  issued: "مصدرة", partially_paid: "مدفوعة جزئياً", overdue: "متأخرة",
  in_progress: "قيد التنفيذ", todo: "لم تبدأ", not_started: "لم تبدأ",
  under_review: "قيد المراجعة", submitted: "مقدم", returned: "معاد",
  late: "متأخر", early_leave: "انصراف مبكر", remote: "عن بعد",
  fixed: "ثابت", variable: "متغير", percentage: "نسبة مئوية",
};
const label = (v: string) => (v ? (STATUS_LABEL[v] ? tr(STATUS_LABEL[v]) : tr("حالة غير معروفة")) : "—");
const money = (n: number) => formatCurrency(n);
const day = (v: unknown) => {
  const s = str(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? formatDate(s) : "—";
};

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

function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed bg-muted/30 px-3 py-5 text-center">
      <Icon className="h-5 w-5 text-muted-foreground/70" />
      <p className="text-[13px] text-muted-foreground">{text}</p>
    </div>
  );
}

function Block({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2 rounded-md border p-3">
      <h3 className="flex items-center gap-2 text-[14px] font-bold">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <Bi ar={title} />
      </h3>
      <div className="text-[13px]">{children}</div>
    </section>
  );
}

function RowLine({ label: l, value, ltr = false }: { label: ReactNode; value: ReactNode; ltr?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <span className="shrink-0 text-muted-foreground">{typeof l === "string" ? <Bi ar={l} /> : l}</span>
      <span dir={ltr ? "ltr" : undefined} className="min-w-0 break-words text-end font-medium tabular-nums">{value}</span>
    </div>
  );
}

const notRecorded = <span className="font-normal text-muted-foreground">{tr("غير مسجل في البيانات")}</span>;


const EDIT_FIELDS: { key: string; label: string; type: string }[] = [
  { key: "email", label: "البريد الإلكتروني", type: "email" },
  { key: "phone", label: "الجوال", type: "tel" },
  { key: "iqama_expiry", label: "انتهاء الإقامة", type: "date" },
  { key: "passport_expiry", label: "انتهاء الجواز", type: "date" },
  { key: "contract_end_date", label: "نهاية العقد", type: "date" },
];

/** بطاقة ملف موظف قابلة للتحرير منفردة (نمط SAP): معاينة قبل/بعد ثم حفظ وتدقيق. */
function EditableCard({ employee, today }: { employee: Row; today: string }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const initial = () => Object.fromEntries(EDIT_FIELDS.map((f) => [f.key, str(employee[f.key]).slice(0, f.type === "date" ? 10 : undefined)]));
  const [vals, setVals] = useState<Record<string, string>>(initial);
  const changes = EDIT_FIELDS.filter((f) => (vals[f.key] ?? "") !== (initial()[f.key] ?? ""));
  async function save() {
    if (!changes.length) { setEditing(false); return; }
    setSaving(true);
    const body: Row = {};
    changes.forEach((f) => { body[f.key] = vals[f.key] || null; });
    const res = await db.from("employees").update(body).eq("id", str(employee.id));
    setSaving(false);
    if (res.error) { toast({ title: tr("فشل حفظ البطاقة"), description: res.error.message, variant: "destructive" }); return; }
    await logAudit("الموارد البشرية", "employees", "تعديل بطاقة موظف",
      `${str(employee.name)}: ${changes.map((f) => `${f.label} ${initial()[f.key] || "—"} ← ${vals[f.key] || "—"}`).join("؛ ")}`);
    toast({ title: tr("حُفظت البطاقة وسُجلت في التدقيق") });
    setEditing(false);
  }
  return (
    <Block title="التواصل والانتهاءات" icon={CalendarDays}>
      <div className="mb-2 flex justify-end">
        {!editing
          ? <Button size="sm" variant="outline" onClick={() => { setVals(initial()); setEditing(true); }}>{tr("تعديل البطاقة")}</Button>
          : <div className="flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setEditing(false)}>{tr("إلغاء")}</Button>
              <Button size="sm" disabled={saving || !changes.length} onClick={() => void save()}>{tr("حفظ البطاقة")}</Button>
            </div>}
      </div>
      {EDIT_FIELDS.map((f) => {
        const b = f.type === "date" ? expiryBucket(vals[f.key], today) : null;
        return editing ? (
          <div key={f.key} className="ds-field py-1">
            <Label>{tr(f.label)}</Label>
            <Input type={f.type} value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          </div>
        ) : (
          <RowLine key={f.key} label={f.label} ltr={f.type !== "date"}
            value={<span className="inline-flex flex-wrap items-center gap-1.5">
              {vals[f.key] ? (f.type === "date" ? <DateText value={vals[f.key]} /> : toLatinDigits(vals[f.key])) : notRecorded}
              {b && b.bucket !== "ok" && b.bucket !== "none" && (
                <Badge variant={b.bucket === "expired" || b.bucket === "d30" ? "destructive" : "secondary"}>
                  {tr(EXPIRY_BUCKET_LABEL[b.bucket])}
                </Badge>)}
            </span>} />
        );
      })}
      {editing && (
        <div className="mt-2 rounded-md border border-dashed p-2.5 text-[12px]">
          <p className="font-semibold">{tr("معاينة قبل الحفظ")}</p>
          {changes.length === 0 ? <p className="text-muted-foreground">{tr("لا تغييرات")}</p>
            : changes.map((f) => (
              <p key={f.key}>{tr(f.label)}: {tr("قبل")} <bdi className="bidi-num">{initial()[f.key] || "—"}</bdi>
                {" ← "}{tr("بعد")} <bdi className="bidi-num">{vals[f.key] || "—"}</bdi></p>
            ))}
        </div>
      )}
    </Block>
  );
}

/** ملف موظف شامل 360 من قائمة الموظفين: كل قسم من مصدره الحقيقي،
    والفشل خطأ صريح في قسمه، والفراغ حالة مصممة بلا بيانات مخترعة. */
export default function Employee360Dialog({ employee, onClose }: {
  employee: Row | null; onClose: () => void;
}) {
  const [sources, setSources] = useState<Employee360Sources | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Employee360Sources, string>>>({});
  const [loading, setLoading] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<UnifiedDocument | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const employeeId = employee ? str(employee.id) : "";

  const load = useCallback(async () => {
    if (!employeeId) return;
    setLoading(true);
    const results = await Promise.all(SOURCES.map((s) => db.from(s.table).select("*")));
    const next = {} as Employee360Sources;
    const errs: typeof errors = {};
    SOURCES.forEach((s, i) => {
      const res = results[i] as { data: Row[] | null; error: { message: string } | null };
      if (res.error) { next[s.key] = null; errs[s.key] = res.error.message; }
      else next[s.key] = res.data ?? [];
    });
    setSources(next);
    setErrors(errs);
    setLoading(false);
  }, [employeeId]);

  useEffect(() => { if (employee) void load(); }, [employee, load]);

  const model = useMemo(
    () => (employee && sources ? buildEmployee360(employee, sources, today) : null),
    [employee, sources, today],
  );

  if (!employee) return null;
  const err = (...keys: (keyof Employee360Sources)[]) => keys.map((k) => errors[k]).find(Boolean);

  const docRow = (doc: UnifiedDocument) => {
    const { status, daysLeft } = documentStatus(doc.expiryDate, today);
    return (
      <button key={doc.id} type="button" onClick={() => setSelectedDoc(doc)}
        className="flex w-full flex-wrap items-center gap-2 rounded-md border px-2.5 py-2 text-start transition-colors hover:bg-accent/60">
        <FileText className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{toLatinDigits(doc.title)}</span>
          <span className="block text-[11px] text-muted-foreground">
            {tr(renewalGuide(doc.kind).typeLabel)}
            {doc.expiryDate ? <> — {tr("ينتهي")} <DateText value={doc.expiryDate} /> — {daysLeftText(daysLeft)}</> : ` — ${tr("بلا تاريخ انتهاء مسجل")}`}
          </span>
        </span>
        <DocumentStatusBadge status={status} />
      </button>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[94vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2.5 min-w-0 pe-12 text-start">
            {str(employee.photo_url) && (
              <img src={str(employee.photo_url)} alt="" className="h-10 w-10 rounded-full object-cover" />
            )}
            <span className="min-w-0 break-words">{toLatinDigits(str(employee.name) || tr("غير محدد"))}</span>
            <Badge variant="secondary" className="shrink-0">{tr("ملف الموظف 360")}</Badge>
            {str(employee.employee_type) && <Badge variant="outline">{label(str(employee.employee_type))}</Badge>}
          </DialogTitle>
          <DialogDescription className="text-start">
            {[str(employee.position), str(employee.department), str(employee.branch)]
              .filter(Boolean).map(toLatinDigits).join(" — ") || tr("بيانات وظيفية غير مكتملة")}
            {model && ` — ${tr("خدمة {0} سنة", formatNumber(model.serviceYears, { maximumFractionDigits: 2 }))}`}
          </DialogDescription>
        </DialogHeader>

        {loading || !model ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" /><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <Tabs defaultValue="overview" className="space-y-3">
            <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
              <TabsTrigger value="overview" className="flex-1">{tr("نظرة شاملة")}</TabsTrigger>
              <TabsTrigger value="documents" className="flex-1">{tr("المستندات")}</TabsTrigger>
              <TabsTrigger value="salary" className="flex-1">{tr("الراتب ونهاية الخدمة")}</TabsTrigger>
              <TabsTrigger value="work" className="flex-1">{tr("المهام والمشاريع")}</TabsTrigger>
              <TabsTrigger value="attendance" className="flex-1">{tr("الحضور والإجازات")}</TabsTrigger>
              <TabsTrigger value="contracts" className="flex-1">{tr("العقود والتقييمات")}</TabsTrigger>
              <TabsTrigger value="timeline" className="flex-1">{tr("السجل الزمني")}</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="grid gap-3 md:grid-cols-2">
              <Block title="البيانات الشخصية" icon={User}>
                <RowLine label="رقم الهوية أو الإقامة" value={str(employee.identity_number) ? toLatinDigits(str(employee.identity_number)) : notRecorded} ltr />
                <RowLine label="الجنسية" value={str(employee.nationality) ? toLatinDigits(str(employee.nationality)) : notRecorded} />
                <RowLine label="تاريخ الميلاد" value={<DateText value={str(employee.birth_date).slice(0, 10)} />} />
                <RowLine label="العمر" value={model.age === null ? notRecorded : tr("{0} سنة", formatNumber(model.age))} />
                <RowLine label="البريد الإلكتروني" value={str(employee.email) ? toLatinDigits(str(employee.email)) : notRecorded} ltr />
                <RowLine label="الجوال" value={str(employee.phone) ? toLatinDigits(str(employee.phone)) : notRecorded} ltr />
              </Block>
              <EditableCard employee={employee} today={today} />
              <Block title="البيانات الوظيفية" icon={Briefcase}>
                <RowLine label="المنصب" value={str(employee.position) ? toLatinDigits(str(employee.position)) : notRecorded} />
                <RowLine label="القسم" value={str(employee.department) ? toLatinDigits(str(employee.department)) : notRecorded} />
                <RowLine label="الفرع" value={str(employee.branch) ? toLatinDigits(str(employee.branch)) : notRecorded} />
                <RowLine label="الرقم الوظيفي" value={str(employee.employment_number) ? toLatinDigits(str(employee.employment_number)) : notRecorded} ltr />
                <RowLine label="نوع العقد" value={label(str(employee.contract_type))} />
                <RowLine label="تاريخ الالتحاق" value={<DateText value={str(employee.joining_date).slice(0, 10)} />} />
                <RowLine label="سنوات الخدمة" value={formatNumber(model.serviceYears, { maximumFractionDigits: 2 })} />
                <RowLine label="الراتب المسجل" value={money(num(employee.salary))} />
              </Block>
              <Block title="الوصف الوظيفي" icon={ScrollText}>
                {model.jobDescription
                  ? <p className="whitespace-pre-wrap">{toLatinDigits(model.jobDescription)}</p>
                  : <Empty icon={ScrollText} text={tr("لا وصف وظيفي مسجلاً لهذا الموظف في البيانات الحالية.")} />}
              </Block>
              <Block title="المهارات والمؤهلات" icon={Star}>
                {model.skills.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {model.skills.map((s) => <Badge key={s} variant="secondary">{toLatinDigits(s)}</Badge>)}
                  </div>
                ) : <Empty icon={Star} text={tr("لا مهارات أو مؤهلات مسجلة لهذا الموظف في البيانات الحالية.")} />}
              </Block>
            </TabsContent>

            <TabsContent value="documents" className="space-y-3">
              <Block title="مستندات الموظف وصلاحيتها" icon={FileText}>
                {model.documents === null
                  ? <SectionError message={err("employeeDocuments") ?? ""} onRetry={() => void load()} />
                  : model.documents.length === 0
                    ? <Empty icon={FileText} text={tr("لا مستندات مسجلة لهذا الموظف بعد.")} />
                    : <div className="space-y-1.5">{model.documents.map(docRow)}</div>}
                <p className="mt-2 text-[12px] text-muted-foreground">{tr("افتح أي مستند لتفاصيله الكاملة وطريقة تجديده وإنشاء مهمة وتنبيه.")}</p>
              </Block>
            </TabsContent>

            <TabsContent value="salary" className="grid gap-3 md:grid-cols-2">
              <Block title="هيكل الراتب" icon={Wallet}>
                {err("salaryStructures") && (
                  <p className="mb-2 text-[12px] text-destructive">
                    {tr("تعذر تحميل هياكل الرواتب، فالمعروض من صف الموظف نفسه.")} <span dir="ltr">{toLatinDigits(err("salaryStructures") ?? "")}</span>
                  </p>
                )}
                <p className="mb-1 text-[12px] text-muted-foreground">
                  {model.salary.source === "structure"
                    ? tr("من هيكل راتب سارٍ منذ {0}", model.salary.effectiveFrom ? formatDate(model.salary.effectiveFrom) : "—")
                    : tr("من حقول الراتب في صف الموظف (لا هيكل راتب مسجل)")}
                </p>
                {model.salary.components.map((c) => (
                  <RowLine key={c.label} label={c.label} value={money(c.amount)} />
                ))}
                <RowLine label="إجمالي الهيكل الشهري" value={money(model.salary.total)} />
                <RowLine label="الراتب المسجل في ملف الموظف" value={money(model.salary.recordedSalary)} />
                {model.salary.difference !== 0 && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-yellow-700">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {tr("فرق بين الهيكل والراتب المسجل: {0}", money(model.salary.difference))}
                  </p>
                )}
                <RowLine label="حسم التأمينات من الموظف" value={money(model.salary.employeeGosi)} />
                <RowLine label="حصة الشركة في التأمينات" value={money(model.salary.companyGosi)} />
                <RowLine label="تكلفة التأمين الطبي" value={money(model.salary.medicalCost)} />
                <RowLine label="البنك" value={model.salary.bankName ? toLatinDigits(model.salary.bankName) : notRecorded} />
                <RowLine label="الآيبان" value={model.salary.iban ? toLatinDigits(model.salary.iban) : notRecorded} ltr />
                <RowLine label="رقم التأمينات" value={model.salary.gosiNumber ? toLatinDigits(model.salary.gosiNumber) : notRecorded} ltr />
              </Block>

              <Block title="مسيرات الرواتب" icon={Landmark}>
                {model.payroll === null
                  ? <SectionError message={err("payrollLines") ?? ""} onRetry={() => void load()} />
                  : model.payroll.lines.length === 0
                    ? <Empty icon={Landmark} text={tr("لا بنود مسيرات رواتب لهذا الموظف بعد.")} />
                    : (
                      <div className="space-y-1.5">
                        {model.payroll.runsFailed && (
                          <p className="text-[12px] text-destructive">{tr("تعذر تحميل مسيرات الرواتب، فالفترة والحالة غير معروفة للبنود التالية.")}</p>
                        )}
                        {model.payroll.lines.slice(0, 12).map((l) => (
                          <div key={l.id} className="flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5">
                            <span dir="ltr" className="font-semibold tabular-nums">{l.period || "—"}</span>
                            <Badge variant="outline">{label(l.runStatus)}</Badge>
                            <span className="ms-auto tabular-nums">{tr("الصافي")}: {money(l.net)}</span>
                            <span className="w-full text-[11px] text-muted-foreground">
                              {tr("الإجمالي {0} — الحسميات {1} — تأمينات الموظف {2}", money(l.gross), money(l.deductions), money(l.gosiEmployee))}
                              {l.paidAt ? ` — ${tr("دفع في {0}", formatDate(l.paidAt))}` : ""}
                            </span>
                          </div>
                        ))}
                        <RowLine label="مجموع الصافي المدفوع في المسيرات" value={money(model.payroll.totalNetPaid)} />
                      </div>
                    )}
                {model.legacySalaryRecords === null
                  ? <p className="mt-2 text-[12px] text-destructive">{tr("تعذر تحميل سجلات الرواتب القديمة.")}</p>
                  : model.legacySalaryRecords.length > 0 && (
                    <div className="mt-3 space-y-1">
                      <p className="font-semibold">{tr("سجلات رواتب مسجلة سابقاً")}</p>
                      {model.legacySalaryRecords.slice(0, 6).map((r) => (
                        <RowLine key={str(r.id)} label={day(r.payment_date)}
                          value={`${money(num(r.total_salary))} — ${label(str(r.status))}`} />
                      ))}
                    </div>
                  )}
              </Block>

              <Block title="نهاية الخدمة" icon={Landmark}>
                {model.eos === null
                  ? <SectionError message={err("eosCalculations") ?? ""} onRetry={() => void load()} />
                  : (
                    <div className="space-y-2">
                      <RowLine label="تقدير المكافأة كاملة حتى اليوم" value={money(model.eos.estimate.fullPayable)} />
                      <RowLine label="تقديرها عند الاستقالة حتى اليوم" value={money(model.eos.estimate.resignationPayable)} />
                      <p className="text-[12px] text-muted-foreground">
                        {tr("تقدير محسوب من أجر شهري {0} وخدمة {1} سنة، وليس حساباً معتمداً أو مستحقاً حالياً.",
                          money(model.eos.estimate.wage), formatNumber(model.eos.estimate.years, { maximumFractionDigits: 2 }))}
                      </p>
                      {model.eos.calculations.length === 0
                        ? <Empty icon={Landmark} text={tr("لا حسابات نهاية خدمة مسجلة لهذا الموظف.")} />
                        : model.eos.calculations.map((c) => (
                          <div key={str(c.id)} className="rounded-md border px-2.5 py-1.5">
                            <span className="font-medium">{label(str(c.reason))} — {day(c.end_date)}</span>
                            <Badge variant="outline" className="ms-2">{label(str(c.status))}</Badge>
                            <span className="block text-[12px] text-muted-foreground">
                              {tr("المستحق {0} من مكافأة كاملة {1}", money(num(c.payable)), money(num(c.full_award)))}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
              </Block>
            </TabsContent>

            <TabsContent value="work" className="grid gap-3 md:grid-cols-2">
              <Block title="المهام والأعمال" icon={ClipboardList}>
                {model.tasks === null
                  ? <SectionError message={err("onboardingTasks", "projectTasks") ?? ""} onRetry={() => void load()} />
                  : (
                    <div className="space-y-1.5">
                      {model.tasks.partialFailure && (
                        <p className="text-[12px] text-destructive">{tr("تعذر تحميل أحد مصدري المهام، فالقائمة قد تكون ناقصة.")}</p>
                      )}
                      {model.tasks.items.length === 0
                        ? <Empty icon={ClipboardList} text={tr("لا مهام تهيئة أو مهام مشاريع مسندة لهذا الموظف.")} />
                        : model.tasks.items.map((t) => (
                          <div key={`${t.source}:${t.id}`} className="rounded-md border px-2.5 py-1.5">
                            <span className="font-medium">{toLatinDigits(t.title)}</span>
                            <Badge variant="outline" className="ms-2">{label(t.status)}</Badge>
                            <span className="block text-[11px] text-muted-foreground">
                              {t.source === "onboarding" ? tr("مهمة تهيئة") : tr("مهمة مشروع")}
                              {t.responsible ? ` — ${tr("المسؤول")}: ${label(t.responsible)}` : ""}
                              {t.dueDate ? ` — ${tr("الاستحقاق {0}", formatDate(t.dueDate))}` : ""}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
              </Block>
              <Block title="المشاريع" icon={Briefcase}>
                {model.projects === null
                  ? <SectionError message={err("projects") ?? ""} onRetry={() => void load()} />
                  : model.projects.length === 0
                    ? <Empty icon={Briefcase} text={tr("لا مشاريع مرتبطة بهذا الموظف كمدير أو عضو فريق أو صاحب مهام.")} />
                    : (
                      <div className="space-y-1.5">
                        {model.projects.map((p) => (
                          <div key={p.id} className="rounded-md border px-2.5 py-1.5">
                            <span className="font-medium">{toLatinDigits(p.title)}</span>
                            <Badge variant="outline" className="ms-2">{label(p.status)}</Badge>
                            <Badge variant="secondary" className="ms-1">{tr(p.role)}</Badge>
                            <span className="block text-[11px] text-muted-foreground">
                              {p.startDate ? <DateText value={p.startDate} /> : "—"}
                              {p.endDate ? <> — <DateText value={p.endDate} /></> : ""}
                              {p.progress !== null ? ` — ${tr("التقدم {0}%", formatNumber(p.progress))}` : ""}
                              {` — ${tr("مهام مفتوحة مسندة إليه: {0}", formatNumber(p.openTasks))}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
              </Block>
            </TabsContent>

            <TabsContent value="attendance" className="grid gap-3 md:grid-cols-2">
              <Block title="الحضور والانصراف" icon={CalendarDays}>
                {model.attendance === null
                  ? <SectionError message={err("attendanceRecords", "attendanceSummaries") ?? ""} onRetry={() => void load()} />
                  : (
                    <div className="space-y-2">
                      {model.attendance.partialFailure && (
                        <p className="text-[12px] text-destructive">{tr("تعذر تحميل أحد مصدري الحضور، فالمعروض جزئي.")}</p>
                      )}
                      <p className="font-semibold">{tr("الشهر الحالي من السجلات المسجلة")}</p>
                      <RowLine label="أيام مسجلة" value={formatNumber(model.attendance.currentMonth.recordedDays)} />
                      <RowLine label="حاضر" value={formatNumber(model.attendance.currentMonth.present)} />
                      <RowLine label="غائب" value={formatNumber(model.attendance.currentMonth.absent)} />
                      <RowLine label="إجازة" value={formatNumber(model.attendance.currentMonth.leave)} />
                      <RowLine label="دقائق التأخير" value={formatNumber(model.attendance.currentMonth.lateMinutes)} />
                      <RowLine label="دقائق العمل الإضافي" value={formatNumber(model.attendance.currentMonth.overtimeMinutes)} />
                      <p className="font-semibold">{tr("الملخصات الشهرية المسجلة")}</p>
                      {model.attendance.summaries.length === 0
                        ? <Empty icon={CalendarDays} text={tr("لا ملخصات حضور شهرية مسجلة لهذا الموظف بعد.")} />
                        : model.attendance.summaries.slice(0, 6).map((s) => (
                          <RowLine key={str(s.id)}
                            label={`${formatNumber(num(s.period_year), { useGrouping: false })}-${String(num(s.period_month)).padStart(2, "0")}`}
                            value={tr("حاضر {0} — غائب {1} — إجازة {2} — تأخير {3} دقيقة",
                              formatNumber(num(s.present_days)), formatNumber(num(s.absent_days)),
                              formatNumber(num(s.leave_days)), formatNumber(num(s.late_minutes)))} />
                        ))}
                      <p className="font-semibold">{tr("أحدث سجلات الحضور")}</p>
                      {model.attendance.records.length === 0
                        ? <Empty icon={CalendarDays} text={tr("لا سجلات حضور يومية لهذا الموظف بعد.")} />
                        : model.attendance.records.slice(0, 10).map((r) => (
                          <RowLine key={str(r.id)} label={day(r.work_date)}
                            value={`${label(str(r.status))}${str(r.check_in) ? ` — ${toLatinDigits(str(r.check_in).slice(0, 5))}` : ""}${str(r.check_out) ? ` / ${toLatinDigits(str(r.check_out).slice(0, 5))}` : ""}`} />
                        ))}
                    </div>
                  )}
              </Block>

              <Block title="الإجازات والأرصدة" icon={CalendarDays}>
                {model.leaves === null
                  ? <SectionError message={err("leaveRequests") ?? ""} onRetry={() => void load()} />
                  : (
                    <div className="space-y-2">
                      <RowLine label="رصيد الإجازة السنوية المستحق تراكمياً" value={tr("{0} يوم", formatNumber(model.leaves.balance.accrued, { maximumFractionDigits: 2 }))} />
                      <RowLine label="المستخدم المعتمد" value={tr("{0} يوم", formatNumber(model.leaves.balance.used, { maximumFractionDigits: 2 }))} />
                      <RowLine label="المتبقي التقديري" value={tr("{0} يوم", formatNumber(model.leaves.balance.remaining, { maximumFractionDigits: 2 }))} />
                      <RowLine label="طلبات قيد الانتظار" value={formatNumber(model.leaves.pending)} />
                      <p className="text-[12px] text-muted-foreground">
                        {tr("الرصيد محسوب من تاريخ الالتحاق والطلبات السنوية المعتمدة فقط.")}
                      </p>
                      {model.leaves.approvedByType.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {model.leaves.approvedByType.map((t) => (
                            <Badge key={t.type} variant="secondary">
                              {label(t.type)}: {formatNumber(t.days, { maximumFractionDigits: 2 })}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {model.leaves.requests.length === 0
                        ? <Empty icon={CalendarDays} text={tr("لا طلبات إجازة مسجلة لهذا الموظف بعد.")} />
                        : model.leaves.requests.slice(0, 10).map((r) => (
                          <div key={str(r.id)} className="rounded-md border px-2.5 py-1.5">
                            <span className="font-medium">{label(str(r.leave_type))}</span>
                            <Badge variant="outline" className="ms-2">{label(str(r.status))}</Badge>
                            <span className="block text-[11px] text-muted-foreground">
                              {day(r.start_date)} — {day(r.end_date)} — {tr("{0} يوم", formatNumber(num(r.days), { maximumFractionDigits: 2 }))}
                              {str(r.reason) ? ` — ${toLatinDigits(str(r.reason))}` : ""}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
              </Block>
            </TabsContent>

            <TabsContent value="contracts" className="grid gap-3 md:grid-cols-2">
              <Block title="العقود" icon={ScrollText}>
                <RowLine label="نوع العقد المسجل" value={label(str(employee.contract_type))} />
                <RowLine label="تاريخ الالتحاق" value={<DateText value={str(employee.joining_date).slice(0, 10)} />} />
                {model.contracts === null
                  ? <SectionError message={err("employeeDocuments") ?? ""} onRetry={() => void load()} />
                  : model.contracts.length === 0
                    ? <Empty icon={ScrollText} text={tr("لا مستند عقد مرفقاً في ملف هذا الموظف؛ نوع العقد أعلاه من صف الموظف فقط.")} />
                    : <div className="space-y-1.5">{model.contracts.map(docRow)}</div>}
              </Block>
              <Block title="التقييمات" icon={Star}>
                {model.evaluations === null
                  ? <Empty icon={Star} text={tr("لا مصدر تقييمات أداء في النظام بعد، فلا تقييمات معروضة لهذا الموظف.")} />
                  : model.evaluations.length === 0
                    ? <Empty icon={Star} text={tr("لا تقييمات مسجلة لهذا الموظف بعد.")} />
                    : model.evaluations.map((ev, i) => (
                      <RowLine key={str(ev.id) || i}
                        label={day(ev.date ?? ev.evaluated_at ?? ev.created_at)}
                        value={toLatinDigits(str(ev.title ?? ev.rating ?? ev.score ?? ev.result) || "—")} />
                    ))}
                {(model.tasks?.items ?? []).filter((t) => t.title.includes("تقييم")).length > 0 && (
                  <div className="mt-2 space-y-1">
                    <p className="font-semibold">{tr("مهام تقييم مجدولة")}</p>
                    {(model.tasks?.items ?? []).filter((t) => t.title.includes("تقييم")).map((t) => (
                      <RowLine key={t.id} label={t.dueDate ? <DateText value={t.dueDate} /> : "—"}
                        value={`${toLatinDigits(t.title)} — ${label(t.status)}`} />
                    ))}
                  </div>
                )}
              </Block>
            </TabsContent>

            <TabsContent value="timeline">
              <Block title="سجل الأحداث الزمني الموحد" icon={History}>
                {model.timeline.length === 0
                  ? <Empty icon={History} text={tr("لا أحداث مؤرخة مسجلة لهذا الموظف بعد.")} />
                  : (
                    <ol className="relative space-y-2 border-s ps-4">
                      {model.timeline.map((e, i) => (
                        <li key={`${e.date}:${e.kind}:${i}`} className="relative">
                          <span className="absolute -start-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" />
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold tabular-nums"><DateText value={e.date} /></span>
                            <Badge variant="secondary">{tr(e.label)}</Badge>
                            {e.upcoming && <Badge variant="outline">{tr("قادم")}</Badge>}
                          </span>
                          {e.detail && <span className="block text-[12px] text-muted-foreground">{toLatinDigits(e.detail)}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                <p className="mt-2 text-[12px] text-muted-foreground">
                  {tr("يجمع التعيين والإجازات والرواتب والمستندات والمهام والحضور ونهاية الخدمة من مصادرها، والأقسام المتعذرة لا تظهر أحداثها.")}
                </p>
              </Block>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
      <DocumentDetailDialog doc={selectedDoc} today={today} onClose={() => setSelectedDoc(null)} />
    </Dialog>
  );
}
