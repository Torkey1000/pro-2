import assert from "node:assert";
import fs from "node:fs";
import { mapEmployeeImport } from "../src/components/hr/importCalc.ts";
import { atomicResult } from "../src/lib/atomicResult.ts";
import { auditSaveMessage, recordSalonInvoiceAudit, salonInvoiceAuditEvent } from "../src/components/salon/auditOutcome.ts";
import { logAuditWith } from "../src/lib/auditCore.ts";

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
assert.ok(!attendanceUi.includes("missingRpc"), "لا فرع missingRpc ميت في الحضور");

// عقد missingRpc الجديد: غياب الدالة خطأ صريح وmissingRpc=false دائماً.
const rpcOk = atomicResult("create_salon_invoice_atomic", { data: { number: "INV-1" }, error: null });
assert.deepEqual(rpcOk, { data: { number: "INV-1" }, error: null, missingRpc: false });
const rpcFail = atomicResult("create_salon_invoice_atomic", { data: null, error: { message: "رفض خادمي", code: "P0001" } });
assert.equal(rpcFail.missingRpc, false);
assert.equal(rpcFail.error, "رفض خادمي");
const rpcMissing = atomicResult("create_salon_invoice_atomic", { data: null, error: { message: "Could not find the function", code: "PGRST202" } });
assert.equal(rpcMissing.missingRpc, false);
assert.ok(rpcMissing.error.includes("غير مطبقة") && rpcMissing.error.includes("لم يُكتب شيء"));

// تدقيق الصالون: نجاح RPC وحده guided_execute؛ الفشل والغياب guided_execute_failed.
assert.equal(salonInvoiceAuditEvent("المالك", rpcOk).action, "guided_execute");
for (const bad of [rpcFail, rpcMissing, null]) {
  const ev = salonInvoiceAuditEvent("المالك", bad);
  assert.equal(ev.action, "guided_execute_failed");
  assert.ok(ev.reason.includes("لم تُصدر"));
}
assert.equal(salonInvoiceAuditEvent("المالك", null, "شجرة الحسابات غير جاهزة").action, "guided_execute_failed");
const salonUi = read("src/components/salon/SalonOperations.tsx");
assert.ok(salonUi.includes("auditEvent = salonInvoiceAuditEvent(who, rpc)"));
assert.ok(!salonUi.includes('logAudit("salon", op.key, "guided_execute"'));
// فشل حفظ التدقيق يظهر ولا يُدّعى التسجيل.
assert.ok(auditSaveMessage([true, true]).ar.includes("مسجلة"));
assert.ok(auditSaveMessage([true, false]).ar.includes("تعذر حفظ سجل التدقيق"));
assert.ok(auditSaveMessage([false]).ar.includes("غير موثقة"));
assert.ok(salonUi.includes("auditResults.push(await logAudit"));
assert.ok(salonUi.includes("auditSaveMessage(auditResults)"));
assert.ok(!salonUi.includes("سُجلت الخطوات في التدقيق"));
assert.ok(!salonUi.includes("سُجلت العملية وخطواتها محاكاة في سجل التدقيق"));

// المسار الفعلي logAudit: قلب الإدراج نفسه بحقن تبعيات، لا صف يدوي.
{
  const inserted = [];
  const okDeps = {
    getUserId: async () => "user-1", getCompanyId: async () => "co-1",
    insert: async (row) => { inserted.push(row); return { error: null }; },
  };
  assert.equal(await logAuditWith(okDeps, "salon", "invoice_pay", "guided_execute", "سبب"), true);
  assert.deepEqual(inserted[0], { company_id: "co-1", actor_id: "user-1", module: "salon",
    entity: "invoice_pay", action: "guided_execute", reason: "سبب", source: "web" });
  assert.equal(await logAuditWith({ ...okDeps, insert: async () => ({ error: { message: "RLS" } }) },
    "salon", "invoice_pay", "guided_execute"), false);
  assert.equal(await logAuditWith({ ...okDeps, insert: async () => { throw new Error("down"); } },
    "salon", "invoice_pay", "guided_execute"), false);
  // أربع حالات عبر recordSalonInvoiceAudit الذي تستخدمه الشاشة فعلاً.
  const calls = [];
  const logger = async (m, e, a, r) => { calls.push([m, e, a, r]); return true; };
  let out = await recordSalonInvoiceAudit(logger, "invoice_pay", "المالك", rpcOk);
  assert.equal(out.event.action, "guided_execute"); assert.equal(out.saved, true);
  assert.ok(out.message.ar.includes("مسجلة"));
  out = await recordSalonInvoiceAudit(logger, "invoice_pay", "المالك", rpcFail);
  assert.equal(out.event.action, "guided_execute_failed");
  out = await recordSalonInvoiceAudit(logger, "invoice_pay", "المالك", rpcMissing);
  assert.equal(out.event.action, "guided_execute_failed");
  assert.ok(out.event.reason.includes("غير مطبقة"));
  out = await recordSalonInvoiceAudit(async () => false, "invoice_pay", "المالك", rpcOk);
  assert.equal(out.saved, false);
  assert.ok(out.message.ar.includes("تعذر حفظ سجل التدقيق"));
  assert.ok(!out.message.ar.includes("كل خطوة مسجلة"));
  assert.equal(calls.length, 3);
  assert.ok(calls.every(([m, e]) => m === "salon" && e === "invoice_pay"));
}

// حماية خادمية للفاتورة الفارغة/الصفرية في الإنشاء والإصدار.
const guard = read("supabase/migrations/20270101010000_invoice_nonempty_guard.sql");
assert.ok(guard.includes("create or replace function public.create_invoice_atomic"));
assert.ok(guard.includes("لا يمكن إنشاء فاتورة بلا بند صالح"));
assert.ok(guard.includes("لا يمكن إنشاء فاتورة بإجمالي صفري"));
assert.ok(guard.includes("invoices_positive_total_guard"));
assert.ok(guard.includes("invoices_issued_lines_guard"));
assert.ok(guard.includes("deferrable initially deferred"));
assert.ok(guard.includes("assert_invoice_valid_lines"));
assert.ok(migration.includes("if v_line_count = 0 or v_inv.total <= 0"));
const financeUi = read("src/components/finance/Finance.tsx");
assert.equal((financeUi.match(/create_invoice_atomic/g) || []).length, 2);
assert.ok(!financeUi.includes('insertAdaptive("invoices"'));

// إنشاء الفاتورة ذري: فشل RPC يعود قبل issueInvoice، فلا رأس بلا بنود.
const createRpc = financeUi.indexOf('callAtomic<Row>("create_invoice_atomic"');
const createFailReturn = financeUi.indexOf("return;", financeUi.indexOf("if (rpc.error || !rpc.data)", createRpc));
const issueCall = financeUi.indexOf("if (issue) await issueInvoice", createRpc);
assert.ok(createRpc >= 0 && createFailReturn > createRpc && issueCall > createFailReturn);

// ملاحظتا PR #9: توقيع RPC واحد مطابق، ومراجع فاتورة معزولة بين الشركات.
const refsGuard = read("supabase/migrations/20270102010000_invoice_rpc_signature_refs_guard.sql");
assert.ok(refsGuard.includes("pg_get_function_identity_arguments(p.oid) <> 'p_invoice jsonb, p_lines jsonb'"));
assert.ok(refsGuard.includes("p_match_status text'"));
assert.ok(refsGuard.includes("create or replace function public.create_invoice_atomic(\n  p_invoice jsonb, p_lines jsonb)"));
assert.ok(financeUi.includes("p_match_status: null"));
for (const needle of [
  "invoices_references_company_guard", "invoice_lines_references_company_guard",
  "مرجع الفاتورة من شركة أخرى", "شركة بند الفاتورة لا تطابق شركة الفاتورة",
  "بند أمر الشراء لا يتبع أمر شراء الفاتورة", "مورد الفاتورة لا يطابق مورد أمر الشراء",
  "'clients','العميل'", "'projects','المشروع'", "'suppliers','المورد'",
  "'purchase_orders','أمر الشراء'", "'invoices','الفاتورة الأصلية'",
  "'products','المنتج أو الخدمة'", "'warehouses','المستودع'",
  "'purchase_order_lines','بند أمر الشراء'",
]) assert.ok(refsGuard.includes(needle), needle);
assert.ok(!/\b(drop\s+table|drop\s+column|delete\s+from|truncate)\b/i.test(refsGuard));

// التصدير يستخدم UUID محفوظاً أو معرف الفاتورة الثابت؛ لا randomUUID في XML.
const financeCalc = read("src/components/finance/calc.ts");
assert.ok(financeCalc.includes("[inv.uuid, inv.id].find"));
assert.ok(financeCalc.includes("يجب تمرير معرف UUID محفوظ وصحيح"));
assert.ok(!financeCalc.includes("crypto.randomUUID()"));

// الهجرة إصلاحية ولا تمحو سجلات أو جداول.
assert.ok(!/\b(drop\s+table|drop\s+column|delete\s+from|truncate)\b/i.test(migration));
console.log("audit fixes: import, accounting, receipts, privacy, missingRpc contract, salon audit, empty-invoice server guard, XML and save guard OK");
