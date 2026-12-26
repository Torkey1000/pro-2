import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect, type ComponentType } from "react";
import AppLayout from "./components/AppLayout";
import RequireAuth from "./components/auth/RequireAuth";
import { t as tr, currentLocale, useLanguage  } from "./i18n";

const AccountingPage = lazy(() => import("./pages/accounting/Index"));
const HRPage = lazy(() => import("./pages/hr/Index"));
const ProjectsPage = lazy(() => import("./pages/projects/Index"));
const ClientsPage = lazy(() => import("./pages/clients/Index"));
const PartnersPage = lazy(() => import("./pages/partners/Index"));
const DashboardPage = lazy(() => import("./pages/dashboard/Index"));
const FinancialPage = lazy(() => import("./pages/financial/Index"));
const ZakatPage = lazy(() => import("./pages/zakat/Index"));
const DocumentsPage = lazy(() => import("./pages/documents/Index"));
const SettingsPage = lazy(() => import("./pages/settings/Index"));
const LoginPage = lazy(() => import("./pages/auth/Login"));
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

/** صفحة داخلية: تتطلب جلسة، وتُعرض داخل التخطيط الرئيسي. */
function ProtectedPage({ page: Page }: { page: ComponentType }) {
  return (
    <RequireAuth>
      <AppLayout>
        <Page />
      </AppLayout>
    </RequireAuth>
  );
}

/** رابط استعادة وصل إلى أي صفحة غير صفحة التعيين يُحوَّل إليها مع الحفاظ على بيانات الرابط. */
function RecoveryRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (location.pathname !== "/auth/reset-password" && location.hash.includes("type=recovery")) {
      navigate(`/auth/reset-password${location.hash}`, { replace: true });
    }
  }, [location.hash, location.pathname, navigate]);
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
          <RecoveryRedirect />
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center">{tr("جارٍ التحميل…")}</div>}>
            <Routes>
              <Route path="/auth/login" element={<LoginPage />} />
              <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<ProtectedPage page={DashboardPage} />} />
              <Route path="/accounting" element={<ProtectedPage page={AccountingPage} />} />
              <Route path="/hr" element={<ProtectedPage page={HRPage} />} />
              <Route path="/projects" element={<ProtectedPage page={ProjectsPage} />} />
              <Route path="/clients" element={<ProtectedPage page={ClientsPage} />} />
              <Route path="/partners" element={<ProtectedPage page={PartnersPage} />} />
              <Route path="/financial" element={<ProtectedPage page={FinancialPage} />} />
              <Route path="/zakat" element={<ProtectedPage page={ZakatPage} />} />
              <Route path="/documents" element={<ProtectedPage page={DocumentsPage} />} />
              <Route path="/settings" element={<ProtectedPage page={SettingsPage} />} />
              <Route path="*" element={<ProtectedPage page={NotFoundPage} />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
