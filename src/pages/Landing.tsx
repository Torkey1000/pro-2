import { t as tr, LanguageToggle } from "../i18n";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft, BarChart3, BellRing, Building2, Calculator, Check, Download,
  FileText, FolderKanban, Landmark, Lock, Package, ShieldCheck, ShoppingCart,
  Sparkles, Users, Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LANDING_PLANS, LANDING_ROUTES, landingDestination } from "@/lib/landing";
import { authLinkType } from "@/lib/authLink";

/**
 * صفحة هبوط/دخول عامة احترافية: تستعرض النظام وآليته وخطط الاشتراك،
 * ومنها الدخول أو التجربة المجانية. مسجل الدخول يُحوَّل للوحة مباشرة.
 * لا أسعار مخترعة: الخطة بلا سعر معتمد تعرض «السعر عند الطلب».
 */

const MODULES = [
  { icon: BarChart3, title: "لوحة معلومات تنفيذية", desc: "مؤشرات حية ملونة بالربح والخسارة، وما يحتاج قرارك أولاً." },
  { icon: Calculator, title: "المحاسبة والمالية", desc: "قيد مزدوج وفواتير وذمم وتقارير من الدفاتر المرحّلة." },
  { icon: Users, title: "الموارد البشرية والرواتب", desc: "ملف موظف شامل وحضور وإجازات ورواتب بمرجع نظامي سعودي." },
  { icon: FolderKanban, title: "المشاريع والعملاء", desc: "عقود ومراحل ومهام وربحية كل مشروع مقابل تكلفته." },
  { icon: Package, title: "المخزون والمشتريات", desc: "طلبات واعتماد واستلام وحركات مخزون مترابطة بالمالية." },
  { icon: Landmark, title: "الشركاء والحوكمة", desc: "سجل ملكية وحصص وصلاحيات وسجل تدقيق لكل إجراء." },
  { icon: FileText, title: "المستندات والزكاة", desc: "صلاحية المستندات وتنبيهات انتهاء وحساب زكاة قابل للتصحيح." },
  { icon: Sparkles, title: "عمليات موجهة", desc: "خطوات مشروحة لكل عملية، فلا عذر للموظف ولا خطأ صامت." },
];

const STEPS = [
  { title: "سجّل شركتك", desc: "اسم الشركة أو المؤسسة وبريدك، وتأكيد البريد أولاً." },
  { title: "مستأجرك المستقل", desc: "بيئة وبيانات معزولة تماماً عن أي شركة أخرى، ودخولك وحدك." },
  { title: "جرّب 14 يوماً", desc: "النظام كاملاً مجاناً، بحدود واضحة وتنبيه قبل الانتهاء." },
  { title: "فعّل أو مدّد", desc: "انتقل لخطة مدفوعة، أو اطلب تمديد التجربة بموافقة مالك النظام." },
];

const TRUST = [
  { icon: Lock, title: "عزل بيانات كامل", desc: "كل شركة مستأجر مستقل: لا ترى بيانات غيرها ولا يراها غيرها." },
  { icon: Download, title: "بياناتك ملكك", desc: "تصدير كامل متى أردت، وبعد انتهاء الاشتراك قراءة وتصدير بلا حذف." },
  { icon: BellRing, title: "تنبيهات تجديد", desc: "تنبيه قبل انتهاء الاشتراك بوقت كافٍ، وطلب تجديد من داخل النظام." },
  { icon: ShieldCheck, title: "صلاحيات وتدقيق", desc: "أدوار واضحة لكل قسم، وحذف ناعم قابل للاستعادة، وسجل لكل إجراء." },
];

export default function LandingPage() {
  const navigate = useNavigate();

  // مسجل الدخول لا يحتاج صفحة الاستعراض: للوحة مباشرة
  useEffect(() => {
    // رابط دعوة/استعادة: لا سباق نحو اللوحة، صفحة تعيين كلمة المرور أولاً
    if (authLinkType(window.location.search, window.location.hash)) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      const dest = landingDestination(Boolean(data.session));
      if (mounted && dest) navigate(dest, { replace: true });
    });
    return () => { mounted = false; };
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <style>{`
        @keyframes landing-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .landing-rise { animation: landing-rise .7s ease both; }
        .landing-rise-2 { animation: landing-rise .7s .12s ease both; }
        .landing-rise-3 { animation: landing-rise .7s .24s ease both; }
        @media (prefers-reduced-motion: reduce) { .landing-rise, .landing-rise-2, .landing-rise-3 { animation: none; } }
      `}</style>

      {/* شريط علوي */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Building2 className="h-5 w-5" aria-hidden />
            </span>
            <div className="leading-tight">
              <p className="font-bold">{tr("عين المتكاملة")}</p>
              <p className="text-xs text-muted-foreground">{tr("نظام إدارة الشركات والمؤسسات")}</p>
            </div>
          </div>
          <nav className="hidden items-center gap-5 text-sm font-medium md:flex" aria-label={tr("أقسام الصفحة")}>
            <a className="hover:text-primary" href="#modules">{tr("الأقسام")}</a>
            <a className="hover:text-primary" href="#how">{tr("آلية العمل")}</a>
            <a className="hover:text-primary" href="#plans">{tr("خطط الاشتراك")}</a>
            <a className="hover:text-primary" href="#trust">{tr("الأمان والبيانات")}</a>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <Link to={LANDING_ROUTES.login}
              className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold transition-colors hover:bg-accent">
              {tr("تسجيل الدخول")}
            </Link>
            <Link to={LANDING_ROUTES.trial}
              className="hidden min-h-[44px] items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:inline-flex">
              {tr("تجربة مجانية")}
            </Link>
          </div>
        </div>
      </header>

      {/* البطل */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.55]"
          style={{ background: "radial-gradient(60rem 28rem at 85% -10%, hsl(var(--primary) / 0.16), transparent 60%), radial-gradient(44rem 22rem at 8% 8%, hsl(var(--primary) / 0.10), transparent 55%)" }} />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-12 lg:grid-cols-2 lg:pb-24 lg:pt-20">
          <div className="landing-rise">
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-semibold text-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              {tr("تجربة مجانية 14 يوماً — بلا بطاقة دفع")}
            </span>
            <h1 className="mt-5 text-3xl font-extrabold leading-snug sm:text-4xl lg:text-[2.75rem] lg:leading-[1.25]">
              {tr("نظام واحد يدير شركتك من أول يوم إلى آخر تقرير")}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
              {tr("محاسبة وموارد بشرية ومشاريع ومخزون وحوكمة في نظام عربي/إنجليزي واحد، لكل شركة بيئتها المستقلة وبياناتها المعزولة، وعمليات موجهة خطوة بخطوة حتى لا يقف العمل على خبرة موظف واحد.")}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to={LANDING_ROUTES.trial}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-primary px-6 font-bold text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5">
                {tr("ابدأ التجربة المجانية")}
                <ArrowLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden />
              </Link>
              <Link to={LANDING_ROUTES.login}
                className="inline-flex min-h-[48px] items-center rounded-xl border bg-card px-6 font-bold transition-colors hover:bg-accent">
                {tr("دخول الشركات المسجلة")}
              </Link>
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
              {[tr("مستأجر مستقل لكل شركة"), tr("تصدير بياناتك متى أردت"), tr("تنبيهات قبل انتهاء الاشتراك")].map((x) => (
                <li key={x} className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-primary" aria-hidden />{x}
                </li>
              ))}
            </ul>
          </div>

          {/* رسم لوحة تجريبي CSS/SVG بلا صور خارجية */}
          <div className="landing-rise-2" aria-hidden>
            <div className="rounded-2xl border bg-card p-4 shadow-xl shadow-primary/5 sm:p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">{tr("لوحة المعلومات")}</p>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{tr("بيانات حية")}</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                {[
                  { label: tr("الإيرادات"), value: "128,400", tone: "text-emerald-600" },
                  { label: tr("المصروفات"), value: "86,150", tone: "text-rose-600" },
                  { label: tr("صافي الربح"), value: "42,250", tone: "text-emerald-600" },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl bg-muted/60 px-2 py-3">
                    <p className="text-[11px] text-muted-foreground">{k.label}</p>
                    <p dir="ltr" className={`mt-1 text-base font-extrabold tabular-nums sm:text-lg ${k.tone}`}>{k.value}</p>
                  </div>
                ))}
              </div>
              <svg viewBox="0 0 320 110" className="mt-4 w-full" role="img" aria-label={tr("رسم توضيحي لنمو الإيرادات")}>
                <defs>
                  <linearGradient id="landing-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d="M0,92 C40,86 60,70 96,74 C132,78 150,52 186,56 C222,60 240,34 276,30 L320,18 L320,110 L0,110 Z" fill="url(#landing-area)" />
                <path d="M0,92 C40,86 60,70 96,74 C132,78 150,52 186,56 C222,60 240,34 276,30 L320,18" fill="none" stroke="hsl(var(--primary))" strokeWidth="3" strokeLinecap="round" />
                <circle cx="276" cy="30" r="5" fill="hsl(var(--primary))" />
              </svg>
              <div className="mt-3 space-y-2 text-sm">
                {[
                  { icon: Wallet, text: tr("فاتورة عميل سُجلت ورُحّلت تلقائياً") },
                  { icon: ShoppingCart, text: tr("طلب شراء بانتظار اعتمادك") },
                  { icon: BellRing, text: tr("مستند ينتهي خلال 30 يوماً") },
                ].map((r) => (
                  <p key={r.text} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                    <r.icon className="h-4 w-4 shrink-0 text-primary" />{r.text}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* الأقسام */}
      <section id="modules" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
        <h2 className="text-2xl font-extrabold">{tr("أقسام النظام")}</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          {tr("نظام واحد لكل الشركات، والاختلاف فقط في حدود الاتفاقية والأقسام المفتوحة لك.")}
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MODULES.map((m) => (
            <article key={m.title} className="rounded-2xl border bg-card p-5 transition-all hover:-translate-y-1 hover:shadow-lg hover:shadow-primary/5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <m.icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="mt-4 font-bold">{tr(m.title)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{tr(m.desc)}</p>
            </article>
          ))}
        </div>
      </section>

      {/* آلية العمل */}
      <section id="how" className="scroll-mt-20 border-y bg-muted/40">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-extrabold">{tr("آلية العمل")}</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            {tr("من التسجيل إلى التفعيل في أربع خطوات، وبياناتك محفوظة في كل مرحلة.")}
          </p>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl border bg-card p-5">
                <span dir="ltr" className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-extrabold tabular-nums text-primary-foreground">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-bold">{tr(s.title)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{tr(s.desc)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* خطط الاشتراك */}
      <section id="plans" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
        <h2 className="text-2xl font-extrabold">{tr("خطط الاشتراك")}</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          {tr("ابدأ مجاناً 14 يوماً، ثم اختر الخطة المناسبة. الحدود ديناميكية بحسب اتفاقيتك، وتكبر مع شركتك دون تغيير النظام.")}
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {LANDING_PLANS.map((plan) => (
            <article key={plan.id}
              className={`flex flex-col rounded-2xl border bg-card p-6 ${plan.highlighted ? "border-primary shadow-xl shadow-primary/10 ring-1 ring-primary" : ""}`}>
              {plan.highlighted && (
                <span className="mb-3 inline-flex w-fit rounded-full bg-primary px-3 py-0.5 text-xs font-bold text-primary-foreground">
                  {tr("ابدأ هنا")}
                </span>
              )}
              <h3 className="text-lg font-extrabold">{tr(plan.name)}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{tr(plan.tagline)}</p>
              <p className="mt-5 text-2xl font-extrabold">
                {plan.priceSar === 0
                  ? tr("مجاني")
                  : tr("السعر عند الطلب")}
                {plan.trialDays !== null && (
                  <span className="ms-2 align-middle text-sm font-semibold text-muted-foreground">
                    <span dir="ltr" className="tabular-nums">{plan.trialDays}</span> {tr("يوماً")}
                  </span>
                )}
              </p>
              <dl className="mt-4 space-y-1.5 border-y py-4 text-sm">
                {[
                  [tr("مستخدمو الدخول"), plan.limits.loginUsers],
                  [tr("سجلات الموظفين"), plan.limits.employees],
                  [tr("الفروع"), plan.limits.branches],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-bold">
                      {value === null
                        ? tr("بحسب الاتفاقية")
                        : <span dir="ltr" className="tabular-nums">{value}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <span>{tr(f)}</span>
                  </li>
                ))}
              </ul>
              <Link to={plan.cta === "trial" ? LANDING_ROUTES.trial : LANDING_ROUTES.login}
                className={`mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl font-bold transition-opacity hover:opacity-90 ${
                  plan.highlighted ? "bg-primary text-primary-foreground" : "border hover:bg-accent"}`}>
                {plan.cta === "trial" ? tr("ابدأ التجربة المجانية") : tr("دخول الشركات المسجلة")}
              </Link>
            </article>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          {tr("الأسعار والحدود النهائية تُعتمد في اتفاقيتك مع مالك النظام، وتمديد التجربة أو فتح النظام يكون بموافقته.")}
        </p>
      </section>

      {/* الثقة والأمان */}
      <section id="trust" className="scroll-mt-20 border-y bg-muted/40">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-extrabold">{tr("الأمان وحفظ البيانات")}</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map((t) => (
              <article key={t.title} className="rounded-2xl border bg-card p-5">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <t.icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-4 font-bold">{tr(t.title)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{tr(t.desc)}</p>
              </article>
            ))}
          </div>
          <div className="landing-rise-3 mt-10 flex flex-col items-start justify-between gap-5 rounded-2xl bg-primary p-6 text-primary-foreground sm:p-8 lg:flex-row lg:items-center">
            <div>
              <h3 className="text-xl font-extrabold">{tr("جاهز تجرب النظام على شركتك؟")}</h3>
              <p className="mt-1.5 opacity-90">{tr("14 يوماً مجاناً بمستأجر مستقل، وبياناتك تبقى ملكك في كل الحالات.")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to={LANDING_ROUTES.trial}
                className="inline-flex min-h-[48px] items-center rounded-xl bg-background px-6 font-bold text-foreground transition-transform hover:-translate-y-0.5">
                {tr("ابدأ التجربة المجانية")}
              </Link>
              <Link to={LANDING_ROUTES.login}
                className="inline-flex min-h-[48px] items-center rounded-xl border border-primary-foreground/40 px-6 font-bold transition-colors hover:bg-primary-foreground/10">
                {tr("تسجيل الدخول")}
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted-foreground">
        <p>{tr("عين المتكاملة — نظام إدارة الشركات والمؤسسات")}</p>
        <nav className="flex gap-5" aria-label={tr("روابط سريعة")}>
          <a className="hover:text-primary" href="#modules">{tr("الأقسام")}</a>
          <a className="hover:text-primary" href="#plans">{tr("خطط الاشتراك")}</a>
          <Link className="hover:text-primary" to={LANDING_ROUTES.login}>{tr("تسجيل الدخول")}</Link>
          <Link className="hover:text-primary" to={LANDING_ROUTES.trial}>{tr("تجربة مجانية")}</Link>
        </nav>
      </footer>
    </div>
  );
}
