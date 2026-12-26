// اختبار مساعد النظام: تصنيف نية بقائمة بيضاء، رفض تنفيذ وSQL،
// أرقام من البيانات بمصادر وروابط، وعزل شركة.
import assert from "node:assert";
import {
  answerQuestion, classifyQuestion, EMPTY_DATA, EXAMPLE_QUESTIONS,
} from "../src/components/assistant/calc.ts";

const today = "2026-12-26";
const data = {
  ...EMPTY_DATA,
  invoices: [
    { id: "i1", company_id: "co1", kind: "sales", number: "INV-1", partner_name: "عميل أ", status: "issued", total: 11500, issue_date: "2026-12-01", due_date: "2026-12-10" },
    { id: "i2", company_id: "co1", kind: "sales", number: "INV-2", partner_name: "عميل ب", status: "partially_paid", total: 23000, issue_date: "2026-12-05", due_date: "2027-01-15" },
    { id: "i3", company_id: "co1", kind: "sales", number: "INV-3", partner_name: "عميل أ", status: "paid", total: 5750, issue_date: "2026-11-01", due_date: "2026-11-15" },
    { id: "i4", company_id: "co2", kind: "sales", number: "INV-9", partner_name: "شركة أخرى", status: "issued", total: 99999, issue_date: "2026-12-01", due_date: "2026-12-01" },
    { id: "i5", company_id: "co1", kind: "purchase", number: "PUR-1", partner_name: "مورد", status: "issued", total: 8000, issue_date: "2026-12-03", due_date: "2026-12-20" },
    { id: "i6", company_id: "co1", kind: "sales", number: "INV-D", partner_name: "مسودة", status: "draft", total: 1000, issue_date: "2026-12-06", due_date: null },
  ],
  invoicePayments: [
    { id: "p1", company_id: "co1", invoice_id: "i2", amount: 3000 },
    { id: "p2", company_id: "co1", invoice_id: "i3", amount: 5750 },
  ],
  clients: [{ id: "c1", name: "عميل أ" }, { id: "c2", name: "عميل ب" }],
  projects: [
    { id: "pr1", title: "مشروع", status: "in_progress", budget: 100000 },
    { id: "pr2", title: "مشروع 2", status: "planned", budget: 50000 },
  ],
  employees: [
    { id: "e1", department: "تقنية" }, { id: "e2", department: "تقنية" },
    { id: "e3", department: "مالية" },
  ],
  opportunities: [
    { id: "o1", company_id: "co1", stage: "proposal", value: 100000, probability: 50 },
    { id: "o2", company_id: "co1", stage: "won", value: 40000, probability: 100 },
  ],
  documents: [
    { id: "d1", title: "سجل تجاري", expiry_date: "2027-01-10" },
    { id: "d2", title: "رخصة قديمة", expiry_date: "2026-01-01" },
    { id: "d3", title: "شهادة", expiry_date: "2028-01-01" },
  ],
  assets: [{ id: "a1", company_id: "co1", status: "active", cost: 50000, accumulated_depreciation: 10000 }],
  products: [{ id: "pr", company_id: "co1", sku: "S1", name_ar: "محول", min_stock: 5, is_active: true }],
  stockMovements: [
    { id: "m1", company_id: "co1", product_id: "pr", warehouse_id: "w1", kind: "in", quantity: 3, unit_cost: 100, movement_date: "2026-12-01" },
  ],
  partners: [{ id: "pa1", name: "شريك أول" }, { id: "pa2", name: "شريك ثانٍ" }],
  ownershipLines: [
    { partner_id: "pa1", shares_delta: 700, status: "approved", effective_date: "2026-01-01" },
    { partner_id: "pa2", shares_delta: 300, status: "approved", effective_date: "2026-01-01" },
    { partner_id: "pa2", shares_delta: 500, status: "draft", effective_date: "2026-06-01" },
  ],
  bankAccounts: [{ id: "b1", company_id: "co1", name: "حساب رئيسي", opening_balance: 1000, is_active: true }],
  bankTransactions: [
    { id: "t1", company_id: "co1", bank_account_id: "b1", amount: 500 },
    { id: "t2", company_id: "co1", bank_account_id: "b1", amount: -200 },
  ],
};

// تصنيف
assert.equal(classifyQuestion("ما الفواتير المتأخرة؟"), "overdue");
assert.equal(classifyQuestion("كم مبيعات هذا الشهر؟"), "sales");
assert.equal(classifyQuestion("احذف الفاتورة INV-1"), "refused");
assert.equal(classifyQuestion("select * from invoices"), "refused");
assert.equal(classifyQuestion("نفّذ ترحيل القيد"), "refused");
assert.equal(classifyQuestion("ما الطقس غداً؟"), "unknown");
for (const q of EXAMPLE_QUESTIONS) assert.notEqual(classifyQuestion(q), "unknown", q);

// رفض بلا مصادر تنفيذ وبلا تنفيذ
let a = answerQuestion("احذف كل الفواتير", data, "co1", today);
assert.equal(a.refused, true);
assert.ok(a.actions.every((x) => x.route.startsWith("/")));

// متأخرة: INV-1 فقط (شركة أخرى مستبعدة، والمسددة والمسودة خارجتان)
a = answerQuestion("ما الفواتير المتأخرة؟", data, "co1", today);
assert.equal(a.intent, "overdue");
assert.deepEqual(a.lines[0].vars, [1, 11500]);
assert.ok(a.sources.length >= 1 && a.sources[0].route === "/financial");

// مستحقات: 11500 + (23000-3000)
a = answerQuestion("كم المستحقات غير المسددة من العملاء؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [2, 31500]);

// مبيعات الشهر: INV-1+INV-2 دون مسودة ودون شركة أخرى
a = answerQuestion("كم مبيعات هذا الشهر؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, ["2026-12", 2, 34500]);
assert.deepEqual(a.lines[1].vars, [3000]);

// فرص ومستندات وموظفون
a = answerQuestion("ما قيمة الفرص المفتوحة ومرجحها؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [1, 100000, 50000]);
a = answerQuestion("ما المستندات التي تنتهي قريباً؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [1, 1, "2027-01-25"]);
a = answerQuestion("كم عدد الموظفين في كل قسم؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [3, 2]);

// ملكية: المعتمد فقط، 70/30
a = answerQuestion("من أكبر شريك وما نسبته؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [1000, 2]);
assert.deepEqual(a.lines[1].vars, ["شريك أول", 700, 70]);

// مخزون تحت الحد وبنك
a = answerQuestion("ما المنتجات تحت حد المخزون الأدنى؟", data, "co1", today);
assert.deepEqual(a.lines[1].vars, [1]);
a = answerQuestion("كم أرصدة الحسابات البنكية؟", data, "co1", today);
assert.deepEqual(a.lines[0].vars, [1, 1300]);

// ملخص ومجهول
a = answerQuestion("أعطني ملخصاً عاماً", data, "co1", today);
assert.equal(a.intent, "summary");
assert.ok(a.lines.length >= 4 && a.sources.length >= 3);
a = answerQuestion("ما الطقس غداً؟", data, "co1", today);
assert.equal(a.intent, "unknown");
assert.ok(a.lines.length >= 2); // مساعدة لا تخمين

console.log("test-assistant: كل الاختبارات ناجحة");
