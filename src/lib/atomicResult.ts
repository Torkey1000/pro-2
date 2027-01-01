export interface AtomicResult<T = Record<string, unknown>> {
  data: T | null;
  error: string | null;
  /** محفوظ للتوافق؛ دائماً false لأن غياب RPC خطأ صريح لا مسار بديل. */
  missingRpc: boolean;
}

export const isMissingRpcError = (
  e: { message: string; code?: string } | null,
) => !!e && (e.code === "PGRST202" || e.code === "42883"
  || /could not find the function|function .* does not exist|schema cache/i.test(e.message || ""));

/** عقد callAtomic: نجاح، أو خطأ عمل صريح، أو غياب دالة كخطأ صريح. */
export function atomicResult<T>(
  fn: string,
  res: { data: unknown; error: { message: string; code?: string } | null },
): AtomicResult<T> {
  if (!res.error) return { data: (res.data as T) ?? null, error: null, missingRpc: false };
  if (isMissingRpcError(res.error)) {
    return {
      data: null,
      missingRpc: false,
      error: `الدالة الذرية ${fn} غير مطبقة في قاعدة البيانات؛ طبّق الهجرات أولاً. لم يُكتب شيء.`,
    };
  }
  return { data: null, error: res.error.message, missingRpc: false };
}
