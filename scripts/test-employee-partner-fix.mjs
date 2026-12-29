import assert from "node:assert";
import { readFileSync } from "node:fs";
import { mapEmployeeImport } from "../src/components/hr/importCalc.ts";

// استيراد: تواريخ DD/MM/YYYY وتسلسلي Excel، وصف ناقص الإلزامي يُرفض وحده.
const r = mapEmployeeImport([
  { "الاسم": "أ", "رقم الهوية": "1111111111", "تاريخ الميلاد": "01/02/1990", "تاريخ المباشرة": "03/04/2026", "الراتب الأساسي": 3000 },
  { "الاسم": "ب", "رقم الهوية": "2222222222", "تاريخ الميلاد": 32874, "تاريخ المباشرة": "2026-02-30" },
  { "الاسم": "ج", "تاريخ الميلاد": "1990-01-01", "تاريخ المباشرة": "2026-01-01" },
], []);
assert.equal(r.rows.length, 1);
assert.equal(r.rows[0].birth_date, "1990-02-01");
assert.equal(r.rows[0].joining_date, "2026-04-03");
assert.equal(r.rows[0].email, ""); // لا null يكسر NOT NULL القديم
assert.equal(r.errors.length, 2);

const row = (name, identity, birth, joining = "2026-01-01") => ({
  "الاسم": name,
  "رقم الهوية": identity,
  "تاريخ الميلاد": birth,
  "تاريخ المباشرة": joining,
  "الراتب الأساسي": 3000,
});
const retryIdentity = mapEmployeeImport([
  row("صف غير صالح", "3333333333", "01/02/1990 trailing"),
  row("صف صالح", "3333333333", "01/02/1990"),
], [], "2026-12-29");
assert.equal(retryIdentity.rows.length, 1);
assert.equal(retryIdentity.rows[0].name, "صف صالح");
assert.equal(retryIdentity.skippedDuplicates, 0);
assert.equal(retryIdentity.errors.length, 1);

const oldExcelSerials = mapEmployeeImport([
  row("Excel 1940", "4444444444", 14611),
  row("Excel 1954", "5555555555", 20000),
], [], "2026-12-29");
assert.deepEqual(oldExcelSerials.rows.map((x) => x.birth_date), ["1940-01-01", "1954-10-03"]);
const phantomExcelDate = mapEmployeeImport([row("Excel phantom", "6666666666", 60)], [], "2026-12-29");
assert.equal(phantomExcelDate.rows.length, 0);
const futureBirth = mapEmployeeImport([row("Future", "7777777777", "2026-12-30")], [], "2026-12-29");
assert.equal(futureBirth.rows.length, 0);
assert.ok(futureBirth.errors[0].includes("المستقبل"));
const trailingDate = mapEmployeeImport([row("Bad suffix", "8888888888", "1990-01-01", "2026-01-01junk")], [], "2026-12-29");
assert.equal(trailingDate.rows.length, 0);

const app = readFileSync("src/App.tsx", "utf8");
assert.ok(app.includes('path="/partners/add"'));
assert.ok(app.includes('path="/partners/edit/:id"')); // لا 404 عند التعديل
const form = readFileSync("src/components/hr/EmployeeForm.tsx", "utf8");
for (const n of ["allErrors", "normalizeDateInput", "تعذر تحديد الشركة الحالية",
  "تاريخ ميلاد صحيح", "نهاية العقد بعد تاريخ المباشرة"]) assert.ok(form.includes(n), n);
const partner = readFileSync("src/components/partners/usePartnerForm.ts", "utf8");
for (const n of ["company_id: companyId", ".eq('company_id', companyId)",
  "نسبة الملكية بين 0 و100", "partnerLoadError"]) assert.ok(partner.includes(n), n);
const partnerForm = readFileSync("src/components/partners/PartnerForm.tsx", "utf8");
assert.ok(partnerForm.includes("role=\"alert\""));
assert.ok(partnerForm.includes("navigate('/partners')"));
const capital = readFileSync("src/components/partners/capital/useCapitalData.ts", "utf8");
assert.ok(capital.includes("String(p.id")); // لا created_at معرّفاً
assert.ok(!capital.includes("id: p.created_at"));
const sql = readFileSync("supabase/migrations/20261229110000_employee_partner_save_fix.sql", "utf8");
assert.ok(sql.includes("drop not null"));
for (const constraint of ["company_partners_company_id_fkey", "company_partners_company_required",
  "company_partners_ownership_range", "company_partners_share_nonnegative"]) assert.ok(sql.includes(constraint));
assert.ok(!/delete\s+from|drop\s+table/i.test(sql));
console.log("employee-partner-fix: ok");
