// اختبار البحث الشامل: تطبيع عربي، مطابقة كل الكلمات، ترتيب، عزل شركة،
// تجميع، رابط نتيجة، وتنقل لوحة مفاتيح.
import assert from "node:assert";
import {
  belongsToCompany, groupHits, hitRoute, moveSelection, normalizeSearchText,
  searchAll, SEARCH_SOURCES,
} from "../src/components/search/calc.ts";

assert.equal(SEARCH_SOURCES.length, 10);
assert.deepEqual(
  SEARCH_SOURCES.map((s) => s.kind),
  ["client", "project", "partner", "employee", "invoice",
   "product", "supplier", "asset", "opportunity", "document"]);
// تقليل البيانات: لا رواتب ولا هوية في أعمدة الموظفين
const empCols = SEARCH_SOURCES.find((s) => s.kind === "employee").columns;
assert.ok(!/salary|identity/.test(empCols));

assert.equal(normalizeSearchText("الإدارةُ العامّة"), "الاداره العامه");
assert.equal(normalizeSearchText("موسى ١٢٣"), "موسي 123");
assert.equal(normalizeSearchText("  ABC   Def "), "abc def");

const data = {
  client: [
    { id: "c1", name: "شركة الأفق للتقنية", phone: "0500000000", email: "a@b.sa" },
    { id: "c2", name: "مؤسسة النور", contact_person: "أفق الدين" },
  ],
  invoice: [
    { id: "i1", company_id: "co1", number: "INV-2026-001", partner_name: "شركة الأفق", status: "issued", total: 1000 },
    { id: "i2", company_id: "co2", number: "INV-2026-002", partner_name: "شركة الأفق", status: "issued", total: 2000 },
    { id: "i3", company_id: null, number: "INV-2026-003", partner_name: "الأفق القديم", status: "paid", total: 500 },
  ],
  product: [{ id: "p1", company_id: "co1", sku: "NET-01", name_ar: "محول شبكة أفق", name_en: "Horizon Switch" }],
  employee: [{ id: "e1", name: "سارة الأفق", position: "مهندسة شبكات", department: "تقنية" }],
};

// همزة وتاء مربوطة لا تمنع المطابقة، والعنوان يتصدر
let hits = searchAll("الافق", data, "co1");
assert.ok(hits.length >= 4);
assert.ok(hits.some((h) => h.id === "c1"));
// عزل الشركة: فاتورة شركة أخرى مستبعدة، وبلا شركة (قديمة) تبقى
assert.ok(!hits.some((h) => h.id === "i2"));
assert.ok(hits.some((h) => h.id === "i3"));
// كل الكلمات مطلوبة (AND)
hits = searchAll("أفق تقنية", data, "co1");
assert.deepEqual(hits.map((h) => h.id), ["c1", "e1"]); // e1 بقسمها «تقنية»
// بحث برقم فاتورة وبرمز منتج إنجليزي
assert.equal(searchAll("INV-2026-001", data, "co1")[0].id, "i1");
assert.equal(searchAll("horizon", data, "co1")[0].id, "p1");
// قصير جداً أو فارغ: لا نتائج
assert.deepEqual(searchAll("أ", data, "co1"), []);
assert.deepEqual(searchAll("  ", data, "co1"), []);
// بلا شركة حالية: لا استبعاد
assert.ok(searchAll("الأفق", data, null).some((h) => h.id === "i2"));

// عزل مباشر
const invSource = SEARCH_SOURCES.find((s) => s.kind === "invoice");
const clientSource = SEARCH_SOURCES.find((s) => s.kind === "client");
assert.equal(belongsToCompany({ company_id: "x" }, invSource, "y"), false);
assert.equal(belongsToCompany({ company_id: null }, invSource, "y"), true);
assert.equal(belongsToCompany({}, clientSource, "y"), true); // جدول قديم بلا عمود

// تجميع بترتيب المصادر ورابط بمعرّف ونص
const groups = groupHits(searchAll("الأفق", data, "co1"));
assert.equal(groups[0].kind, "client");
assert.ok(groups.every((g) => g.hits.every((h) => h.kind === g.kind)));
const route = hitRoute(groups[0].hits[0]);
assert.ok(route.startsWith("/clients?focus=c"));
assert.ok(decodeURIComponent(route).includes("q="));

// تنقل مع التفاف
assert.equal(moveSelection(-1, 1, 5), 0);
assert.equal(moveSelection(-1, -1, 5), 4);
assert.equal(moveSelection(4, 1, 5), 0);
assert.equal(moveSelection(0, -1, 5), 4);
assert.equal(moveSelection(0, 1, 0), -1);

console.log("test-search: كل الاختبارات ناجحة");
