/* منطق مالي نقي للمرحلة 2: فواتير، دفعات، ذمم وأعمار، قيود تلقائية،
   قوائم من الدفاتر، وتجهيز ZATCA المحلي (QR TLV + UBL XML).
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { accountBalances, type Account, type JournalEntry, type JournalLine, type JournalLineInput } from "../accounting/ledger/calc.ts";

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export type InvoiceKind = "sales" | "purchase";
export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "overdue" | "cancelled";

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent?: number;
  vat_rate?: number; // 15 افتراضياً، قابلة للتعديل لكل بند
}

export interface InvoiceTotals {
  subtotal: number;       // قبل الخصم والضريبة
  discount: number;
  taxable: number;        // بعد الخصم قبل الضريبة
  vat: number;
  total: number;
}

export function lineTotals(line: InvoiceLineInput) {
  const gross = round2((Number(line.quantity) || 0) * (Number(line.unit_price) || 0));
  const discount = round2(gross * ((Number(line.discount_percent) || 0) / 100));
  const taxable = round2(gross - discount);
  const vat = round2(taxable * ((line.vat_rate ?? 15) / 100));
  return { gross, discount, taxable, vat, total: round2(taxable + vat) };
}

export function invoiceTotals(lines: InvoiceLineInput[]): InvoiceTotals {
  const parts = lines.map(lineTotals);
  const subtotal = round2(parts.reduce((s, p) => s + p.gross, 0));
  const discount = round2(parts.reduce((s, p) => s + p.discount, 0));
  const taxable = round2(parts.reduce((s, p) => s + p.taxable, 0));
  const vat = round2(parts.reduce((s, p) => s + p.vat, 0));
  return { subtotal, discount, taxable, vat, total: round2(taxable + vat) };
}

export interface InvoiceLike {
  status: InvoiceStatus;
  total: number;
  due_date: string | null;
}

/** الحالة المشتقة: المدفوع من الدفعات، والتأخر من تاريخ الاستحقاق. المسودة والملغاة ثابتتان. */
export function deriveStatus(inv: InvoiceLike, paidAmount: number, today = new Date().toISOString().slice(0, 10)): InvoiceStatus {
  if (inv.status === "draft" || inv.status === "cancelled") return inv.status;
  const paid = round2(paidAmount);
  if (paid >= round2(inv.total) && inv.total > 0) return "paid";
  if (inv.due_date && inv.due_date < today) return "overdue";
  if (paid > 0) return "partially_paid";
  return "issued";
}

export const remainingAmount = (total: number, paid: number) => round2(Math.max(0, round2(total) - round2(paid)));

/** تحقق دفعة: موجبة ولا تتجاوز المتبقي. */
export function validatePayment(total: number, alreadyPaid: number, amount: number): string | null {
  if (!(amount > 0)) return "مبلغ الدفعة يجب أن يكون أكبر من صفر";
  if (round2(amount) > remainingAmount(total, alreadyPaid)) return "الدفعة تتجاوز المبلغ المتبقي على الفاتورة";
  return null;
}

export interface AgingBuckets { current: number; d1_30: number; d31_60: number; d61_90: number; over90: number; total: number }

/** أعمار الديون من المتبقي وتاريخ الاستحقاق (أو تاريخ الإصدار عند غيابه). */
export function aging(invoices: (InvoiceLike & { issue_date: string })[], paidByInvoice: Map<string, number>, ids: string[], today = new Date()): AgingBuckets {
  const b: AgingBuckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0, total: 0 };
  invoices.forEach((inv, i) => {
    if (inv.status === "draft" || inv.status === "cancelled") return;
    const due = remainingAmount(inv.total, paidByInvoice.get(ids[i]) ?? 0);
    if (due <= 0) return;
    const ref = new Date(inv.due_date ?? inv.issue_date);
    const days = Math.floor((today.getTime() - ref.getTime()) / 86400000);
    if (days <= 0) b.current = round2(b.current + due);
    else if (days <= 30) b.d1_30 = round2(b.d1_30 + due);
    else if (days <= 60) b.d31_60 = round2(b.d31_60 + due);
    else if (days <= 90) b.d61_90 = round2(b.d61_90 + due);
    else b.over90 = round2(b.over90 + due);
    b.total = round2(b.total + due);
  });
  return b;
}

export interface InvoiceAccounts {
  receivableOrPayable: string; // ذمم مدينة للمبيعات / دائنة للمشتريات
  revenueOrExpense: string;
  vat: string;                 // ضريبة مستحقة للمبيعات / مدخلات للمشتريات
  project_id?: string | null;
}

/** قيد إصدار الفاتورة: مبيعات مدين ذمم / دائن إيراد+ضريبة، ومشتريات العكس. */
export function issueJournalLines(kind: InvoiceKind, totals: InvoiceTotals, acc: InvoiceAccounts): JournalLineInput[] {
  const lines: JournalLineInput[] = kind === "sales"
    ? [
        { account_id: acc.receivableOrPayable, debit: totals.total, credit: 0, project_id: acc.project_id ?? null },
        { account_id: acc.revenueOrExpense, debit: 0, credit: totals.taxable, project_id: acc.project_id ?? null },
      ]
    : [
        { account_id: acc.revenueOrExpense, debit: totals.taxable, credit: 0, project_id: acc.project_id ?? null },
        { account_id: acc.receivableOrPayable, debit: 0, credit: totals.total, project_id: acc.project_id ?? null },
      ];
  if (totals.vat > 0) {
    lines.splice(1, 0, kind === "sales"
      ? { account_id: acc.vat, debit: 0, credit: totals.vat, project_id: acc.project_id ?? null }
      : { account_id: acc.vat, debit: totals.vat, credit: 0, project_id: acc.project_id ?? null });
  }
  return lines.filter((l) => l.debit > 0 || l.credit > 0);
}

/** قيد الدفعة: تحصيل مبيعات مدين بنك/نقدية دائن ذمم، وسداد مشتريات العكس. */
export function paymentJournalLines(kind: InvoiceKind, amount: number, bankAccountId: string, receivableOrPayable: string, project_id?: string | null): JournalLineInput[] {
  const amt = round2(amount);
  return kind === "sales"
    ? [
        { account_id: bankAccountId, debit: amt, credit: 0, project_id: project_id ?? null },
        { account_id: receivableOrPayable, debit: 0, credit: amt, project_id: project_id ?? null },
      ]
    : [
        { account_id: receivableOrPayable, debit: amt, credit: 0, project_id: project_id ?? null },
        { account_id: bankAccountId, debit: 0, credit: amt, project_id: project_id ?? null },
      ];
}

/* ===== القوائم من الدفاتر المرحَّلة فقط ===== */
export interface Statements {
  income: { revenue: number; expenses: number; net: number; rows: { name: string; type: string; balance: number }[] };
  balanceSheet: { assets: number; liabilities: number; equity: number; retainedNet: number; balanced: boolean; rows: { name: string; type: string; balance: number }[] };
  cashFlow: { inflows: number; outflows: number; netChange: number };
}

export function statements(accounts: Account[], entries: JournalEntry[], lines: JournalLine[], cashAccountIds: string[]): Statements {
  const balances = accountBalances(accounts, entries, lines);
  const sum = (type: string) => round2(balances.filter((b) => b.account.account_type === type).reduce((s, b) => s + b.balance, 0));
  const revenue = sum("revenue"), expenses = sum("expense");
  const assets = sum("asset"), liabilities = sum("liability"), equity = sum("equity");
  const net = round2(revenue - expenses);
  const rows = balances.map((b) => ({ name: `${b.account.account_number} — ${b.account.name_ar}`, type: b.account.account_type, balance: b.balance }));
  const effective = new Set(entries.filter((e) => e.status === "posted" || e.status === "reversed").map((e) => e.id));
  const cash = new Set(cashAccountIds);
  let inflows = 0, outflows = 0;
  for (const l of lines) {
    if (!effective.has(l.entry_id) || !cash.has(l.account_id)) continue;
    inflows = round2(inflows + (Number(l.debit) || 0));
    outflows = round2(outflows + (Number(l.credit) || 0));
  }
  return {
    income: { revenue, expenses, net, rows: rows.filter((r) => r.type === "revenue" || r.type === "expense") },
    balanceSheet: {
      assets, liabilities, equity, retainedNet: net,
      balanced: round2(assets) === round2(liabilities + equity + net),
      rows: rows.filter((r) => ["asset", "liability", "equity"].includes(r.type)),
    },
    cashFlow: { inflows, outflows, netChange: round2(inflows - outflows) },
  };
}

/** تقدير زكاة من الدفاتر المرحلة فقط: الوعاء = حقوق الملكية + صافي ربح الفترة
    (قبل خصومات الأصول الثابتة والتسويات النظامية؛ تقدير يحتاج مراجعة محاسب). */
export function zakatFromLedger(accounts: Account[], entries: JournalEntry[], lines: JournalLine[]) {
  const st = statements(accounts, entries, lines, []);
  const equity = st.balanceSheet.equity;
  const netProfit = st.income.net;
  const base = round2(Math.max(0, equity + netProfit));
  return { equity, netProfit, base, zakat: round2(base * 0.025) };
}

/* ===== تجهيز ZATCA المحلي: QR بصيغة TLV وXML بصيغة UBL =====
   توليد محلي فقط، غير مربوط بمنصة فاتورة ولا ادعاء اعتماد أو إرسال. */
export interface ZatcaParty { name: string; vat_number: string; cr_number?: string; address?: string }
export interface ZatcaInvoice {
  number: string; issue_date: string; issue_time?: string;
  uuid?: string; id?: string; document_type?: "simplified" | "standard" | "credit_note" | "debit_note";
  supply_date?: string; original_number?: string; note_reason?: string;
  seller: ZatcaParty; buyer: ZatcaParty;
  lines: InvoiceLineInput[]; totals: InvoiceTotals; currency?: string;
}

function tlv(tag: number, value: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(value));
  return [tag, bytes.length, ...bytes];
}

/** QR فاتورة مبسطة: وسوم 1-5 (البائع، الرقم الضريبي، الوقت، الإجمالي، الضريبة) Base64. */
export function zatcaQrBase64(inv: ZatcaInvoice): string {
  const stamp = `${inv.issue_date}T${inv.issue_time ?? "00:00:00"}`;
  const bytes = [
    ...tlv(1, inv.seller.name),
    ...tlv(2, inv.seller.vat_number),
    ...tlv(3, stamp),
    ...tlv(4, inv.totals.total.toFixed(2)),
    ...tlv(5, inv.totals.vat.toFixed(2)),
  ];
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** XML UBL 2.1 مبسط للفاتورة الضريبية، للمراجعة المحلية قبل أي ربط رسمي. */
export function zatcaUblXml(inv: ZatcaInvoice): string {
  const cur = inv.currency ?? "SAR";
  const party = (p: ZatcaParty) => `
      <cac:Party>
        <cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(p.cr_number ?? "")}</cbc:ID></cac:PartyIdentification>
        <cac:PostalAddress><cbc:StreetName>${esc(p.address ?? "")}</cbc:StreetName><cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
        <cac:PartyTaxScheme><cbc:CompanyID>${esc(p.vat_number)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
        <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
      </cac:Party>`;
  const lines = inv.lines.map((l, i) => {
    const t = lineTotals(l);
    const allowance = t.discount > 0 ? `
    <cac:AllowanceCharge>
      <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
      <cbc:AllowanceChargeReasonCode>95</cbc:AllowanceChargeReasonCode>
      <cbc:AllowanceChargeReason>discount</cbc:AllowanceChargeReason>
      <cbc:MultiplierFactorNumeric>${Number(l.discount_percent).toFixed(2)}</cbc:MultiplierFactorNumeric>
      <cbc:Amount currencyID="${cur}">${t.discount.toFixed(2)}</cbc:Amount>
      <cbc:BaseAmount currencyID="${cur}">${t.gross.toFixed(2)}</cbc:BaseAmount>
    </cac:AllowanceCharge>` : "";
    return `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="PCE">${l.quantity}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${cur}">${t.taxable.toFixed(2)}</cbc:LineExtensionAmount>
    ${allowance}
    <cac:TaxTotal><cbc:TaxAmount currencyID="${cur}">${t.vat.toFixed(2)}</cbc:TaxAmount></cac:TaxTotal>
    <cac:Item><cbc:Name>${esc(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory><cbc:ID>${(l.vat_rate ?? 15) > 0 ? "S" : "Z"}</cbc:ID><cbc:Percent>${l.vat_rate ?? 15}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${cur}">${Number(l.unit_price).toFixed(2)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`;
  }).join("");
  const typeCode = inv.document_type === "credit_note" ? "381" : inv.document_type === "debit_note" ? "383" : "388";
  const typeName = inv.document_type === "simplified" ? "0200000" : "0100000";
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const uuid = [inv.uuid, inv.id].find((value) => typeof value === "string" && uuidPattern.test(value)) ?? "";
  if (!uuid) throw new Error("يجب تمرير معرف UUID محفوظ وصحيح للفاتورة قبل تصدير XML");
  const byRate = new Map<number, { taxable: number; vat: number }>();
  for (const l of inv.lines) {
    const rate = l.vat_rate ?? 15; const t = lineTotals(l);
    const r = byRate.get(rate) ?? { taxable: 0, vat: 0 };
    r.taxable = round2(r.taxable + t.taxable); r.vat = round2(r.vat + t.vat); byRate.set(rate, r);
  }
  const subtotals = [...byRate.entries()].map(([rate, r]) => `
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${cur}">${r.taxable.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${cur}">${r.vat.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>${rate > 0 ? "S" : "Z"}</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>`).join("");
  const billingRef = inv.original_number ? `
  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(inv.original_number)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : "";
  const delivery = inv.supply_date && inv.supply_date !== inv.issue_date ? `
  <cac:Delivery><cbc:ActualDeliveryDate>${inv.supply_date}</cbc:ActualDeliveryDate></cac:Delivery>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- تجهيز محلي غير مربوط بمنصة فاتورة: لا اعتماد ولا إرسال ولا توقيع -->
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
  <cbc:ID>${esc(inv.number)}</cbc:ID>
  <cbc:UUID>${esc(uuid)}</cbc:UUID>
  <cbc:IssueDate>${inv.issue_date}</cbc:IssueDate>
  <cbc:IssueTime>${inv.issue_time ?? "00:00:00"}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${typeName}">${typeCode}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>${cur}</cbc:TaxCurrencyCode>${billingRef}${delivery}
  <cac:AccountingSupplierParty>${party(inv.seller)}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${party(inv.buyer)}
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${cur}">${inv.totals.vat.toFixed(2)}</cbc:TaxAmount>${subtotals}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${cur}">${inv.totals.taxable.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${cur}">${inv.totals.taxable.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${cur}">${inv.totals.total.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount currencyID="${cur}">0.00</cbc:AllowanceTotalAmount>
    <cbc:PayableAmount currencyID="${cur}">${inv.totals.total.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lines}
</Invoice>`;
}
