/**
 * بيانات صفحة الهبوط العامة: خطط قابلة للإعداد بلا أسعار مخترعة.
 * السعر null يعني «السعر عند الطلب» حتى يعتمد المالك أسعاراً رسمية
 * في subscription_plans/الاتفاقية، فلا تعرض الصفحة رقماً غير معتمد.
 */
export interface LandingPlan {
  id: "trial" | "basic" | "professional" | "custom";
  name: string;
  tagline: string;
  priceSar: number | null;
  trialDays: number | null;
  limits: { loginUsers: number | null; employees: number | null; branches: number | null };
  features: string[];
  highlighted: boolean;
  cta: "trial" | "login";
}

export const LANDING_PLANS: LandingPlan[] = [
  {
    id: "trial",
    name: "التجربة المجانية",
    tagline: "جرّب النظام كاملاً قبل أي التزام",
    priceSar: 0,
    trialDays: 14,
    limits: { loginUsers: 3, employees: 10, branches: 1 },
    features: [
      "مستأجر مستقل معزول لشركتك",
      "كل الأقسام مفتوحة للتجربة",
      "تصدير بياناتك متى أردت",
      "بعد الانتهاء: قراءة وتصدير فقط، بلا حذف بيانات",
    ],
    highlighted: true,
    cta: "trial",
  },
  {
    id: "basic",
    name: "الأساسية",
    tagline: "للشركات والمؤسسات الناشئة",
    priceSar: null,
    trialDays: null,
    limits: { loginUsers: null, employees: null, branches: null },
    features: [
      "محاسبة ومالية وموارد بشرية ومشاريع",
      "حدود دخول وموظفين وفروع بحسب الاتفاقية",
      "تنبيهات قبل انتهاء الاشتراك وتجديد بطلب",
      "تصدير كامل لبياناتك ببصمة تحقق",
    ],
    highlighted: false,
    cta: "trial",
  },
  {
    id: "professional",
    name: "الاحترافية",
    tagline: "لمن يحتاج كل الأقسام والميزات",
    priceSar: null,
    trialDays: null,
    limits: { loginUsers: null, employees: null, branches: null },
    features: [
      "كل أقسام النظام وميزاته مفتوحة",
      "حوكمة وصلاحيات وسجل تدقيق",
      "بوابة مستثمر وعمليات موجهة خطوة بخطوة",
      "حدود موسعة بحسب الاتفاقية",
    ],
    highlighted: false,
    cta: "trial",
  },
  {
    id: "custom",
    name: "اتفاقية خاصة",
    tagline: "حدود ومدة مصممة لاحتياجك",
    priceSar: null,
    trialDays: null,
    limits: { loginUsers: null, employees: null, branches: null },
    features: [
      "عدد دخول وموظفين وفروع متفق عليه",
      "فتح الأقسام والميزات بحسب الاتفاقية",
      "مدة اشتراك مرنة وتمديد بموافقة المالك",
      "بياناتك محفوظة وقابلة للتصدير دائماً",
    ],
    highlighted: false,
    cta: "login",
  },
];

export const LANDING_ROUTES = { home: "/", login: "/auth/login", trial: "/auth/trial", dashboard: "/dashboard" } as const;

/** وجهة زائر الصفحة العامة: مسجل الدخول للوحة، وغيره يبقى يستعرض. */
export function landingDestination(hasSession: boolean): string | null {
  return hasSession ? LANDING_ROUTES.dashboard : null;
}
