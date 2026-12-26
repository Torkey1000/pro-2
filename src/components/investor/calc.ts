/* منطق بوابة المستثمر النقي — مرحلة 10: ملخص ملكية مستثمر من سجل
   الحصص المعتمد، سجل أحداثه، تقرير شركة مجمع للمعاينة الإدارية،
   وتحقق مدخلات الربط. جلسة المستثمر الفعلية تقرأ من دوال RPC
   المقيدة في الهجرة؛ هذا المنطق لمعاينة الموظف واختبار الحساب. */
import { computeHoldings } from "../partners/ownership/calc.ts";
import { scopeCompany, type Row } from "../assistant/calc.ts";

const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface LedgerLine {
  partner_id: string;
  shares_delta: number;
  price_per_share?: number | null;
  status: string;
  effective_date: string;
  event_type: string;
  valuation?: number | null;
  company_id?: string | null;
}

export interface InvestorSummary {
  partnerId: string;
  shares: number;
  totalShares: number;
  percentage: number;
  approvedEvents: number;
  lastEventDate: string | null;
}

/** أحداث معتمدة سارية حتى اليوم ولشركة الربط (أو بلا شركة قديمة). */
function approvedLines(lines: LedgerLine[], companyId: string | null, today: string) {
  return lines.filter((l) =>
    l.status === "approved" && l.effective_date <= today &&
    (!companyId || !l.company_id || l.company_id === companyId));
}

export function investorSummary(
  lines: LedgerLine[], partnerId: string, companyId: string | null, today: string,
): InvestorSummary {
  const approved = approvedLines(lines, companyId, today);
  const holdings = computeHoldings(approved.map((l) => ({
    partnerId: l.partner_id, sharesDelta: num(l.shares_delta),
  })));
  const mine = holdings.find((h) => h.partnerId === partnerId);
  const own = approved.filter((l) => l.partner_id === partnerId);
  return {
    partnerId,
    shares: mine?.shares ?? 0,
    totalShares: holdings.reduce((s, h) => s + h.shares, 0),
    percentage: round2(mine?.percentage ?? 0),
    approvedEvents: own.length,
    lastEventDate: own.length
      ? own.map((l) => l.effective_date).sort().at(-1) ?? null : null,
  };
}

export interface InvestorHistoryRow {
  effectiveDate: string;
  eventType: string;
  sharesDelta: number;
  pricePerShare: number | null;
  valuation: number | null;
  runningShares: number;
}

/** سجل أحداث المستثمر وحده مرتباً مع رصيد حصص تراكمي. */
export function investorHistory(
  lines: LedgerLine[], partnerId: string, companyId: string | null, today: string,
): InvestorHistoryRow[] {
  const own = approvedLines(lines, companyId, today)
    .filter((l) => l.partner_id === partnerId)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  let running = 0;
  return own.map((l) => {
    running = round2(running + num(l.shares_delta));
    return {
      effectiveDate: l.effective_date,
      eventType: l.event_type,
      sharesDelta: num(l.shares_delta),
      pricePerShare: l.price_per_share == null ? null : num(l.price_per_share),
      valuation: l.valuation == null ? null : num(l.valuation),
      runningShares: running,
    };
  });
}

export interface CompanyReport {
  salesTotal: number;
  salesCount: number;
  purchaseTotal: number;
  receivables: number;
  projectsCount: number;
  opportunitiesWeighted: number;
}

/** نفس مجاميع دالة investor_company_report في الهجرة، للمعاينة. */
export function companyReport(
  invoices: Row[], payments: Row[], projects: Row[], opportunities: Row[],
  companyId: string | null,
): CompanyReport {
  const inv = scopeCompany(invoices, companyId);
  const live = inv.filter((i) => !["draft", "cancelled"].includes(str(i.status)));
  const sales = live.filter((i) => str(i.kind) === "sales");
  const purchases = live.filter((i) => str(i.kind) === "purchase");
  const paid = new Map<string, number>();
  for (const p of payments) {
    const id = str(p.invoice_id);
    if (id) paid.set(id, round2((paid.get(id) ?? 0) + num(p.amount)));
  }
  const receivables = sales
    .filter((i) => ["issued", "partially_paid", "overdue"].includes(str(i.status)))
    .reduce((s, i) => s + Math.max(0, num(i.total) - (paid.get(str(i.id)) ?? 0)), 0);
  const weighted = scopeCompany(opportunities, companyId)
    .filter((o) => !["won", "lost"].includes(str(o.stage)))
    .reduce((s, o) => s + num(o.value) * num(o.probability) / 100, 0);
  const sum = (rows: Row[]) => round2(rows.reduce((s, r) => s + num(r.total), 0));
  return {
    salesTotal: sum(sales),
    salesCount: sales.length,
    purchaseTotal: sum(purchases),
    receivables: round2(receivables),
    projectsCount: projects.length,
    opportunitiesWeighted: round2(weighted),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** تحقق ربط مستثمر قبل الحفظ؛ رسائل عربية بمفاتيح قاموس. */
export function validateLinkInput(input: {
  partnerId: string; userId: string; email: string; companyId: string | null;
}): string[] {
  const errors: string[] = [];
  if (!input.companyId) errors.push("لا شركة حالية محددة للربط.");
  if (!input.partnerId) errors.push("اختر الشريك المستثمر.");
  if (!UUID.test(input.userId.trim())) {
    errors.push("معرّف المستخدم يجب أن يكون UUID لحساب مصادق موجود.");
  }
  if (input.email.trim() && !EMAIL.test(input.email.trim())) {
    errors.push("بريد الدعوة غير صالح.");
  }
  return errors;
}

export const isActiveLink = (link: Row) => str(link.status) === "active";
