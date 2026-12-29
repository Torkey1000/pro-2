import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect, type ComponentType } from "react";
import AppLayout from "./components/AppLayout";
import RequireAuth from "./components/auth/RequireAuth";
import { t as tr, useLanguage } from "./i18n";
import { routeLoaders } from "./lib/routePreload";
import { authLinkDestination } from "./lib/authLink";



























const DashboardPage = lazy(routeLoaders["/dashboard"] as () => Promise<{ default: ComponentType }>);
const AccountingPage = lazy(routeLoaders["/accounting"] as () => Promise<{ default: ComponentType }>);
const HRPage = lazy(routeLoaders["/hr"] as () => Promise<{ default: ComponentType }>);
const ProjectsPage = lazy(routeLoaders["/projects"] as () => Promise<{ default: ComponentType }>);
const ClientsPage = lazy(routeLoaders["/clients"] as () => Promise<{ default: ComponentType }>);
const PartnersPage = lazy(routeLoaders["/partners"] as () => Promise<{ default: ComponentType }>);
const FinancialPage = lazy(routeLoaders["/financial"] as () => Promise<{ default: ComponentType }>);
const InventoryPage = lazy(routeLoaders["/inventory"] as () => Promise<{ default: ComponentType }>);
const PurchasingPage = lazy(routeLoaders["/purchasing"] as () => Promise<{ default: ComponentType }>);
const PayrollPage = lazy(routeLoaders["/payroll"] as () => Promise<{ default: ComponentType }>);
const AttendancePage = lazy(routeLoaders["/attendance"] as () => Promise<{ default: ComponentType }>);
const AssetsPage = lazy(routeLoaders["/assets"] as () => Promise<{ default: ComponentType }>);
const PeriodsPage = lazy(routeLoaders["/periods"] as () => Promise<{ default: ComponentType }>);
const CrmPage = lazy(routeLoaders["/crm"] as () => Promise<{ default: ComponentType }>);
const AssistantPage = lazy(routeLoaders["/assistant"] as () => Promise<{ default: ComponentType }>);
const InvestorPage = lazy(routeLoaders["/investor"] as () => Promise<{ default: ComponentType }>);
const BillingPage = lazy(routeLoaders["/billing"] as () => Promise<{ default: ComponentType }>);
const ZakatPage = lazy(routeLoaders["/zakat"] as () => Promise<{ default: ComponentType }>);
const DocumentsPage = lazy(routeLoaders["/documents"] as () => Promise<{ default: ComponentType }>);
const SettingsPage = lazy(routeLoaders["/settings"] as () => Promise<{ default: ComponentType }>);
const GovernancePage = lazy(routeLoaders["/governance"] as () => Promise<{ default: ComponentType }>);
const SalonPage = lazy(routeLoaders["/salon"] as () => Promise<{ default: ComponentType }>);
const LandingPage = lazy(() => import("./pages/Landing"));
const LoginPage = lazy(() => import("./pages/auth/Login"));
const TrialSignupPage = lazy(() => import("./pages/auth/TrialSignup"));
const PlatformPage = lazy(() => import("./pages/platform/Index"));
const ResetPasswordPage = lazy(() => import("./pages/auth/ResetPassword"));
const NotFoundPage = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

/** هيكل داخلي واحد يبقى مركّباً بين الأقسام: القائمة والجلسة
    والشركة لا تُعاد تهيئتها مع كل تنقل، والتحميل هيكل فوري داخل
    المحتوى فقط لا شاشة «جارٍ التحميل» كاملة. */
function ProtectedShell() {
  return (
    <RequireAuth>
      <AppLayout>
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </AppLayout>
    </RequireAuth>
  );
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label={tr("جارٍ التحميل…")} className="space-y-4">
      <div className="h-8 w-56 max-w-full animate-pulse rounded-md bg-muted" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0,1,2,3].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />)}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}

/** رابط دعوة/استعادة وصل إلى أي صفحة (الجذر أو /try أو /login) يُحوَّل
    لصفحة تعيين كلمة المرور مع الحفاظ على بيانات الرابط، لا للتجربة أبداً. */
function AuthLinkRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const dest = authLinkDestination(location.pathname, location.search, location.hash);
    if (dest) navigate(dest, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);
  return null;
}

function App() {
  useLanguage(); // إعادة رسم الشجرة عند تبديل اللغة
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AuthLinkRedirect />
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center">{tr("جارٍ التحميل…")}</div>}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/welcome" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/auth/login" element={<Navigate to="/login" replace />} />
              <Route path="/try" element={<TrialSignupPage />} />
              <Route path="/auth/trial" element={<Navigate to="/try" replace />} />
              <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/accept-invite" element={<ResetPasswordPage />} />
              <Route element={<ProtectedShell />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/accounting" element={<AccountingPage />} />
              <Route path="/hr" element={<HRPage />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/clients" element={<ClientsPage />} />
              <Route path="/partners" element={<PartnersPage />} />
              <Route path="/partners/add" element={<PartnersPage />} />
              <Route path="/partners/edit/:id" element={<PartnersPage />} />
              <Route path="/financial" element={<FinancialPage />} />
              <Route path="/inventory" element={<InventoryPage />} />
              <Route path="/purchasing" element={<PurchasingPage />} />
              <Route path="/payroll" element={<PayrollPage />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="/assets" element={<AssetsPage />} />
              <Route path="/periods" element={<PeriodsPage />} />
              <Route path="/crm" element={<CrmPage />} />
              <Route path="/assistant" element={<AssistantPage />} />
              <Route path="/investor" element={<InvestorPage />} />
              <Route path="/billing" element={<BillingPage />} />
              <Route path="/zakat" element={<ZakatPage />} />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/governance" element={<GovernancePage />} />
              <Route path="/salon" element={<SalonPage />} />
              <Route path="/platform" element={<PlatformPage />} />
              <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
