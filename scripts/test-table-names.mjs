// انحدار أسماء الجداول: كل from()/q()/table: في الواجهة يجب أن يكون
// جدولاً تنشئه هجرة أو جدولاً قديماً قائماً معروفاً، لا اسماً مخترعاً
// مثل inventory_products (الصحيح products كما في هجرة المخزون).
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const src = walk("src").filter((f) => /\.(ts|tsx)$/.test(f))
  .map((f) => fs.readFileSync(f, "utf8")).join("\n");
const migrations = walk("supabase/migrations").filter((f) => f.endsWith(".sql"))
  .map((f) => fs.readFileSync(f, "utf8")).join("\n");

const created = new Set([...migrations.matchAll(/create table if not exists public\.([a-z_0-9]+)/g)].map((m) => m[1]));
// جداول قائمة قبل الهجرات في القاعدة الحية (لا تنشئها هجرة هنا).
const legacy = new Set(["auto_saves", "capital", "capital_history", "capital_management",
  "cash_flow", "chart_of_accounts", "clients", "companies", "company_documents",
  "company_partners", "employees", "financials", "journal_entries", "notifications",
  "projects", "project_tasks", "salary_records", "zakat_calculations"]);
// حاويات تخزين تُفتح بـ storage.from لا جداول.
const buckets = new Set(["documents", "employee-photos", "employee-files",
  "employee-documents"]);

const used = new Set([
  ...[...src.matchAll(/\.from\(["']([a-z_0-9]+)["']\)/g)].map((m) => m[1]),
  ...[...src.matchAll(/\bq\(["']([a-z_0-9]+)["']/g)].map((m) => m[1]),
  ...[...src.matchAll(/\btable: ["']([a-z_0-9]+)["']/g)].map((m) => m[1]),
]);
const unknown = [...used].filter((t) => !created.has(t) && !legacy.has(t) && !buckets.has(t));
assert.deepEqual(unknown, [], `جداول واجهة بلا هجرة ولا أصل قائم: ${unknown}`);
for (const t of ["products", "warehouses", "stock_movements", "suppliers",
  "purchase_orders", "purchase_order_lines", "goods_receipts", "goods_receipt_lines"])
  assert.ok(used.has(t) && created.has(t), t);
assert.ok(!used.has("inventory_products"));

console.log("test-table-names: كل الاختبارات ناجحة");
