import { readFileSync } from "node:fs";
import { authLinkType, authLinkDestination, parseAuthLink, isAuthLink } from "../src/lib/authLink.ts";
import { submitNewPassword } from "../src/lib/resetPasswordSubmit.ts";
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? "✓" : "✗"} ${name}`); };

ok("دعوة hash تُعرف", authLinkType("", "#access_token=x&type=invite") === "invite");
ok("استعادة hash تُعرف", authLinkType("", "#access_token=x&type=recovery") === "recovery");
ok("دعوة PKCE query تُعرف", authLinkType("?code=abc&type=invite", "") === "invite");
ok("رابط عادي ليس رابط مصادقة", authLinkType("", "") === null && authLinkType("?x=1", "#y") === null);
ok("دعوة على الجذر ← تعيين كلمة مرور مع الحفاظ على hash",
  authLinkDestination("/", "", "#access_token=x&type=invite") === "/auth/reset-password#access_token=x&type=invite");
ok("دعوة على /try ← تعيين كلمة مرور لا تجربة",
  authLinkDestination("/try", "", "#access_token=x&type=invite")?.startsWith("/auth/reset-password"));
ok("دعوة على /login ← تعيين كلمة مرور",
  authLinkDestination("/login", "?code=abc&type=invite", "") === "/auth/reset-password?code=abc&type=invite");
ok("على صفحة التعيين نفسها لا تحويل", authLinkDestination("/auth/reset-password", "", "#type=invite") === null);
ok("على accept-invite لا تحويل", authLinkDestination("/auth/accept-invite", "", "#type=invite") === null);

const app = readFileSync("src/App.tsx", "utf8");
const trial = readFileSync("src/pages/auth/TrialSignup.tsx", "utf8");
const reset = readFileSync("src/pages/auth/ResetPassword.tsx", "utf8");
ok("App يلتقط الدعوة والاستعادة معاً", app.includes("authLinkDestination") && !app.includes('includes("type=recovery")'));
ok("مسار accept-invite موجود", app.includes('path="/auth/accept-invite"'));
ok("/try يحوّل صاحب الجلسة للوحة", trial.includes('navigate("/dashboard"') && trial.includes("onAuthStateChange"));
ok("صفحة التعيين تبادل رمز PKCE ثم اللوحة", reset.includes("exchangeCodeForSession") && reset.includes('navigate("/dashboard"'));
// محاكاة أشكال روابط لوحة Supabase
const implicit = parseAuthLink("", "#access_token=AT&refresh_token=RT&expires_in=3600&token_type=bearer&type=recovery");
ok("implicit hash: بيانات جلسة كاملة", implicit.type === "recovery" && implicit.accessToken === "AT" && implicit.refreshToken === "RT");
const pkce = parseAuthLink("?code=CODE&type=recovery", "");
ok("PKCE code يُلتقط", pkce.code === "CODE" && pkce.type === "recovery");
const th = parseAuthLink("?token_hash=TH&type=invite", "");
ok("token_hash يُلتقط", th.tokenHash === "TH" && th.type === "invite");
const err = parseAuthLink("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
ok("رابط خطأ بلا type: خطأ حقيقي مقروء", err.type === null && err.errorCode === "otp_expired" && err.errorDescription.includes("invalid"));
ok("رابط الخطأ على الجذر ← صفحة التعيين لعرض السبب",
  authLinkDestination("/", "", "#error=access_denied&error_code=otp_expired") === "/auth/reset-password#error=access_denied&error_code=otp_expired");
ok("isAuthLink يميز العادي", isAuthLink("", "") === false && isAuthLink("?token_hash=TH&type=recovery", "") === true);

ok("صفحة التعيين تقيم الجلسة من hash صراحة", reset.includes("setSession") && reset.includes("access_token: link.accessToken"));
ok("صفحة التعيين تدعم token_hash", reset.includes("verifyOtp") && reset.includes("token_hash: link.tokenHash"));
ok("خطأ Supabase الحقيقي يظهر ويسجل", reset.includes("errorDescription") && reset.includes("console.error") && reset.includes("{detail}"));
ok("لا حكم منتهٍ بعد 3 ثوانٍ", !reset.includes("}, 3000)") && reset.includes("15000"));
ok("تبادل PKCE مرة واحدة ولا يطغى على ready", reset.includes("consumedRef") && reset.includes('c === "ready"'));
const client = readFileSync("src/integrations/supabase/client.ts", "utf8");
ok("العميل implicit لروابط اللوحة", client.includes('flowType: "implicit"') && client.includes("detectSessionInUrl: true"));

// محاكاة جلسة قائمة من verify: updateUser مباشرة بلا getSession
let updateCalls = 0;
await submitNewPassword({
  getSession: async () => { throw new Error("getSession must not be called"); },
  updateUser: async ({ password }) => { updateCalls++; return { error: password.length >= 6 ? null : { message: "weak" } }; },
}, "abc123", { hasKnownSession: true });
ok("جلسة قائمة: updateUser مباشرة بلا انتظار جلسة", updateCalls === 1);
let timeoutMsg = "";
try {
  await submitNewPassword({
    getSession: async () => ({ data: { session: {} }, error: null }),
    updateUser: () => new Promise(() => {}),
  }, "abc123", { hasKnownSession: true, updateTimeoutMs: 50 });
} catch (e) { timeoutMsg = e.message; }
ok("تعليق updateUser: مهلة وخطأ حقيقي لا صمت", timeoutMsg.includes("updateUser timeout"));
let noSessionMsg = "";
try {
  await submitNewPassword({
    getSession: async () => ({ data: { session: null }, error: null }),
    updateUser: async () => ({ error: null }),
  }, "abc123", { hasKnownSession: false });
} catch (e) { noSessionMsg = e.message; }
ok("بلا جلسة: خطأ صريح", noSessionMsg.includes("no recovery session"));
ok("قفل المصادقة بمهلة لا تعليق أبدي", client.includes("boundedAuthLock") && client.includes("controller.abort()"));
ok("الإرسال يستخدم submitNewPassword بجلسة معروفة", reset.includes("submitNewPassword(supabase.auth") && reset.includes("hasKnownSession"));
ok("مؤقت الانتهاء يُلغى عند الجاهزية", reset.includes("timerRef") && reset.includes("clearTimeout(timerRef.current)"));

console.log(`\n${pass}/${pass + fail} ناجح`);
process.exit(fail ? 1 : 0);
