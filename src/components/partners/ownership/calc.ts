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
  if (proposed.length === 0) return "الحدث بلا أسطر حصص.";
  if (documentsCount === 0) return "لا يُعتمد حدث بلا مستند مرفق.";
  const rows = previewEvent(current, proposed);
  const negative = rows.find((r) => r.sharesAfter < 0);
  if (negative) return "الحدث يجعل حصص أحد الشركاء سالبة.";
  const totalAfter = rows.reduce((sum, r) => sum + r.sharesAfter, 0);
  if (totalAfter <= 0) return "إجمالي الحصص بعد الحدث يجب أن يكون أكبر من صفر.";
  return null;
}
