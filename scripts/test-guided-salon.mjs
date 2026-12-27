import assert from "node:assert";
import fs from "node:fs";
import {
  OPERATOR_MODEL, PREOPENING_PLAN, SALON_OPERATIONS, TENANT_ISOLATION_PLAN,
  backupManifest, cashClose, commissionAmount, operationProgress, pinFingerprint,
  requiresManagerPin, salonCan, validPin, validateSplitPayment, validateStep,
  vatFromInclusive,
} from "../src/components/guided/calc.ts";

// 8 عمليات صالون، كل خطوة لماذا/مطلوب/مثال/قائمة تحقق، عربي وإنجليزي
assert.equal(SALON_OPERATIONS.length, 8);
for (const op of SALON_OPERATIONS) {
  assert.ok(op.title.ar && op.title.en && op.moduleHref.startsWith("/"), op.key);
  assert.ok(op.steps.length >= 1 && op.after.length >= 1, op.key);
  for (const s of op.steps) {
    assert.ok(s.why.ar && s.required.ar && s.example.ar && s.checks.length >= 1, `${op.key}/${s.key}`);
    assert.ok(s.why.en && s.required.en && s.example.en, `${op.key}/${s.key} en`);
  }
}
assert.deepEqual(SALON_OPERATIONS.map((o) => o.key),
  ["open_day", "client_booking", "service_commission", "invoice_pay",
   "product_sale_stock", "daily_expense_purchasing", "attendance_absence", "close_day"]);

// منع خطأ قبل الحفظ: ناقص يرفض، كامل يقبل، أرقام مشرقية تُطبّع
const step = SALON_OPERATIONS[0].steps[0];
assert.ok(validateStep(step, {}).length > 0);
assert.deepEqual(validateStep(step, { opening_cash: "200", count_check_0: "yes" }), []);
assert.deepEqual(validateStep(step, { opening_cash: "٢٠٠", count_check_0: "yes" }), []);
assert.equal(operationProgress(SALON_OPERATIONS[0], ["count"]).percent, 50);

// حسابات: ضريبة شاملة، عمولة، دفع مقسم، إقفال
assert.deepEqual(vatFromInclusive(115), { taxable: 100, vat: 15, total: 115, rate: 15 });
assert.equal(commissionAmount(40, 20), 8);
assert.equal(validateSplitPayment(60, 20, 40), null);
assert.equal(validateSplitPayment(60, 20, 30), "split_mismatch");
assert.equal(validateSplitPayment(60, -1, 61), "payment_negative");
const close = cashClose(200, 300, 35, 465, 400);
assert.equal(close.expectedCash, 465); assert.equal(close.variance, 0); assert.equal(close.balanced, true);
assert.equal(cashClose(200, 300, 35, 460, 400).needsManager, true);

// صلاحيات صالون
assert.equal(salonCan("cashier", "invoice_pay"), true);
assert.equal(salonCan("cashier", "approve_reversal"), false);
assert.equal(salonCan("cashier", "edit_close"), false);
assert.equal(salonCan("barber", "prepare_close"), false);
assert.equal(salonCan("barber", "view_own_commission"), true);
assert.equal(salonCan("branch_manager", "edit_close"), true);
assert.equal(salonCan("owner", "backup_export"), true);

// حساب دخول واحد وحتى 4 موظفين وPIN ومشغّل وحساسة بمدير
assert.equal(OPERATOR_MODEL.loginAccounts, 1);
assert.equal(OPERATOR_MODEL.maxEmployeesNow, 4);
assert.equal(validPin("1234"), true);
assert.equal(validPin("١٢٣٤"), true);
assert.equal(validPin("123"), false);
assert.equal(validPin("12a4"), false);
assert.notEqual(pinFingerprint("cashier1", "1234"), pinFingerprint("cashier1", "9999"));
assert.equal(requiresManagerPin("close_day"), false); // مالك فقط، لا PIN الآن
assert.equal(requiresManagerPin("client_booking"), false);

// خطة قبل الافتتاح وبوابة عزل، بلا افتراض بدء نشاط/ترخيص
assert.equal(PREOPENING_PLAN.length, 6);
const planText = JSON.stringify(PREOPENING_PLAN);
assert.ok(planText.includes("عند حدوثهما"));
assert.ok(planText.includes("محاكاة"));
assert.ok(TENANT_ISOLATION_PLAN.length >= 5);

// نسخة احتياطية بعدّادات وبصمة حتمية
const m1 = backupManifest({ clients: [1, 2], invoices: [] }, "محاكاة", "2026-12-27T00:00:00Z");
const m2 = backupManifest({ clients: [1, 2], invoices: [] }, "محاكاة", "2026-12-27T00:00:00Z");
assert.equal(m1.counts.clients, 2); assert.equal(m1.checksum, m2.checksum);
assert.equal(m1.simulation_only, true);

// هجرة جداول الصالون: RLS صارمة، بلا حذف، أدوار موسعة، بلا تطبيق تلقائي
const mig = fs.readFileSync("supabase/migrations/20261227030000_guided_salon_operations.sql", "utf8");
for (const t of ["guided_operation_runs", "salon_day_sessions", "salon_bookings", "salon_commissions"]) {
  assert.ok(mig.includes(t), t);
}
assert.ok(mig.includes("is_company_member(company_id)"));
assert.ok(!/create policy[^;]*for delete/i.test(mig));
for (const r of ["cashier", "barber", "branch_manager"]) assert.ok(mig.includes(r), r);
// انحدار فشل 22P02 حياً: user_roles.role enum app_role بلا member؛
// العدّ بـ role::text وتوسيع قيم الـenum، لا مقارنة حرفية مباشرة.
assert.ok(mig.includes("role::text not in"), "عدّ الأدوار بـ role::text");
assert.ok(mig.includes("col_type = 'USER-DEFINED'"), "كتلة أدوار واعية بنوع enum");
assert.ok(mig.includes("add value"), "توسيع قيم enum بالأدوار الجديدة");
assert.ok(!/where role is not null and role not in/.test(mig),
  "لا مقارنة حرفية مباشرة مع عمود role enum");

// واجهة: مسار وتنقل ومحاكاة موسومة وPIN، بلا أرقام عربية مشرقية في النصوص
const ui = fs.readFileSync("src/components/salon/SalonOperations.tsx", "utf8")
  + fs.readFileSync("src/components/guided/GuidedOperation.tsx", "utf8");
assert.ok(ui.includes("محاكاة موسومة"));
assert.ok(ui.includes("المالك المنفذ")); assert.ok(!ui.includes("validPin"));
assert.ok(!/[\u0660-\u0669]/.test(ui));
assert.ok(fs.readFileSync("src/App.tsx", "utf8").includes('path="/salon"'));

console.log("guided-salon: OK (8 operations, permissions, owner-only, backup, migration guards)");
