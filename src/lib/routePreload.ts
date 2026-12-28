/* محمّلات المسارات في مكان واحد: App يستعملها للـ lazy، والقائمة
   تستعملها للتحميل المسبق عند اللمس/المرور فلا ينتظر المستخدم
   تنزيل حزمة القسم بعد الضغط. */
export const routeLoaders: Record<string, () => Promise<unknown>> = {
  "/dashboard": () => import("../pages/dashboard/Index"),
  "/accounting": () => import("../pages/accounting/Index"),
  "/hr": () => import("../pages/hr/Index"),
  "/projects": () => import("../pages/projects/Index"),
  "/clients": () => import("../pages/clients/Index"),
  "/partners": () => import("../pages/partners/Index"),
  "/financial": () => import("../pages/financial/Index"),
  "/inventory": () => import("../pages/inventory/Index"),
  "/purchasing": () => import("../pages/purchasing/Index"),
  "/payroll": () => import("../pages/payroll/Index"),
  "/attendance": () => import("../pages/attendance/Index"),
  "/assets": () => import("../pages/assets/Index"),
  "/periods": () => import("../pages/periods/Index"),
  "/crm": () => import("../pages/crm/Index"),
  "/assistant": () => import("../pages/assistant/Index"),
  "/investor": () => import("../pages/investor/Index"),
  "/billing": () => import("../pages/billing/Index"),
  "/zakat": () => import("../pages/zakat/Index"),
  "/documents": () => import("../pages/documents/Index"),
  "/settings": () => import("../pages/settings/Index"),
  "/governance": () => import("../pages/governance/Index"),
  "/salon": () => import("../pages/salon/Index"),
};

const warmed = new Set<string>();
export function preloadRoute(href: string): void {
  if (warmed.has(href)) return;
  const load = routeLoaders[href];
  if (!load) return;
  warmed.add(href);
  void load().catch(() => warmed.delete(href));
}
