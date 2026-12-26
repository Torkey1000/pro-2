import { db, str } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";

/**
 * تسجيل إجراء في audit_log (إدراج فقط). لا يكسر العملية الأصلية أبداً:
 * فشل التدقيق (هجرة غير مطبقة/صلاحية) يُبتلع ويُعاد false ليعرف المنادي.
 */
export async function logAudit(
  module: string, entity: string, action: string, reason?: string,
): Promise<boolean> {
  try {
    const [{ data: auth }, company] = await Promise.all([
      db.auth.getUser(), fetchCurrentCompany(),
    ]);
    const res = await db.from("audit_log").insert({
      company_id: company?.id ?? null, actor_id: auth.user?.id ?? null,
      module, entity, action, reason: reason ? str(reason).slice(0, 500) : null,
      source: "web",
    });
    return !res.error;
  } catch {
    return false;
  }
}
