// اختبار منطق CRM: مراحل واحتمالية وقيمة مرجحة وخط مبيعات، عرض سعر
// بضريبة وتحويل فاتورة/مشروع، وتنبيه متابعات ومهام.
import assert from "node:assert";
import {
  activityAlerts, deriveQuoteStatus, dueState, nextStage, pipelineSummary,
  quoteToInvoice, quoteToProject, quoteTotals, STAGE_PROBABILITY,
  validateOpportunity, validateQuote, weightedValue,
} from "../src/components/crm/calc.ts";

assert.equal(STAGE_PROBABILITY.lead, 10);
assert.equal(STAGE_PROBABILITY.won, 100);
assert.equal(nextStage("lead"), "qualified");
assert.equal(nextStage("negotiation"), "won");
assert.equal(nextStage("won"), null);
assert.equal(nextStage("lost"), null);

assert.equal(weightedValue(100000, 50, "proposal"), 50000);
assert.equal(weightedValue(100000, 50, "won"), 100000);
assert.equal(weightedValue(100000, 50, "lost"), 0);
assert.equal(weightedValue(100000, 150, "lead"), 100000); // تُقص عند 100

const summary = pipelineSummary([
  { stage: "lead", value: 10000, probability: 10 },
  { stage: "proposal", value: 100000, probability: 50 },
  { stage: "negotiation", value: 200000, probability: 75 },
  { stage: "won", value: 80000, probability: 100 },
  { stage: "lost", value: 40000, probability: 0 },
]);
assert.equal(summary.openCount, 3);
assert.equal(summary.openValue, 310000);
assert.equal(summary.weightedValue, 1000 + 50000 + 150000);
assert.equal(summary.wonValue, 80000);
assert.equal(summary.winRate, 50);
assert.equal(summary.byStage.find((s) => s.stage === "proposal").weighted, 50000);

// عرض: بندان، خصم وضريبة 15% و0%
const quoteLines = [
  { description: "شبكات", quantity: 2, unit_price: 10000, discount_percent: 10, vat_rate: 15 },
  { description: "دعم", quantity: 1, unit_price: 5000, discount_percent: 0, vat_rate: 0 },
];
const totals = quoteTotals(quoteLines);
assert.equal(totals.subtotal, 25000);
assert.equal(totals.discount, 2000);
assert.equal(totals.taxable, 23000);
assert.equal(totals.vat, 2700);            // 18000×15%
assert.equal(totals.total, 25700);

assert.equal(deriveQuoteStatus("sent", "2026-12-01", "2026-12-26"), "expired");
assert.equal(deriveQuoteStatus("accepted", "2026-12-01", "2026-12-26"), "accepted");
assert.equal(deriveQuoteStatus("converted", "2026-12-01", "2026-12-26"), "converted");
assert.equal(deriveQuoteStatus("sent", "2027-01-01", "2026-12-26"), "sent");

// تحويل إلى فاتورة مسودة بنفس المجاميع والبنود
const quote = { number: "Q-2026-0001", client_id: "c1", client_name: "عميل", opportunity_id: "o1" };
const conv = quoteToInvoice(quote, quoteLines, "2026-12-26");
assert.equal(conv.invoice.kind, "sales");
assert.equal(conv.invoice.status, "draft");
assert.equal(conv.invoice.total, 25700);
assert.equal(conv.invoice.partner_name, "عميل");
assert.equal(conv.lines.length, 2);
assert.equal(conv.lines[0].line_total, 20700); // 18000+2700
assert.equal(conv.lines[1].line_total, 5000);

// تحويل إلى مشروع بميزانية الإجمالي
const project = quoteToProject(quote, quoteLines, "2026-12-26");
assert.equal(project.budget, 25700);
assert.equal(project.status, "planned");
assert.equal(project.client_id, "c1");
assert.match(project.title, /Q-2026-0001/);

// تنبيهات متابعات
assert.equal(dueState("2026-12-25", "open", "2026-12-26"), "overdue");
assert.equal(dueState("2026-12-26", "open", "2026-12-26"), "today");
assert.equal(dueState("2026-12-27", "open", "2026-12-26"), "upcoming");
assert.equal(dueState("2026-12-25", "done", "2026-12-26"), "done");
assert.equal(dueState(null, "open", "2026-12-26"), "no_date");
const alerts = activityAlerts([
  { due_date: "2026-12-20", status: "open" },
  { due_date: "2026-12-26", status: "open" },
  { due_date: "2026-12-26", status: "done" },
  { due_date: "2027-01-05", status: "open" },
], "2026-12-26");
assert.deepEqual(alerts, { overdue: 1, today: 1, upcoming: 1, open: 3 });

// تحقق
assert.deepEqual(validateOpportunity({ title: "فرصة", value: 1000, probability: 50 }), []);
assert.ok(validateOpportunity({ title: " ", probability: 120 }).length >= 2);
assert.deepEqual(validateQuote("عميل", quoteLines), []);
assert.ok(validateQuote("", []).length >= 2);

console.log("test-crm: كل الاختبارات ناجحة");
