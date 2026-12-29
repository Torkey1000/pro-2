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

const app = readFileSync("src/App.tsx", "utf8");
assert.ok(app.includes('path="/partners/add"'));
assert.ok(app.includes('path="/partners/edit/:id"')); // لا 404 عند التعديل
const form = readFileSync("src/components/hr/EmployeeForm.tsx", "utf8");
for (const n of ["allErrors", "normalizeDateInput", "تعذر تحديد الشركة الحالية",
  "تاريخ ميلاد صحيح", "نهاية العقد بعد تاريخ المباشرة"]) assert.ok(form.includes(n), n);
const partner = readFileSync("src/components/partners/usePartnerForm.ts", "utf8");
for (const n of ["company_id: companyId", ".eq('company_id', companyId)",
  "نسبة الملكية بين 0 و100"]) assert.ok(partner.includes(n), n);
const capital = readFileSync("src/components/partners/capital/useCapitalData.ts", "utf8");
assert.ok(capital.includes("String(p.id")); // لا created_at معرّفاً
assert.ok(!capital.includes("id: p.created_at"));
const sql = readFileSync("supabase/migrations/20261229110000_employee_partner_save_fix.sql", "utf8");
assert.ok(sql.includes("drop not null"));
assert.ok(!/delete\s+from|drop\s+table/i.test(sql));
console.log("employee-partner-fix: ok");
