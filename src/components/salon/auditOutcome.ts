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
