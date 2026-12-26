// اختبار منطق المخزون: متوسط مرجح، تحويل، تسوية، حد أدنى، قيود.
import assert from "node:assert";
import {
  adjustmentJournalLines, cogsJournalLines, lowStock, outflowCost,
  pickAdjustmentAccount, pickCogsAccount, pickInventoryAccount, riyadhToday,
  stockByProduct, stockInJournalLines, syncProductName, validateOutflow, warehouseQty,
} from "../src/components/inventory/calc.ts";
import { isBalanced } from "../src/components/accounting/ledger/calc.ts";

const mv = (kind, quantity, unit_cost, warehouse_id = "w1", day = "01") => ({
  product_id: "p1", warehouse_id, kind, quantity, unit_cost,
  movement_date: `2026-12-${day}`, created_at: `2026-12-${day}T00:00:00Z`,
});

// دخول 10×100 ثم 10×120 => متوسط 110، خروج 5 => 15 بقيمة 1650
let stock = stockByProduct([mv("in", 10, 100), mv("in", 10, 120, "w1", "02"), mv("out", 5, 110, "w1", "03")]);
assert.equal(stock.get("p1").quantity, 15);
assert.equal(stock.get("p1").avgCost, 110);
assert.equal(stock.get("p1").value, 1650);
assert.equal(outflowCost(stock, "p1", 5), 550);

// تحويل 6 إلى w2 لا يغير الإجمالي ولا المتوسط
stock = stockByProduct([mv("in", 10, 100), mv("in", 10, 120, "w1", "02"), mv("out", 5, 110, "w1", "03"),
  mv("transfer_out", 6, 110, "w1", "04"), mv("transfer_in", 6, 110, "w2", "04")]);
assert.equal(stock.get("p1").quantity, 15);
assert.equal(stock.get("p1").avgCost, 110);
assert.equal(warehouseQty(stock, "p1", "w1"), 9);
assert.equal(warehouseQty(stock, "p1", "w2"), 6);

// تسوية نقص -3 ثم زيادة +2 بتكلفة 140: كمية 14 ومتوسط (12×110+2×140)/14
stock = stockByProduct([mv("in", 10, 100), mv("in", 10, 120, "w1", "02"), mv("out", 5, 110, "w1", "03"),
  mv("adjustment", -3, 110, "w1", "05"), mv("adjustment", 2, 140, "w1", "06")]);
assert.equal(stock.get("p1").quantity, 14);
assert.equal(stock.get("p1").avgCost, Math.round(((12 * 110 + 2 * 140) / 14) * 10000) / 10000);

// تحقق الخروج وحد أدنى
assert.equal(validateOutflow(9, 9), null);
assert.ok(validateOutflow(9, 9.001));
assert.ok(validateOutflow(9, 0));
const alerts = lowStock([
  { id: "p1", min_stock: 14, is_stock_tracked: true, is_active: true },
  { id: "p2", min_stock: 5, is_stock_tracked: false, is_active: true },
  { id: "p3", min_stock: 0, is_stock_tracked: true, is_active: true },
], stock);
assert.deepEqual(alerts.map((a) => a.id), ["p1"]);

// قيود متوازنة بالاتجاهات
assert.ok(isBalanced(cogsJournalLines(550, "cogs", "inv")));
assert.equal(cogsJournalLines(550, "cogs", "inv")[0].debit, 550);
assert.ok(isBalanced(stockInJournalLines(1000, "inv", "grni")));
assert.ok(isBalanced(adjustmentJournalLines(-3, 110, "inv", "adj")));
assert.equal(adjustmentJournalLines(-3, 110, "inv", "adj")[0].account_id, "adj");
assert.equal(adjustmentJournalLines(2, 140, "inv", "adj")[0].account_id, "inv");
assert.deepEqual(cogsJournalLines(0, "cogs", "inv"), []);


// مزامنة الاسم القديم NOT NULL: name = name_ar دائماً (فشل حي 2026-12-27)
assert.deepEqual(syncProductName("صنف تجريبي"), { name: "صنف تجريبي", name_ar: "صنف تجريبي" });

// يوم الرياض لا UTC: 2026-12-26T22:30Z هي 2026-12-27 01:30 بالرياض
assert.equal(riyadhToday(new Date("2026-12-26T22:30:00Z")), "2026-12-27");
assert.equal(riyadhToday(new Date("2026-12-26T20:59:00Z")), "2026-12-26");

// افتراضيات الحسابات: مخزون 1130 بالاسم لا 1140، وتكلفة بضاعة لا رواتب 5110
const chart = [
  { id: "a1140", account_number: "1140", name_ar: "مصروفات مدفوعة مقدماً", account_type: "asset", is_postable: true, is_active: true },
  { id: "a1130", account_number: "1130", name_ar: "المخزون", account_type: "asset", is_postable: true, is_active: true },
  { id: "a1110", account_number: "1110", name_ar: "النقدية", account_type: "asset", is_postable: true, is_active: true },
  { id: "e5110", account_number: "5110", name_ar: "رواتب وأجور", account_type: "expense", is_postable: true, is_active: true },
  { id: "e5120", account_number: "5120", name_ar: "تكلفة البضاعة المباعة", account_type: "expense", is_postable: true, is_active: true },
  { id: "e5190", account_number: "5190", name_ar: "مصروفات أخرى", account_type: "expense", is_postable: true, is_active: true },
];
assert.equal(pickInventoryAccount(chart), "a1130");
assert.equal(pickCogsAccount(chart), "e5120");
// بلا حساب تكلفة: لا يُلتقط الرواتب ولا أي مصروف عشوائي
assert.equal(pickCogsAccount(chart.filter((a) => a.id !== "e5120")), "");
assert.equal(pickInventoryAccount(chart.filter((a) => a.id !== "a1130")), "a1140");
assert.equal(pickAdjustmentAccount(chart), "e5190");
assert.equal(pickAdjustmentAccount(chart.filter((a) => a.id !== "e5190")), "");

console.log("test-inventory: كل الاختبارات ناجحة");
