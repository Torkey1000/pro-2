import assert from "node:assert";
import fs from "node:fs";
import { mapEmployeeImport } from "../src/components/hr/importCalc.ts";

const read = (path) => fs.readFileSync(path, "utf8");
const migration = read("supabase/migrations/20261229100000_audit_remediation_phase6.sql");

// صف مرفوض بسبب البريد لا يحجز الهوية عن أول صف صحيح يأتي بعده.
const imported = mapEmployeeImport([
  { name: "صف مرفوض", identity_number: "1234567890", email: "bad-email", birth_date: "1990-01-01", joining_date: "2026-01-01" },
  { name: "صف صحيح", identity_number: "1234567890", email: "valid@example.com", birth_date: "1990-01-01", joining_date: "2026-01-01" },
  { name: "تكرار حقيقي", identity_number: "1234567890", email: "other@example.com", birth_date: "1990-01-01", joining_date: "2026-01-01" },
], []);
assert.equal(imported.rows.length, 1);
assert.equal(imported.rows[0].name, "صف صحيح");
assert.equal(imported.errors.length, 1);
assert.equal(imported.skippedDuplicates, 1);

// التحقق الخادمي يقارن ترحيل الفاتورة بالسطور المحفوظة، ويتحقق من قيد الدفع.
assert.ok(migration.includes("public.assert_invoice_issue_payload"));
assert.ok(migration.includes("round(v_inv.total,2) is distinct from round(v_total,2)"));
assert.ok(migration.includes("مبالغ قيد المبيعات لا تطابق صافي الفاتورة وضريبتها"));
assert.ok(migration.includes("مبالغ قيد المشتريات لا تطابق صافي الفاتورة وضريبتها"));
assert.ok(migration.includes("public.assert_invoice_payment_payload"));
assert.ok(migration.includes("p_amount <> round(p_amount,2)"));
assert.ok(migration.includes("public.assert_invoice_payment_entry"));

// الاستلام يجمع كل أسطر RPC قبل مقارنتها بالمتبقي، مع إبقاء فحص الإيصالات السابقة.
const receiptStart = migration.indexOf("create or replace function public.post_goods_receipt_atomic(");
const receiptEnd = migration.indexOf("-- ===== إجازات معتمدة للحضور", receiptStart);
assert.ok(receiptStart >= 0 && receiptEnd > receiptStart, "دالة استلام البضاعة موجودة");
const receiptSql = migration.slice(receiptStart, receiptEnd);
assert.ok(receiptSql.includes("sum((l->>'quantity_received')::numeric) as requested_quantity"));
assert.ok(receiptSql.includes("group by (l->>'purchase_order_line_id')::uuid"));
assert.ok(receiptSql.includes("requested.requested_quantity > pol.quantity"));
assert.ok(receiptSql.includes("v_po.status not in ('approved','partially_received')"));
assert.ok(receiptSql.includes("requested.product_mismatch"));
assert.ok(receiptSql.includes("pol.company_id is distinct from v_po.company_id"));

// لا يُقبل بند فاتورة بلا شركة، ولا يوجّه قيد المشتريات مبلغاً لحساب بديل.
assert.ok(migration.includes("il.company_id is distinct from v_inv.company_id"));
assert.ok(migration.includes("and a.id <> v_inv.revenue_expense_account_id"));
assert.ok(!migration.includes("a.account_role,'') not in ('inventory','grni','purchase_expense','other_expense')"));

// ملفات الموظفين للأدوار المخولة فقط؛ تقرير المستثمر لا يخلط شركات أو صفوفاً غير منسوبة.
assert.ok(migration.includes("bucket_id = 'employee-files' and public.has_company_role"));
assert.ok(migration.includes("array['owner','admin','hr']"));
assert.ok(migration.includes("(select count(*) from public.projects where company_id = p_company_id)"));
assert.ok(!migration.includes("company_id is null or company_id = p_company_id"));

// الأيام المكشوفة لـAttendance محدودة بالتواريخ المعتمدة والشركة، بلا سبب الإجازة.
assert.ok(migration.includes("public.attendance_approved_leave_days"));
assert.ok(migration.includes("lr.status = 'approved'"));
assert.ok(migration.includes("lr.company_id = p_company_id and e.company_id = p_company_id"));
assert.ok(migration.includes("where lr.company_id is null and e.company_id = p_company_id"));
assert.ok(migration.includes("توجد إجازات معتمدة بلا شركة مرتبطة"));
assert.ok(!/select[^;]*lr\.reason/is.test(migration));
const attendanceUi = read("src/components/attendance/Attendance.tsx");
assert.ok(attendanceUi.includes("if (leaveResult.missingRpc)"));
assert.ok(attendanceUi.includes("ميزة ربط الإجازات بالحضور غير مفعّلة بعد"));
assert.ok(attendanceUi.includes("لم يُحفظ أي ملخص"));
const missingRpcStart = attendanceUi.indexOf("if (leaveResult.missingRpc)");
const missingRpcEnd = attendanceUi.indexOf("const approvedLeaveDays", missingRpcStart);
assert.ok(missingRpcEnd > missingRpcStart && attendanceUi.slice(missingRpcStart, missingRpcEnd).includes("return;"));

// خطأ إدراج البنود يوقف إصدار الفاتورة قبل استدعاء issueInvoice.
const finance = read("src/components/finance/Finance.tsx");
const lineFailure = finance.indexOf("if (le.error) {");
const lineFailureReturn = finance.indexOf("return;", lineFailure);
const issueCall = finance.indexOf("if (issue) await issueInvoice", lineFailure);
assert.ok(lineFailure >= 0 && lineFailureReturn > lineFailure && issueCall > lineFailureReturn);

// التصدير يستخدم UUID محفوظاً أو معرف الفاتورة الثابت؛ لا randomUUID في XML.
const financeCalc = read("src/components/finance/calc.ts");
assert.ok(financeCalc.includes("[inv.uuid, inv.id].find"));
assert.ok(financeCalc.includes("يجب تمرير معرف UUID محفوظ وصحيح"));
assert.ok(!financeCalc.includes("crypto.randomUUID()"));

// الهجرة إصلاحية ولا تمحو سجلات أو جداول.
assert.ok(!/\b(drop\s+table|drop\s+column|delete\s+from|truncate)\b/i.test(migration));
console.log("audit fixes: import, accounting, receipts, privacy, attendance, XML and save guard OK");
