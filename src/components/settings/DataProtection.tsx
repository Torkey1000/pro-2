import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download, RefreshCcw, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentMembership } from "@/lib/currentCompany";
import { tenantNameOf } from "@/lib/tenant";
import {
  TENANT_EXPORT_TABLES, buildExport, canExportTenantData, currentExpiryAlert,
  renewalPayload, rowsToCsv, validateRenewal, type ExportManifest, type Row,
} from "@/lib/dataProtection";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/* حماية البيانات: تصدير كامل للمستأجر الحالي فقط (مالك/مدير، قراءة
   فقط لا يحذف)، تنبيه انتهاء الاشتراك، وطلب تجديد معلق بلا دفع ولا
   تمديد حتى اعتماد. المرفقات الملفية في التخزين لا تدخل JSON. */

type Res = Promise<{ data: Row[] | null; error: { message: string } | null }>;
type Q = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (c: string, v: string) => {
        order: (c: string) => { range: (a: number, b: number) => Res };
        range: (a: number, b: number) => Res;
      } & Res;
      in: (c: string, v: string[]) => {
        order: (c: string) => { range: (a: number, b: number) => Res };
      };
    };
    insert: (v: Row) => Promise<{ error: { message: string } | null }>;
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
const db = supabase as unknown as Q;
const PAGE = 1000;

/* ترتيب ثابت بـ id حتى لا تكرر الصفحات أو تسقط صفوفاً؛ جدول بلا id
   يرجع لغير المرتب مرة واحدة، وخطأ القراءة يُبلَّغ جدولاً ناقصاً. */
async function fetchTenantTable(table: string, companyId: string) {
  const rows: Row[] = [];
  let ordered = true;
  for (let from = 0; ; from += PAGE) {
    const q = db.from(table).select("*").eq("company_id", companyId);
    const res = ordered
      ? await q.order("id").range(from, from + PAGE - 1)
      : await q.range(from, from + PAGE - 1);
    if (res.error) {
      if (ordered && from === 0 && /id|order/i.test(res.error.message)) {
        ordered = false; continue;
      }
      return { rows: null, error: res.error.message };
    }
    rows.push(...(res.data ?? []));
    if (!res.data || res.data.length < PAGE) return { rows, error: null };
  }
}

/* بنود القيود: بـ company_id، وتُستكمل بقيود الشركة نفسها للبنود
   القديمة بلا company_id حتى لا يسقط قيد من التصدير الكامل. */
async function fetchJournalLines(companyId: string, entryIds: string[]) {
  const byCompany = await fetchTenantTable("journal_lines", companyId);
  const seen = new Map<string, Row>();
  for (const r of byCompany.rows ?? []) seen.set(String(r.id), r);
  let failed = byCompany.rows === null;
  for (let i = 0; i < entryIds.length; i += 200) {
    const chunk = entryIds.slice(i, i + 200);
    for (let from = 0; ; from += PAGE) {
      const res = await db.from("journal_lines").select("*")
        .in("entry_id", chunk).order("id").range(from, from + PAGE - 1);
      if (res.error) { failed = true; break; }
      for (const r of res.data ?? []) seen.set(String(r.id), r);
      if (!res.data || res.data.length < PAGE) break;
    }
  }
  return failed && seen.size === 0
    ? { rows: null, error: "journal_lines" }
    : { rows: [...seen.values()], error: failed ? "partial" : null };
}

const download = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
};

export default function DataProtection() {
  const { toast } = useToast();
  const [role, setRole] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [alert, setAlert] = useState<ReturnType<typeof currentExpiryAlert> | null>(null);
  const [manifest, setManifest] = useState<ExportManifest | null>(null);
  const [busy, setBusy] = useState(false);
  const [months, setMonths] = useState("24");
  const [renewals, setRenewals] = useState<Row[]>([]);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    const m = await fetchCurrentMembership();
    if (!m) return;
    setRole(m.role); setCompanyId(m.companyId);
    setCompanyName(tenantNameOf(m.company));
    const [agr, ren] = await Promise.all([
      db.from("company_agreements").select("*").eq("company_id", m.companyId),
      db.from("subscription_renewal_requests").select("*").eq("company_id", m.companyId),
    ]);
    setAlert(currentExpiryAlert((agr.data ?? []).map((r) => ({
      effectiveTo: typeof r.effective_to === "string" ? r.effective_to : null,
      status: String(r.status ?? ""), effectiveFrom: String(r.effective_from ?? ""),
    })), today));
    setRenewals(ren.error ? [] : (ren.data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);

  const exportAll = async (format: "json" | "csv") => {
    if (!canExportTenantData(role)) {
      toast({ title: tr("التصدير الكامل للمالك أو المدير فقط"), variant: "destructive" });
      return;
    }
    setBusy(true);
    const data: Record<string, Row[]> = {};
    const missing: string[] = [];
    const comp = await db.from("companies").select("*").eq("id", companyId);
    if (comp.error) missing.push("companies");
    data.companies = comp.data ?? [];
    for (const table of TENANT_EXPORT_TABLES) {
      if (table === "journal_lines") continue; // بعد القيود أدناه
      const res = await fetchTenantTable(table, companyId);
      if (res.rows === null) missing.push(table); else data[table] = res.rows;
    }
    const entryIds = (data.journal_entries_v2 ?? []).map((r) => String(r.id));
    const lines = await fetchJournalLines(companyId, entryIds);
    if (lines.rows === null || lines.error) missing.push("journal_lines");
    if (lines.rows) data.journal_lines = lines.rows;
    const exportedAt = new Date().toISOString();
    const built = buildExport(companyId, companyName, data, missing, exportedAt);
    const stamp = exportedAt.slice(0, 10);
    if (format === "json") {
      download(`pro2-backup-${stamp}.json`, built.json, "application/json");
    } else {
      const parts = Object.entries(built.clean)
        .filter(([, rows]) => rows.length)
        .map(([t, rows]) => `# table: ${t}\r\n${rowsToCsv(rows)}`);
      download(`pro2-backup-${stamp}.csv`, "\ufeff" + parts.join("\r\n\r\n"), "text/csv;charset=utf-8");
    }
    download(`pro2-backup-${stamp}-manifest.json`,
      JSON.stringify(built.manifest, null, 2), "application/json");
    setManifest(built.manifest);
    const { data: auth } = await db.auth.getUser();
    const logRes = await db.from("data_export_log").insert({
      company_id: companyId, exported_by: auth.user?.id ?? null, format,
      total_records: built.manifest.totalRecords,
      fingerprint: built.manifest.fingerprint,
    });
    setBusy(false);
    if (!built.manifest.complete) {
      toast({
        title: tr("التصدير ناقص — تعذرت قراءة بعض الجداول"),
        description: `${tr("الجداول الناقصة")}: ${built.manifest.missingTables.join(", ")}`,
        variant: "destructive",
      });
    } else if (logRes.error) {
      toast({
        title: tr("اكتمل التصدير دون حذف أي بيانات"),
        description: tr("تعذر كتابة سجل تدقيق التصدير"),
      });
    } else {
      toast({ title: tr("اكتمل التصدير دون حذف أي بيانات") });
    }
  };

  const requestRenewal = async () => {
    const input = { companyId, months: Number(months) };
    if (validateRenewal(input).length) {
      toast({ title: tr("مدة التجديد من شهر إلى 60 شهراً"), variant: "destructive" });
      return;
    }
    setBusy(true);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("subscription_renewal_requests")
      .insert(renewalPayload(input, auth.user?.id ?? null));
    setBusy(false);
    if (res.error) {
      toast({ title: tr("تعذر إرسال طلب التجديد"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("أُرسل طلب التجديد بانتظار الاعتماد، دون دفع أو تمديد") });
    void load();
  };

  return (
    <div className="space-y-4">
      {alert && alert.level !== "none" && (
        <Alert variant={alert.level === "expired" || alert.level === "critical" ? "destructive" : "default"}>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{tr(alert.level === "expired" ? "انتهى الاشتراك" : "قرب انتهاء الاشتراك")}</AlertTitle>
          <AlertDescription>
            {tr("ينتهي في")} <span dir="ltr">{alert.effectiveTo}</span>
            {alert.daysLeft !== null && <> — {tr("المتبقي")} <span dir="ltr">{alert.daysLeft}</span> {tr("يوم")}</>}
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />{tr("حفظ البيانات وتصديرها")}
        </CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {tr("تصدير كامل لبيانات حسابك الحالي فقط، قراءة فقط لا يحذف شيئاً، مع بيان بعدد السجلات وبصمة تحقق. نزّله دورياً واحفظه خارج النظام؛ لا نظام يضمن عدم الفقد مطلقاً عند فقد الحساب أو عطل المزوّد.")}
          </p>
          {!canExportTenantData(role) && (
            <Badge variant="outline">{tr("التصدير الكامل للمالك أو المدير فقط")}</Badge>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !canExportTenantData(role)} onClick={() => void exportAll("json")}>
              <Download className="me-2 h-4 w-4" />{tr("تصدير JSON كامل")}
            </Button>
            <Button variant="outline" disabled={busy || !canExportTenantData(role)} onClick={() => void exportAll("csv")}>
              <Download className="me-2 h-4 w-4" />{tr("تصدير CSV")}
            </Button>
          </div>
          {manifest && (
            <p className="text-sm">
              {tr("آخر تصدير")}: <span dir="ltr">{manifest.exportedAt.slice(0, 10)}</span> —{" "}
              <span dir="ltr">{manifest.totalRecords}</span> {tr("سجل")} — {tr("البصمة")}{" "}
              <span dir="ltr" className="font-mono">{manifest.fingerprint}</span>
              {manifest.missingTables.length > 0 && <> — {tr("التصدير ناقص، الجداول الناقصة")}: <span dir="ltr">{manifest.missingTables.join(", ")}</span></>}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {tr("الحذف في الأقسام القابلة حذف ناعم قابل للاستعادة مع تحذير، والسجلات المرحّلة أو المعتمدة تُصحح بعكس أو نسخة موثقة لا بحذف صامت.")}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">
          <RefreshCcw className="h-5 w-5" />{tr("تجديد الاشتراك")}
        </CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label htmlFor="renewal-months">{tr("مدة التجديد بالأشهر")}</Label>
              <Input id="renewal-months" dir="ltr" inputMode="numeric" value={months}
                onChange={(e) => setMonths(e.target.value.replace(/[^0-9]/g, ""))}
                className="w-28" />
            </div>
            <Button disabled={busy} onClick={() => void requestRenewal()}>
              {tr("طلب تجديد")}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {tr("الطلب يصل للإدارة معلقاً؛ لا دفع ولا تمديد للمدة حتى الاعتماد الصريح.")}
          </p>
          {renewals.map((r) => (
            <p key={String(r.id)} className="text-sm">
              <span dir="ltr">{String(r.created_at ?? "").slice(0, 10)}</span> —{" "}
              <span dir="ltr">{String(r.requested_months ?? "")}</span> {tr("شهر")} — {tr(String(r.status ?? ""))}
            </p>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
