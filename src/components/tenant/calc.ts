/* منطق عزل المستأجرين النقي — محاكاة مطابقة لسياسات RLS لاختبارها دون قاعدة.
   المستثمر فقط هو من له ربط مستثمر ولا يملك عضوية شركة نشطة؛ وجود عضوية
   نشطة يفتح دور الشركة المصرّح به فقط، مع بقاء فحص company_id إلزامياً. */

export type MembershipRole = "owner" | "admin" | "accountant" | "member";
export type MembershipStatus = "active" | "invited" | "suspended";

export interface Membership {
  userId: string;
  companyId: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
}

export interface InvestorLinkRef {
  userId: string;
  status?: string;
}

export interface Actor {
  userId: string;
  /** نتيجة تصنيف investor-only المطابقة للدالة SQL is_investor_user. */
  isInvestor: boolean;
  investorPartnerIds?: string[];
  investorCompanyIds?: string[];
}

/** أي ربط سابق يبقي الحساب investor-only ما لم توجد عضوية شركة نشطة. */
export const isInvestorOnlyAccount = (
  investorLinks: InvestorLinkRef[],
  memberships: Pick<Membership, "userId" | "status">[],
  userId: string,
): boolean =>
  investorLinks.some((link) => link.userId === userId) &&
  !memberships.some((membership) =>
    membership.userId === userId && membership.status === "active");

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

/** محاكاة سياسة company_partners: دور الشركة أو شريك المستثمر المرتبط فقط. */
export function canReadPartner(
  actor: Actor,
  memberships: Membership[],
  rowCompanyId: string | null,
  rowPartnerId: string | null,
): boolean {
  const staffRead = !actor.isInvestor && !!rowCompanyId && memberships.some((m) =>
    m.userId === actor.userId && m.companyId === rowCompanyId && m.status === "active" &&
    (m.role === "owner" || m.role === "admin" || m.role === "accountant"));
  const investorRead = !!rowPartnerId &&
    (actor.investorPartnerIds ?? []).includes(rowPartnerId);
  return staffRead || investorRead;
}

/** تحديث لا ينقل صفاً لشركة أخرى: قبل وبعد يجب أن يكونا ضمن العضوية. */
export const canUpdateTenantRow = (
  actor: Actor, memberships: Membership[],
  beforeCompanyId: string | null, afterCompanyId: string | null,
): boolean =>
  canAccessTenantRow(actor, memberships, beforeCompanyId) &&
  canAccessTenantRow(actor, memberships, afterCompanyId);

/** استثناء قراءة المستثمر: شركته وسجل ملكيته فقط، بلا كتابة. */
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

/** تعبئة آمنة: شركة واحدة فقط تعبئ اليتيم، ومتعدد يبقى بلا شركة. */
export const backfillCompanyId = (
  rowCompanyId: string | null, companyIds: string[],
): string | null => rowCompanyId ?? (companyIds.length === 1 ? companyIds[0] : null);
