/**
 * روابط Supabase Auth الواصلة بالبريد: دعوة (invite) أو استعادة (recovery).
 * تأتي إما في hash (implicit: #access_token=…&type=invite) أو في query
 * (PKCE: ?code=…&type=invite). وجهتها دائماً صفحة تعيين كلمة المرور،
 * لا صفحة التجربة ولا لوحة المعلومات قبل تعيين كلمة المرور.
 */
export type AuthLinkType = "invite" | "recovery";

export function authLinkType(search: string, hash: string): AuthLinkType | null {
  const fromQuery = new URLSearchParams(search.replace(/^\?/, "")).get("type");
  const fromHash = new URLSearchParams(hash.replace(/^#/, "")).get("type");
  const type = fromHash ?? fromQuery;
  return type === "invite" || type === "recovery" ? type : null;
}

/** وجهة رابط الدعوة/الاستعادة مع الحفاظ على بيانات الرابط كاملة. */
export function authLinkDestination(
  pathname: string, search: string, hash: string,
): string | null {
  if (!authLinkType(search, hash)) return null;
  if (pathname === "/auth/reset-password" || pathname === "/auth/accept-invite") return null;
  return `/auth/reset-password${search}${hash}`;
}
