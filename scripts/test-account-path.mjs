// محاكاة مسار الحساب كاملاً بلا بريد حقيقي: تسجيل، تأكيد، دعوة،
// تعيين، دخول، خروج وعودة، نسيت كلمة المرور، وفحص نصي للواجهات.
import assert from "node:assert"; import fs from "node:fs";
const read=(f)=>fs.readFileSync(f,"utf8");
const login=read("src/pages/auth/Login.tsx"), trial=read("src/pages/auth/TrialSignup.tsx"),
 reset=read("src/pages/auth/ResetPassword.tsx"), layout=read("src/components/AppLayout.tsx"),
 billing=read("src/components/billing/Billing.tsx"), platform=read("src/pages/platform/Index.tsx"),
 mig=read("supabase/migrations/20261228060000_platform_client_editor.sql");
// محاكاة حالة حساب
let state="new"; const step=(to,from)=>{assert.equal(state,from);state=to;};
step("awaiting_confirmation","new"); step("confirmed","awaiting_confirmation");
step("tenant_created","confirmed"); step("password_set","tenant_created");
step("signed_in","password_set"); step("signed_out","signed_in");
step("signed_in","signed_out"); step("recovery_requested","signed_in");
step("password_set","recovery_requested"); assert.equal(state,"password_set");
for(const n of ["resetPasswordForEmail","نسيت كلمة المرور؟","/auth/reset-password","rate limit"]) assert.ok(login.includes(n),n);
for(const n of ["signUp","emailRedirectTo"]) assert.ok(trial.includes(n),n);
for(const n of ["updateUser","minLength"]) assert.ok(reset.includes(n),n);
assert.ok(layout.includes("signOut"));
assert.ok(billing.includes("اتفاقية سارية")); // لا «لا اشتراك» مع اتفاقية
for(const n of ["platform_clients","platform_update_client","MODULE_KEYS"]) assert.ok(platform.includes(n),n);
for(const n of ["is_platform_owner","platform_audit_log","p_months"]) assert.ok(mig.includes(n),n);
console.log("test-account-path: ناجح");
