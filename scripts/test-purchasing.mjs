// اختبار منطق المشتريات: استلام جزئي، مطابقة ثلاثية كمية وسعر، رصيد مورد، قيود.
import assert from "node:assert";
import {
  PO_STATUSES, canConvertRequest, derivePoStatus, matchLine, normalizePoStatus,
  receivedByLine, remainingToReceive, requestLinesToPoLines,
  supplierBalance, threeWayMatch, validateReceipt,
} from "../src/components/purchasing/calc.ts";
import { issueJournalLines, paymentJournalLines } from "../src/components/finance/calc.ts";
import { stockInJournalLines } from "../src/components/inventory/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

const lines = [{ id: "l1", quantity: 10, unit_price: 100 }, { id: "l2", quantity: 4, unit_price: 50 }];
let received = receivedByLine([{ purchase_order_line_id: "l1", quantity_received: 6 }]);
assert.equal(derivePoStatus("approved", lines, received), "partially_received");
assert.equal(remainingToReceive(10, 6), 4);
assert.equal(validateReceipt(10, 6, 4), null);
assert.ok(validateReceipt(10, 6, 4.001));
assert.ok(validateReceipt(10, 6, 0));
received = receivedByLine([
  { purchase_order_line_id: "l1", quantity_received: 6 },
  { purchase_order_line_id: "l1", quantity_received: 4 },
  { purchase_order_line_id: "l2", quantity_received: 4 },
]);
assert.equal(derivePoStatus("partially_received", lines, received), "received");
assert.equal(derivePoStatus("draft", lines, received), "draft");

// مطابقة: مفوتر 6 من مستلم 10 بسعر الأمر = مطابقة جزئية مشروعة
assert.equal(matchLine({ orderedQty: 10, orderedPrice: 100, receivedQty: 10, invoicedQty: 6, invoicePrice: 100 }).status, "matched");
// فوترة فوق المستلم = فرق كمية
const qtyVar = matchLine({ orderedQty: 10, orderedPrice: 100, receivedQty: 6, invoicedQty: 8, invoicePrice: 100 });
assert.equal(qtyVar.status, "qty_variance"); assert.equal(qtyVar.qtyVariance, 2);
// سعر أعلى = فرق سعر بأثر مبلغي
const priceVar = matchLine({ orderedQty: 10, orderedPrice: 100, receivedQty: 10, invoicedQty: 10, invoicePrice: 105 });
assert.equal(priceVar.status, "price_variance"); assert.equal(priceVar.amountVariance, 50);
// الاثنان معاً، وسماحية سعرية
assert.equal(matchLine({ orderedQty: 10, orderedPrice: 100, receivedQty: 6, invoicedQty: 8, invoicePrice: 105 }).status, "qty_and_price_variance");
assert.equal(matchLine({ orderedQty: 10, orderedPrice: 100, receivedQty: 10, invoicedQty: 10, invoicePrice: 100.5 }, 0.5).status, "matched");
assert.equal(threeWayMatch([
  { orderedQty: 10, orderedPrice: 100, receivedQty: 10, invoicedQty: 10, invoicePrice: 100 },
  { orderedQty: 4, orderedPrice: 50, receivedQty: 4, invoicedQty: 4, invoicePrice: 55 },
]).status, "price_variance");

// رصيد مورد: مصدرة 1150 سُدد 500، ومسودة لا تُحسب
assert.equal(supplierBalance(
  [{ id: "i1", supplier_id: "s1", status: "partially_paid", total: 1150 },
   { id: "i2", supplier_id: "s1", status: "draft", total: 999 },
   { id: "i3", supplier_id: "s2", status: "issued", total: 100 }],
  [{ invoice_id: "i1", amount: 500 }], "s1"), 650);

// قيود الدورة: استلام GRNI، فاتورة تقفل GRNI مقابل ذمم وضريبة، سداد
assert.ok(isBalanced(stockInJournalLines(1000, "inv", "grni")));
const invJournal = issueJournalLines("purchase",
  { subtotal: 1000, discount: 0, taxable: 1000, vat: 150, total: 1150 },
  { receivableOrPayable: "ap", revenueOrExpense: "grni", vat: "vat" });
assert.ok(isBalanced(invJournal));
assert.equal(invJournal.find((l) => l.account_id === "grni").debit, 1000);
assert.equal(invJournal.find((l) => l.account_id === "ap").credit, 1150);
assert.ok(isBalanced(paymentJournalLines("purchase", 1150, "bank", "ap")));


// حالات أمر الشراء الموحدة (الواجهة = قيد القاعدة في هجرة 20261227040000)
assert.deepEqual(PO_STATUSES, ["draft", "pending_approval", "approved", "rejected",
  "partially_received", "received", "cancelled"]);
assert.equal(normalizePoStatus("pending_approval"), "pending_approval");
assert.equal(normalizePoStatus("pending"), "pending_approval");
assert.equal(normalizePoStatus("submitted"), "pending_approval");
assert.equal(normalizePoStatus("completed"), "received");
assert.equal(normalizePoStatus("canceled"), "cancelled");
assert.equal(normalizePoStatus("قيمة-مجهولة"), "draft");

// تحويل طلب معتمد: معتمد فقط وبلا أمر مرتبط (منع التكرار)
assert.equal(canConvertRequest("approved", null), true);
assert.equal(canConvertRequest("approved", "po-1"), false);
assert.equal(canConvertRequest("submitted", null), false);
assert.equal(canConvertRequest("converted", null), false);
assert.deepEqual(requestLinesToPoLines([
  { product_id: "p1", description: " صنف ", quantity: 2, estimated_price: 50 },
  { description: "", quantity: 1, estimated_price: 10 },
  { description: "بلا كمية", quantity: 0, estimated_price: 10 },
]), [{ product_id: "p1", description: "صنف", quantity: 2, unit_price: 50,
  discount_percent: 0, vat_rate: 15 }]);

console.log("test-purchasing: كل الاختبارات ناجحة");
