export interface AuditInsertResult { error: { message: string } | null }
export interface AuditDeps {
  getUserId: () => Promise<string | null>;
  getCompanyId: () => Promise<string | null>;
  insert: (row: Record<string, unknown>) => Promise<AuditInsertResult>;
}

/**
 * قلب logAudit الفعلي قابل للاختبار بحقن التبعيات: يبني صف audit_log
 * ويعيد false عند خطأ الإدراج أو أي استثناء، ولا يدّعي النجاح.
 */
export async function logAuditWith(
  deps: AuditDeps,
  module: string, entity: string, action: string, reason?: string,
): Promise<boolean> {
  try {
    const [actorId, companyId] = await Promise.all([
      deps.getUserId(), deps.getCompanyId(),
    ]);
    const res = await deps.insert({
      company_id: companyId, actor_id: actorId,
      module, entity, action,
      reason: reason ? String(reason).slice(0, 500) : null,
      source: "web",
    });
    return !res.error;
  } catch {
    return false;
  }
}
