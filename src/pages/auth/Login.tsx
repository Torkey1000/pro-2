import { t as tr, currentLocale, LanguageToggle } from '../../i18n';
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { authLinkType } from "@/lib/authLink";

interface LoginLocationState {
  from?: { pathname?: string; search?: string };
}

/** وجهة آمنة بعد الدخول: المسار المطلوب أصلاً إن كان داخلياً، وإلا لوحة المعلومات. */
function resolveDestination(state: LoginLocationState | null): string {
  const pathname = state?.from?.pathname;
  if (pathname && pathname.startsWith("/") && pathname !== "/login") {
    return pathname + (state?.from?.search ?? "");
  }
  return "/dashboard";
}

function arabicErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return tr("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
  }
  if (lower.includes("email not confirmed")) {
    return tr("هذا البريد غير مؤكد بعد. تواصل مع مسؤول النظام لتفعيل الحساب.");
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return tr("محاولات كثيرة في وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.");
  }
  if (lower.includes("fetch") || lower.includes("network")) {
    return tr("تعذر الاتصال بالخادم. تحقق من الاتصال وحاول مرة أخرى.");
  }
  return tr("تعذر تسجيل الدخول. تحقق من البيانات وحاول مرة أخرى.");
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // من لديه جلسة أصلاً لا يحتاج صفحة الدخول
  useEffect(() => {
    if (authLinkType(window.location.search, window.location.hash)) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted && data.session) {
        navigate(resolveDestination(location.state as LoginLocationState | null), { replace: true });
      }
    });
    return () => {
      mounted = false;
    };
  }, [location.state, navigate]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null); setNotice(null);
    if (forgot) {
      setSubmitting(true);
      const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });
      setSubmitting(false);
      if (e && /rate limit|too many/i.test(e.message)) {
        setError(tr("تجاوز حد إرسال البريد مؤقتاً. انتظر ساعة ثم حاول مرة أخرى."));
      } else {
        // رد عام دائماً: لا يكشف وجود الحساب من عدمه
        setNotice(tr("إن كان هذا البريد مسجلاً، وصلك رابط تعيين كلمة مرور جديدة. افتح أحدث رسالة مرة واحدة."));
      }
      return;
    }
    setSubmitting(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(arabicErrorMessage(signInError.message));
        return;
      }
      navigate(resolveDestination(location.state as LoginLocationState | null), { replace: true });
    } catch {
      setError(tr("تعذر الاتصال بالخادم. تحقق من الاتصال وحاول مرة أخرى."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4">
      <div className="absolute end-4 top-4"><LanguageToggle /></div>
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1 text-center">
          <CardTitle className="text-xl">{tr("تسجيل الدخول")}</CardTitle>
          <CardDescription>{forgot ? tr("أدخل بريدك المسجل وسنرسل رابط تعيين كلمة مرور جديدة") : tr("أدخل بريدك الإلكتروني وكلمة المرور للدخول إلى النظام")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">{tr("البريد الإلكتروني")}</Label>
              <Input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={tr("name@company.com")}
              />
            </div>
            {!forgot && (<div className="space-y-2">
              <Label htmlFor="password">{tr("كلمة المرور")}</Label>
              <Input
                id="password"
                type="password"
                dir="ltr"
                autoComplete="current-password"
                required
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>)}
            {notice && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
            {error && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? tr("جارٍ الإرسال…") : forgot ? tr("إرسال رابط تعيين كلمة المرور") : tr("تسجيل الدخول")}
            </Button>
            <p className="text-center text-sm">
              <button type="button" className="underline" onClick={() => { setForgot(!forgot); setError(null); setNotice(null); }}>
                {forgot ? tr("العودة لتسجيل الدخول") : tr("نسيت كلمة المرور؟")}
              </button>
            </p>
            <p className="text-center text-sm text-muted-foreground">
              {' '}{tr("جديد؟")} <Link className="underline" to="/try">{tr("جرّب النظام مجاناً 14 يوماً")}</Link>{' '}</p>
            <p className="text-center text-sm text-muted-foreground">
              <Link className="underline" to="/">{tr("استعرض النظام وخطط الاشتراك")}</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
