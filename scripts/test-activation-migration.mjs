import assert from "node:assert";
import { readFileSync } from "node:fs";

// اختبار نصي لهجرة تفعيل المخزون والمشتريات (لا PostgreSQL محلي متاح).
// يتحقق من: التوازن، الدفاعية (if not exists)، اكتمال الجداول/الأعمدة
// الناقصة بالتدقيق الحي 2026-12-27، RLS الصارمة بعضوية الشركة،
// مشغلات tenant_fill، وغياب أي حذف جداول/أعمدة/صفوف.
const sql = readFileSync(
  new URL("../supabase/migrations/20261227020000_activate_inventory_purchasing.sql", import.meta.url),
  "utf8",
);
const code = sql.replace(/--[^\n]*/g, ""); // بلا تعليقات

// توازن الأقواس وعلامات الاقتباس الدولارية
let depth = 0;
for (const ch of code.replace(/'[^']*'/g, "''")) {
  if (ch === "(") depth++;
  if (ch === ")") depth--;
  assert.ok(depth >= 0, "قوس إغلاق زائد");
}
assert.equal(depth, 0, "أقواس غير متوازنة");
assert.equal((code.match(/\$\$/g) || []).length % 2, 0, "$$ غير متوازنة");
assert.equal((code.match(/\$q\$/g) || []).length % 2, 0, "$q$ غير متوازنة");

// لا حذف مدمر إطلاقاً
assert.ok(!/drop\s+table/i.test(code), "drop table ممنوع");
assert.ok(!/drop\s+column/i.test(code), "drop column ممنوع");
assert.ok(!/delete\s+from/i.test(code), "delete from ممنوع");
assert.ok(!/truncate/i.test(code), "truncate ممنوع");
assert.ok(!/for\s+delete/i.test(code), "سياسة حذف ممنوعة");
assert.ok(!/grant[^;]*\bdelete\b/i.test(code), "منح delete ممنوع");
assert.ok(!/grant[^;]*\banon\b/i.test(code), "منح anon ممنوع");
assert.ok(!/using\s*\(\s*true\s*\)/i.test(code), "سياسة مفتوحة using(true) ممنوعة");
assert.ok(!/company_id\s+is\s+null\s+or/i.test(code), "سماح بـ company_id فارغ ممنوع");

// الجداول الثمانية: إنشاء دفاعي + استكمال أعمدة + RLS + tenant_fill
const tables = [
  "warehouses", "products", "stock_movements", "suppliers",
  "purchase_orders", "purchase_order_lines", "goods_receipts", "goods_receipt_lines",
];
for (const t of tables) {
  assert.ok(new RegExp(`create table if not exists public\\.${t}\\b`).test(code), `إنشاء ${t}`);
  assert.ok(new RegExp(`alter table public\\.${t}\\b`).test(code), `استكمال أعمدة ${t}`);
  assert.ok(code.includes(`'${t}'`), `${t} ضمن حلقة RLS/tenant_fill`);
}
// الجداول الثلاثة المفقودة كلياً بالتدقيق الحي موجودة صراحة
for (const t of ["purchase_order_lines", "goods_receipts", "goods_receipt_lines"]) {
  assert.ok(tables.includes(t), t);
}

// كل عمود ناقص بالتدقيق الحي يُضاف دفاعياً
const missingColumns = {
  warehouses: ["code", "is_active", "updated_at"],
  products: ["name_ar", "name_en", "purchase_price", "is_stock_tracked", "inventory_account_id", "cogs_account_id"],
  stock_movements: ["kind", "movement_date", "source_type", "source_id", "transfer_group_id", "journal_entry_id"],
  suppliers: ["code", "vat_number", "cr_number", "payment_terms_days"],
  purchase_orders: ["number", "warehouse_id", "project_id", "taxable", "vat", "currency", "submitted_by", "approved_by", "approved_at", "rejection_reason"],
  invoices: ["supplier_id", "purchase_order_id", "match_status", "matched_at", "stock_journal_entry_id", "stock_posted_at"],
  invoice_lines: ["product_id", "warehouse_id", "purchase_order_line_id"],
};
for (const [t, cols] of Object.entries(missingColumns)) {
  const block = code.split(new RegExp(`alter table public\\.${t}\\b`))[1] ?? "";
  for (const c of cols) {
    assert.ok(
      new RegExp(`add column if not exists ${c}\\b`).test(block.split(";")[0] + block.split(";")[1]),
      `${t}.${c} يُضاف بـ if not exists`,
    );
  }
}

// RLS صارمة بعضوية الشركة للقراءة والإدراج والتحديث فقط + tenant_fill
assert.ok(code.includes("enable row level security"), "تفعيل RLS");
for (const op of ["select", "insert", "update"]) {
  assert.ok(
    new RegExp(`for ${op} to authenticated`).test(code) &&
      code.includes("public.is_company_member(company_id)"),
    `سياسة ${op} بعضوية الشركة`,
  );
}
assert.ok(code.includes("tenant_fill_company_id()"), "مشغّل tenant_fill");
assert.ok(code.includes("before insert"), "tenant_fill قبل الإدراج");
assert.ok(code.includes("create or replace function public.is_company_member"), "تعريف is_company_member");
assert.ok(/p_company_id is not null/.test(code), "رفض company_id الفارغ في الدالة");
assert.ok(code.includes("grant select, insert, update"), "منح بلا حذف");

// دفاعية عامة: إنشاءات وفهارس بـ if not exists، وقيود قديمة بمحاولة لا تُفشل الكل
assert.ok((code.match(/create table if not exists/g) || []).length >= 8, "create table if not exists ×8");
assert.ok((code.match(/add column if not exists/g) || []).length >= 60, "add column if not exists بكثافة");
assert.ok((code.match(/create index if not exists/g) || []).length >= 10, "فهارس if not exists");
assert.ok(code.includes("create unique index if not exists"), "فريدية دفاعية");
assert.ok(/exception when others/.test(code), "قيود الجداول القديمة لا تُفشل الهجرة");

// تعبئة من الأعمدة القديمة ونسبة الصفوف بلا شركة للشركة الوحيدة فقط
for (const pair of ["name_ar = name", "vat_number = tax_number", "number = order_number", "vat = tax", "kind = movement_type"]) {
  assert.ok(code.includes(pair), `تعبئة ${pair}`);
}
assert.ok(code.includes("count(*) from public.companies) = 1"), "نسبة company_id عند شركة واحدة فقط");

console.log("test-activation-migration: OK");
