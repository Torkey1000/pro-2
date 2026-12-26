/** رسالة تحقق بمفاتيح عربية تُترجم في الواجهة، مع تعويض {0}. */
function msg(source: string, ...vars: unknown[]): string {
  let text = source;
  vars.forEach((v, i) => { text = text.split(`{${i}}`).join(String(v ?? "")); });
  return text;
}
/** منطق حساب الملكية النقي: قابل للاختبار بلا قاعدة بيانات. */

export interface HoldingLine {
  partnerId: string;
  sharesDelta: number;
}

export interface Holding {
  partnerId: string;
  shares: number;
  percentage: number;
}

/** تجميع حصص كل شريك من أسطر أحداث معتمدة، وحساب النسب. */
export function computeHoldings(lines: HoldingLine[]): Holding[] {
  const byPartner = new Map<string, number>();
  for (const line of lines) {
    byPartner.set(line.partnerId, (byPartner.get(line.partnerId) ?? 0) + line.sharesDelta);
  }
  const total = [...byPartner.values()].reduce((sum, v) => sum + v, 0);
  return [...byPartner.entries()]
    .map(([partnerId, shares]) => ({
      partnerId,
      shares,
      percentage: total > 0 ? (shares / total) * 100 : 0,
    }))
    .sort((a, b) => b.shares - a.shares);
}

export interface PreviewRow {
  partnerId: string;
  sharesBefore: number;
  sharesAfter: number;
  percentageBefore: number;
  percentageAfter: number;
}

/** معاينة أثر حدث مقترح على الملكية قبل اعتماده. */
export function previewEvent(current: HoldingLine[], proposed: HoldingLine[]): PreviewRow[] {
  const before = new Map(computeHoldings(current).map((h) => [h.partnerId, h]));
  const after = new Map(computeHoldings([...current, ...proposed]).map((h) => [h.partnerId, h]));
  const ids = new Set([...before.keys(), ...after.keys()]);
  return [...ids]
    .map((partnerId) => ({
      partnerId,
      sharesBefore: before.get(partnerId)?.shares ?? 0,
      sharesAfter: after.get(partnerId)?.shares ?? 0,
      percentageBefore: before.get(partnerId)?.percentage ?? 0,
      percentageAfter: after.get(partnerId)?.percentage ?? 0,
    }))
    .sort((a, b) => b.sharesAfter - a.sharesAfter);
}

/** التحقق من قواعد السجل قبل الاعتماد. يعيد رسالة خطأ عربية أو null. */
export function validateApproval(
  current: HoldingLine[],
  proposed: HoldingLine[],
  documentsCount: number,
): string | null {
  if (proposed.length === 0) return msg("الحدث بلا أسطر حصص.");
  if (documentsCount === 0) return msg("لا يُعتمد حدث بلا مستند مرفق.");
  const rows = previewEvent(current, proposed);
  const negative = rows.find((r) => r.sharesAfter < 0);
  if (negative) return msg("الحدث يجعل حصص أحد الشركاء سالبة.");
  const totalAfter = rows.reduce((sum, r) => sum + r.sharesAfter, 0);
  if (totalAfter <= 0) return msg("إجمالي الحصص بعد الحدث يجب أن يكون أكبر من صفر.");
  return null;
}

export interface DatedHoldingLine extends HoldingLine {
  effectiveDate: string;
  status: string;
}

export interface OwnershipReport {
  asOf: string;
  holdings: Holding[];
  totalShares: number;
  percentageSum: number;
  /** مجموع النسب 100% ولا حصص سالبة وإجمالي موجب. */
  isComplete: boolean;
}

/** تقرير ملكية بتاريخ: الأحداث المعتمدة السارية حتى ذلك التاريخ فقط. */
export function ownershipAsOf(lines: DatedHoldingLine[], asOf: string): OwnershipReport {
  const included = lines.filter((l) => l.status === "approved" && l.effectiveDate <= asOf);
  const holdings = computeHoldings(included).filter((h) => h.shares !== 0);
  const totalShares = holdings.reduce((s, h) => s + h.shares, 0);
  const percentageSum = holdings.reduce((s, h) => s + h.percentage, 0);
  return {
    asOf,
    holdings,
    totalShares,
    percentageSum,
    isComplete:
      totalShares > 0 &&
      holdings.every((h) => h.shares > 0) &&
      Math.abs(percentageSum - 100) < 0.01,
  };
}

export interface InvestorSimulationRow extends PreviewRow {
  /** التخفيف بالنقاط المئوية: نسبة قبل ناقص نسبة بعد. */
  dilutionPoints: number;
}

export interface InvestorSimulation {
  rows: InvestorSimulationRow[];
  investorPercentageAfter: number;
  totalSharesBefore: number;
  totalSharesAfter: number;
  pricePerShare: number | null;
  postMoneyValuation: number | null;
}

/**
 * محاكاة دخول مستثمر/جولة دون أي حفظ: حصص جديدة للمستثمر تخفف الحاليين.
 * التقييم قبل الجولة والمبلغ اختياريان لحساب سعر الحصة والتقييم بعد الجولة.
 */
export function simulateInvestorEntry(
  current: HoldingLine[],
  investorId: string,
  newShares: number,
  options: { preMoneyValuation?: number | null; amountInvested?: number | null } = {},
): InvestorSimulation {
  const rows = previewEvent(current, [{ partnerId: investorId, sharesDelta: newShares }]).map(
    (r) => ({ ...r, dilutionPoints: r.percentageBefore - r.percentageAfter }),
  );
  const investor = rows.find((r) => r.partnerId === investorId);
  const amount = options.amountInvested ?? null;
  const pre = options.preMoneyValuation ?? null;
  return {
    rows,
    investorPercentageAfter: investor?.percentageAfter ?? 0,
    totalSharesBefore: rows.reduce((s, r) => s + r.sharesBefore, 0),
    totalSharesAfter: rows.reduce((s, r) => s + r.sharesAfter, 0),
    pricePerShare: amount !== null && newShares > 0 ? amount / newShares : null,
    postMoneyValuation: pre !== null && amount !== null ? pre + amount : null,
  };
}
