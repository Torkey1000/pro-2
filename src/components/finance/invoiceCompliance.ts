/* امتثال فاتورة سعودية محلي: تصنيف مبسطة/ضريبية، عناصر إلزامية، ترقيم متسلسل،
   إشعار دائن/مدين. مرجع: لائحة ضريبة القيمة المضافة م53 ودليل ZATCA للفوترة.
   لا ربط بمنصة فاتورة ولا اعتماد/إبلاغ مدعى هنا. */
import { invoiceTotals, lineTotals, round2, type InvoiceLineInput, type InvoiceTotals } from "./calc.ts";
import type { JournalLineInput } from "../accounting/ledger/calc.ts";

export type DocumentType = "simplified" | "standard" | "credit_note" | "debit_note";
export const DOC_TITLE: Record<DocumentType, string> = {
  simplified: "فاتورة ضريبية مبسطة", standard: "فاتورة ضريبية",
  credit_note: "إشعار دائن", debit_note: "إشعار مدين",
};
/** رمز نوع المستند UBL/ZATCA: فاتورة 388، إشعار مدين 383، إشعار دائن 381. */
export const DOC_TYPE_CODE: Record<DocumentType, string> = {
  simplified: "388", standard: "388", debit_note: "383", credit_note: "381",
};
/** سمة النوع: قياسية 0100000، مبسطة 0200000 (والإشعار يتبع أصله). */
export const docTypeName = (t: DocumentType, original?: DocumentType) =>
  (t === "simplified" || original === "simplified") ? "0200000" : "0100000";

/** الرقم الضريبي السعودي: 15 رقماً يبدأ وينتهي بـ3. */
export const isValidVatNumber = (v: string) => /^3\d{13}3$/.test((v || "").replace(/\s/g, ""));

/** تصنيف: منشأة/جهة بيعاً >= 1000 ريال فاتورة ضريبية قياسية؛
    شخص طبيعي غير خاضع مبسطة بأي مبلغ؛ دون 1000 تجوز المبسطة. */
export function classifyDocument(opts: { buyerIsBusiness: boolean; total: number }): DocumentType {
  return opts.buyerIsBusiness && round2(opts.total) >= 1000 ? "standard" : "simplified";
}

/** ترقيم متسلسل لا يعيد استخدام رقم: أكبر لاحقة رقمية موجودة +1 (لا عدد الصفوف). */
export function nextSequentialNumber(prefix: string, year: number, existing: string[]): string {
  const re = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  const max = existing.reduce((m, n) => {
    const hit = re.exec(n || "");
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `${prefix}-${year}-${String(max + 1).padStart(4, "0")}`;
}

export interface PartyInfo { name?: string; vat_number?: string; cr_number?: string; address?: string }
export interface ComplianceInput {
  documentType: DocumentType;
  seller: PartyInfo & { vat_registered?: boolean };
  buyer: PartyInfo;
  lines: InvoiceLineInput[];
  issueDate?: string; supplyDate?: string;
  originalNumber?: string; noteReason?: string;
}
/** قائمة نواقص العناصر الإلزامية؛ فارغة = مكتمل محلياً (لا يعني اعتماد ZATCA). */
export function complianceGaps(input: ComplianceInput): string[] {
  const gaps: string[] = [];
  const s = input.seller, b = input.buyer;
  if (!s.name?.trim()) gaps.push("اسم البائع القانوني مفقود");
  if (!s.address?.trim()) gaps.push("عنوان البائع مفقود");
  if (s.vat_registered) {
    if (!isValidVatNumber(s.vat_number ?? "")) gaps.push("الرقم الضريبي للبائع مفقود أو غير صحيح (15 رقماً يبدأ وينتهي بـ3)");
  } else if (input.lines.some((l) => (l.vat_rate ?? 15) > 0)) {
    gaps.push("بائع غير مسجل في الضريبة لا يفرض ضريبة قيمة مضافة على البنود");
  }
  if (!input.issueDate) gaps.push("تاريخ الإصدار مفقود");
  if (!input.lines.length || input.lines.some((l) => !l.description?.trim() || !(l.quantity > 0) || !(l.unit_price >= 0)))
    gaps.push("بنود الفاتورة ناقصة: وصف وكمية وسعر لكل بند");
  if (input.documentType === "standard") {
    if (!b.name?.trim()) gaps.push("اسم المشتري مفقود في الفاتورة الضريبية");
    if (!b.address?.trim()) gaps.push("عنوان المشتري مفقود في الفاتورة الضريبية");
    if (!isValidVatNumber(b.vat_number ?? "") && !b.cr_number?.trim())
      gaps.push("الرقم الضريبي للمشتري أو معرف بديل (سجل تجاري) مفقود");
  }
  if (input.documentType === "credit_note" || input.documentType === "debit_note") {
    if (!input.originalNumber?.trim()) gaps.push("مرجع الفاتورة الأصلية مفقود في الإشعار");
    if (!input.noteReason?.trim()) gaps.push("سبب الإشعار مفقود");
  }
  return gaps;
}

/** مجاميع مفصلة حسب نسبة الضريبة وفئتها لعرض الفاتورة وXML. */
export function vatBreakdown(lines: InvoiceLineInput[]) {
  const map = new Map<number, { rate: number; category: string; taxable: number; vat: number }>();
  for (const l of lines) {
    const rate = l.vat_rate ?? 15;
    const t = lineTotals(l);
    const row = map.get(rate) ?? { rate, category: rate > 0 ? "S" : "Z", taxable: 0, vat: 0 };
    row.taxable = round2(row.taxable + t.taxable); row.vat = round2(row.vat + t.vat);
    map.set(rate, row);
  }
  return [...map.values()].sort((a, b) => b.rate - a.rate);
}

/** قيد إشعار: دائن يعكس البيع (مدين إيراد+ضريبة، دائن ذمم)، ومدين كفاتورة إضافية. */
export function noteJournalLines(
  type: "credit_note" | "debit_note", totals: InvoiceTotals,
  acc: { receivable: string; revenue: string; vat: string; project_id?: string | null },
): JournalLineInput[] {
  const pid = acc.project_id ?? null;
  const lines: JournalLineInput[] = type === "credit_note"
    ? [
        { account_id: acc.revenue, debit: totals.taxable, credit: 0, project_id: pid },
        { account_id: acc.receivable, debit: 0, credit: totals.total, project_id: pid },
      ]
    : [
        { account_id: acc.receivable, debit: totals.total, credit: 0, project_id: pid },
        { account_id: acc.revenue, debit: 0, credit: totals.taxable, project_id: pid },
      ];
  if (totals.vat > 0) lines.splice(1, 0, type === "credit_note"
    ? { account_id: acc.vat, debit: totals.vat, credit: 0, project_id: pid }
    : { account_id: acc.vat, debit: 0, credit: totals.vat, project_id: pid });
  return lines.filter((l) => l.debit > 0 || l.credit > 0);
}

export { invoiceTotals };

/* ===== مرحلة 4: ضريبة حسب التسجيل وسقف إشعار وعودة مخزون ===== */

/** غير المسجل في ضريبة القيمة المضافة لا يفرضها ولا يسترد مدخلاتها:
    تُصفَّر نسبة كل بند فيصير سعر البند هو المبلغ الكلي كما هو. */
export function linesByVatRegistration<T extends InvoiceLineInput>(
  lines: T[], vatRegistered: boolean,
): T[] {
  if (vatRegistered) return lines;
  return lines.map((l) => ({ ...l, vat_rate: 0 }));
}
export const vatRateByRegistration = (vatRegistered: boolean, rate = 15) =>
  vatRegistered ? rate : 0;

/** سقف الإشعار الدائن: مجموع الإشعارات غير الملغاة على الأصلية
    لا يتجاوز إجماليها. يعيد المتبقي القابل للإشعار ورسالة منع. */
export function creditNoteCap(
  originalTotal: number, priorCreditNotesTotal: number, requested: number,
): { remaining: number; error: string | null } {
  const remaining = round2(Math.max(0, round2(originalTotal) - round2(priorCreditNotesTotal)));
  if (!(requested > 0)) return { remaining, error: "مبلغ الإشعار يجب أن يكون أكبر من صفر" };
  if (round2(requested) > remaining)
    return { remaining, error: `الإشعار يتجاوز سقف الفاتورة الأصلية؛ المتبقي القابل للإشعار ${remaining}` };
  return { remaining, error: null };
}

/** سقف عودة المخزون: المعاد بكل الإشعارات لا يتجاوز المباع أصلاً. */
export function stockReturnCap(
  soldQty: number, priorReturnedQty: number, requestedQty: number,
): { remaining: number; error: string | null } {
  const remaining = Math.round(Math.max(0, soldQty - priorReturnedQty) * 1000) / 1000;
  if (requestedQty > remaining + 1e-9)
    return { remaining, error: `كمية العودة تتجاوز المباع؛ المتبقي القابل للعودة ${remaining}` };
  return { remaining, error: null };
}
