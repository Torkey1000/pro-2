/* نموذج المستأجر المستقل: كل شركة/صالون حساب مستقل ببيانات معزولة.
   العضوية الصريحة في users_companies هي بوابة الوصول الوحيدة؛ لا
   احتياطي يلتقط شركة أخرى، وقسم الصالون لمستأجر صالون فقط ولو كانت
   اتفاقية شركة أخرى full_access. منطق نقي قابل للاختبار. */

export type TenantType = "company" | "salon";

export interface TenantMembership {
  companyId: string;
  role: string;
  status: string;
  company: Record<string, unknown>;
}

export const tenantTypeOf = (company: Record<string, unknown> | null | undefined): TenantType =>
  company?.tenant_type === "salon" ? "salon" : "company";

export const tenantNameOf = (company: Record<string, unknown> | null | undefined): string => {
  const n = company?.name ?? company?.company_name ?? company?.name_ar;
  return typeof n === "string" && n.trim() ? n : "حساب الشركة";
};

/** عضويات نشطة فقط، بلا تكرار شركة، وترتيب ثابت (مالك أولاً ثم الاسم). */
export function activeMemberships(rows: TenantMembership[]): TenantMembership[] {
  const seen = new Set<string>();
  const out = rows.filter((r) => {
    if (r.status !== "active" || !r.companyId || seen.has(r.companyId)) return false;
    seen.add(r.companyId);
    return true;
  });
  const rank = (r: TenantMembership) => (r.role === "owner" ? 0 : r.role === "admin" ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) ||
    tenantNameOf(a.company).localeCompare(tenantNameOf(b.company), "ar"));
}

/** الشركة الحالية: اختيار محفوظ صالح ضمن عضوياته، وإلا أول عضوية.
    اختيار محفوظ لشركة لم يعد عضواً فيها يُرفض ولا يُسرَّب. */
export function pickCurrentTenant(
  memberships: TenantMembership[], storedCompanyId: string | null,
): TenantMembership | null {
  const active = activeMemberships(memberships);
  if (!active.length) return null;
  return active.find((m) => m.companyId === storedCompanyId) ?? active[0];
}

/** الصالون يظهر فقط لمستأجر نوعه salon ومفتوح باتفاقيته؛ full_access
    لشركة عادية لا يفتحه أبداً (سبب دمج الصالون داخل عين سابقاً). */
export function canSeeSalon(
  company: Record<string, unknown> | null | undefined,
  salonEntitlementEnabled: boolean | null,
): boolean {
  if (tenantTypeOf(company) !== "salon") return false;
  return salonEntitlementEnabled !== false;
}

export const tenantStorageKey = (userId: string) => `pro2:tenant:${userId}`;
