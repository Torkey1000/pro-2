import { t as tr, LanguageToggle } from "../../i18n";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { TRIAL_DAYS, TRIAL_LIMITS, validateTrialSignup } from "@/lib/trial";

/** تسجيل تجربة ذاتي: حساب مستقل معزول بعد تأكيد البريد، 14 يوماً. */
export default function TrialSignupPage() {
  const navigate = useNavigate();
  const [companyName, setCompanyName] = useState("");
  const [tenantType, setTenantType] = useState("company");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (validateTrialSignup({ companyName, email, password, tenantType }).length) {
      setMsg(tr("تحقق من اسم الشركة والبريد وكلمة مرور من 12 حرفاً على الأقل.")); return;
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
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="absolute end-4 top-4"><LanguageToggle /></div>
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-xl">{tr("جرّب النظام مجاناً")}</CardTitle>
          <CardDescription>
            {tr("حساب مستقل معزول لشركتك لمدة")} <span dir="ltr">{TRIAL_DAYS}</span> {tr("يوماً، بلا بطاقة دفع.")}
            {" "}{tr("الحدود:")} <span dir="ltr">{TRIAL_LIMITS.maxLoginUsers}</span> {tr("مستخدمين و")}
            <span dir="ltr">{TRIAL_LIMITS.maxActiveEmployees}</span> {tr("موظفين.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="co">{tr("اسم الشركة أو المؤسسة")}</Label>
              <Input id="co" required value={companyName} onChange={(e) => setCompanyName(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="type">{tr("نوع الحساب")}</Label>
              <select id="type" value={tenantType} onChange={(e) => setTenantType(e.target.value)}
                className="min-h-11 w-full rounded-md border bg-background px-2">
                <option value="company">{tr("شركة / مؤسسة")}</option>
                <option value="salon">{tr("صالون")}</option>
              </select></div>
            <div className="space-y-2"><Label htmlFor="email">{tr("البريد الإلكتروني")}</Label>
              <Input id="email" type="email" dir="ltr" required value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></div>
            <div className="space-y-2"><Label htmlFor="pw">{tr("كلمة المرور (12 حرفاً على الأقل)")}</Label>
              <Input id="pw" type="password" dir="ltr" required value={password}
                onChange={(e) => setPassword(e.target.value)} /></div>
            {msg && <p role="alert" className="rounded-md bg-muted px-3 py-2 text-sm">{msg}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? tr("جارٍ الإنشاء…") : tr("ابدأ التجربة المجانية")}</Button>
            <p className="text-center text-sm text-muted-foreground">
              {tr("بعد انتهاء التجربة تبقى بياناتك محفوظة للقراءة والتصدير، ولا تُحذف.")}
              {" "}<Link className="underline" to="/login">{tr("تسجيل الدخول")}</Link></p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
