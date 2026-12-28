import { t as tr, BiStack, LanguageToggle, useLanguage } from "../../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { LEGAL_FORMS, TRIAL_DAYS, TRIAL_LIMITS, internalTenantType, validateTrialSignup } from "@/lib/trial";
import { authLinkType } from "@/lib/authLink";
import { extractCrFile } from "@/lib/crExtract";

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
  const [legalForm, setLegalForm] = useState("sole_establishment");
  const [activity, setActivity] = useState("");
  const [crNumber, setCrNumber] = useState("");
  const [crCity, setCrCity] = useState("");
  const [crExpiry, setCrExpiry] = useState("");
  const [crMsg, setCrMsg] = useState<string | null>(null);
  const onCrFile = async (file: File | undefined) => {
    if (!file) return;
    setCrMsg(tr("جارٍ قراءة السجل على جهازك…"));
    try {
      const d = await extractCrFile(file);
      if (!d) {
        setCrMsg(tr("تعذر استخراج بيانات من الملف. أكمل الإدخال يدوياً، والملف لم يغادر جهازك."));
        return;
      }
      if (d.companyName) setCompanyName(d.companyName);
      if (d.legalForm) setLegalForm(d.legalForm);
      if (d.activity) setActivity(d.activity);
      if (d.crNumber) setCrNumber(d.crNumber);
      if (d.city) setCrCity(d.city);
      if (d.expiryDate) setCrExpiry(d.expiryDate);
      setCrMsg(tr("استُخرجت بيانات من السجل محلياً. راجعها وعدّلها قبل الإرسال، فالاستخراج مساعد لا إثبات رسمي."));
    } catch {
      setCrMsg(tr("تعذر استخراج بيانات من الملف. أكمل الإدخال يدوياً، والملف لم يغادر جهازك."));
    }
  };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (validateTrialSignup({ companyName, email, password, legalForm, activity }).length) {
      setMsg(tr("تحقق من اسم المنشأة ونوعها ونشاطها والبريد وكلمة مرور من 6 أحرف على الأقل.")); return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { emailRedirectTo: `${window.location.origin}/login`, data: { trial_company_name: companyName.trim(), trial_legal_form: legalForm, trial_activity: activity.trim(), trial_cr_number: crNumber.trim(), trial_cr_city: crCity.trim(), trial_cr_expiry: crExpiry } },
      });
      if (error) { setMsg(tr("تعذر إنشاء الحساب. قد يكون البريد مسجلاً أو بلغت حد المحاولات.")); return; }
      if (!data.session) {
        setMsg(tr("أرسلنا رابط تأكيد إلى بريدك. أكّد البريد ثم سجل الدخول لبدء التجربة.")); return;
      }
      const rpc = supabase as unknown as { rpc: (f: string, a: object) => Promise<{ error: unknown }> };
      let res = await rpc.rpc("start_trial_tenant",
        { p_name: companyName.trim(), p_legal_form: legalForm, p_activity: activity.trim(),
          p_cr_number: crNumber.trim() || null, p_cr_city: crCity.trim() || null,
          p_cr_expiry: crExpiry || null });
      if (res.error) { // قبل تطبيق هجرة الشكل القانوني: المسار القديم
        res = await rpc.rpc("start_trial_tenant",
          { p_name: companyName.trim(), p_tenant_type: internalTenantType(activity) });
      }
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
            <div className="space-y-2 rounded-md border border-dashed p-3">
              <Label htmlFor="cr-file"><BiStack ar="إرفاق السجل التجاري (اختياري)" /></Label>
              <Input id="cr-file" type="file" accept="application/pdf,image/*"
                onChange={(e) => void onCrFile(e.target.files?.[0])} />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {tr("نقرأ السجل على جهازك فقط لتعبئة الحقول، ولا يُرفع الملف ولا يُرسل لأي خدمة خارجية. راجع البيانات وعدّلها قبل الإرسال.")}
              </p>
              {crMsg && <p role="status" className="text-xs leading-relaxed">{crMsg}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="co"><BiStack ar="اسم الشركة أو المؤسسة" /></Label>
              <Input id="co" required value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="legal-form"><BiStack ar="نوع المنشأة حسب نظام الشركات" /></Label>
              <select id="legal-form" required value={legalForm}
                onChange={(e) => setLegalForm(e.target.value)}
                className="min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm">
                {LEGAL_FORMS.map((f) => (
                  <option key={f.v} value={f.v}>{tr(f.ar)}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="activity"><BiStack ar="النشاط حسب السجل التجاري" /></Label>
              <Input id="activity" required maxLength={120} value={activity}
                onChange={(e) => setActivity(e.target.value)}
                placeholder={tr("مثال: سوبر ماركت، حلويات، خضروات، نقل")} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="cr-number"><BiStack ar="رقم السجل التجاري" /></Label>
                <Input id="cr-number" dir="ltr" inputMode="numeric" maxLength={20}
                  value={crNumber} onChange={(e) => setCrNumber(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cr-city"><BiStack ar="المدينة" /></Label>
                <Input id="cr-city" maxLength={80} value={crCity}
                  onChange={(e) => setCrCity(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cr-expiry"><BiStack ar="انتهاء السجل" /></Label>
                <Input id="cr-expiry" type="date" dir="ltr" value={crExpiry}
                  onChange={(e) => setCrExpiry(e.target.value)} />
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
