import { t as tr, Bi, formatNumber, DateText, toLatinDigits } from "../../i18n";
import { OWNER_LABEL, daysLeftText } from "./shared";
import { useState } from "react";
import {
  AlertTriangle, BellPlus, CalendarClock, ExternalLink, FileText, Paperclip, RefreshCw, UserCheck,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { db, type Row } from "@/lib/ops";
import {
  buildRenewalNotification, buildRenewalTask, documentStatus, renewalAlreadyCreated,
  renewalGuide, renewalStartBy, type DocumentStatus, type UnifiedDocument,
} from "./calc";

export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  if (status === "expired") return <Badge variant="destructive">{tr("منتهي")}</Badge>;
  if (status === "expires_today") return <Badge className="bg-red-500 hover:bg-red-500">{tr("ينتهي اليوم")}</Badge>;
  if (status === "soon") return <Badge variant="outline" className="border-yellow-600 text-yellow-700">{tr("قريب الانتهاء")}</Badge>;
  if (status === "no_expiry") return <Badge variant="outline">{tr("بلا تاريخ انتهاء مسجل")}</Badge>;
  return <Badge className="bg-green-600 hover:bg-green-600">{tr("ساري")}</Badge>;
}

function DetailRow({ label, value, ltr = false }: { label: string; value: React.ReactNode; ltr?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <span className="shrink-0 text-muted-foreground"><Bi ar={label} /></span>
      <span dir={ltr ? "ltr" : undefined} className="min-w-0 text-end font-medium tabular-nums">{value}</span>
    </div>
  );
}

const notRecorded = () => <span className="font-normal text-muted-foreground">{tr("غير مسجل في البيانات")}</span>;

/** تفاصيل أي مستند (شركة/موظف/شريك) مع طريقة التجديد وإنشاء مهمة وتنبيه. */
export default function DocumentDetailDialog({ doc, today, onClose }: {
  doc: UnifiedDocument | null; today: string; onClose: () => void;
}) {
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [opening, setOpening] = useState(false);
  if (!doc) return null;

  const guide = renewalGuide(doc.kind);
  const { status, daysLeft } = documentStatus(doc.expiryDate, today);
  const startBy = renewalStartBy(doc);
  const startDue = startBy !== "" && startBy <= today && status !== "expired";

  const openAttachment = async () => {
    if (!doc.attachment) return;
    if (doc.attachment.kind === "url") {
      window.open(doc.attachment.value, "_blank", "noopener,noreferrer");
      return;
    }
    setOpening(true);
    try {
      const { data, error } = await supabase.storage
        .from(doc.attachment.bucket)
        .createSignedUrl(doc.attachment.value, 3600);
      if (error || !data?.signedUrl) throw error ?? new Error("signed-url");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast({
        variant: "destructive", title: tr("تعذر فتح المرفق"),
        description: toLatinDigits(e instanceof Error ? e.message : String(e)),
      });
    } finally {
      setOpening(false);
    }
  };

  const createRenewal = async () => {
    setCreating(true);
    try {
      const { data: auth } = await db.auth.getUser();
      const userId = auth.user?.id ?? "";
      if (!userId) {
        toast({ variant: "destructive", title: tr("لا توجد جلسة مستخدم"), description: tr("سجل الدخول أولاً حتى تنشأ المهمة باسمك.") });
        return;
      }
      const [tasksRes, notifRes] = await Promise.all([
        db.from("project_tasks").select("description,status"),
        db.from("notifications").select("metadata,status"),
      ]);
      if (tasksRes.error || notifRes.error) {
        toast({
          variant: "destructive", title: tr("تعذر التحقق من مهام تجديد سابقة"),
          description: toLatinDigits(tasksRes.error?.message ?? notifRes.error?.message ?? ""),
        });
        return;
      }
      const already = renewalAlreadyCreated(doc, tasksRes.data as Row[], notifRes.data as Row[]);
      if (already.task && already.notification) {
        toast({ title: tr("مهمة التجديد والتنبيه موجودان مسبقاً"), description: tr("لم ينشأ تكرار لهذا المستند وتاريخ انتهائه.") });
        return;
      }
      const failures: string[] = [];
      if (!already.task) {
        const res = await db.from("project_tasks").insert({ ...buildRenewalTask(doc, today, userId), company_id: await fetchCurrentCompanyId() });
        if (res.error) failures.push(`${tr("المهمة")}: ${res.error.message}`);
      }
      if (!already.notification) {
        const res = await db.from("notifications").insert({ ...buildRenewalNotification(doc, today), company_id: await fetchCurrentCompanyId() });
        if (res.error) failures.push(`${tr("التنبيه")}: ${res.error.message}`);
      }
      if (failures.length) {
        toast({ variant: "destructive", title: tr("اكتمل الإنشاء جزئياً"), description: toLatinDigits(failures.join(" — ")) });
      } else {
        toast({
          title: tr("أنشئت مهمة التجديد والتنبيه"),
          description: tr("المهمة في جدول المهام العام والتنبيه في تنبيهات النظام، بموعد بدء التجديد المقترح."),
        });
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 min-w-0 pe-12 text-start">
            <FileText className="h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0">{toLatinDigits(doc.title)}</span>
            <DocumentStatusBadge status={status} />
          </DialogTitle>
          <DialogDescription className="flex flex-wrap gap-1.5 text-start">
            <Badge variant="secondary">{tr(OWNER_LABEL[doc.ownerKind])}</Badge>
            {doc.ownerName && <Badge variant="outline">{toLatinDigits(doc.ownerName)}</Badge>}
            <Badge variant="outline">{tr(guide.typeLabel)}</Badge>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-x-6 text-[13px] sm:grid-cols-2">
          <DetailRow label="نوع المستند" value={guide.known ? tr(guide.typeLabel) : (doc.rawType ? toLatinDigits(doc.rawType) : notRecorded())} />
          <DetailRow label="رقم المستند" value={doc.number ? toLatinDigits(doc.number) : notRecorded()} ltr={!!doc.number} />
          <DetailRow label="جهة الإصدار" value={doc.issuer
            ? toLatinDigits(doc.issuer)
            : <span>{tr(guide.authority)} <span className="font-normal text-muted-foreground">({tr("المعتادة لهذا النوع، غير مسجلة")})</span></span>} />
          <DetailRow label="المالك" value={doc.ownerName ? toLatinDigits(doc.ownerName) : tr(OWNER_LABEL[doc.ownerKind])} />
          <DetailRow label="تاريخ الإصدار" value={doc.issueDate ? <DateText value={doc.issueDate} /> : notRecorded()} />
          <DetailRow label="تاريخ الانتهاء" value={doc.expiryDate ? <DateText value={doc.expiryDate} /> : notRecorded()} />
          <DetailRow label="الأيام المتبقية" value={<span className={status === "expired" || status === "expires_today" ? "text-destructive" : status === "soon" ? "text-yellow-700" : ""}>{daysLeftText(daysLeft)}</span>} />
          <DetailRow label="الحالة" value={<DocumentStatusBadge status={status} />} />
          <DetailRow label="أيام التذكير المسجلة" value={doc.reminderDays.length
            ? doc.reminderDays.map((n) => formatNumber(n)).join("، ") : notRecorded()} />
          <DetailRow label="الملف المرفق" value={doc.attachment
            ? <span dir="ltr" className="break-all">{toLatinDigits(doc.attachment.fileName)}</span>
            : notRecorded()} />
        </div>

        <div className="rounded-md border bg-muted/30 p-3 text-[13px]">
          <p className="mb-1 font-semibold"><Bi ar="الملاحظات" /></p>
          <p className="whitespace-pre-wrap text-muted-foreground">
            {doc.notes ? toLatinDigits(doc.notes) : tr("لا ملاحظات مسجلة على هذا المستند.")}
          </p>
        </div>

        <section className="space-y-3 rounded-md border p-3">
          <h3 className="flex items-center gap-2 text-[14px] font-bold">
            <RefreshCw className="h-4 w-4 text-primary" /><Bi ar="طريقة التجديد" />
          </h3>
          {!guide.known && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{tr("نوع هذا المستند غير مصنف، فالإرشاد التالي عام ولا يتضمن روابط أو خطوات رسمية مؤكدة.")}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-x-6 text-[13px] sm:grid-cols-2">
            <DetailRow label="المسؤول المقترح" value={<span className="inline-flex items-center gap-1"><UserCheck className="h-3.5 w-3.5" />{tr(guide.responsible)}</span>} />
            <DetailRow label="مهلة البدء المقترحة" value={tr("قبل {0} يوماً من الانتهاء", formatNumber(guide.leadDays))} />
            <DetailRow label="ابدأ التجديد قبل" value={startBy ? <DateText value={startBy} /> : notRecorded()} />
            <DetailRow label="الجهة" value={doc.issuer ? toLatinDigits(doc.issuer) : tr(guide.authority)} />
          </div>
          {(startDue || status === "expired") && (
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-destructive">
              <CalendarClock className="h-4 w-4" />
              {status === "expired" ? tr("المستند منتهٍ: ابدأ التجديد الآن.") : tr("حان موعد بدء التجديد المقترح.")}
            </p>
          )}
          <ol className="list-decimal space-y-1.5 ps-5 text-[13px]">
            {guide.steps.map((step) => <li key={step}>{tr(step)}</li>)}
          </ol>
          {guide.links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {guide.links.map((link) => (
                <Button key={link.url} asChild variant="outline" size="sm">
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="me-1.5 h-3.5 w-3.5" />{tr(link.label)}
                    <span dir="ltr" className="ms-1.5 text-[11px] text-muted-foreground">{link.url.replace("https://", "")}</span>
                  </a>
                </Button>
              ))}
            </div>
          )}
          <p className="text-[12px] text-muted-foreground">
            {tr("الخطوات إرشادية عملية، والرسوم والمتطلبات النهائية كما تظهر في بوابة الجهة وقت التجديد.")}
          </p>
        </section>

        <div className="flex flex-wrap justify-end gap-2">
          {doc.attachment && (
            <Button variant="outline" onClick={openAttachment} disabled={opening}>
              <Paperclip className="me-1.5 h-4 w-4" />{opening ? tr("جاري فتح المرفق...") : tr("فتح الملف المرفق")}
            </Button>
          )}
          <Button onClick={createRenewal} disabled={creating}>
            <BellPlus className="me-1.5 h-4 w-4" />
            {creating ? tr("جاري الإنشاء...") : tr("إنشاء مهمة تجديد وتنبيه")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
