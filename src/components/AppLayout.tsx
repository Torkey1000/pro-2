import { t as tr, currentLocale } from '../i18n';
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Wallet, Calculator, Users, Users2, UserSquare2,
  FolderKanban, FileText, Settings, LogOut, Menu, X, Eye, Building2, ReceiptText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Bi, LanguageToggle, useLanguage } from "@/i18n";

const GROUPS: { title: string; items: { href: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { title: "نظرة عامة", items: [{ href: "/dashboard", label: "لوحة المعلومات", icon: LayoutDashboard }] },
  { title: "المالية", items: [
    { href: "/accounting", label: "المحاسبة والدفاتر", icon: Wallet },
    { href: "/financial", label: "التقارير المالية", icon: ReceiptText },
    { href: "/zakat", label: "الزكاة والضرائب", icon: Calculator },
  ]},
  { title: "الأعمال", items: [
    { href: "/partners", label: "الشركاء والحصص", icon: Users2 },
    { href: "/clients", label: "العملاء", icon: UserSquare2 },
    { href: "/projects", label: "المشاريع", icon: FolderKanban },
  ]},
  { title: "الشركة", items: [
    { href: "/hr", label: "الموارد البشرية", icon: Users },
    { href: "/documents", label: "المستندات والتراخيص", icon: FileText },
    { href: "/settings", label: "الأدوات والإعدادات", icon: Settings },
  ]},
];

const TITLES: Record<string, string> = {
  "/dashboard": "لوحة المعلومات", "/accounting": "المحاسبة", "/financial": "التقارير المالية",
  "/zakat": "الزكاة والضرائب", "/partners": "الشركاء والحصص", "/clients": "العملاء",
  "/projects": "المشاريع", "/hr": "الموارد البشرية", "/documents": "المستندات والتراخيص",
  "/settings": "الأدوات والإعدادات",
};

/** الهيكل الوحيد للنظام: شريط جانبي منظم وترويسة ثابتة ومحتوى بعرض كامل. */
export default function AppLayout({ children }: { children: ReactNode }) {
  const [userEmail, setUserEmail] = useState("");
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { lang } = useLanguage();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserEmail(data.session?.user.email ?? ""));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) =>
      setUserEmail(session?.user.email ?? ""));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => setOpen(false), [location.pathname]);

  const logout = async () => {
    await supabase.auth.signOut();
    toast({ title: tr("تم تسجيل الخروج") });
    navigate("/auth/login", { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to="/dashboard" className="flex items-center gap-3 px-5 py-5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Eye className="h-5 w-5" />
        </span>
        <span className="leading-tight">
          <span className="block font-bold">{tr("عين المتكاملة")}</span>
          <span className="block text-xs text-muted-foreground">{tr("نظام إدارة الشركة")}</span>
        </span>
      </Link>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <p className="px-2 pb-2 text-xs font-semibold text-muted-foreground"><Bi ar={g.title} /></p>
            <div className="space-y-1">
              {g.items.map((item) => (
                <NavLink key={item.href} to={item.href}
                  className={({ isActive }) => cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                    isActive ? "bg-primary text-primary-foreground shadow-sm"
                             : "text-foreground/80 hover:bg-accent hover:text-foreground")}>
                  <item.icon className="h-5 w-5 shrink-0" />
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
            <p className="truncate text-xs text-muted-foreground" dir="ltr">{userEmail}</p>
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
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-e bg-card lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 bg-card shadow-xl">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-card/90 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label={tr("فتح القائمة")}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <Building2 className="h-5 w-5 text-primary" />
          <span className="font-semibold"><Bi ar={TITLES[location.pathname] ?? "عين المتكاملة"} /></span>
          <span className="ms-auto hidden text-xs text-muted-foreground sm:block" dir="ltr">{userEmail}</span>
        <LanguageToggle />
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-6 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
