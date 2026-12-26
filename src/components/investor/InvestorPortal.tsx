import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PieChart, Printer, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  companyReport, investorHistory, investorSummary, isActiveLink,
  validateLinkInput, type LedgerLine,
} from "./calc";

type Res = { data: Row[] | null; error: { message: string } | null };
type LooseDb = {
  from: (t: string) => {
    select: (c: string) => Promise<Res> & {
      order: (c: string, o: { ascending: boolean }) => Promise<Res>;
    };
    insert: (v: Row) => Promise<{ error: { message: string } | null }>;
    update: (v: Row) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> };
  };
  rpc: (fn: string, args?: Row) => Promise<Res>;
  auth: { getUser: () => Promise<{ data: { user: { id: string; email?: string } | null } }> };
};
const loose = supabase as unknown as LooseDb;

const EVENT_LABEL: Record<string, string> = {
  founding: "تأسيس", partner_entry: "دخول شريك", capital_increase: "زيادة رأس مال",
  transfer: "نقل حصص", partner_exit: "خروج شريك", correction: "تصحيح",
};

/**
 * بوابة مستثمر قراءة فقط (مرحلة 10): المستثمر المرتبط يرى ملكيته من
 * سجل الحصص وسجل أحداثه وتقارير مجمعة عبر RPC مقيدة، ولا يرى بقية
 * النظام (سياسات الهجرة). الموظف يعاين البوابة كشريك ويدير الربط.
 */
export default function InvestorPortal() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState("");
  const [links, setLinks] = useState<Row[]>([]);
  const [partners, setPartners] = useState<Row[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<LedgerLine[]>([]);
  const [previewData, setPreviewData] = useState<{
    invoices: Row[]; payments: Row[]; projects: Row[]; opportunities: Row[];
  }>({ invoices: [], payments: [], projects: [], opportunities: [] });
  const [portal, setPortal] = useState<Row[]>([]);
  const [histories, setHistories] = useState<Record<string, Row[]>>({});
  const [reports, setReports] = useState<Record<string, Row>>({});
  const [previewPartner, setPreviewPartner] = useState("");
  const [formPartner, setFormPartner] = useState("");
  const [formUserId, setFormUserId] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const companyId = company ? str(company.id) || null : null;

  const load = useCallback(async () => {
    setLoading(true);
    const { data: auth } = await loose.auth.getUser();
    const myId = auth.user?.id ?? "";
    setMe(myId);
    const [linkRes, partnerRes, comp, events, lines, inv, pay, proj, opp] =
      await Promise.all([
        loose.from("investor_links").select("*").order("created_at", { ascending: false }),
        loose.from("company_partners").select("*").order("name", { ascending: true }),
        fetchCurrentCompany(),
        loose.from("ownership_events").select("id,status,effective_date,event_type,valuation,company_id"),
        loose.from("ownership_event_lines").select("id,event_id,partner_id,shares_delta,price_per_share"),
        loose.from("invoices").select("id,company_id,kind,status,total"),
        loose.from("invoice_payments").select("id,company_id,invoice_id,amount"),
        loose.from("projects").select("id"),
        loose.from("crm_opportunities").select("id,company_id,stage,value,probability"),
      ]);
    setMissing(!!linkRes.error && isMissingTable(linkRes.error));
    setError(linkRes.error && !isMissingTable(linkRes.error) ? linkRes.error.message : null);
    const linkRows = linkRes.data ?? [];
    setLinks(linkRows);
    setPartners(partnerRes.data ?? []);
    setCompany(comp);
    const byId = new Map((events.data ?? []).map((e) => [str(e.id), e]));
    setLedger((lines.data ?? []).map((l) => {
      const e = byId.get(str(l.event_id));
      return {
        partner_id: str(l.partner_id), shares_delta: num(l.shares_delta),
        price_per_share: l.price_per_share == null ? null : num(l.price_per_share),
        status: str(e?.status), effective_date: str(e?.effective_date),
        event_type: str(e?.event_type),
        valuation: e?.valuation == null ? null : num(e.valuation),
        company_id: e?.company_id == null ? null : str(e.company_id),
      };
    }));
    setPreviewData({
      invoices: inv.data ?? [], payments: pay.data ?? [],
      projects: proj.data ?? [], opportunities: opp.data ?? [],
    });

    const mine = linkRows.filter((l) => str(l.user_id) === myId && isActiveLink(l));
    if (mine.length && !linkRes.error) {
      const portalRes = await loose.rpc("investor_my_portal");
      if (portalRes.error) setError(portalRes.error.message);
      setPortal(portalRes.data ?? []);
      const hist: Record<string, Row[]> = {};
      const reps: Record<string, Row> = {};
      for (const link of mine) {
        const cid = str(link.company_id);
        const [h, r] = await Promise.all([
          loose.rpc("investor_my_history", { p_company_id: cid }),
          loose.rpc("investor_company_report", { p_company_id: cid }),
        ]);
        hist[cid] = h.data ?? [];
        if (r.data?.[0]) reps[cid] = r.data[0];
      }
      setHistories(hist);
      setReports(reps);
    } else {
      setPortal([]); setHistories({}); setReports({});
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const myLinks = links.filter((l) => str(l.user_id) === me && isActiveLink(l));
  const myAnyLinks = links.filter((l) => str(l.user_id) === me);
  const isInvestor = myLinks.length > 0;
  const isRevokedInvestor = !isInvestor && myAnyLinks.length > 0;
  const partnerName = (id: string) =>
    str(partners.find((p) => str(p.id) === id)?.name) || id;

  const preview = useMemo(() => previewPartner
    ? investorSummary(ledger, previewPartner, companyId, today) : null,
  [ledger, previewPartner, companyId, today]);
  const previewHistory = useMemo(() => previewPartner
    ? investorHistory(ledger, previewPartner, companyId, today) : [],
  [ledger, previewPartner, companyId, today]);
  const previewReport = useMemo(() => companyReport(
    previewData.invoices, previewData.payments, previewData.projects,
    previewData.opportunities, companyId),
  [previewData, companyId]);

  async function createLink() {
    const errors = validateLinkInput({
      partnerId: formPartner, userId: formUserId, email: formEmail, companyId,
    });
    if (errors.length) {
      toast({ title: tr("لا يمكن إنشاء الربط"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    setSaving(true);
    const res = await loose.from("investor_links").insert({
      company_id: companyId, partner_id: formPartner, user_id: formUserId.trim(),
      invited_email: formEmail.trim() || null, role: "investor",
      status: "active", created_by: me || null,
    });
    setSaving(false);
    if (res.error) {
      toast({ title: tr("خطأ في إنشاء الربط"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("أُنشئ ربط المستثمر") });
    setFormUserId(""); setFormEmail("");
    await load();
  }

  async function setLinkStatus(link: Row, status: string) {
    setSaving(true);
    const res = await loose.from("investor_links")
      .update({ status, updated_at: new Date().toISOString() }).eq("id", str(link.id));
    setSaving(false);
    if (res.error) {
      toast({ title: tr("خطأ في تحديث الربط"), description: res.error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr(status === "active" ? "فُعّل الربط" : "أُلغي الربط") });
    await load();
  }

  const stat = (labelKey: string, value: string) => (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{tr(labelKey)}</p>
      <p className="text-lg font-bold">{value}</p>
    </div>
  );

  const reportCards = (r: {
    salesTotal: number; salesCount: number; purchaseTotal: number;
    receivables: number; projectsCount: number; opportunitiesWeighted: number;
  }) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {stat("مبيعات مسجلة (ريال)", fmt(r.salesTotal))}
      {stat("عدد فواتير المبيعات", fmt(r.salesCount))}
      {stat("مستحقات عملاء مفتوحة (ريال)", fmt(r.receivables))}
      {stat("مشتريات مسجلة (ريال)", fmt(r.purchaseTotal))}
      {stat("مشاريع مسجلة", fmt(r.projectsCount))}
      {stat("قيمة فرص مرجحة (ريال)", fmt(r.opportunitiesWeighted))}
    </div>
  );

  if (loading) return <p className="text-sm text-muted-foreground">{tr("جارٍ جلب بوابة المستثمر…")}</p>;

  return (
    <div className="space-y-4">
      <Alert>
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>{tr("بوابة قراءة فقط — حدودها الأمنية")}</AlertTitle>
        <AlertDescription className="space-y-1">
          <p>{tr("المستثمر المرتبط يرى ملكيته من سجل الحصص وسجل أحداثه وتقارير مجمعة فقط، وتحجبه سياسات قاعدة البيانات عن بقية الجداول الحساسة بعد تطبيق الهجرة.")}</p>
          <p>{tr("لا يوجد جدول أدوار موظفين بعد: أي حساب مصادق بلا ربط مستثمر يُعامل كموظف، فيجب إبقاء التسجيل العام معطلاً وإنشاء حساب المستثمر يدوياً. وسياسات حاوية التخزين تحتاج مراجعة منفصلة قبل دعوة مستثمر فعلي.")}</p>
        </AlertDescription>
      </Alert>

      {missing && (
        <Alert variant="destructive">
          <AlertTitle>{tr("هجرة بوابة المستثمر غير مطبقة بعد")}</AlertTitle>
          <AlertDescription>
            {tr("جدول ربط المستثمر غير موجود في قاعدة البيانات. طبّق هجرة مرحلة 10 من مجلد الهجرات أولاً؛ حتى ذلك الحين لا ربط ولا حصر فعلي، والمعاينة الإدارية أدناه حساب محلي فقط.")}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{tr("خطأ في جلب بيانات البوابة")}</AlertTitle>
          <AlertDescription dir="ltr">{error}</AlertDescription>
        </Alert>
      )}

      {isInvestor && portal.map((row) => {
        const cid = str(row.company_id);
        const report = reports[cid];
        return (
          <Card key={cid}>
            <CardHeader className="flex flex-row items-center gap-2 space-y-0">
              <PieChart className="h-5 w-5 text-primary" />
              <CardTitle>
                {tr("ملكيتي في {0}", str(row.company_name) || tr("الشركة"))}
              </CardTitle>
              <Badge variant="secondary">{tr("قراءة فقط")}</Badge>
              <Button type="button" variant="ghost" size="icon" className="ms-auto"
                onClick={() => window.print()} aria-label={tr("طباعة التقرير")} title={tr("طباعة التقرير")}>
                <Printer className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {stat("حصصي", fmt(num(row.shares)))}
                {stat("إجمالي حصص الشركة", fmt(num(row.total_shares)))}
                {stat("نسبة ملكيتي", `${fmt(num(row.percentage))}%`)}
                {stat("أحداث معتمدة تخصني", fmt(num(row.approved_events)))}
              </div>
              <p className="text-xs text-muted-foreground">
                {tr("محسوبة من أحداث سجل الحصص المعتمدة فقط. آخر حدث: {0}",
                  str(row.last_event_date) || "—")}
              </p>
              {(histories[cid] ?? []).length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-start text-muted-foreground">
                        <th className="py-2 text-start font-medium">{tr("التاريخ")}</th>
                        <th className="py-2 text-start font-medium">{tr("الحدث")}</th>
                        <th className="py-2 text-start font-medium">{tr("تغير الحصص")}</th>
                        <th className="py-2 text-start font-medium">{tr("سعر الحصة")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(histories[cid] ?? []).map((h, i) => (
                        <tr key={i} className="border-b">
                          <td className="py-2">{str(h.effective_date)}</td>
                          <td className="py-2">{tr(EVENT_LABEL[str(h.event_type)] ?? str(h.event_type))}</td>
                          <td className="py-2">{fmt(num(h.shares_delta))}</td>
                          <td className="py-2">{h.price_per_share == null ? "—" : fmt(num(h.price_per_share))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {report && (
                <>
                  <h3 className="font-semibold">{tr("تقرير شركة مجمع")}</h3>
                  {reportCards({
                    salesTotal: num(report.sales_total), salesCount: num(report.sales_count),
                    purchaseTotal: num(report.purchase_total), receivables: num(report.receivables),
                    projectsCount: num(report.projects_count),
                    opportunitiesWeighted: num(report.opportunities_weighted),
                  })}
                  <p className="text-xs text-muted-foreground">
                    {tr("مجاميع من فواتير وفرص مسجلة، بلا تفاصيل عملاء أو موظفين. عدد المشاريع لكل المشاريع المسجلة إذ لا يحمل جدولها معرّف شركة بعد.")}
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        );
      })}

      {isRevokedInvestor && (
        <Alert variant="destructive">
          <AlertTitle>{tr("ربط المستثمر ملغي")}</AlertTitle>
          <AlertDescription>
            {tr("أُلغي ربط حسابك ببوابة المستثمر، فلا ملكية ولا تقارير معروضة. تواصل مع إدارة الشركة إن كان ذلك خطأ.")}
          </AlertDescription>
        </Alert>
      )}

      {!isInvestor && !isRevokedInvestor && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{tr("معاينة إدارية كشريك")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {tr("معاينة بحساب محلي من سجل الحصص؛ ليست جلسة المستثمر ولا تثبت الحصر. الحصر الفعلي بسياسات الهجرة بعد تطبيقها وربط حسابه.")}
              </p>
              <div className="max-w-sm space-y-1">
                <Label>{tr("الشريك")}</Label>
                <select className="h-10 w-full rounded-md border bg-background px-2"
                  value={previewPartner} onChange={(e) => setPreviewPartner(e.target.value)}>
                  <option value="">{tr("اختر شريكاً للمعاينة…")}</option>
                  {partners.map((p) => (
                    <option key={str(p.id) || str(p.name)} value={str(p.id)}>{str(p.name)}</option>
                  ))}
                </select>
              </div>
              {preview && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {stat("حصصه", fmt(preview.shares))}
                    {stat("إجمالي حصص الشركة", fmt(preview.totalShares))}
                    {stat("نسبة ملكيته", `${fmt(preview.percentage)}%`)}
                    {stat("أحداث معتمدة تخصه", fmt(preview.approvedEvents))}
                  </div>
                  {previewHistory.length > 0 && (
                    <ul className="list-inside list-disc space-y-1 text-sm">
                      {previewHistory.map((h, i) => (
                        <li key={i}>
                          {h.effectiveDate} — {tr(EVENT_LABEL[h.eventType] ?? h.eventType)}:{" "}
                          {fmt(h.sharesDelta)} {tr("حصة")} ({tr("الرصيد")} {fmt(h.runningShares)})
                        </li>
                      ))}
                    </ul>
                  )}
                  <h3 className="font-semibold">{tr("تقرير شركة مجمع")}</h3>
                  {reportCards(previewReport)}
                </>
              )}
            </CardContent>
          </Card>

          {!missing && (
            <Card>
              <CardHeader>
                <CardTitle>{tr("ربط حساب مستثمر")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground">
                  {tr("أنشئ حساب المستثمر يدوياً في مصادقة Supabase أولاً ثم الصق معرّفه هنا. حساب نشط واحد لكل شريك في الشركة، والإلغاء يوقف بوابته ويبقيه محجوباً عن جداول الموظفين بسياسات الهجرة.")}
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>{tr("الشريك المستثمر")}</Label>
                    <select className="h-10 w-full rounded-md border bg-background px-2"
                      value={formPartner} onChange={(e) => setFormPartner(e.target.value)}>
                      <option value="">{tr("اختر الشريك…")}</option>
                      {partners.map((p) => (
                        <option key={str(p.id) || str(p.name)} value={str(p.id)}>{str(p.name)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>{tr("معرّف مستخدم المصادقة UUID")}</Label>
                    <Input value={formUserId} onChange={(e) => setFormUserId(e.target.value)} dir="ltr" />
                  </div>
                  <div className="space-y-1">
                    <Label>{tr("بريد الدعوة (اختياري)")}</Label>
                    <Input value={formEmail} onChange={(e) => setFormEmail(e.target.value)} dir="ltr" />
                  </div>
                </div>
                <Button type="button" onClick={() => void createLink()} disabled={saving}>
                  {tr("إنشاء الربط")}
                </Button>
                {links.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-muted-foreground">
                          <th className="py-2 text-start font-medium">{tr("الشريك")}</th>
                          <th className="py-2 text-start font-medium">{tr("البريد")}</th>
                          <th className="py-2 text-start font-medium">{tr("الحالة")}</th>
                          <th className="py-2 text-start font-medium">{tr("إجراء")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {links.map((link) => (
                          <tr key={str(link.id)} className="border-b">
                            <td className="py-2">{partnerName(str(link.partner_id))}</td>
                            <td className="py-2" dir="ltr">{str(link.invited_email) || "—"}</td>
                            <td className="py-2">
                              <Badge variant={isActiveLink(link) ? "default" : "secondary"}>
                                {tr(isActiveLink(link) ? "نشط" : "ملغي")}
                              </Badge>
                            </td>
                            <td className="py-2">
                              <Button type="button" variant="outline" size="sm" disabled={saving}
                                onClick={() => void setLinkStatus(link, isActiveLink(link) ? "revoked" : "active")}>
                                {tr(isActiveLink(link) ? "إلغاء الربط" : "تفعيل الربط")}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
