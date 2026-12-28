/* شركاء داخليون/اتفاقيون (طلب تركي 2026-12-28): سجل داخلي سري
   داخل حساب المنشأة فقط، منفصل تماماً عن الشركاء المسجلين في
   السجل التجاري وسجل الحصص الرسمي. لا ادعاء قانوني ولا تسجيل
   رسمي؛ الحفظ لمتابعة الأنصبة والمبالغ المدفوعة وتوزيع الأرباح. */

export interface InternalPartner {
  id?: string;
  name: string;
  sharePercent: number;
  paidAmount: number;
  paidDate?: string | null;
  notes?: string | null;
  status?: string;
  deletedAt?: string | null;
}

export const activeInternalPartners = (rows: InternalPartner[]): InternalPartner[] =>
  rows.filter((r) => !r.deletedAt && (r.status ?? "active") === "active");

export const totalSharePercent = (rows: InternalPartner[]): number =>
  Math.round(activeInternalPartners(rows).reduce((s, r) => s + (Number(r.sharePercent) || 0), 0) * 100) / 100;

export const totalPaidAmount = (rows: InternalPartner[]): number =>
  Math.round(activeInternalPartners(rows).reduce((s, r) => s + (Number(r.paidAmount) || 0), 0) * 100) / 100;

/** تنبيه لا منع قاس: المجموع قد لا يكتمل أثناء الإدخال. */
export function shareTotalWarning(rows: InternalPartner[]): "ok" | "under" | "over" | "empty" {
  const active = activeInternalPartners(rows);
  if (!active.length) return "empty";
  const total = totalSharePercent(rows);
  if (Math.abs(total - 100) < 0.005) return "ok";
  return total < 100 ? "under" : "over";
}

export interface DistributionLine {
  name: string;
  sharePercent: number;
  amount: number;
}

/** توزيع ربح اختياري بنسب الشركاء الداخليين؛ الباقي إن لم تكتمل 100% يظهر صراحة. */
export function distributeProfit(rows: InternalPartner[], profit: number): {
  lines: DistributionLine[]; distributed: number; remainder: number;
} {
  const lines = activeInternalPartners(rows).map((r) => ({
    name: r.name,
    sharePercent: Number(r.sharePercent) || 0,
    amount: Math.round(profit * (Number(r.sharePercent) || 0)) / 100,
  }));
  const distributed = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  return { lines, distributed, remainder: Math.round((profit - distributed) * 100) / 100 };
}

export function validateInternalPartner(input: {
  name: string; sharePercent: number; paidAmount: number;
}): string | null {
  if (input.name.trim().length < 2) return "name";
  if (!Number.isFinite(input.sharePercent) || input.sharePercent < 0 || input.sharePercent > 100) return "share";
  if (!Number.isFinite(input.paidAmount) || input.paidAmount < 0) return "paid";
  return null;
}

export interface PartnerPayment { amount: number; paidDate?: string | null; method?: string | null; notes?: string | null }
export interface ShareChange { oldPercent: number; newPercent: number; effectiveDate: string; reason?: string | null }
export interface PartnerDistribution { periodLabel: string; amount: number; paidDate?: string | null }

/** كشف حساب شريك: دفعاته وتغييرات نسبته وتوزيعاته وصافي موقفه. */
export function partnerStatement(
  partner: InternalPartner, payments: PartnerPayment[],
  changes: ShareChange[], distributions: PartnerDistribution[],
) {
  const paidTotal = Math.round(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100;
  const distributedTotal = Math.round(distributions.reduce((s, d) => s + (Number(d.amount) || 0), 0) * 100) / 100;
  return {
    name: partner.name, sharePercent: partner.sharePercent,
    payments, changes, distributions, paidTotal, distributedTotal,
    netPosition: Math.round((paidTotal - distributedTotal) * 100) / 100,
  };
}

/** خطة تحويل مؤسسة إلى شركة: نقل الاتفاقيين لأنصبة ملكية دون فقدان التاريخ. */
export function conversionPlan(rows: InternalPartner[], targetLegalForm: string) {
  const active = activeInternalPartners(rows);
  return {
    targetLegalForm,
    partners: active.map((r) => ({
      name: r.name, sharePercent: r.sharePercent, paidAmount: r.paidAmount,
      source: "internal_agreement" as const,
    })),
    totalSharePercent: totalSharePercent(rows),
    totalPaidAmount: totalPaidAmount(rows),
    warning: shareTotalWarning(rows),
    steps: [
      "snapshot", "review_shares", "update_legal_form",
      "create_ownership_event", "keep_history", "export_backup",
    ] as const,
  };
}
