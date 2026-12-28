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
  computeHoldings,
  ownershipAsOf,
  previewEvent,
  simulateInvestorEntry,
  validateApproval,
  type DatedHoldingLine,
  type HoldingLine,
} from "./calc";

const EVENT_TYPES: Record<string, string> = {
  founding: tr("تأسيس"),
  partner_entry: tr("دخول شريك"),
  capital_increase: tr("زيادة رأس مال"),
  transfer: tr("تنازل / نقل حصص"),
  partner_exit: tr("خروج شريك"),
  correction: tr("تصحيح"),
};

interface PartnerRow { id: string; name: string; partner_type: string | null; documents?: unknown }
interface EventRow {
  id: string; event_type: string; status: string; effective_date: string;
  valuation: number | null; amount_paid: number | null; reason: string | null;
  documents: unknown; created_at: string;
}
interface LineRow { id: string; event_id: string; partner_id: string; shares_delta: number }

/* الجداول الجديدة ليست في أنواع Supabase المولدة بعد، فنستخدم عميلاً غير مقيد بالأنواع. */
type LooseClient = {
  from: (table: string) => {
    select: (cols: string) => {
      order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
    insert: (values: Record<string, unknown>) => {
      select: (cols: string) => { single: () => Promise<{ data: { id: string } | null; error: { message: string } | null }> };
    } & Promise<{ error: { message: string } | null }>;
    update: (values: Record<string, unknown>) => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
const db = supabase as unknown as LooseClient;

const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
const docCount = (docs: unknown) => (Array.isArray(docs) ? docs.length : 0);

export default function OwnershipLedger() {
  const { toast } = useToast();
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [lines, setLines] = useState<LineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [eventType, setEventType] = useState("founding");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [valuation, setValuation] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [reason, setReason] = useState("");
  const [documentPath, setDocumentPath] = useState("");
  const [draftLines, setDraftLines] = useState<{ partnerId: string; delta: string }[]>([
    { partnerId: "", delta: "" },
  ]);
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [simName, setSimName] = useState(tr("مستثمر جديد"));
  const [simShares, setSimShares] = useState("");
  const [simPreMoney, setSimPreMoney] = useState("");
  const [simAmount, setSimAmount] = useState("");
  const [profilePartnerId, setProfilePartnerId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, e, l] = await Promise.all([
        db.from("company_partners").select("*").order("name", { ascending: true }),
        db.from("ownership_events").select("*").order("effective_date", { ascending: false }),
        db.from("ownership_event_lines").select("*").order("created_at", { ascending: true }),
      ]);
      if (p.error) throw p.error;
      setPartners((p.data as PartnerRow[]) ?? []);
      if (e.error || l.error) {
        setTablesMissing(true);
        setEvents([]); setLines([]);
      } else {
        setTablesMissing(false);
        setEvents((e.data as EventRow[]) ?? []);
        setLines((l.data as LineRow[]) ?? []);
      }
    } catch {
      setTablesMissing(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const partnerName = useCallback(
    (id: string) => partners.find((p) => p.id === id)?.name ?? tr("شريك غير معروف"),
    [partners],
  );

  const approvedLines: HoldingLine[] = useMemo(() => {
    const approvedIds = new Set(events.filter((e) => e.status === "approved").map((e) => e.id));
    return lines
      .filter((l) => approvedIds.has(l.event_id))
      .map((l) => ({ partnerId: l.partner_id, sharesDelta: Number(l.shares_delta) }));
  }, [events, lines]);

  const holdings = useMemo(() => computeHoldings(approvedLines), [approvedLines]);
  const totalShares = holdings.reduce((s, h) => s + h.shares, 0);

  const proposed: HoldingLine[] = draftLines
    .filter((l) => l.partnerId && Number(l.delta) !== 0)
    .map((l) => ({ partnerId: l.partnerId, sharesDelta: Number(l.delta) }));
  const preview = proposed.length ? previewEvent(approvedLines, proposed) : [];

  const foundersPct = useMemo(() => {
    const founderIds = new Set(
      partners.filter((p) => p.partner_type === "founder" || p.partner_type === "مؤسس").map((p) => p.id),
    );
    if (!founderIds.size) return null;
    return holdings.filter((h) => founderIds.has(h.partnerId)).reduce((s, h) => s + h.percentage, 0);
  }, [partners, holdings]);

  const approvedEvents = events.filter((e) => e.status === "approved");
  const docsComplete = approvedEvents.length
    ? (approvedEvents.filter((e) => docCount(e.documents) > 0).length / approvedEvents.length) * 100
    : null;

  const datedLines: DatedHoldingLine[] = useMemo(() => {
    const byId = new Map(events.map((e) => [e.id, e]));
    return lines.flatMap((l) => {
      const event = byId.get(l.event_id);
      return event
        ? [{ partnerId: l.partner_id, sharesDelta: Number(l.shares_delta), effectiveDate: event.effective_date, status: event.status }]
        : [];
    });
  }, [events, lines]);
  const report = useMemo(() => ownershipAsOf(datedLines, reportDate), [datedLines, reportDate]);
  const currentReport = useMemo(
    () => ownershipAsOf(datedLines, new Date().toISOString().slice(0, 10)),
    [datedLines],
  );
  const simulation = Number(simShares) > 0
    ? simulateInvestorEntry(approvedLines, "__investor__", Number(simShares), {
        preMoneyValuation: simPreMoney ? Number(simPreMoney) : null,
        amountInvested: simAmount ? Number(simAmount) : null,
      })
    : null;
  const profilePartner = partners.find((p) => p.id === profilePartnerId) ?? null;
  const profileHolding = holdings.find((h) => h.partnerId === profilePartnerId);
  const profileEvents = profilePartner
    ? events.filter((e) => lines.some((l) => l.event_id === e.id && l.partner_id === profilePartner.id))
    : [];
  const documentPaths = (docs: unknown): string[] =>
    Array.isArray(docs)
      ? docs.flatMap((d) =>
          typeof d === "string" ? [d]
          : d && typeof d === "object" && "path" in d ? [String((d as { path: unknown }).path)]
          : d && typeof d === "object" && "url" in d ? [String((d as { url: unknown }).url)]
          : [],
        )
      : [];

  const saveDraft = async () => {
    if (!proposed.length) {
      toast({ title: tr("أضف سطر حصص واحداً على الأقل"), variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const { data: userData } = await db.auth.getUser();
      const documents = documentPath.trim()
        ? [{ path: documentPath.trim(), uploaded_at: new Date().toISOString() }]
        : [];
      const companyId = await fetchCurrentCompanyId();
      const { data: event, error } = await db.from("ownership_events").insert({
        company_id: companyId,
        event_type: eventType,
        status: "draft",
        effective_date: effectiveDate,
        valuation: valuation ? Number(valuation) : null,
        amount_paid: amountPaid ? Number(amountPaid) : null,
        reason: reason || null,
        documents,
        created_by: userData.user?.id ?? null,
      }).select("id").single();
      if (error || !event) throw error ?? new Error("insert failed");
      const { error: linesError } = await db.from("ownership_event_lines").insert(
        proposed.map((l) => ({ company_id: companyId, event_id: event.id, partner_id: l.partnerId, shares_delta: l.sharesDelta })) as unknown as Record<string, unknown>,
      );
      if (linesError) throw linesError;
      toast({ title: tr("حُفظ الحدث مسودة"), description: tr("راجع أثره ثم اعتمده من الخط الزمني.") });
      setDraftLines([{ partnerId: "", delta: "" }]);
      setReason(""); setDocumentPath("");
      await load();
    } catch {
      toast({ title: tr("تعذر حفظ المسودة"), description: tr("تأكد أن هجرة سجل الحصص مطبقة على قاعدة البيانات."), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const approve = async (event: EventRow) => {
    const eventLines = lines
      .filter((l) => l.event_id === event.id)
      .map((l) => ({ partnerId: l.partner_id, sharesDelta: Number(l.shares_delta) }));
    const problem = validateApproval(approvedLines, eventLines, docCount(event.documents));
    if (problem) {
      toast({ title: tr("لا يمكن الاعتماد"), description: tr(problem), variant: "destructive" });
      return;
    }
    const { data: userData } = await db.auth.getUser();
    const { error } = await db.from("ownership_events").update({
      status: "approved",
      approved_by: userData.user?.id ?? null,
      approved_at: new Date().toISOString(),
    }).eq("id", event.id);
    if (error) {
      toast({ title: tr("تعذر الاعتماد"), variant: "destructive" });
      return;
    }
    toast({ title: tr("اعتُمد الحدث"), description: tr("تحدثت لوحة الملكية من السجل.") });
    await load();
  };

  if (loading) return <p className="text-sm text-muted-foreground">{tr("جارٍ تحميل سجل الحصص…")}</p>;

  return (
    <div className="space-y-4">
      {tablesMissing && (
        <Alert>
          <AlertTitle>{tr("سجل الحصص غير مفعّل بعد")}</AlertTitle>
          <AlertDescription>
            {' '}{tr("جداول السجل غير موجودة في قاعدة البيانات حتى الآن. طبّق ملف الهجرة\n            supabase/migrations/20261226033000_ownership_ledger_phase1.sql ثم حدّث الصفحة.\n            وحدة الشركاء الحالية تعمل كما هي دون تأثر.")}{' '}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("إجمالي الحصص")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">{fmt(totalShares)}</CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("نسبة المؤسسين")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">{foundersPct === null ? "—" : `${fmt(foundersPct)}%`}</CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("أكبر شريك")}</CardTitle></CardHeader>
          <CardContent className="text-lg font-bold">
            {holdings[0] ? `${partnerName(holdings[0].partnerId)} (${fmt(holdings[0].percentage)}%)` : "—"}
          </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("الأحداث / اكتمال المستندات")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">
            {events.length} / {docsComplete === null ? "—" : `${fmt(docsComplete)}%`}
          </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("مجموع النسب")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">
            {currentReport.totalShares > 0 ? `${fmt(currentReport.percentageSum)}%` : "—"}
            <span className="block text-sm font-normal text-muted-foreground">
              {currentReport.isComplete ? tr("مكتمل 100%") : tr("غير مكتمل بعد")}
            </span>
          </CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{tr("لوحة الملكية (من الأحداث المعتمدة)")}</CardTitle></CardHeader>
        <CardContent>
          {holdings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("لا أحداث معتمدة بعد. ابدأ بحدث تأسيس بحصص الشركاء الحالية.")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-start">
                <th className="py-2">{tr("الشريك")}</th><th>{tr("الحصص")}</th><th>{tr("النسبة")}</th>
              </tr></thead>
              <tbody>
                {holdings.map((h) => (
                  <tr key={h.partnerId} className="border-b">
                    <td className="py-2">{partnerName(h.partnerId)}</td>
                    <td>{fmt(h.shares)}</td><td>{fmt(h.percentage)}%</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="py-2">{tr("المجموع")}</td>
                  <td>{fmt(totalShares)}</td>
                  <td>{fmt(currentReport.percentageSum)}% {currentReport.isComplete ? "✓" : ""}</td>
                </tr>
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("تقرير الملكية بتاريخ")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-2">
            <Label>{tr("التاريخ")}</Label>
            <Input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
          </div>
          {report.holdings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("لا أحداث معتمدة سارية حتى")}{' '}{reportDate}.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-start">
                  <th className="py-2">{tr("الشريك")}</th><th>{tr("الحصص")}</th><th>{tr("النسبة")}</th>
                </tr></thead>
                <tbody>
                  {report.holdings.map((h) => (
                    <tr key={h.partnerId} className="border-b">
                      <td className="py-2">{partnerName(h.partnerId)}</td>
                      <td>{fmt(h.shares)}</td><td>{fmt(h.percentage)}%</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="py-2">{tr("المجموع")}</td>
                    <td>{fmt(report.totalShares)}</td>
                    <td>{fmt(report.percentageSum)}% {report.isComplete ? tr("✓ مكتمل") : tr("غير مكتمل")}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("محاكاة دخول مستثمر / جولة (دون حفظ)")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-2"><Label>{tr("اسم المستثمر (للعرض فقط)")}</Label>
              <Input value={simName} onChange={(e) => setSimName(e.target.value)} /></div>
            <div className="space-y-2"><Label>{tr("حصص جديدة")}</Label>
              <Input type="number" min="0" value={simShares} onChange={(e) => setSimShares(e.target.value)} placeholder={tr("مثال: 250")} /></div>
            <div className="space-y-2"><Label>{tr("التقييم قبل الجولة (اختياري)")}</Label>
              <Input type="number" min="0" value={simPreMoney} onChange={(e) => setSimPreMoney(e.target.value)} /></div>
            <div className="space-y-2"><Label>{tr("مبلغ الاستثمار (اختياري)")}</Label>
              <Input type="number" min="0" value={simAmount} onChange={(e) => setSimAmount(e.target.value)} /></div>
          </div>
          {!simulation ? (
            <p className="text-sm text-muted-foreground">{tr("أدخل عدد الحصص الجديدة لترى التخفيف قبل أي تنفيذ. لا يُحفظ شيء من هذه المحاكاة.")}</p>
          ) : (
            <>
              <p className="text-sm">
                {simName || tr("المستثمر")} {' '}{tr("سيملك")}{' '}<strong>{fmt(simulation.investorPercentageAfter)}%</strong>{tr("،\n                وإجمالي الحصص من")}{' '}{fmt(simulation.totalSharesBefore)} {' '}{tr("إلى")}{' '}{fmt(simulation.totalSharesAfter)}
                {simulation.pricePerShare !== null && <>{tr("، وسعر الحصة")}{' '}{fmt(simulation.pricePerShare)} {' '}{tr("ريال")}</>}
                {simulation.postMoneyValuation !== null && <>{tr("، والتقييم بعد الجولة")}{' '}{fmt(simulation.postMoneyValuation)} {' '}{tr("ريال")}</>}.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b text-start">
                    <th className="py-2">{tr("الشريك")}</th><th>{tr("نسبة قبل")}</th><th>{tr("نسبة بعد")}</th><th>{tr("التخفيف (نقطة)")}</th>
                  </tr></thead>
                  <tbody>
                    {simulation.rows.map((r) => (
                      <tr key={r.partnerId} className="border-b">
                        <td className="py-2">{r.partnerId === "__investor__" ? (simName || tr("مستثمر جديد")) : partnerName(r.partnerId)}</td>
                        <td>{fmt(r.percentageBefore)}%</td>
                        <td>{fmt(r.percentageAfter)}%</td>
                        <td>{fmt(r.dilutionPoints)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("ملف شريك مختصر")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-2">
            <Label>{tr("الشريك")}</Label>
            <select className="w-full rounded-md border bg-background p-2" value={profilePartnerId}
              onChange={(e) => setProfilePartnerId(e.target.value)}>
              <option value="">{tr("اختر الشريك")}</option>
              {partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
            </select>
          </div>
          {partners.length === 0 && (
            <p className="text-sm text-muted-foreground">{tr("لا شركاء مدخلين بعد؛ يظهر الملف بعد إدخال الشركاء وحدث التأسيس.")}</p>
          )}
          {profilePartner && (
            <div className="space-y-3 text-sm">
              <p>
                <strong>{profilePartner.name}</strong>
                {profilePartner.partner_type ? ` — ${profilePartner.partner_type}` : ""}:
                {" "}{fmt(profileHolding?.shares ?? 0)} {' '}{tr("حصة (")}{fmt(profileHolding?.percentage ?? 0)}%)
              </p>
              <div>
                <p className="font-medium">{tr("أحداثه")}</p>
                {profileEvents.length === 0
                  ? <p className="text-muted-foreground">{tr("لا أحداث لهذا الشريك بعد.")}</p>
                  : profileEvents.map((event) => (
                      <p key={event.id} className="text-muted-foreground">
                        {EVENT_TYPES[event.event_type] ?? event.event_type} — <DateText value={event.effective_date} /> — {event.status === "approved" ? tr("معتمد") : event.status === "cancelled" ? tr("ملغي") : tr("مسودة")}
                      </p>
                    ))}
              </div>
              <div>
                <p className="font-medium">{tr("مستنداته")}</p>
                {[...documentPaths(profilePartner.documents), ...profileEvents.flatMap((e) => documentPaths(e.documents))].length === 0
                  ? <p className="text-muted-foreground">{tr("لا مستندات مرتبطة بعد.")}</p>
                  : [...documentPaths(profilePartner.documents), ...profileEvents.flatMap((e) => documentPaths(e.documents))].map((path) => (
                      <p key={path} className="text-muted-foreground" dir="ltr">{path}</p>
                    ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("إدخال حدث جديد (مسودة)")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2"><Label>{tr("نوع الحدث")}</Label>
              <select className="w-full rounded-md border bg-background p-2" value={eventType}
                onChange={(e) => setEventType(e.target.value)}>
                {Object.entries(EVENT_TYPES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select></div>
            <div className="space-y-2"><Label>{tr("تاريخ السريان")}</Label>
              <Input type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} /></div>
            <div className="space-y-2"><Label>{tr("مسار المستند في حاوية documents")}</Label>
              <Input value={documentPath} onChange={(e) => setDocumentPath(e.target.value)}
                placeholder={tr("partners/.../contract.pdf")} /></div>
            <div className="space-y-2"><Label>{tr("التقييم (اختياري)")}</Label>
              <Input type="number" value={valuation} onChange={(e) => setValuation(e.target.value)} /></div>
            <div className="space-y-2"><Label>{tr("المبلغ المدفوع (اختياري)")}</Label>
              <Input type="number" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} /></div>
            <div className="space-y-2"><Label>{tr("سبب الحدث")}</Label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          </div>

          <div className="space-y-2">
            <Label>{tr("أسطر الحصص (موجب للإصدار/الدخول، سالب للخروج/النقل من)")}</Label>
            {draftLines.map((line, i) => (
              <div key={i} className="flex gap-2">
                <select className="flex-1 rounded-md border bg-background p-2" value={line.partnerId}
                  onChange={(e) => setDraftLines(draftLines.map((l, j) => j === i ? { ...l, partnerId: e.target.value } : l))}>
                  <option value="">{tr("اختر الشريك")}</option>
                  {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <Input className="w-40" type="number" placeholder={tr("عدد الحصص")} value={line.delta}
                  onChange={(e) => setDraftLines(draftLines.map((l, j) => j === i ? { ...l, delta: e.target.value } : l))} />
              </div>
            ))}
            <Button type="button" variant="outline"
              onClick={() => setDraftLines([...draftLines, { partnerId: "", delta: "" }])}>
              {' '}{tr("إضافة سطر")}{' '}</Button>
          </div>

          {preview.length > 0 && (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-start">
                <th className="py-2">{tr("الشريك")}</th><th>{tr("حصص قبل")}</th><th>{tr("حصص بعد")}</th><th>{tr("نسبة قبل")}</th><th>{tr("نسبة بعد")}</th>
              </tr></thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.partnerId} className="border-b">
                    <td className="py-2">{partnerName(r.partnerId)}</td>
                    <td>{fmt(r.sharesBefore)}</td><td>{fmt(r.sharesAfter)}</td>
                    <td>{fmt(r.percentageBefore)}%</td><td>{fmt(r.percentageAfter)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <Button onClick={saveDraft} disabled={saving || tablesMissing}>
            {saving ? tr("جارٍ الحفظ…") : tr("حفظ مسودة")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("الخط الزمني للأحداث")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {events.length === 0 && <p className="text-sm text-muted-foreground">{tr("لا أحداث مسجلة بعد.")}</p>}
          {events.map((event) => (
            <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <span className="font-medium">{EVENT_TYPES[event.event_type] ?? event.event_type}</span>
                <span className="text-sm text-muted-foreground"> — <DateText value={event.effective_date} /></span>
                <div className="text-sm text-muted-foreground">
                  {lines.filter((l) => l.event_id === event.id)
                    .map((l) => `${partnerName(l.partner_id)}: ${Number(l.shares_delta) > 0 ? "+" : ""}${fmt(Number(l.shares_delta))}`)
                    .join(tr("، "))}
                  {event.reason ? ` — ${event.reason}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={event.status === "approved" ? "default" : "secondary"}>
                  {event.status === "approved" ? tr("معتمد") : event.status === "cancelled" ? tr("ملغي") : tr("مسودة")}
                </Badge>
                {event.status === "draft" && (
                  <Button size="sm" onClick={() => void approve(event)}>{tr("اعتماد")}</Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
