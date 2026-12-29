// اختبار منطق المرحلة 2: حساب فاتورة، دفع جزئي، قيود، أعمار، قوائم، ZATCA.
import assert from "node:assert";
import {
  aging, deriveStatus, invoiceTotals, issueJournalLines, paymentJournalLines,
  remainingAmount, statements, zakatFromLedger, validatePayment, zatcaQrBase64, zatcaUblXml,
} from "../src/components/finance/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

// فاتورة: بند 2×5000 خصم 10% ضريبة 15% + بند 1000 ضريبة 0
const totals = invoiceTotals([
  { description: "شبكات", quantity: 2, unit_price: 5000, discount_percent: 10, vat_rate: 15 },
  { description: "تركيب", quantity: 1, unit_price: 1000, vat_rate: 0 },
]);
assert.deepEqual(totals, { subtotal: 11000, discount: 1000, taxable: 10000, vat: 1350, total: 11350 });

// دفع جزئي وحالات
assert.equal(deriveStatus({ status: "issued", total: 11350, due_date: "2999-01-01" }, 0), "issued");
assert.equal(deriveStatus({ status: "issued", total: 11350, due_date: "2999-01-01" }, 5000), "partially_paid");
assert.equal(deriveStatus({ status: "issued", total: 11350, due_date: "2000-01-01" }, 5000), "overdue");
assert.equal(deriveStatus({ status: "issued", total: 11350, due_date: "2000-01-01" }, 11350), "paid");
assert.equal(deriveStatus({ status: "draft", total: 100, due_date: null }, 100), "draft");
assert.equal(remainingAmount(11350, 5000), 6350);
assert.equal(validatePayment(11350, 5000, 6350), null);
assert.ok(validatePayment(11350, 5000, 6350.01));
assert.ok(validatePayment(11350, 0, 0));

// قيود الإصدار والدفع متوازنة بالاتجاهين
const acc = { receivableOrPayable: "rp", revenueOrExpense: "re", vat: "vat" };
const saleIssue = issueJournalLines("sales", totals, acc);
assert.ok(isBalanced(saleIssue));
assert.equal(saleIssue.find((l) => l.account_id === "rp").debit, 11350);
assert.equal(saleIssue.find((l) => l.account_id === "vat").credit, 1350);
const purIssue = issueJournalLines("purchase", totals, acc);
assert.ok(isBalanced(purIssue));
assert.equal(purIssue.find((l) => l.account_id === "rp").credit, 11350);
assert.ok(isBalanced(paymentJournalLines("sales", 5000, "bank", "rp")));
assert.ok(isBalanced(paymentJournalLines("purchase", 5000, "bank", "rp")));

// أعمار ديون
const today = new Date("2026-12-26T00:00:00Z");
const buckets = aging(
  [
    { status: "issued", total: 1000, due_date: "2026-12-20", issue_date: "2026-12-01" },
    { status: "issued", total: 2000, due_date: "2026-09-01", issue_date: "2026-08-01" },
    { status: "draft", total: 9999, due_date: null, issue_date: "2026-12-01" },
  ],
  new Map([["a", 400]]), ["a", "b", "c"], today,
);
assert.equal(buckets.d1_30, 600);
assert.equal(buckets.over90, 2000);
assert.equal(buckets.total, 2600);

// قوائم من قيود مرحلة فقط
const accounts = [
  { id: "cash", account_number: "1110", name_ar: "نقدية", account_type: "asset", parent_account_id: null, is_postable: true, is_active: true },
  { id: "rev", account_number: "4100", name_ar: "إيراد", account_type: "revenue", parent_account_id: null, is_postable: true, is_active: true },
  { id: "exp", account_number: "5100", name_ar: "مصروف", account_type: "expense", parent_account_id: null, is_postable: true, is_active: true },
];
const entries = [
  { id: "e1", entry_no: 1, entry_date: "2026-12-01", description: "بيع", status: "posted", document_ref: null, reversal_of: null },
  { id: "e2", entry_no: 2, entry_date: "2026-12-02", description: "مسودة", status: "draft", document_ref: null, reversal_of: null },
];
const lines = [
  { id: "l1", entry_id: "e1", account_id: "cash", debit: 10000, credit: 0 },
  { id: "l2", entry_id: "e1", account_id: "rev", debit: 0, credit: 10000 },
  { id: "l3", entry_id: "e2", account_id: "exp", debit: 7777, credit: 0 },
];
const s = statements(accounts, entries, lines, ["cash"]);
assert.equal(s.income.revenue, 10000);
assert.equal(s.income.expenses, 0);
assert.equal(s.balanceSheet.balanced, true);
assert.equal(s.cashFlow.netChange, 10000);

// ZATCA QR TLV + UBL
const inv = {
  number: "INV-2026-0001", issue_date: "2026-12-26", issue_time: "10:00:00",
  uuid: "7d616dc6-83f1-4cf2-91ca-5b9b2fd1ea01",
  seller: { name: "شركة عين المتكاملة المحدودة", vat_number: "300000000000003" },
  buyer: { name: "عميل", vat_number: "310000000000003" },
  lines: [{ description: "شبكات", quantity: 1, unit_price: 10000, vat_rate: 15 }],
  totals: invoiceTotals([{ description: "شبكات", quantity: 1, unit_price: 10000, vat_rate: 15 }]),
};
const qrBytes = Buffer.from(zatcaQrBase64(inv), "base64");
assert.equal(qrBytes[0], 1); // وسم اسم البائع
assert.ok(qrBytes.includes(5)); // وسم الضريبة موجود
const xml = zatcaUblXml(inv);
assert.ok(xml.includes("<cbc:ID>INV-2026-0001</cbc:ID>"));
assert.ok(xml.includes("11500.00"));
assert.ok(xml.includes("غير مربوط بمنصة فاتورة"));
assert.equal(zatcaUblXml(inv).match(/<cbc:UUID>([^<]+)<\/cbc:UUID>/)?.[1], inv.uuid);
const discountedXml = zatcaUblXml({
  ...inv, id: undefined, uuid: "7d616dc6-83f1-4cf2-91ca-5b9b2fd1ea01",
  lines: [{ description: "بند مخفض", quantity: 1, unit_price: 100, discount_percent: 10, vat_rate: 15 }],
  totals: invoiceTotals([{ description: "بند مخفض", quantity: 1, unit_price: 100, discount_percent: 10, vat_rate: 15 }]),
});
assert.ok(discountedXml.includes("<cbc:ChargeIndicator>false</cbc:ChargeIndicator>"));
assert.ok(discountedXml.includes("<cbc:AllowanceChargeReasonCode>95</cbc:AllowanceChargeReasonCode>"));
assert.ok(discountedXml.includes('<cbc:Amount currencyID="SAR">10.00</cbc:Amount>'));
assert.ok(discountedXml.includes('<cbc:BaseAmount currencyID="SAR">100.00</cbc:BaseAmount>'));
assert.ok(discountedXml.includes('<cbc:LineExtensionAmount currencyID="SAR">90.00</cbc:LineExtensionAmount>'));
assert.throws(() => zatcaUblXml({ ...inv, uuid: undefined }), /UUID محفوظ وصحيح/);

const z = zakatFromLedger(accounts, entries, lines);
assert.equal(z.netProfit, 10000); assert.equal(z.base, 10000); assert.equal(z.zakat, 250);
console.log("finance tests: OK");
