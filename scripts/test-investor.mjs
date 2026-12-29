// اختبار بوابة المستثمر: ملخص ملكية من أحداث معتمدة، سجل تراكمي،
// تقرير مجمع مطابق لدالة الهجرة، وتحقق ربط المرحلة 10 التاريخي.
import assert from "node:assert";
import fs from "node:fs";
import {
  companyReport, investorHistory, investorSummary, validateLinkInput,
} from "../src/components/investor/calc.ts";

const today = "2026-12-26";
const lines = [
  { partner_id: "pa1", shares_delta: 600, status: "approved", effective_date: "2026-01-01", event_type: "founding", company_id: "co1" },
  { partner_id: "pa2", shares_delta: 400, status: "approved", effective_date: "2026-01-01", event_type: "founding", company_id: "co1" },
  { partner_id: "pa1", shares_delta: 100, status: "approved", effective_date: "2026-06-01", event_type: "capital_increase", price_per_share: 50, company_id: "co1" },
  { partner_id: "pa1", shares_delta: 999, status: "draft", effective_date: "2026-07-01", event_type: "transfer", company_id: "co1" },
  { partner_id: "pa1", shares_delta: 500, status: "approved", effective_date: "2026-08-01", event_type: "founding", company_id: "co2" },
  { partner_id: "pa2", shares_delta: -100, status: "approved", effective_date: "2027-01-01", event_type: "transfer", company_id: "co1" },
];

let s = investorSummary(lines, "pa1", "co1", today);
assert.equal(s.shares, 700);          // مسودة وشركة أخرى خارجتان
assert.equal(s.totalShares, 1100);
assert.equal(s.percentage, 63.64);
assert.equal(s.approvedEvents, 2);
assert.equal(s.lastEventDate, "2026-06-01");

s = investorSummary(lines, "paX", "co1", today);
assert.deepEqual([s.shares, s.percentage, s.approvedEvents, s.lastEventDate], [0, 0, 0, null]);

const history = investorHistory(lines, "pa1", "co1", today);
assert.equal(history.length, 2);
assert.deepEqual(history.map((h) => h.runningShares), [600, 700]);
assert.equal(history[1].pricePerShare, 50);

// تقرير مجمع
const report = companyReport(
  [
    { id: "i1", company_id: "co1", kind: "sales", status: "issued", total: 11500 },
    { id: "i2", company_id: "co1", kind: "sales", status: "paid", total: 23000 },
    { id: "i3", company_id: "co1", kind: "sales", status: "draft", total: 1000 },
    { id: "i4", company_id: "co2", kind: "sales", status: "issued", total: 99999 },
    { id: "i5", company_id: "co1", kind: "purchase", status: "issued", total: 8000 },
  ],
  [{ id: "p1", invoice_id: "i1", amount: 1500 }],
  [{ id: "pr1" }, { id: "pr2" }],
  [
    { id: "o1", company_id: "co1", stage: "proposal", value: 100000, probability: 50 },
    { id: "o2", company_id: "co1", stage: "won", value: 40000, probability: 100 },
  ],
  "co1",
);
assert.deepEqual(report, {
  salesTotal: 34500, salesCount: 2, purchaseTotal: 8000,
  receivables: 10000, projectsCount: 2, opportunitiesWeighted: 50000,
});

// تحقق ربط
const uuid = "123e4567-e89b-12d3-a456-426614174000";
assert.deepEqual(validateLinkInput(
  { partnerId: "pa1", userId: uuid, email: "a@b.sa", companyId: "co1" }), []);
assert.ok(validateLinkInput(
  { partnerId: "", userId: "ليس-uuid", email: "خطأ", companyId: null }).length >= 4);

// الهجرة: ربط وحصر ودوال مقيدة، والإلغاء لا يعيد موظفاً
const sql = fs.readFileSync(
  "supabase/migrations/20261226150000_investor_portal_phase10.sql", "utf8");
for (const needle of [
  "create table if not exists public.investor_links",
  "unique (company_id, user_id)",
  "investor_links_active_partner_idx",
  "add column if not exists company_id",
  "is_investor_user",
  "investor_my_portal",
  "investor_my_history",
  "investor_company_report",
  "revoke all on function public.investor_my_portal() from public",
  "grant execute on function public.investor_my_portal() to authenticated",
]) assert.ok(sql.includes(needle), needle);
// المرحلة 10 تحصر أي ربط سابق؛ هجرة owner-visibility اللاحقة تسمح
// بدور الشركة عند وجود عضوية نشطة مع إبقاء المستثمر المنفرد محصوراً.
assert.match(sql, /select exists \(\s*select 1 from public\.investor_links where user_id = auth\.uid\(\)\)/);
// لا سياسة حذف على الربط أو أحداث الملكية
assert.ok(!/create policy investor_links_delete/.test(sql));
assert.ok(!/create policy ownership_events_delete/.test(sql));

console.log("test-investor: كل الاختبارات ناجحة");
