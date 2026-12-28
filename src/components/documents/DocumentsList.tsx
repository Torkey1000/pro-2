import { t as tr, Bi, formatDate, formatNumber, toLatinDigits, DateText } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Eye, FileText, RefreshCw, Search, Trash } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { db, str, type Row } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import {
  documentStatus, fromCompanyDocument, fromEmployeeDocument, fromEmployeeJsonDocuments,
  fromPartnerDocuments, mergeDocuments, renewalGuide,
  type DocumentStatus, type OwnerKind, type UnifiedDocument,
} from "./calc";
import DocumentDetailDialog, { DocumentStatusBadge } from "./DocumentDetailDialog";
import { OWNER_LABEL, daysLeftText } from "./shared";

type OwnerFilter = "all" | OwnerKind;
type StatusFilter = "all" | DocumentStatus;

interface Loaded {
  docs: UnifiedDocument[];
  errors: { source: string; message: string }[];
}

/** قائمة موحدة: مستندات الشركة والموظفين والشركاء، وكل مصدر يفشل وحده بخطأ صريح. */
export default function DocumentsList() {
  const { toast } = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<UnifiedDocument | null>(null);
  const [deleteDoc, setDeleteDoc] = useState<UnifiedDocument | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    setLoading(true);
    const [company, companyDocs, employeeDocs, employees, partners] = await Promise.all([
      fetchCurrentCompany().catch(() => null),
      db.from("company_documents").select("*"),
      db.from("employee_documents").select("*"),
      db.from("employees").select("*"),
      db.from("company_partners").select("*"),
    ]);
    const errors: Loaded["errors"] = [];
    const collect = (source: string, res: { data: Row[] | null; error: { message: string } | null }) => {
      if (res.error) { errors.push({ source, message: res.error.message }); return [] as Row[]; }
      return res.data ?? [];
    };
    const companyName = company ? str(company.name) : "";
    const employeeRows = collect("الموظفون", employees);
    const nameById = new Map(employeeRows.map((e) => [str(e.id), str(e.name)]));
    const alive = (rows: Row[]) => rows.filter((r) => !r.deleted_at);
    const docs = mergeDocuments([
      ...alive(collect("مستندات الشركة", companyDocs)).map((r) => fromCompanyDocument(r, companyName)),
      ...alive(collect("مستندات الموظفين", employeeDocs))
        .map((r) => fromEmployeeDocument(r, nameById.get(str(r.employee_id)) ?? "")),
      ...employeeRows.flatMap((e) => fromEmployeeJsonDocuments(e)),
      ...collect("مستندات الشركاء", partners).flatMap((p) => fromPartnerDocuments(p)),
    ]);
    setLoaded({ docs, errors });
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleDelete = async () => {
    if (!deleteDoc) return;
    // حذف ناعم قابل للاستعادة، ويُتحقق من الصف العائد فلا نجاح كاذب
    const { data, error } = await supabase.from("company_documents")
      .update({ deleted_at: new Date().toISOString() } as never)
      .eq("id", deleteDoc.sourceId).select("id");
    if (error || !data?.length) {
      toast({ variant: "destructive", title: tr("خطأ في حذف المستند"),
        description: toLatinDigits(error?.message ?? tr("لم يتأثر أي سجل؛ قد يكون لشركة أخرى أو خارج صلاحيتك")) });
    } else {
      toast({ title: tr("حُذف حذفاً ناعماً"), description: tr("المستند مخفي وقابل للاستعادة من قاعدة البيانات") });
      setLoaded((prev) => prev && { ...prev, docs: prev.docs.filter((d) => d.id !== deleteDoc.id) });
      if (selected?.id === deleteDoc.id) setSelected(null);
    }
    setDeleteDoc(null);
  };

  const docs = loaded?.docs ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (ownerFilter !== "all" && d.ownerKind !== ownerFilter) return false;
      if (statusFilter !== "all" && documentStatus(d.expiryDate, today).status !== statusFilter) return false;
      if (!q) return true;
      return [d.title, d.rawType, d.number, d.ownerName, renewalGuide(d.kind).typeLabel]
        .some((v) => v.toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, search, ownerFilter, statusFilter]);

  const counts = useMemo(() => {
    const c: Record<DocumentStatus, number> = { active: 0, soon: 0, expires_today: 0, expired: 0, no_expiry: 0 };
    docs.forEach((d) => { c[documentStatus(d.expiryDate, today).status] += 1; });
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs]);

  const ownerTabs: { key: OwnerFilter; label: string }[] = [
    { key: "all", label: "الكل" }, { key: "company", label: "الشركة" },
    { key: "employee", label: "الموظفون" }, { key: "partner", label: "الشركاء" },
  ];
  const statusTabs: { key: StatusFilter; label: string }[] = [
    { key: "all", label: "كل الحالات" }, { key: "active", label: "ساري" },
    { key: "soon", label: "قريب الانتهاء" }, { key: "expired", label: "منتهي" },
    { key: "no_expiry", label: "بلا تاريخ انتهاء مسجل" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle><Bi ar="المستندات والتراخيص" /></CardTitle>
        <CardDescription>
          {tr("مستندات الشركة والموظفين والشركاء في قائمة واحدة؛ افتح أي مستند لتفاصيله وطريقة تجديده.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {(loaded?.errors ?? []).map((e) => (
          <div key={e.source} className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-[13px]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
            <span className="font-semibold text-destructive">{tr("تعذر تحميل {0}", tr(e.source))}</span>
            <span dir="ltr" className="min-w-0 break-all text-[12px] text-muted-foreground">{toLatinDigits(e.message)}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              <RefreshCw className="me-1.5 h-3.5 w-3.5" />{tr("إعادة المحاولة")}
            </Button>
          </div>
        ))}

        <div className="flex flex-wrap gap-1.5 text-[12px]">
          <Badge variant="secondary">{tr("الإجمالي")}: {formatNumber(docs.length)}</Badge>
          <Badge variant="outline" className="border-green-600 text-green-700">{tr("ساري")}: {formatNumber(counts.active)}</Badge>
          <Badge variant="outline" className="border-yellow-600 text-yellow-700">{tr("قريب الانتهاء")}: {formatNumber(counts.soon + counts.expires_today)}</Badge>
          <Badge variant="outline" className="border-destructive text-destructive">{tr("منتهي")}: {formatNumber(counts.expired)}</Badge>
          <Badge variant="outline">{tr("بلا تاريخ انتهاء مسجل")}: {formatNumber(counts.no_expiry)}</Badge>
        </div>

        <div className="relative">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("ابحث بالاسم أو النوع أو الرقم أو المالك…")}
            className="ps-10" aria-label={tr("بحث المستندات")} />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ownerTabs.map((t) => (
            <Button key={t.key} size="sm" variant={ownerFilter === t.key ? "default" : "outline"}
              onClick={() => setOwnerFilter(t.key)}>{tr(t.label)}</Button>
          ))}
          <span className="mx-1 hidden h-8 w-px bg-border sm:block" />
          {statusTabs.map((t) => (
            <Button key={t.key} size="sm" variant={statusFilter === t.key ? "default" : "outline"}
              onClick={() => setStatusFilter(t.key)}>{tr(t.label)}</Button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed bg-muted/30 px-3 py-8 text-center">
            <FileText className="h-6 w-6 text-muted-foreground/70" />
            <p className="text-[13px] font-semibold">{docs.length === 0 ? tr("لا توجد مستندات") : tr("لا نتائج مطابقة")}</p>
            <p className="text-[13px] text-muted-foreground">
              {docs.length === 0
                ? tr("لم تصل مستندات من الشركة أو الموظفين أو الشركاء بعد؛ أضف مستند شركة من زر الإضافة.")
                : tr("جرّب كلمة بحث أخرى أو غيّر عوامل التصفية.")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr("المستند")}</TableHead>
                  <TableHead>{tr("المالك")}</TableHead>
                  <TableHead>{tr("النوع")}</TableHead>
                  <TableHead>{tr("الرقم")}</TableHead>
                  <TableHead>{tr("تاريخ الانتهاء")}</TableHead>
                  <TableHead>{tr("المتبقي")}</TableHead>
                  <TableHead>{tr("الحالة")}</TableHead>
                  <TableHead className="text-end">{tr("الإجراءات")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((doc) => {
                  const { status, daysLeft } = documentStatus(doc.expiryDate, today);
                  return (
                    <TableRow key={doc.id} className="cursor-pointer" onClick={() => setSelected(doc)}>
                      <TableCell className="font-medium">{toLatinDigits(doc.title)}</TableCell>
                      <TableCell>
                        <span className="block">{doc.ownerName ? toLatinDigits(doc.ownerName) : tr(OWNER_LABEL[doc.ownerKind])}</span>
                        <span className="text-[11px] text-muted-foreground">{tr(OWNER_LABEL[doc.ownerKind])}</span>
                      </TableCell>
                      <TableCell>{tr(renewalGuide(doc.kind).typeLabel)}</TableCell>
                      <TableCell dir="ltr" className="tabular-nums">{doc.number ? toLatinDigits(doc.number) : "—"}</TableCell>
                      <TableCell className="tabular-nums">{doc.expiryDate ? <DateText value={doc.expiryDate} /> : "—"}</TableCell>
                      <TableCell className={status === "expired" ? "text-destructive" : status === "soon" || status === "expires_today" ? "text-yellow-700" : ""}>
                        {daysLeftText(daysLeft)}
                      </TableCell>
                      <TableCell><DocumentStatusBadge status={status} /></TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); setSelected(doc); }}>
                            <Eye className="me-1 h-4 w-4" />{tr("التفاصيل والتجديد")}
                          </Button>
                          {doc.ownerKind === "company" && (
                            <Button variant="ghost" size="sm" className="text-red-500"
                              onClick={(e) => { e.stopPropagation(); setDeleteDoc(doc); }}>
                              <Trash className="h-4 w-4" />
                              <span className="sr-only">{tr("حذف")}</span>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <DocumentDetailDialog doc={selected} today={today} onClose={() => setSelected(null)} />

      <AlertDialog open={!!deleteDoc} onOpenChange={() => setDeleteDoc(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("تأكيد حذف المستند")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("سيُحذف المستند حذفاً ناعماً: يختفي من القائمة ويبقى قابلاً للاستعادة، ولا يُحذف الملف نهائياً.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("إلغاء")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()} className="bg-red-600 hover:bg-red-700">
              {tr("حذف")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
