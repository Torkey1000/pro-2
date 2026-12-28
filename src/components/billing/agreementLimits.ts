/* حدود اتفاقية ديناميكية لكل عميل — منطق نقي بلا أي حد عام ثابت:
   الحدود بيانات اتفاقية لكل شركة (company_agreements) لا أرقام في الكود،
   ولا سعر هنا (أسعار بذرة الخطط ليست قراراً). ثلاثة حدود منفصلة:
   مستخدمو الدخول، سجلات الموظفين النشطين، الفروع/الوحدات.
   null في أي حد يعني بلا حد متفق عليه لذلك البند.
   الموظف المؤرشف/المنتهي لا يُحسب نشطاً ولا يُحذف تاريخه. */

export type AgreementLimitKind = "loginUsers" | "activeEmployees" | "branches";
export type AgreementStatus =
  "draft" | "active" | "suspended" | "expired" | "superseded";
export type ChangeRequestStatus =
  "draft" | "submitted" | "approved" | "rejected";

export interface AgreementLimits {
  maxLoginUsers: number | null;
  maxActiveEmployees: number | null;
  maxBranches: number | null;
}

export interface CompanyAgreement {
  id?: string;
  companyId: string;
  limits: AgreementLimits;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: AgreementStatus;
  approvedBy?: string | null;
  approvedAt?: string | null;
  notes?: string | null;
  /** اتفاقية داخلية باستحقاق كامل: كل قسم وميزة مفتوحة للتجربة. */
  fullAccess?: boolean;
}

export interface AgreementUsage {
  loginUsers: number;
  activeEmployees: number;
  /** null: لا مصدر عدّ فروع متاح بعد — لا يُختلق رقم. */
  branches: number | null;
}

/** عتبات تنبيه افتراضية قابلة للتمرير، ليست حدوداً. */
export const DEFAULT_WARNING_THRESHOLDS = [80, 90, 100] as const;

const day = (iso: string) => iso.slice(0, 10);

export const limitForKind = (
  limits: AgreementLimits, kind: AgreementLimitKind,
): number | null =>
  kind === "loginUsers" ? limits.maxLoginUsers
    : kind === "activeEmployees" ? limits.maxActiveEmployees
    : limits.maxBranches;

export type MeterLevel = "ok" | "warning" | "critical" | "full" | "unlimited" | "unknown";

export interface UsageMeter {
  kind: AgreementLimitKind;
  used: number | null;
  limit: number | null;
  remaining: number | null;
  /** نسبة مئوية برقم عشري واحد، وnull بلا حد أو بلا عدّاد. */
  percent: number | null;
  level: MeterLevel;
  /** أعلى عتبة تنبيه بُلغت (80/90/100 افتراضياً) أو null. */
  thresholdReached: number | null;
  canAdd: boolean;
}

/** عدّاد استخدام بند واحد مقابل حده، مع تنبيه قبل الحد ومنع التجاوز. */
export function usageMeter(
  kind: AgreementLimitKind,
  used: number | null,
  limit: number | null,
  thresholds: readonly number[] = DEFAULT_WARNING_THRESHOLDS,
): UsageMeter {
  if (used === null) {
    return { kind, used, limit, remaining: null, percent: null,
      level: "unknown", thresholdReached: null, canAdd: true };
  }
  if (limit === null) {
    return { kind, used, limit, remaining: null, percent: null,
      level: "unlimited", thresholdReached: null, canAdd: true };
  }
  const percent = limit <= 0 ? 100
    : Math.round((used / limit) * 1000) / 10;
  const reached = [...thresholds].sort((a, b) => a - b)
    .filter((t) => percent >= t);
  const thresholdReached = reached.length ? reached[reached.length - 1] : null;
  const full = used >= limit;
  const level: MeterLevel = full ? "full"
    : thresholdReached !== null && thresholdReached >= 90 ? "critical"
    : thresholdReached !== null ? "warning" : "ok";
  return {
    kind, used, limit,
    remaining: Math.max(0, limit - used),
    percent, level, thresholdReached,
    canAdd: !full,
  };
}

export const isAgreementEffective = (
  agreement: CompanyAgreement, today: string,
): boolean =>
  agreement.status === "active" &&
  day(agreement.effectiveFrom) <= today &&
  (agreement.effectiveTo === null || day(agreement.effectiveTo) >= today);

/** الاتفاقية السارية اليوم: أحدث بداية بين النشطة السارية، أو null. */
export function effectiveAgreement(
  agreements: CompanyAgreement[], today: string,
): CompanyAgreement | null {
  const live = agreements.filter((a) => isAgreementEffective(a, today));
  live.sort((a, b) => day(b.effectiveFrom).localeCompare(day(a.effectiveFrom)));
  return live[0] ?? null;
}

export type AgreementReason =
  "ok" | "no_agreement" | "not_yet_effective" | "agreement_ended";

export interface AgreementEvaluation {
  agreement: CompanyAgreement | null;
  reason: AgreementReason;
  meters: Record<AgreementLimitKind, UsageMeter>;
  /** أعلى مستوى تنبيه بين البنود المعلومة. */
  overallLevel: MeterLevel;
}

const LEVEL_RANK: Record<MeterLevel, number> = {
  unknown: 0, unlimited: 0, ok: 1, warning: 2, critical: 3, full: 4,
};

/**
 * تقييم اتفاقية شركة: بلا اتفاقية سارية (غائبة/مستقبلية/منتهية/معلقة)
 * الحساب قراءة وتصدير فقط كحارس القاعدة، فلا إضافة حتى الاعتماد.
 */
export function evaluateAgreement(
  agreements: CompanyAgreement[],
  usage: AgreementUsage,
  today: string,
  thresholds: readonly number[] = DEFAULT_WARNING_THRESHOLDS,
): AgreementEvaluation {
  const agreement = effectiveAgreement(agreements, today);
  const started = agreements.some((a) =>
    day(a.effectiveFrom) <= today &&
    ["active", "suspended", "expired"].includes(a.status));
  const reason: AgreementReason = agreement ? "ok"
    : started ? "agreement_ended"
    : agreements.length ? "not_yet_effective" : "no_agreement";
  const limits: AgreementLimits = agreement?.limits ?? {
    maxLoginUsers: null, maxActiveEmployees: null, maxBranches: null,
  };
  const meters = {
    loginUsers: usageMeter("loginUsers", usage.loginUsers,
      limitForKind(limits, "loginUsers"), thresholds),
    activeEmployees: usageMeter("activeEmployees", usage.activeEmployees,
      limitForKind(limits, "activeEmployees"), thresholds),
    branches: usageMeter("branches", usage.branches,
      limitForKind(limits, "branches"), thresholds),
  };
  if (reason !== "ok") {
    for (const m of Object.values(meters)) m.canAdd = false;
  }
  const overallLevel = (Object.values(meters) as UsageMeter[])
    .reduce<MeterLevel>((top, m) =>
      LEVEL_RANK[m.level] > LEVEL_RANK[top] ? m.level : top, "ok");
  return { agreement, reason, meters, overallLevel };
}

/** هل تُسمح إضافة count من بند؟ التجاوز ممنوع، وبلا حد مسموح. */
export function canAddWithinAgreement(
  evaluation: AgreementEvaluation,
  kind: AgreementLimitKind,
  count = 1,
): { allowed: boolean; reason: AgreementReason | "limit_reached" | "ok" } {
  if (evaluation.reason !== "ok") {
    return { allowed: false, reason: evaluation.reason };
  }
  const meter = evaluation.meters[kind];
  if (meter.limit !== null && meter.used !== null &&
      meter.used + Math.max(0, count) > meter.limit) {
    return { allowed: false, reason: "limit_reached" };
  }
  return { allowed: true, reason: evaluation.reason };
}

/* عدّ النشطين من صفوف خام: المؤرشف/المنتهي/المستقيل/المفصول لا يُحسب،
   وبقية الحالات (نشط، إجازة، تجربة، بلا عمود حالة) تُحسب. لا حذف. */
const INACTIVE_EMPLOYEE_STATES = new Set([
  "archived", "terminated", "ended", "inactive", "resigned", "dismissed",
  "contract_ended", "left", "former",
  "مؤرشف", "منتهي", "منتهٍ", "غير نشط", "مستقيل", "مفصول",
]);
const INACTIVE_LOGIN_STATES = new Set([
  "inactive", "suspended", "revoked", "archived", "disabled", "ended",
  "غير نشط", "معلّق", "معلق", "مؤرشف",
]);

const norm = (v: unknown) =>
  typeof v === "string" ? v.trim().toLowerCase() : "";

export function isActiveEmployeeRow(row: Record<string, unknown>): boolean {
  if (row.is_archived === true || row.archived === true) return false;
  if (row.archived_at != null && row.archived_at !== "") return false;
  if (row.is_active === false) return false;
  if (row.terminated_at != null && row.terminated_at !== "") return false;
  if (row.termination_date != null && row.termination_date !== "") return false;
  for (const key of ["status", "employment_status", "employee_status"]) {
    if (INACTIVE_EMPLOYEE_STATES.has(norm(row[key]))) return false;
  }
  return true;
}

export const countActiveEmployees = (
  rows: Record<string, unknown>[],
): number => rows.filter(isActiveEmployeeRow).length;

export function isActiveLoginRow(row: Record<string, unknown>): boolean {
  if (row.is_active === false) return false;
  return !INACTIVE_LOGIN_STATES.has(norm(row.status));
}

export const countLoginUsers = (
  rows: Record<string, unknown>[],
): number => rows.filter(isActiveLoginRow).length;

/* مسار تعديل/ترقية الاتفاقية باعتماد: مسودة ← مقدم ← معتمد/مرفوض بسبب.
   العميل يطلب، والاعتماد لجهة الاتفاقية الأخرى — لا اعتماد ذاتي هنا. */
export interface AgreementChangeRequest {
  id?: string;
  companyId: string;
  agreementId?: string | null;
  requested: AgreementLimits;
  reason: string;
  status: ChangeRequestStatus;
  requestedBy?: string | null;
  submittedAt?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionReason?: string | null;
  effectiveFrom?: string | null;
  /** أقسام/ميزات مطلوب فتحها أو إغلاقها مع تعديل الحدود. */
  requestedEntitlements?: { moduleKey: string; featureKey: string | null;
    enabled: boolean }[];
}

export type ChangeRequestError =
  "invalid_limit" | "reason_required" | "below_current_usage"
  | "invalid_transition" | "decision_reason_required" | "approver_required";

const validLimit = (v: number | null) =>
  v === null || (Number.isInteger(v) && v > 0);

/** تحقق طلب تعديل قبل تقديمه؛ الحد الجديد لا ينزل عن الاستخدام الحالي. */
export function validateChangeRequest(
  requested: AgreementLimits,
  reason: string,
  usage?: AgreementUsage,
): ChangeRequestError[] {
  const errors: ChangeRequestError[] = [];
  if (![requested.maxLoginUsers, requested.maxActiveEmployees,
    requested.maxBranches].every(validLimit)) {
    errors.push("invalid_limit");
  }
  if (!reason.trim()) errors.push("reason_required");
  if (usage) {
    const pairs: [number | null, number | null][] = [
      [requested.maxLoginUsers, usage.loginUsers],
      [requested.maxActiveEmployees, usage.activeEmployees],
      [requested.maxBranches, usage.branches],
    ];
    if (pairs.some(([limit, used]) =>
      limit !== null && used !== null && limit < used)) {
      errors.push("below_current_usage");
    }
  }
  return errors;
}

const TRANSITIONS: Record<ChangeRequestStatus, ChangeRequestStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected"],
  approved: [],
  rejected: [],
};

export const canTransitionChangeRequest = (
  from: ChangeRequestStatus, to: ChangeRequestStatus,
): boolean => TRANSITIONS[from].includes(to);

/** انتقال حالة طلب التعديل؛ الرفض بسبب إلزامي والاعتماد بمعتمِد ووقت. */
export function transitionChangeRequest(
  request: AgreementChangeRequest,
  to: ChangeRequestStatus,
  opts: { actorId?: string | null; at?: string; decisionReason?: string } = {},
): { ok: boolean; error?: ChangeRequestError; request?: AgreementChangeRequest } {
  if (!canTransitionChangeRequest(request.status, to)) {
    return { ok: false, error: "invalid_transition" };
  }
  const at = opts.at ?? new Date().toISOString();
  if (to === "submitted") {
    const errors = validateChangeRequest(request.requested, request.reason);
    if (errors.length) return { ok: false, error: errors[0] };
    return { ok: true, request: { ...request, status: to, submittedAt: at } };
  }
  if (to === "rejected" && !opts.decisionReason?.trim()) {
    return { ok: false, error: "decision_reason_required" };
  }
  if (to === "approved" && !opts.actorId) {
    return { ok: false, error: "approver_required" };
  }
  return {
    ok: true,
    request: {
      ...request, status: to,
      decidedBy: opts.actorId ?? null, decidedAt: at,
      decisionReason: opts.decisionReason?.trim() || null,
    },
  };
}

/**
 * اتفاقية جديدة من طلب معتمد: تحل محل السارية (تُوسم superseded في
 * القاعدة) وتبدأ من تاريخ سريان الطلب أو يوم الاعتماد.
 */
export function agreementFromApprovedRequest(
  request: AgreementChangeRequest,
  today: string,
): CompanyAgreement | null {
  if (request.status !== "approved") return null;
  return {
    companyId: request.companyId,
    limits: { ...request.requested },
    effectiveFrom: request.effectiveFrom ? day(request.effectiveFrom) : today,
    effectiveTo: null,
    status: "active",
    approvedBy: request.decidedBy ?? null,
    approvedAt: request.decidedAt ?? null,
    notes: request.reason,
  };
}

/* منتج واحد وكود واحد لكل الشركات: الاختلاف بين المستأجرين في حدود
   العدد أعلاه وفي الأقسام والميزات المفتوحة هنا، بإعدادات استحقاق
   (company_entitlements) لا بنسخ خاصة. القسم المغلق يختفي من التنقل
   ويُمنع خادمياً دون حذف بياناته، وفتحه لاحقاً يعيدها بتاريخها. */

export const MODULE_KEYS = [
  "dashboard", "assistant", "accounting", "financial_reports", "zakat_tax",
  "fixed_assets", "period_closing", "partners", "clients", "crm", "projects",
  "inventory", "purchasing", "salon", "hr", "payroll", "attendance",
  "documents", "investor_portal", "billing", "governance", "settings",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/** قسمان أساسيان لا يُغلقان باتفاقية: البيت وصفحة الاتفاقية نفسها. */
export const CORE_MODULES: readonly ModuleKey[] = ["dashboard", "billing"];

export const MODULE_BY_HREF: Record<string, ModuleKey> = {
  "/dashboard": "dashboard", "/assistant": "assistant",
  "/accounting": "accounting", "/financial": "financial_reports",
  "/zakat": "zakat_tax", "/assets": "fixed_assets", "/periods": "period_closing",
  "/partners": "partners", "/clients": "clients", "/crm": "crm",
  "/projects": "projects", "/inventory": "inventory",
  "/purchasing": "purchasing", "/salon": "salon", "/hr": "hr",
  "/payroll": "payroll", "/attendance": "attendance",
  "/documents": "documents", "/investor": "investor_portal",
  "/billing": "billing", "/governance": "governance", "/settings": "settings",
};

export interface CompanyEntitlement {
  companyId: string;
  moduleKey: string;
  /** null: استحقاق القسم كله؛ قيمة: ميزة داخل القسم. */
  featureKey: string | null;
  enabled: boolean;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
}

export interface ResolvedEntitlements {
  /** false: لا إعدادات سارية بعد (قبل الهجرة/التسجيل) فلا إخفاء. */
  configured: boolean;
  modules: Record<ModuleKey, boolean>;
}

const entitlementStarted = (e: CompanyEntitlement, today: string) =>
  !e.effectiveFrom || day(e.effectiveFrom) <= today;
const entitlementEffective = (e: CompanyEntitlement, today: string) =>
  entitlementStarted(e, today) &&
  (!e.effectiveTo || day(e.effectiveTo) >= today);

/**
 * حل استحقاقات شركة واحدة من صفوفها فقط (عزل مستأجرين): بلا إعدادات
 * بدأت سريانها كل الأقسام مفتوحة (تدهور صادق)، وبوجودها القسم المفتوح
 * هو المفعَّل صراحة فقط وأحدث صف سارٍ يحسم التعارض.
 */
export function resolveEntitlements(
  rows: CompanyEntitlement[], companyId: string, today: string,
  fullAccess = false, tenantType?: string | null,
): ResolvedEntitlements {
  if (fullAccess) {
    const modules = {} as Record<ModuleKey, boolean>;
    for (const key of MODULE_KEYS) {
      // salon لغير الصالون مغلق خادمياً ولو استحقاق كامل.
      modules[key] = !(key === "salon" && tenantType && tenantType !== "salon");
    }
    return { configured: true, modules };
  }
  const mine = rows.filter((r) =>
    r.companyId === companyId && r.featureKey === null);
  const configured = mine.some((r) => entitlementStarted(r, today));
  const modules = {} as Record<ModuleKey, boolean>;
  for (const key of MODULE_KEYS) {
    if (CORE_MODULES.includes(key)) { modules[key] = true; continue; }
    const effective = mine
      .filter((r) => r.moduleKey === key && entitlementEffective(r, today))
      .sort((a, b) => day(b.effectiveFrom ?? "").localeCompare(
        day(a.effectiveFrom ?? "")));
    if (key === "salon" && tenantType && tenantType !== "salon") {
      modules[key] = false; continue;
    }
    // دلالة الغياب واحدة خادماً وواجهة: غائب = مفتوح، والإغلاق صريح
    // فقط من مالك النظام؛ وعند الإنشاء تُزرع كل الأقسام صراحة.
    modules[key] = effective.length ? effective[0].enabled === true : true;
  }
  return { configured, modules };
}

export const isModuleEnabled = (
  resolved: ResolvedEntitlements, moduleKey: ModuleKey,
): boolean => resolved.modules[moduleKey] === true;

/**
 * ميزة داخل قسم: القسم المغلق يغلق ميزاته، وبلا صفوف ميزات للقسم
 * تتبع الميزة قسمها، وبوجودها تُفتح المفعَّلة صراحة فقط.
 */
export function isFeatureEnabled(
  rows: CompanyEntitlement[], companyId: string,
  moduleKey: ModuleKey, featureKey: string, today: string,
  fullAccess = false, tenantType?: string | null,
): boolean {
  if (moduleKey === "salon" && tenantType && tenantType !== "salon") return false;
  if (fullAccess) return true;
  const resolved = resolveEntitlements(rows, companyId, today, false, tenantType);
  if (!isModuleEnabled(resolved, moduleKey)) return false;
  const features = rows.filter((r) =>
    r.companyId === companyId && r.moduleKey === moduleKey &&
    r.featureKey !== null && entitlementStarted(r, today));
  if (!features.length) return true;
  const effective = features
    .filter((r) => r.featureKey === featureKey &&
      entitlementEffective(r, today))
    .sort((a, b) => day(b.effectiveFrom ?? "").localeCompare(
      day(a.effectiveFrom ?? "")));
  return effective[0]?.enabled === true;
}

/** فلترة مجموعات تنقل بحسب الاستحقاقات؛ مجموعة فارغة تختفي كلها. */
export function filterNavGroups<T extends { items: { href: string }[] }>(
  groups: T[], resolved: ResolvedEntitlements,
): T[] {
  if (!resolved.configured) return groups;
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => {
        const key = MODULE_BY_HREF[item.href];
        return !key || isModuleEnabled(resolved, key);
      }),
    }))
    .filter((g) => g.items.length > 0);
}
