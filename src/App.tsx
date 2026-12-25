
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
const AccountingPage = lazy(() => import("./pages/accounting/Index"));
const HRPage = lazy(() => import("./pages/hr/Index"));
const ProjectsPage = lazy(() => import("./pages/projects/Index"));
const ClientsPage = lazy(() => import("./pages/clients/Index"));
const PartnersPage = lazy(() => import("./pages/partners/Index"));
const DashboardPage = lazy(() => import("./pages/dashboard/Index"));
const FinancialPage = lazy(() => import("./pages/financial/Index"));
const ZakatPage = lazy(() => import("./pages/zakat/Index"));
const DocumentsPage = lazy(() => import("./pages/documents/Index"));
import AppLayout from "./components/AppLayout";
const SettingsPage = lazy(() => import("./pages/settings/Index"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center">جارٍ التحميل…</div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route 
              path="/dashboard" 
              element={
                <AppLayout>
                  <DashboardPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/accounting" 
              element={
                <AppLayout>
                  <AccountingPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/hr" 
              element={
                <AppLayout>
                  <HRPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/projects" 
              element={
                <AppLayout>
                  <ProjectsPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/clients" 
              element={
                <AppLayout>
                  <ClientsPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/partners" 
              element={
                <AppLayout>
                  <PartnersPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/financial" 
              element={
                <AppLayout>
                  <FinancialPage />
                </AppLayout>
              } 
            />
            <Route 
              path="/zakat" 
              element={
                <AppLayout>
                  <ZakatPage />
                </AppLayout>
              } 
            />
            <Route 
              path="documents" 
              element={
                <AppLayout>
                  <DocumentsPage />
                </AppLayout>
              } 
            />
            <Route 
              path="settings" 
              element={
                <AppLayout>
                  <SettingsPage />
                </AppLayout>
              } 
            />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
