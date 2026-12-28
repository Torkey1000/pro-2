import { readFileSync } from "node:fs";
import { authLinkType, authLinkDestination } from "../src/lib/authLink.ts";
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
console.log(`\n${pass}/${pass + fail} ناجح`);
process.exit(fail ? 1 : 0);
