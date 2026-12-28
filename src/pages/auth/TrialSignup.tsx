import { t as tr, BiStack, LanguageToggle, useLanguage } from "../../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { TRIAL_DAYS, TRIAL_LIMITS, validateTrialSignup } from "@/lib/trial";
import { authLinkType } from "@/lib/authLink";

/** تسجيل تجربة ذاتي: حساب مستقل معزول بعد تأكيد البريد، 14 يوماً. */
export default function TrialSignupPage() {
  const navigate = useNavigate();
  const { lang } = useLanguage();
  // مدعو/مسجل قائم لا يرى تسجيل التجربة أبداً: حسابه موجود، للوحته مباشرة.
  // (رابط الدعوة نفسه يلتقطه AuthLinkRedirect لصفحة تعيين كلمة المرور.)
  useEffect(() => {
    if (authLinkType(window.location.search, window.location.hash)) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted && data.session) navigate("/dashboard", { replace: true });
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_e, session) => {
      if (mounted && session) navigate("/dashboard", { replace: true });
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, [navigate]);
  const [companyName, setCompanyName] = useState("");
  const [tenantType, setTenantType] = useState("company");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (validateTrialSignup({ companyName, email, password, tenantType }).length) {
      setMsg(tr("تحقق من اسم الشركة والبريد وكلمة مرور من 6 أحرف على الأقل.")); return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { emailRedirectTo: `${window.location.origin}/login`, data: { trial_company_name: companyName.trim(), trial_tenant_type: tenantType } },
      });
      if (error) { setMsg(tr("تعذر إنشاء الحساب. قد يكون البريد مسجلاً أو بلغت حد المحاولات.")); return; }
      if (!data.session) {
        setMsg(tr("أرسلنا رابط تأكيد إلى بريدك. أكّد البريد ثم سجل الدخول لبدء التجربة.")); return;
      }
      const rpc = supabase as unknown as { rpc: (f: string, a: object) => Promise<{ error: unknown }> };
      const res = await rpc.rpc("start_trial_tenant",
        { p_name: companyName.trim(), p_tenant_type: tenantType });
      if (res.error) { setMsg(tr("أُنشئ الحساب، أكّد بريدك ثم سجل الدخول لإكمال بدء التجربة.")); return; }
      navigate("/dashboard", { replace: true });
    } finally { setBusy(false); }
  };
  const descKey = "حساب مستقل معزول لشركتك لمدة {0} يوماً، بلا بطاقة دفع. الحدود: {1} مستخدمين و{2} موظفين.";
  return (
    <div className="relative flex min-h-screen items-start justify-center bg-background px-4 py-14 sm:items-center sm:py-8">
      <div className="absolute end-4 top-4"><LanguageToggle /></div>
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-xl"><BiStack center ar="جرّب النظام مجاناً" /></CardTitle>
          <CardDescription className="space-y-1 leading-relaxed">
            <span className="block">{tr(descKey, TRIAL_DAYS, TRIAL_LIMITS.maxLoginUsers, TRIAL_LIMITS.maxActiveEmployees)}</span>
            {lang === "ar" && (
              <span dir="ltr" className="block text-xs opacity-70">
                Isolated account for {TRIAL_DAYS} days, no payment card. Limits: {TRIAL_LIMITS.maxLoginUsers} users and {TRIAL_LIMITS.maxActiveEmployees} employees.
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="co"><BiStack ar="اسم الشركة أو المؤسسة" /></Label>
              <Input id="co" required value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <span id="type-label" className="text-sm font-medium"><BiStack ar="نوع الحساب" /></span>
              <div role="radiogroup" aria-labelledby="type-label" className="grid grid-cols-2 gap-2">
                {[{ v: "company", ar: "شركة / مؤسسة" }, { v: "salon", ar: "صالون" }].map((o) => (
                  <button key={o.v} type="button" role="radio" aria-checked={tenantType === o.v}
                    onClick={() => setTenantType(o.v)}
                    className={`min-h-11 rounded-md border px-3 py-2 text-sm transition-colors ${tenantType === o.v ? "border-primary bg-primary/10 font-semibold" : "bg-background hover:bg-accent"}`}>
                    <BiStack center ar={o.ar} />
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="email"><BiStack ar="البريد الإلكتروني" /></Label>
              <Input id="email" type="email" dir="ltr" required value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pw"><BiStack ar="كلمة المرور (6 أحرف على الأقل)" /></Label>
              <Input id="pw" type="password" dir="ltr" required minLength={6} value={password}
                onChange={(e) => setPassword(e.target.value)} />
            </div>
            {msg && <p role="alert" className="rounded-md bg-muted px-3 py-2 text-sm leading-relaxed">{msg}</p>}
            <Button type="submit" className="h-auto w-full py-2.5" disabled={busy}>
              {busy ? tr("جارٍ الإنشاء…") : <BiStack center ar="ابدأ التجربة المجانية" />}
            </Button>
            <div className="space-y-1 text-center text-sm text-muted-foreground">
              <p className="leading-relaxed">{tr("بعد انتهاء التجربة تبقى بياناتك محفوظة للقراءة والتصدير، ولا تُحذف.")}</p>
              <Link className="inline-block underline" to="/login"><BiStack center ar="تسجيل الدخول" /></Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
