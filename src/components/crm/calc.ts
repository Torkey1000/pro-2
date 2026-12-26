/* منطق CRM نقي — مرحلة 7: فرص بمراحل واحتمالية وقيمة مرجحة، عروض أسعار
   ببنود وضريبة وتحويل إلى فاتورة أو مشروع، ومتابعات ومهام بتنبيه استحقاق.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { invoiceTotals, round2, type InvoiceLineInput, type InvoiceTotals } from "../finance/calc.ts";

export type OpportunityStage =
  | "lead" | "qualified" | "proposal" | "negotiation" | "won" | "lost";

export const STAGES: OpportunityStage[] =
  ["lead", "qualified", "proposal", "negotiation", "won", "lost"];

/** احتمالية إغلاق افتراضية لكل مرحلة؛ قابلة للتعديل على الفرصة نفسها. */
export const STAGE_PROBABILITY: Record<OpportunityStage, number> = {
  lead: 10, qualified: 30, proposal: 50, negotiation: 75, won: 100, lost: 0,
};

export const isOpenStage = (s: string) => s !== "won" && s !== "lost";

/** القيمة المرجحة = القيمة × الاحتمالية؛ المكسوبة كاملة والخاسرة صفر. */
export function weightedValue(value: number, probability: number, stage: string): number {
  if (stage === "won") return round2(value);
  if (stage === "lost") return 0;
  const p = Math.min(Math.max(Number(probability) || 0, 0), 100);
  return round2((Number(value) || 0) * p / 100);
}

export interface OpportunityLike {
  stage: string;
  value: number;
  probability: number;
  expected_close_date?: string | null;
}

export interface PipelineSummary {
  openCount: number; wonCount: number; lostCount: number;
  openValue: number;        // مجموع قيم الفرص المفتوحة
  weightedValue: number;    // مجموع المرجح للمفتوحة
  wonValue: number;
  winRate: number;          // مكسوبة / (مكسوبة+خاسرة) %
  byStage: { stage: OpportunityStage; count: number; value: number; weighted: number }[];
}

export function pipelineSummary(opps: OpportunityLike[]): PipelineSummary {
  const byStage = STAGES.map((stage) => {
    const rows = opps.filter((o) => o.stage === stage);
    return {
      stage, count: rows.length,
      value: round2(rows.reduce((s, o) => s + (Number(o.value) || 0), 0)),
      weighted: round2(rows.reduce(
        (s, o) => s + weightedValue(o.value, o.probability, o.stage), 0)),
    };
  });
  const open = opps.filter((o) => isOpenStage(o.stage));
  const won = opps.filter((o) => o.stage === "won");
  const lost = opps.filter((o) => o.stage === "lost");
  const decided = won.length + lost.length;
  return {
    openCount: open.length, wonCount: won.length, lostCount: lost.length,
    openValue: round2(open.reduce((s, o) => s + (Number(o.value) || 0), 0)),
    weightedValue: round2(open.reduce(
      (s, o) => s + weightedValue(o.value, o.probability, o.stage), 0)),
    wonValue: round2(won.reduce((s, o) => s + (Number(o.value) || 0), 0)),
    winRate: decided ? round2(won.length / decided * 100) : 0,
    byStage,
  };
}

/** المرحلة التالية في المسار (المكسوبة والخاسرة نهائيتان). */
export function nextStage(stage: string): OpportunityStage | null {
  const flow: OpportunityStage[] = ["lead", "qualified", "proposal", "negotiation", "won"];
  const i = flow.indexOf(stage as OpportunityStage);
  return i >= 0 && i < flow.length - 1 ? flow[i + 1] : null;
}

export type QuoteStatus = "draft" | "sent" | "accepted" | "rejected" | "expired" | "converted";

/** مجاميع عرض السعر بنفس حساب الفاتورة: خصم بند ثم ضريبة لكل بند. */
export const quoteTotals = (lines: InvoiceLineInput[]): InvoiceTotals => invoiceTotals(lines);

/** عرض منتهي الصلاحية إن تجاوز تاريخه ولم يُقبل أو يُحوَّل. */
export function deriveQuoteStatus(
  status: string, validUntil: string | null,
  today = new Date().toISOString().slice(0, 10),
): QuoteStatus {
  if (status === "accepted" || status === "rejected" || status === "converted")
    return status as QuoteStatus;
  if (validUntil && validUntil < today) return "expired";
  return (status as QuoteStatus) || "draft";
}

export interface QuoteLike {
  number: string;
  client_id?: string | null;
  client_name: string;
  opportunity_id?: string | null;
  project_id?: string | null;
}

/** حمولة تحويل العرض إلى فاتورة مبيعات مسودة بنفس البنود والمجاميع. */
export function quoteToInvoice(
  quote: QuoteLike, lines: InvoiceLineInput[], issueDate: string,
) {
  const totals = quoteTotals(lines);
  return {
    invoice: {
      kind: "sales", number: `INV-${quote.number}`,
      client_id: quote.client_id ?? null, partner_name: quote.client_name,
      project_id: quote.project_id ?? null, issue_date: issueDate,
      status: "draft", subtotal: totals.subtotal, discount: totals.discount,
      taxable: totals.taxable, vat: totals.vat, total: totals.total,
      notes: `من عرض السعر ${quote.number}`,
    },
    lines: lines.map((l) => ({
      description: l.description, quantity: Number(l.quantity) || 0,
      unit_price: Number(l.unit_price) || 0,
      discount_percent: Number(l.discount_percent) || 0,
      vat_rate: l.vat_rate ?? 15,
      line_total: round2(((Number(l.quantity) || 0) * (Number(l.unit_price) || 0))
        * (1 - (Number(l.discount_percent) || 0) / 100)
        * (1 + (l.vat_rate ?? 15) / 100)),
    })),
    totals,
  };
}

/** حمولة تحويل العرض إلى مشروع بميزانية إجمالي العرض. */
export function quoteToProject(quote: QuoteLike, lines: InvoiceLineInput[], startDate: string) {
  const totals = quoteTotals(lines);
  return {
    title: `مشروع ${quote.client_name} — عرض ${quote.number}`,
    description: `محول من عرض السعر ${quote.number}`,
    client_id: quote.client_id ?? null,
    start_date: startDate, status: "planned", priority: "medium",
    budget: totals.total, revenue: totals.total, progress: 0,
  };
}

export type ActivityKind = "follow_up" | "task" | "call" | "meeting" | "email";
export type DueState = "overdue" | "today" | "upcoming" | "done" | "no_date";

/** حالة استحقاق متابعة/مهمة للتنبيه: متأخرة أو اليوم أو قادمة. */
export function dueState(
  dueDate: string | null, status: string,
  today = new Date().toISOString().slice(0, 10),
): DueState {
  if (status === "done" || status === "cancelled") return "done";
  if (!dueDate) return "no_date";
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  return "upcoming";
}

export interface ActivityLike {
  due_date: string | null;
  status: string;
}

/** عدّادات التنبيه: متأخرة ومستحقة اليوم من المتابعات والمهام المفتوحة. */
export function activityAlerts(activities: ActivityLike[], today?: string) {
  const states = activities.map((a) => dueState(a.due_date, a.status, today));
  return {
    overdue: states.filter((s) => s === "overdue").length,
    today: states.filter((s) => s === "today").length,
    upcoming: states.filter((s) => s === "upcoming").length,
    open: activities.filter((a) => a.status !== "done" && a.status !== "cancelled").length,
  };
}

/** أخطاء تحقق فرصة قبل الحفظ. */
export function validateOpportunity(o: {
  title?: string; value?: number; probability?: number;
}): string[] {
  const errors: string[] = [];
  if (o.title !== undefined && !o.title.trim()) errors.push("اكتب عنوان الفرصة");
  if ((Number(o.value) || 0) < 0) errors.push("قيمة الفرصة لا تكون سالبة");
  const p = Number(o.probability);
  if (!Number.isNaN(p) && (p < 0 || p > 100)) errors.push("الاحتمالية بين صفر و100");
  return errors;
}

/** أخطاء تحقق عرض سعر: عميل وبند واحد على الأقل بكمية وسعر. */
export function validateQuote(clientName: string, lines: InvoiceLineInput[]): string[] {
  const errors: string[] = [];
  if (!clientName.trim()) errors.push("اختر العميل أو اكتب اسمه");
  if (!lines.some((l) => l.description.trim() && Number(l.quantity) > 0 && Number(l.unit_price) >= 0))
    errors.push("أضف بنداً واحداً على الأقل بوصف وكمية");
  return errors;
}
