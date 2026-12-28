// تعيين كلمة المرور بجلسة قائمة أصلاً (من verify في رابط الاستعادة).
// لا نعيد انتظار/اكتشاف جلسة عند الإرسال: إن عرفنا أن الجلسة قائمة
// نستدعي updateUser مباشرة، بمهلة معقولة وخطأ حقيقي لا تعليق صامت.

export interface ResetAuthLike {
  getSession: () => Promise<{ data: { session: unknown | null }; error: { message: string } | null }>;
  updateUser: (attrs: { password: string }) => Promise<{ error: { message: string } | null }>;
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

export async function submitNewPassword(
  auth: ResetAuthLike,
  password: string,
  opts: { hasKnownSession: boolean; sessionTimeoutMs?: number; updateTimeoutMs?: number },
): Promise<void> {
  if (!opts.hasKnownSession) {
    const { data, error } = await withTimeout(
      auth.getSession(), opts.sessionTimeoutMs ?? 5000, "getSession",
    );
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error("no recovery session: link expired or already used");
  }
  const { error } = await withTimeout(
    auth.updateUser({ password }), opts.updateTimeoutMs ?? 20000, "updateUser",
  );
  if (error) throw new Error(error.message);
}
