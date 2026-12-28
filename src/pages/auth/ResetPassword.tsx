import { t as tr, BiStack, LanguageToggle } from '../../i18n';
import { useEffect, useRef, useState, type FormEvent } from "react";
import { parseAuthLink } from "@/lib/authLink";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { submitNewPassword, withTimeout } from "@/lib/resetPasswordSubmit";

type PageState = "checking" | "ready" | "invalid" | "done";

function arabicErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("password") && (lower.includes("least") || lower.includes("characters") || lower.includes("weak"))) {
    return tr("كلمة المرور ضعيفة أو قصيرة. اختر كلمة مرور من 6 أحرف على الأقل.");
  }
  if (lower.includes("same") || lower.includes("different")) {
    return tr("كلمة المرور الجديدة مطابقة للحالية. اختر كلمة مرور مختلفة.");
  }
  if (lower.includes("session") || lower.includes("token") || lower.includes("expired") || lower.includes("invalid")) {
    return tr("انتهت صلاحية رابط الاستعادة. اطلب رابطاً جديداً من مسؤول النظام.");
  }
  if (lower.includes("fetch") || lower.includes("network")) {
    return tr("تعذر الاتصال بالخادم. تحقق من الاتصال وحاول مرة أخرى.");
  }
  return tr("تعذر تعيين كلمة المرور. حاول مرة أخرى، وإن استمرت المشكلة تواصل مع مسؤول النظام.");
}

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<PageState>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const consumedRef = useRef(false);
  // جلسة قائمة من verify/الرابط: عند الإرسال updateUser مباشرة بلا انتظار جلسة
  const sessionRef = useRef<unknown | null>(null);
  const timerRef = useRef<number | null>(null);

  // جلسة الاستعادة تأتي في الرابط. لا نعتمد على اكتشاف العميل التلقائي
  // وحده: قد يستهلك الـhash ويفشل التحقق الشبكي، أو يصل الرابط بشكل
  // token_hash/PKCE. نلتقط البيانات بأنفسنا ونقيم الجلسة صراحة، ونعرض
  // خطأ Supabase الحقيقي بدل رسالة عامة.
  useEffect(() => {
    let mounted = true;
    const link = parseAuthLink(window.location.search, window.location.hash);
    const fail = (message: string) => {
      console.error("[reset-password]", message);
      if (!mounted) return;
      setDetail(message);
      setState((c) => (c === "ready" || c === "done" ? c : "invalid"));
    };
    const ready = (session?: unknown | null) => {
      if (session) sessionRef.current = session;
      if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; }
      if (mounted) setState((c) => (c === "done" ? c : "ready"));
    };

    if (link.error || link.errorCode) {
      fail([link.errorCode, link.errorDescription || link.error].filter(Boolean).join(": "));
      return;
    }

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) ready(session);
    });

    // مهلة سخية لشبكة جوال بطيئة؛ لا حكم «منتهٍ» بعد 3 ثوانٍ
    const timer = window.setTimeout(() => {
      if (mounted) {
        setState((c) => {
          if (c !== "checking") return c;
          setDetail("timeout waiting for recovery session");
          return "invalid";
        });
      }
    }, 15000);
    timerRef.current = timer;

    (async () => {
      // getSession تنتظر تهيئة العميل واكتشافه التلقائي للرابط
      const { data } = await withTimeout(supabase.auth.getSession(), 5000, "getSession").catch(() => ({ data: { session: null } }));
      if (!mounted) return;
      if (data.session) { ready(data.session); return; }
      if (consumedRef.current) return;
      consumedRef.current = true;

      if (link.accessToken && link.refreshToken) {
        // الاكتشاف التلقائي لم يقم الجلسة: نقيمها من بيانات الرابط مباشرة
        const { data: s, error: e } = await supabase.auth.setSession({
          access_token: link.accessToken,
          refresh_token: link.refreshToken,
        });
        if (s.session) ready(s.session);
        else fail(e?.message ?? "setSession returned no session");
      } else if (link.tokenHash && link.type) {
        const { data: s, error: e } = await supabase.auth.verifyOtp({
          token_hash: link.tokenHash,
          type: link.type,
        });
        if (s.session) ready(s.session);
        else fail(e?.message ?? "verifyOtp returned no session");
      } else if (link.code) {
        // PKCE: ينجح فقط من المتصفح الذي بدأ الطلب (code_verifier عنده).
        // رابط أُرسل من لوحة Supabase لا يملكه، فيظهر الخطأ الحقيقي.
        const { data: s, error: e } = await supabase.auth.exchangeCodeForSession(link.code);
        if (s.session) ready(s.session);
        else fail(e?.message ?? "exchangeCodeForSession returned no session");
      }
      // بلا بيانات رابط وبلا جلسة: المهلة أعلاه تحسم بعد 15 ثانية
    })().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));

    return () => {
      mounted = false;
      window.clearTimeout(timer);
      listener.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError(tr("كلمة المرور يجب أن تكون 6 أحرف على الأقل."));
      return;
    }
    if (password !== confirmPassword) {
      setError(tr("كلمتا المرور غير متطابقتين. أعد إدخالهما."));
      return;
    }

    setSubmitting(true);
    try {
      // الجلسة قائمة من verify: updateUser مباشرة، لا انتظار جلسة استعادة
      await submitNewPassword(supabase.auth, password, {
        hasKnownSession: Boolean(sessionRef.current),
      });
      setState("done");
      window.setTimeout(() => navigate("/dashboard", { replace: true }), 2000);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("[reset-password] submit", message);
      setDetail(message);
      setError(arabicErrorMessage(message));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4">
      <div className="absolute end-4 top-4"><LanguageToggle /></div>
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1 text-center">
          <CardTitle className="text-xl"><BiStack center ar="تعيين كلمة مرور جديدة" /></CardTitle>
          <CardDescription>{tr("اختر كلمة مرور جديدة لحسابك في النظام")}</CardDescription>
        </CardHeader>
        <CardContent>
          {state === "checking" && (
            <p className="py-6 text-center text-sm text-muted-foreground">{tr("جارٍ التحقق من رابط الاستعادة…")}</p>
          )}

          {state === "invalid" && (
            <div className="space-y-4">
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {' '}{tr("رابط الاستعادة منتهٍ أو غير صالح. اطلب رابطاً جديداً من مسؤول النظام، ثم افتحه مباشرة دون تأخير.")}{' '}</p>
              {detail && (
                <p dir="ltr" className="break-words text-center text-xs text-muted-foreground">{detail}</p>
              )}
              <Button asChild variant="outline" className="w-full">
                <Link to="/login">{tr("العودة إلى تسجيل الدخول")}</Link>
              </Button>
            </div>
          )}

          {state === "done" && (
            <div className="space-y-4">
              <p role="status" className="rounded-md bg-primary/10 px-3 py-2 text-center text-sm text-primary">
                {' '}{tr("تم تعيين كلمة المرور الجديدة بنجاح. جارٍ تحويلك إلى لوحة المعلومات…")}{' '}</p>
              <Button asChild className="w-full">
                <Link to="/dashboard">{tr("الانتقال إلى لوحة المعلومات")}</Link>
              </Button>
            </div>
          )}

          {state === "ready" && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">{tr("كلمة المرور الجديدة")}</Label>
                <Input
                  id="new-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">{tr("6 أحرف على الأقل.")}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">{tr("تأكيد كلمة المرور")}</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </div>
              {error && (
                <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <p>{error}</p>
                  {detail && <p dir="ltr" className="mt-1 break-words text-xs opacity-80">{detail}</p>}
                </div>
              )}
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? tr("جارٍ تعيين كلمة المرور…") : tr("تعيين كلمة المرور")}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
