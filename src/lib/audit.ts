import { db } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { logAuditWith } from "@/lib/auditCore";

/**
 * تسجيل إجراء في audit_log (إدراج فقط). لا يكسر العملية الأصلية أبداً:
 * فشل التدقيق (هجرة غير مطبقة/صلاحية) يُعاد false ليعرف المنادي ويُظهره.
 */
export async function logAudit(
  module: string, entity: string, action: string, reason?: string,
): Promise<boolean> {
  return logAuditWith({
    getUserId: async () => (await db.auth.getUser()).data.user?.id ?? null,
    getCompanyId: async () => { const id = (await fetchCurrentCompany())?.id; return id ? String(id) : null; },
    insert: async (row) => {
      const res = await db.from("audit_log").insert(row);
      return { error: res.error ? { message: res.error.message } : null };
    },
  }, module, entity, action, reason);
}
