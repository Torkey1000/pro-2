/* منطق مشتريات نقي: حالة أمر الشراء من الاستلام، المتبقي للاستلام،
   المطابقة الثلاثية (أمر/استلام/فاتورة) كمية وسعراً، ورصيد المورد.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { round2 } from "../finance/calc.ts";

export const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

export type PoStatus = "draft" | "pending_approval" | "approved" | "rejected"
  | "partially_received" | "received" | "cancelled";

/** الحالات الموحدة لأمر الشراء: الواجهة وقيد purchase_orders_status_check
 *  في هجرة 20261227040000 يستعملان هذه القيم حرفياً ولا غيرها. */
export const PO_STATUSES: PoStatus[] = [
  "draft", "pending_approval", "approved", "rejected",
  "partially_received", "received", "cancelled",
];

/** تطبيع قيم حالة قديمة من مخطط أقدم إلى القيم الموحدة؛ المجهول يعود كما هو. */
const PO_STATUS_ALIASES: Record<string, PoStatus> = {
  pending: "pending_approval", submitted: "pending_approval",
  sent: "pending_approval", awaiting_approval: "pending_approval",
  partial: "partially_received", partially: "partially_received",
  completed: "received", closed: "received", fulfilled: "received",
  canceled: "cancelled", void: "cancelled",
};
export const normalizePoStatus = (status: string): PoStatus =>
  (PO_STATUSES as string[]).includes(status)
    ? status as PoStatus
    : PO_STATUS_ALIASES[status] ?? "draft";

/** تحويل طلب شراء لأمر: معتمد فقط، ولا تحويل ثانٍ إن وُجد أمر مرتبط. */
export const canConvertRequest = (status: string, existingPoId: string | null | undefined): boolean =>
  status === "approved" && !existingPoId;

export interface RequestLineLike {
  product_id?: string | null; description: string;
  quantity: number; estimated_price: number;
}
/** بنود طلب معتمد ← بنود أمر شراء (السعر التقديري سعر وحدة، ضريبة 15%). */
export const requestLinesToPoLines = (lines: RequestLineLike[]) =>
  lines.filter((l) => l.description.trim() && Number(l.quantity) > 0).map((l) => ({
    product_id: l.product_id || null,
    description: l.description.trim(),
    quantity: Number(l.quantity) || 0,
    unit_price: Number(l.estimated_price) || 0,
    discount_percent: 0,
    vat_rate: 15,
  }));

export interface PoLineLike { id: string; quantity: number; unit_price: number }
export interface ReceiptLineLike { purchase_order_line_id: string; quantity_received: number }

/** المستلم فعلياً لكل بند أمر شراء. */
export function receivedByLine(receiptLines: ReceiptLineLike[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of receiptLines) {
    m.set(l.purchase_order_line_id,
      round3((m.get(l.purchase_order_line_id) ?? 0) + (Number(l.quantity_received) || 0)));
  }
  return m;
}

export const remainingToReceive = (ordered: number, received: number) =>
  round3(Math.max(0, round3(ordered) - round3(received)));

/** حالة الاستلام المشتقة لأمر معتمد: لا استلام/جزئي/كامل. غير المعتمد ثابت. */
export function derivePoStatus(status: PoStatus, lines: PoLineLike[], received: Map<string, number>): PoStatus {
  if (!["approved", "partially_received", "received"].includes(status)) return status;
  if (!lines.length) return status;
  const anyReceived = lines.some((l) => (received.get(l.id) ?? 0) > 0);
  const allReceived = lines.every((l) => remainingToReceive(l.quantity, received.get(l.id) ?? 0) === 0);
  if (allReceived) return "received";
  return anyReceived ? "partially_received" : "approved";
}

/** تحقق استلام بند: موجب ولا يتجاوز المتبقي من الأمر (لا استلام زائد صامت). */
export function validateReceipt(ordered: number, alreadyReceived: number, quantity: number): string | null {
  if (!(quantity > 0)) return "كمية الاستلام يجب أن تكون أكبر من صفر";
  if (round3(quantity) > remainingToReceive(ordered, alreadyReceived)) {
    return "كمية الاستلام تتجاوز المتبقي من أمر الشراء {0}";
  }
  return null;
}

export type MatchStatus = "matched" | "qty_variance" | "price_variance" | "qty_and_price_variance";

export interface MatchLineInput {
  orderedQty: number;
  orderedPrice: number;
  receivedQty: number;
  invoicedQty: number;      // شاملاً الفواتير السابقة على البند نفسه
  invoicePrice: number;
}

export interface MatchLineResult {
  status: MatchStatus;
  qtyVariance: number;       // مفوتر − مستلم (موجب فوترة فوق الاستلام)
  priceVariance: number;     // سعر الفاتورة − سعر الأمر
  amountVariance: number;    // أثر فرق السعر على الكمية المفوترة
}

/**
 * مطابقة ثلاثية لبند: الكمية المفوترة لا تتجاوز المستلمة ولا المطلوبة،
 * وسعر الفاتورة يساوي سعر الأمر ضمن سماحية سعرية (افتراضياً صفر).
 * فوترة أقل من المستلم جزئية مشروعة وتُعد مطابقة ما دامت لا تتجاوزه.
 */
export function matchLine(input: MatchLineInput, priceTolerance = 0): MatchLineResult {
  const qtyVariance = round3(input.invoicedQty - input.receivedQty);
  const overOrdered = round3(input.invoicedQty - input.orderedQty);
  const priceVariance = round2(input.invoicePrice - input.orderedPrice);
  const qtyBad = qtyVariance > 0 || overOrdered > 0;
  const priceBad = Math.abs(priceVariance) > round2(priceTolerance);
  return {
    status: qtyBad && priceBad ? "qty_and_price_variance"
      : qtyBad ? "qty_variance" : priceBad ? "price_variance" : "matched",
    qtyVariance,
    priceVariance,
    amountVariance: round2(priceVariance * input.invoicedQty),
  };
}

export function threeWayMatch(lines: MatchLineInput[], priceTolerance = 0): {
  status: MatchStatus; lines: MatchLineResult[];
} {
  const results = lines.map((l) => matchLine(l, priceTolerance));
  const qtyBad = results.some((r) => r.status === "qty_variance" || r.status === "qty_and_price_variance");
  const priceBad = results.some((r) => r.status === "price_variance" || r.status === "qty_and_price_variance");
  return {
    status: qtyBad && priceBad ? "qty_and_price_variance"
      : qtyBad ? "qty_variance" : priceBad ? "price_variance" : "matched",
    lines: results,
  };
}

/** رصيد مورد: فواتير مشتريات مصدرة غير ملغاة ناقص سداداتها. */
export function supplierBalance(
  invoices: { id: string; supplier_id: string | null; status: string; total: number }[],
  payments: { invoice_id: string; amount: number }[],
  supplierId: string,
): number {
  const paid = new Map<string, number>();
  payments.forEach((p) => paid.set(p.invoice_id, round2((paid.get(p.invoice_id) ?? 0) + (Number(p.amount) || 0))));
  return round2(invoices
    .filter((i) => i.supplier_id === supplierId && i.status !== "draft" && i.status !== "cancelled")
    .reduce((s, i) => s + Math.max(0, round2(i.total) - (paid.get(i.id) ?? 0)), 0));
}
