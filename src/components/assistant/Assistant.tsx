import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bot, RefreshCw, SendHorizonal, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { fmt, str, type Row } from "@/lib/ops";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  answerQuestion, EMPTY_DATA, EXAMPLE_QUESTIONS,
  type AssistantAnswer, type AssistantData,
} from "./calc";

type LooseQuery = {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: Row[] | null; error: { message: string } | null }>;
  };
};
const loose = supabase as unknown as LooseQuery;

/** مصادر اللقطة بأعمدة بيضاء مقللة: لا رواتب ولا هوية ولا آيبان. */
const SOURCES: { key: keyof AssistantData; table: string; columns: string; labelKey: string }[] = [
  { key: "invoices", table: "invoices", labelKey: "الفواتير",
    columns: "id,company_id,kind,number,partner_name,status,total,issue_date,due_date" },
  { key: "invoicePayments", table: "invoice_payments", labelKey: "دفعات الفواتير",
    columns: "id,company_id,invoice_id,amount" },
  { key: "clients", table: "clients", labelKey: "العملاء", columns: "id,company_id,name" },
  { key: "projects", table: "projects", labelKey: "المشاريع", columns: "id,company_id,title,status,budget" },
  { key: "employees", table: "employees", labelKey: "الموارد البشرية", columns: "id,company_id,department,position" },
  { key: "opportunities", table: "crm_opportunities", labelKey: "علاقات العملاء CRM",
    columns: "id,company_id,stage,value,probability" },
  { key: "documents", table: "company_documents", labelKey: "المستندات والتراخيص",
    columns: "id,company_id,title,expiry_date,status" },
  { key: "assets", table: "fixed_assets", labelKey: "الأصول الثابتة والإهلاك",
    columns: "id,company_id,status,cost,accumulated_depreciation" },
  { key: "products", table: "products", labelKey: "المخزون",
    columns: "id,company_id,sku,name_ar,min_stock,is_active" },
  { key: "stockMovements", table: "stock_movements", labelKey: "حركات المخزون",
    columns: "id,company_id,product_id,warehouse_id,kind,quantity,unit_cost,movement_date,created_at" },
  { key: "partners", table: "company_partners", labelKey: "الشركاء والحصص", columns: "*" },
  { key: "bankAccounts", table: "bank_accounts", labelKey: "الحسابات البنكية",
    columns: "id,company_id,name,bank_name,opening_balance,is_active" },
  { key: "bankTransactions", table: "bank_transactions", labelKey: "حركات البنك",
    columns: "id,company_id,bank_account_id,amount" },
];

interface Turn { question: string; answer: AssistantAnswer }

/**
 * مساعد داخل النظام (مرحلة 9): يجيب من لقطة بياناته الحالية بقواعد
 * محلية، بمصادر وروابط وأرقام، ويقترح إجراءات دون تنفيذها.
 * افتراضياً بلا أي نموذج خارجي أو مفتاح، ولا تُحفظ الأسئلة.
 */
export default function Assistant() {
  const [data, setData] = useState<AssistantData>(EMPTY_DATA);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const [company, events, lines, ...results] = await Promise.all([
      fetchCurrentCompany(),
      loose.from("ownership_events").select("id,status,effective_date"),
      loose.from("ownership_event_lines").select("id,event_id,partner_id,shares_delta"),
      ...SOURCES.map((s) => loose.from(s.table).select(s.columns)),
    ]);
    setCompanyId(company ? str(company.id) || null : null);
    const next: AssistantData = { ...EMPTY_DATA };
    const missing: string[] = [];
    results.forEach((res, i) => {
      if (res.error) missing.push(SOURCES[i].labelKey);
      else next[SOURCES[i].key] = res.data ?? [];
    });
    if (events.error || lines.error) {
      missing.push("سجل الحصص");
      next.ownershipLines = [];
    } else {
      const byId = new Map((events.data ?? []).map((e) => [str(e.id), e]));
      next.ownershipLines = (lines.data ?? []).map((l) => ({
        ...l,
        status: str(byId.get(str(l.event_id))?.status),
        effective_date: str(byId.get(str(l.event_id))?.effective_date),
      }));
    }
    setData(next);
    setUnavailable(missing);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const ask = (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    const today = new Date().toISOString().slice(0, 10);
    setTurns((prev) => [{ question: q, answer: answerQuestion(q, data, companyId, today) }, ...prev]);
    setQuestion("");
  };

  const renderVar = (v: string | number) => (typeof v === "number" ? fmt(v) : tr(v));

  return (
    <div className="space-y-4">
      <Alert>
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>{tr("حدود المساعد — اقرأها قبل الاعتماد عليه")}</AlertTitle>
        <AlertDescription className="space-y-1">
          <p>{tr("مساعد قواعد محلي داخل النظام: ليس نموذجاً لغوياً، ولا يتصل بأي خدمة ذكاء خارجية، ولا يحتاج مفتاحاً. يجيب فقط عن موضوعات مدعومة من بيانات النظام الحالية، وقد لا يفهم صياغات خارجها.")}</p>
          <p>{tr("قراءة فقط: لا ينفّذ إجراءً ولا يعدّل بيانات ولا يقبل SQL. الأرقام بقدر اكتمال البيانات المسجلة؛ راجع المصدر قبل أي قرار. لا تُحفظ أسئلتك.")}</p>
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2 space-y-0">
          <Bot className="h-5 w-5 text-primary" />
          <CardTitle>{tr("اسأل عن بيانات شركتك")}</CardTitle>
          <Badge variant="secondary">{tr("قواعد محلية — بلا مفتاح خارجي")}</Badge>
          <Button type="button" variant="ghost" size="icon" className="ms-auto"
            onClick={() => void load()} disabled={loading}
            aria-label={tr("تحديث لقطة البيانات")} title={tr("تحديث لقطة البيانات")}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <Input value={question} onChange={(e) => setQuestion(e.target.value)}
              placeholder={tr("مثال: ما الفواتير المتأخرة؟")}
              aria-label={tr("سؤالك للمساعد")} />
            <Button type="submit" disabled={loading || !question.trim()}>
              <SendHorizonal className="me-1 h-4 w-4" />{tr("اسأل")}
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLE_QUESTIONS.map((example) => (
              <button key={example} type="button" disabled={loading} onClick={() => ask(example)}
                className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent disabled:opacity-50">
                {tr(example)}
              </button>
            ))}
          </div>
          {loading && <p className="text-sm text-muted-foreground">{tr("جارٍ جلب لقطة بيانات النظام…")}</p>}
          {!loading && unavailable.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tr("مصادر غير متاحة حالياً (هجرة غير مطبقة أو خطأ)، وإجاباتها ناقصة: {0}",
                unavailable.map((k) => tr(k)).join("، "))}
            </p>
          )}
        </CardContent>
      </Card>

      {turns.map((turn, i) => (
        <Card key={`${turn.question}-${turns.length - i}`}>
          <CardHeader className="space-y-1">
            <p className="text-sm text-muted-foreground">{turn.question}</p>
            <CardTitle className="text-base">{tr(turn.answer.titleKey)}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="list-inside list-disc space-y-1 text-sm">
              {turn.answer.lines.map((l, j) => (
                <li key={j}>{tr(l.key, ...l.vars.map(renderVar))}</li>
              ))}
            </ul>
            {turn.answer.sources.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>{tr("المصادر:")}</span>
                {turn.answer.sources.map((s) => (
                  <Link key={`${s.labelKey}-${s.route}`} to={s.route}
                    className="rounded-full border px-2 py-0.5 hover:bg-accent">
                    {tr(s.labelKey)} ({fmt(s.count)} {tr("سجل")})
                  </Link>
                ))}
              </p>
            )}
            {turn.answer.actions.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted-foreground">{tr("إجراء مقترح — تنفّذه بنفسك:")}</span>
                {turn.answer.actions.map((a) => (
                  <Link key={`${a.labelKey}-${a.route}`} to={a.route}
                    className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20">
                    {tr(a.labelKey)}
                  </Link>
                ))}
              </p>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
