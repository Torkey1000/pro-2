/**
 * روابط Supabase Auth الواصلة بالبريد: دعوة (invite) أو استعادة (recovery).
 * أشكالها الممكنة:
 * - implicit hash: ‏#access_token=…&refresh_token=…&type=recovery
 *   (روابط لوحة Supabase «Send password recovery» تأتي بهذا الشكل)
 * - PKCE query: ‏?code=…&type=recovery (يحتاج code_verifier في نفس المتصفح
 *   الذي بدأ الطلب؛ رابط أُرسل من اللوحة لا يملكه)
 * - token_hash: ‏?token_hash=…&type=recovery (قوالب بريد مخصصة)
 * - خطأ: ‏#error=access_denied&error_code=otp_expired&error_description=…
 *   (رابط مستهلَك/منتهٍ، غالباً بلا type)
 * وجهتها دائماً صفحة تعيين كلمة المرور، لا التجربة ولا اللوحة قبل التعيين.
 */
export type AuthLinkType = "invite" | "recovery";

export interface AuthLinkParams {
  type: AuthLinkType | null;
  accessToken: string | null;
  refreshToken: string | null;
  code: string | null;
  tokenHash: string | null;
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
}

export function parseAuthLink(search: string, hash: string): AuthLinkParams {
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const get = (k: string) => h.get(k) ?? q.get(k);
  const rawType = get("type");
  return {
    type: rawType === "invite" || rawType === "recovery" ? rawType : null,
    accessToken: get("access_token"),
    refreshToken: get("refresh_token"),
    code: q.get("code"),
    tokenHash: q.get("token_hash"),
    error: get("error"),
    errorCode: get("error_code"),
    errorDescription: get("error_description"),
  };
}

export function authLinkType(search: string, hash: string): AuthLinkType | null {
  return parseAuthLink(search, hash).type;
}

/** هل الرابط رابط مصادقة (بما فيه روابط الخطأ بلا type)؟ */
export function isAuthLink(search: string, hash: string): boolean {
  const p = parseAuthLink(search, hash);
  return Boolean(p.type || p.accessToken || p.code || p.tokenHash || p.error || p.errorCode);
}

/** وجهة رابط الدعوة/الاستعادة/الخطأ مع الحفاظ على بيانات الرابط كاملة. */
export function authLinkDestination(
  pathname: string, search: string, hash: string,
): string | null {
  if (!isAuthLink(search, hash)) return null;
  if (pathname === "/auth/reset-password" || pathname === "/auth/accept-invite") return null;
  return `/auth/reset-password${search}${hash}`;
}
