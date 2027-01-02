import type { AtomicResult } from "@/lib/atomicResult";

export interface SalonAuditEvent { action: string; reason: string }

/**
 * تدقيق فاتورة الصالون: guided_execute لا يُسجل إلا بعد نجاح RPC فعلياً.
 * الفشل أو غياب الدالة guided_execute_failed صريح ولا يوحي بالإصدار.
 */
export function salonInvoiceAuditEvent(
  who: string,
  rpc: AtomicResult | null,
  preflightError?: string,
): SalonAuditEvent {
  if (preflightError) {
    return {
      action: "guided_execute_failed",
      reason: `${who} لم تُصدر فاتورة الصالون: ${preflightError}`,
    };
  }
  if (!rpc || rpc.error) {
    return {
      action: "guided_execute_failed",
      reason: `${who} لم تُصدر فاتورة الصالون: ${rpc?.error ?? "لم تُستدعَ الدالة الذرية"}`,
    };
  }
  const number = typeof rpc.data?.number === "string" ? rpc.data.number : "";
  return {
    action: "guided_execute",
    reason: `${who} نفذ فاتورة صالون حقيقية${number ? ` ${number}` : ""} بدخول مالك فقط بعد نجاح الدالة الذرية`,
  };
}

/**
 * نتيجة حفظ التدقيق كما تُعرض للمستخدم: فشل logAudit (false) يظهر صراحة
 * ولا يُدّعى أن الخطوات سُجلت.
 */
export function auditSaveMessage(results: boolean[]): { ar: string; en: string } {
  return results.every(Boolean)
    ? {
        ar: "كل خطوة مسجلة بمن أكملها ومتى في سجل التدقيق (الحوكمة)",
        en: "Every step recorded with who completed it and when in the audit log (Governance)",
      }
    : {
        ar: "تنبيه: تعذر حفظ سجل التدقيق كاملاً؛ العملية أعلاه كما وُصفت، لكن خطواتها غير موثقة في التدقيق — راجع صلاحيات التدقيق أو الهجرات ثم أعد المحاولة",
        en: "Warning: the audit log could not be fully saved; the operation above stands as described, but its steps are not audit-documented — check audit permissions/migrations and retry",
      };
}
