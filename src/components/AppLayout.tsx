import { t as tr, currentLocale } from '../i18n';
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Wallet, Calculator, Users, Users2, UserSquare2,
  FolderKanban, FileText, Settings, ShieldCheck, LogOut, Menu, X, Eye, Building2, ReceiptText, Boxes, ShoppingCart, Banknote, CalendarClock, Landmark, LockKeyhole, Handshake, Bot, PieChart, CreditCard, Scissors,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Bi, LanguageToggle, useLanguage } from "@/i18n";
import GlobalSearch from "@/components/search/GlobalSearch";
import { fetchCurrentMembership, fetchMemberships, setCurrentCompanyId } from "@/lib/currentCompany";
import { canSeeSalon, tenantNameOf, type TenantMembership } from "@/lib/tenant";
import { preloadRoute } from "@/lib/routePreload";
import { currentExpiryAlert, type ExpiryAlert } from "@/lib/dataProtection";
import { internalTenantType, legalFormLabel, trialState } from "@/lib/trial";
import {
  MODULE_BY_HREF, effectiveAgreement, filterNavGroups, isModuleEnabled,
  resolveEntitlements, type CompanyAgreement, type CompanyEntitlement,
  type ResolvedEntitlements,
} from "@/components/billing/agreementLimits";

const GROUPS: { title: string; items: { href: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { title: "نظرة عامة", items: [
    { href: "/dashboard", label: "لوحة المعلومات", icon: LayoutDashboard },
    { href: "/assistant", label: "مساعد النظام", icon: Bot },
  ]},
  { title: "المالية", items: [
    { href: "/accounting", label: "المحاسبة والدفاتر", icon: Wallet },
    { href: "/financial", label: "التقارير المالية", icon: ReceiptText },
    { href: "/zakat", label: "الزكاة والضرائب", icon: Calculator },
    { href: "/assets", label: "الأصول الثابتة والإهلاك", icon: Landmark },
    { href: "/periods", label: "إقفال الفترات", icon: LockKeyhole },
  ]},
  { title: "الأعمال", items: [
    { href: "/partners", label: "الشركاء والحصص", icon: Users2 },
    { href: "/clients", label: "العملاء", icon: UserSquare2 },
    { href: "/crm", label: "علاقات العملاء CRM", icon: Handshake },
    { href: "/projects", label: "المشاريع", icon: FolderKanban },
    { href: "/inventory", label: "المخزون", icon: Boxes },
    { href: "/purchasing", label: "المشتريات", icon: ShoppingCart },
    { href: "/salon", label: "عمليات الصالون الموجهة", icon: Scissors },
  ]},
  { title: "الشركة", items: [
    { href: "/hr", label: "الموارد البشرية", icon: Users },
    { href: "/payroll", label: "الرواتب", icon: Banknote },
    { href: "/attendance", label: "الحضور والانصراف", icon: CalendarClock },
    { href: "/documents", label: "المستندات والتراخيص", icon: FileText },
    { href: "/investor", label: "بوابة المستثمر", icon: PieChart },
    { href: "/billing", label: "اشتراك الشركة والفوترة", icon: CreditCard },
    { href: "/governance", label: "الحوكمة والسياسات والصلاحيات", icon: ShieldCheck },
    { href: "/settings", label: "الأدوات والإعدادات", icon: Settings },
  ]},
];

const TITLES: Record<string, string> = {
  "/dashboard": "لوحة المعلومات", "/accounting": "المحاسبة", "/financial": "التقارير المالية",
  "/zakat": "الزكاة والضرائب", "/partners": "الشركاء والحصص", "/clients": "العملاء",
  "/projects": "المشاريع", "/inventory": "المخزون", "/purchasing": "المشتريات", "/hr": "الموارد البشرية", "/payroll": "الرواتب", "/attendance": "الحضور والانصراف", "/documents": "المستندات والتراخيص",
  "/salon": "عمليات الصالون الموجهة", "/assets": "الأصول الثابتة والإهلاك", "/periods": "إقفال الفترات", "/crm": "علاقات العملاء CRM", "/assistant": "مساعد النظام", "/investor": "بوابة المستثمر", "/billing": "اشتراك الشركة والفوترة", "/settings": "الأدوات والإعدادات",
};

/** الهيكل الوحيد للنظام: شريط جانبي منظم وترويسة ثابتة ومحتوى بعرض كامل. */
export default function AppLayout({ children }: { children: ReactNode }) {
  const [userEmail, setUserEmail] = useState("");
  const [investorOnly, setInvestorOnly] = useState(false);
  // استحقاقات أقسام الشركة بحسب الاتفاقية؛ null قبل التحميل أو إن
  // لم تُطبق الهجرة، فلا إخفاء (تدهور صادق) حتى تثبت الإعدادات.
  const [entitlements, setEntitlements] =
    useState<ResolvedEntitlements | null>(null);
  const [open, setOpen] = useState(false);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [current, setCurrent] = useState<TenantMembership | null>(null);
  const [userId, setUserId] = useState("");
  const [expiry, setExpiry] = useState<ExpiryAlert | null>(null);
  const [platformOwner, setPlatformOwner] = useState(false);
  const [trial, setTrial] = useState<ReturnType<typeof trialState> | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { lang } = useLanguage();

  useEffect(() => {
    const applySession = (session: { user: { id: string; email?: string } } | null) => {
      setUserEmail(session?.user.email ?? "");
      setUserId(session?.user.id ?? "");
      if (!session) { setInvestorOnly(false); setEntitlements(null); return; }
      // حساب رُبط كمستثمر (نشطاً أو ملغياً) تُحصر واجهته في البوابة؛
      // إن لم تُطبق الهجرة بعد يفشل الاستعلام فيبقى التخطيط كاملاً.
      const loose = supabase as unknown as {
        from: (t: string) => { select: (c: string) => {
          eq: (c: string, v: string) => { limit: (n: number) => Promise<{ data: unknown[] | null; error: unknown }> };
        } };
      };
      void (supabase as unknown as { rpc: (f: string) => Promise<{ data: unknown; error: unknown }> })
        .rpc("is_platform_owner").then(({ data, error }) =>
          setPlatformOwner(!error && data === true));
      void loose.from("investor_links").select("id").eq("user_id", session.user.id).limit(1)
        .then(({ data, error }) => setInvestorOnly(!error && !!data?.length));
      void (async () => {
        let [all, cur] = await Promise.all([fetchMemberships(), fetchCurrentMembership()]);
        // إكمال تجربة بعد تأكيد البريد: بيانات التسجيل في metadata،
        // والمستأجر يُنشأ خادمياً معزولاً مرة واحدة فقط.
        if (!all.length) {
          const meta = (session as { user: { user_metadata?: Record<string, unknown> } })
            .user.user_metadata ?? {};
          const name = typeof meta.trial_company_name === "string" ? meta.trial_company_name : "";
          if (name) {
            const rpc = supabase as unknown as { rpc: (f: string, a: object) =>
              Promise<{ error: unknown }> };
            const legalForm = typeof meta.trial_legal_form === "string" ? meta.trial_legal_form : "";
            const activity = typeof meta.trial_activity === "string" ? meta.trial_activity : "";
            let res = legalForm
              ? await rpc.rpc("start_trial_tenant",
                  { p_name: name, p_legal_form: legalForm, p_activity: activity,
                    p_cr_number: typeof meta.trial_cr_number === "string" && meta.trial_cr_number ? meta.trial_cr_number : null,
                    p_cr_city: typeof meta.trial_cr_city === "string" && meta.trial_cr_city ? meta.trial_cr_city : null,
                    p_cr_expiry: typeof meta.trial_cr_expiry === "string" && meta.trial_cr_expiry ? meta.trial_cr_expiry : null })
              : { error: true as unknown };
            if (res.error) { // قبل هجرة الشكل القانوني أو تسجيل قديم
              res = await rpc.rpc("start_trial_tenant", { p_name: name,
                p_tenant_type: meta.trial_tenant_type === "salon" || internalTenantType(activity) === "salon"
                  ? "salon" : "company" });
            }
            if (!res.error) {
              [all, cur] = await Promise.all([fetchMemberships(true), fetchCurrentMembership()]);
            }
          }
        }
        setMemberships(all); setCurrent(cur);
        const company = cur?.company ?? null;
        const cid = typeof company?.id === "string" ? company.id : "";
        if (!cid) { setEntitlements(null); return; }
        const q = supabase as unknown as {
          from: (t: string) => { select: (c: string) => {
            eq: (c: string, v: string) => Promise<{
              data: Record<string, unknown>[] | null; error: unknown }>;
          } };
        };
        const [entRes, agrRes, subRes] = await Promise.all([
          q.from("company_entitlements").select("*").eq("company_id", cid),
          q.from("company_agreements").select("*").eq("company_id", cid),
          q.from("company_subscriptions").select("*").eq("company_id", cid),
        ]);
        const sub = (subRes.data ?? [])
          .filter((r) => ["trial", "active", "suspended", "expired", "cancelled"].includes(String(r.status)))
          .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
        const trialNow = sub && String(sub.status) !== "cancelled"
          ? trialState(String(sub.status),
          sub.trial_ends_at ? String(sub.trial_ends_at) : null,
          new Date().toISOString()) : null;
        setTrial(trialNow);
        if (entRes.error || agrRes.error) {
          setEntitlements(null); setReadOnly(false); return;
        }
        const today = new Date().toISOString().slice(0, 10);
        const s = (v: unknown) => typeof v === "string" ? v : "";
        const agreements = (agrRes.data ?? []).map((r) => ({
          companyId: cid,
          limits: { maxLoginUsers: null, maxActiveEmployees: null,
            maxBranches: null },
          effectiveFrom: s(r.effective_from),
          effectiveTo: r.effective_to == null ? null : s(r.effective_to),
          status: s(r.status), fullAccess: r.full_access === true,
        })) as CompanyAgreement[];
        const rows: CompanyEntitlement[] = (entRes.data ?? []).map((r) => ({
          companyId: cid, moduleKey: s(r.module_key),
          featureKey: r.feature_key == null ? null : s(r.feature_key),
          enabled: r.enabled === true,
          effectiveFrom: r.effective_from == null ? null : s(r.effective_from),
          effectiveTo: r.effective_to == null ? null : s(r.effective_to),
        }));
        setExpiry(currentExpiryAlert(agreements.map((a) => ({
          effectiveTo: a.effectiveTo, status: a.status,
          effectiveFrom: a.effectiveFrom })), today));
        const effAgr = effectiveAgreement(agreements, today);
        // قراءة وتصدير فقط: لا اتفاقية سارية أو اشتراك منتهٍ/معلّق/ملغى.
        setReadOnly(!effAgr || trialNow?.readOnly === true ||
          ["cancelled", "expired"].includes(String(sub?.status ?? "")));
        setEntitlements(resolveEntitlements(rows, cid, today,
          effAgr?.fullAccess === true,
          typeof company?.tenant_type === "string" ? company.tenant_type : null));
      })();
    };
    supabase.auth.getSession().then(({ data }) => applySession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) =>
      applySession(session));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (investorOnly && location.pathname !== "/investor") {
      navigate("/investor", { replace: true });
    }
  }, [investorOnly, location.pathname, navigate]);

  useEffect(() => setOpen(false), [location.pathname]);

  // رابط مباشر لقسم مغلق بالاتفاقية يعود للوحة المعلومات؛ المنع
  // الفعلي للبيانات خادمي بسياسات الاستحقاق في الهجرة.
  useEffect(() => {
    if (!entitlements?.configured || investorOnly) return;
    const key = MODULE_BY_HREF[location.pathname];
    if (key && !isModuleEnabled(entitlements, key)) {
      navigate("/dashboard", { replace: true });
    }
  }, [entitlements, investorOnly, location.pathname, navigate]);

  const salonAllowed = canSeeSalon(current?.company,
    entitlements ? isModuleEnabled(entitlements, "salon") : null);
  useEffect(() => {
    if (current && location.pathname === "/salon" && !salonAllowed) {
      navigate("/dashboard", { replace: true });
    }
  }, [current, salonAllowed, location.pathname, navigate]);
  // إغلاق قائمة الجوال بـ Escape وقفل تمرير الخلفية أثناء فتحها
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);

  const navGroups = investorOnly
    ? GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.href === "/investor") }))
        .filter((g) => g.items.length)
    : (entitlements ? filterNavGroups(GROUPS, entitlements) : GROUPS)
        .map((g) => platformOwner && g.title === "الشركة"
          ? { ...g, items: [...g.items, { href: "/platform", label: "لوحة مالك النظام", icon: ShieldCheck }] }
          : g)
        .map((g) => ({ ...g, items: g.items.filter((i) => i.href !== "/salon" || salonAllowed) }))
        .filter((g) => g.items.length);

  const logout = async () => {
    await supabase.auth.signOut();
    toast({ title: tr("تم تسجيل الخروج") });
    navigate("/login", { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to="/dashboard" className="flex items-center gap-2.5 px-4 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Eye className="h-5 w-5" />
        </span>
        <span className="leading-tight">
          <span className="block text-[15px] font-bold leading-tight">{current ? tenantNameOf(current.company) : tr("عين المتكاملة")}</span>
          <span className="block text-xs text-muted-foreground">{legalFormLabel((current?.company as Record<string, unknown> | undefined)?.legal_form) ? tr(legalFormLabel((current?.company as Record<string, unknown>).legal_form)) : tr("حساب منشأة مستقل")}</span>
        </span>
      </Link>
      {memberships.length > 1 && current && (
        <div className="px-3 pb-2">
          <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">{tr("الحساب الحالي")}</label>
          <select aria-label={tr("تبديل الحساب")} value={current.companyId}
            onChange={(e) => { setCurrentCompanyId(userId, e.target.value); setOpen(false); window.location.assign("/dashboard"); }}
            className="min-h-11 w-full rounded-md border bg-background px-2 text-sm">
            {memberships.map((m) => (
              <option key={m.companyId} value={m.companyId}>
                {tenantNameOf(m.company)}{legalFormLabel((m.company as Record<string, unknown> | undefined)?.legal_form) ? ` — ${tr(legalFormLabel((m.company as Record<string, unknown>).legal_form))}` : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 pb-3">
        {navGroups.map((g) => (
          <div key={g.title}>
            <p className="px-2 pb-1.5 text-[11px] font-semibold text-muted-foreground"><Bi ar={g.title} /></p>
            <div className="space-y-1">
              {g.items.map((item) => (
                <NavLink key={item.href} to={item.href} onClick={() => setOpen(false)} onMouseEnter={() => preloadRoute(item.href)} onTouchStart={() => preloadRoute(item.href)} onFocus={() => preloadRoute(item.href)}
                  className={({ isActive }) => cn(
                    "flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium leading-snug transition-colors",
                    isActive ? "bg-primary text-primary-foreground shadow-sm"
                             : "text-foreground/80 hover:bg-accent hover:text-foreground")}>
                  <item.icon className="h-[18px] w-[18px] shrink-0" />
                  <Bi ar={item.label} />
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <Avatar className="h-9 w-9"><AvatarFallback className="bg-primary/10 font-bold text-primary">
            {userEmail ? userEmail.charAt(0).toUpperCase() : tr("م")}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-sm font-medium">{tr("مستخدم النظام")}</p>
            <p className="bidi-email text-xs text-muted-foreground" dir="ltr" title={userEmail}>{userEmail}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={logout} title={tr("تسجيل الخروج")} aria-label={tr("تسجيل الخروج")}>
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="flex min-h-screen w-full bg-background">
      <aside data-app-sidebar className="sticky top-0 z-[60] hidden h-screen w-60 shrink-0 border-e bg-card lg:block">{sidebar}</aside>
      <div aria-hidden={!open} className={cn("fixed inset-0 z-50 lg:hidden", open ? "pointer-events-auto" : "pointer-events-none")}>
        <div className={cn("absolute inset-0 bg-black/40 transition-opacity duration-200", open ? "opacity-100" : "opacity-0")} onClick={() => setOpen(false)} />
        <aside data-app-sidebar className={cn("absolute inset-y-0 start-0 z-[60] w-[85vw] max-w-72 bg-card shadow-xl transition-transform duration-200 ease-out will-change-transform", open ? "translate-x-0" : "rtl:translate-x-full ltr:-translate-x-full")}>{sidebar}</aside>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-2.5 border-b bg-card/90 px-4 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="min-h-11 min-w-11 lg:hidden" aria-expanded={open} onClick={() => setOpen((v) => !v)} aria-label={tr("فتح القائمة")}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <Building2 className="h-5 w-5 text-primary" />
          <span className="min-w-0 break-words text-[15px] font-semibold leading-snug"><Bi ar={TITLES[location.pathname] ?? "عين المتكاملة"} /></span>
          <span className="ms-auto" />
          {!investorOnly && <GlobalSearch />}
          <span className="bidi-email hidden max-w-56 text-xs text-muted-foreground xl:block" dir="ltr" title={userEmail}>{userEmail}</span>
        <LanguageToggle />
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 p-4 sm:p-5">
          {expiry && expiry.level !== "none" && location.pathname !== "/settings" && (
            <Link to="/settings" className="block rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-medium">
              {tr(expiry.level === "expired" ? "انتهى الاشتراك" : "تنبيه: ينتهي اشتراكك قريباً، راجع التجديد")}
              {" — "}<span dir="ltr">{expiry.effectiveTo}</span>
              {expiry.daysLeft !== null && <> ({tr("المتبقي")} <span dir="ltr">{expiry.daysLeft}</span> {tr("يوم")})</>}
            </Link>
          )}
          {trial?.alert && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-medium">
              <span>{tr(trial.readOnly
                ? "انتهت تجربتك: بياناتك محفوظة للقراءة والتصدير فقط حتى الترقية أو موافقة مالك النظام."
                : "تجربتك تنتهي قريباً")}
                {trial.daysLeft !== null && <> ({tr("المتبقي")} <span dir="ltr">{trial.daysLeft}</span> {tr("يوم")})</>}</span>
              <Button size="sm" variant="outline" className="ms-auto" onClick={async () => {
                const rpc = supabase as unknown as { rpc: (f: string, a: object) =>
                  Promise<{ error: unknown }> };
                const cid2 = typeof current?.company?.id === "string" ? current.company.id : "";
                const res = await rpc.rpc("request_upgrade", { p_company_id: cid2, p_note: null });
                toast({ title: res.error ? tr("تعذر تنفيذ الإجراء") : tr("أُرسل طلبك لمالك النظام") });
              }}>{tr("اطلب الترقية / فتح النظام")}</Button>
            </div>
          )}
          {readOnly && !trial?.alert && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-medium">
              <span>{tr("انتهى الاشتراك أو عُلّق؛ الحساب قراءة وتصدير فقط حتى اعتماد الترقية.")}</span>
              <Button size="sm" variant="outline" className="ms-auto" onClick={async () => {
                const rpc = supabase as unknown as { rpc: (f: string, a: object) =>
                  Promise<{ error: unknown }> };
                const cid2 = typeof current?.company?.id === "string" ? current.company.id : "";
                const res = await rpc.rpc("request_upgrade", { p_company_id: cid2, p_note: null });
                toast({ title: res.error ? tr("تعذر تنفيذ الإجراء") : tr("أُرسل طلبك لمالك النظام") });
              }}>{tr("اطلب الترقية / فتح النظام")}</Button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
