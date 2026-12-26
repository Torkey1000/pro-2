#!/usr/bin/env node
/* اختبار منطق الملكية: محاكاة جولة وتقرير بتاريخ ومجموع 100%. */
import assert from "node:assert/strict";
import {
  ownershipAsOf,
  simulateInvestorEntry,
} from "../src/components/partners/ownership/calc.ts";

const founding = [
  { partnerId: "a", sharesDelta: 500, effectiveDate: "2026-01-01", status: "approved" },
  { partnerId: "b", sharesDelta: 300, effectiveDate: "2026-01-01", status: "approved" },
  { partnerId: "c", sharesDelta: 200, effectiveDate: "2026-01-01", status: "approved" },
];
const later = [
  ...founding,
  { partnerId: "investor", sharesDelta: 250, effectiveDate: "2026-06-01", status: "approved" },
  { partnerId: "a", sharesDelta: -100, effectiveDate: "2026-07-01", status: "draft" },
];

// تقرير قبل دخول المستثمر: 50/30/20 ومجموع 100%
const before = ownershipAsOf(later, "2026-05-31");
assert.equal(before.totalShares, 1000);
assert.deepEqual(before.holdings.map((h) => h.percentage), [50, 30, 20]);
assert.equal(before.isComplete, true);
assert.ok(Math.abs(before.percentageSum - 100) < 0.01);

// تقرير بعد الدخول: المسودة لا تدخل، والمستثمر 20%
const after = ownershipAsOf(later, "2026-12-31");
assert.equal(after.totalShares, 1250);
assert.equal(after.holdings.find((h) => h.partnerId === "a").percentage, 40);
assert.equal(after.holdings.find((h) => h.partnerId === "investor").percentage, 20);
assert.equal(after.isComplete, true);

// قبل أي حدث: فارغ وغير مكتمل بصدق
const empty = ownershipAsOf(later, "2025-12-31");
assert.equal(empty.totalShares, 0);
assert.equal(empty.isComplete, false);

// محاكاة جولة دون حفظ: 250 حصة جديدة تخفف أ من 50% إلى 40% (10 نقاط)
const sim = simulateInvestorEntry(founding, "investor", 250, {
  preMoneyValuation: 4_000_000,
  amountInvested: 1_000_000,
});
assert.equal(sim.totalSharesBefore, 1000);
assert.equal(sim.totalSharesAfter, 1250);
assert.equal(sim.investorPercentageAfter, 20);
assert.equal(sim.rows.find((r) => r.partnerId === "a").dilutionPoints, 10);
assert.equal(sim.pricePerShare, 4000);
assert.equal(sim.postMoneyValuation, 5_000_000);
assert.ok(Math.abs(sim.rows.reduce((s, r) => s + r.percentageAfter, 0) - 100) < 0.01);

console.log("اختبار الملكية ناجح: تقرير بتاريخ ومحاكاة جولة ومجموع 100%.");
