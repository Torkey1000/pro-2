/* منطق عزل المستأجرين النقي — مرحلة 11: محاكاة مطابقة لسياسات RLS
   في هجرة 20261226160000 لاختبارها دون قاعدة: عضوية نشطة في شركة
   الصف شرط للموظف، والمستثمر (أي ربط مرحلة 10) محصور عن جداول
   الموظفين ويقرأ سجله فقط، والصف بلا شركة غير مرئي لأحد. */

export type MembershipRole = "owner" | "admin" | "member";
export type MembershipStatus = "active" | "invited" | "suspended";

export interface Membership {
  userId: string;
  companyId: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
}

export interface Actor {
  userId: string;
  /** أي ربط مستثمر سابق (نشط أو ملغي) يحصر الحساب كما في مرحلة 10. */
  isInvestor: boolean;
  investorPartnerIds?: string[];
  investorCompanyIds?: string[];
}

export const activeCompanyIds = (memberships: Membership[], userId: string): string[] =>
  memberships
    .filter((m) => m.userId === userId && m.status === "active")
    .map((m) => m.companyId);

export const isCompanyMember = (
  memberships: Membership[], userId: string, companyId: string | null,
): boolean => !!companyId && activeCompanyIds(memberships, userId).includes(companyId);

export const isCompanyAdmin = (
  memberships: Membership[], userId: string, companyId: string | null,
): boolean => !!companyId && memberships.some((m) =>
  m.userId === userId && m.companyId === companyId && m.status === "active" &&
  (m.role === "owner" || m.role === "admin"));

/** أقدم عضوية نشطة: ما يعبئه مشغّل tenant_fill_company_id عند غياب الشركة. */
export function primaryCompanyId(memberships: Membership[], userId: string): string | null {
  const mine = memberships
    .filter((m) => m.userId === userId && m.status === "active")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) ||
      a.companyId.localeCompare(b.companyId));
  return mine[0]?.companyId ?? null;
}

export const fillCompanyId = (
  memberships: Membership[], userId: string, companyId: string | null,
): string | null => companyId ?? primaryCompanyId(memberships, userId);

/** سياسة جدول أعمال: قراءة/إدراج/تحديث/حذف بعضوية شركة الصف وحدها. */
export function canAccessTenantRow(
  actor: Actor, memberships: Membership[], rowCompanyId: string | null,
): boolean {
  if (actor.isInvestor) return false;
  return isCompanyMember(memberships, actor.userId, rowCompanyId);
}

/** تحديث لا ينقل صفاً لشركة أخرى: قبل وبعد يجب أن يكونا ضمن العضوية. */
export const canUpdateTenantRow = (
  actor: Actor, memberships: Membership[],
  beforeCompanyId: string | null, afterCompanyId: string | null,
): boolean =>
  canAccessTenantRow(actor, memberships, beforeCompanyId) &&
  canAccessTenantRow(actor, memberships, afterCompanyId);

/** استثناء قراءة المستثمر: شركته وسجل شراكته فقط، بلا كتابة. */
export function canReadOwnership(
  actor: Actor, memberships: Membership[],
  row: { companyId: string | null; partnerId?: string | null },
): boolean {
  if (canAccessTenantRow(actor, memberships, row.companyId)) return true;
  if (!actor.isInvestor) return false;
  if (row.partnerId && (actor.investorPartnerIds ?? []).includes(row.partnerId)) return true;
  return !!row.companyId && (actor.investorCompanyIds ?? []).includes(row.companyId);
}

/** إدارة العضوية وربط المستثمر والشركة: مالك/مشرف الشركة فقط. */
export const canAdministerCompany = (
  actor: Actor, memberships: Membership[], companyId: string | null,
): boolean => !actor.isInvestor && isCompanyAdmin(memberships, actor.userId, companyId);

/** تعبئة شركة واحدة آمنة: شركة وحيدة تعبئ اليتيم، ومتعدد يبقى بلا شركة. */
export const backfillCompanyId = (
  rowCompanyId: string | null, companyIds: string[],
): string | null => rowCompanyId ?? (companyIds.length === 1 ? companyIds[0] : null);
