/* منطق زكاة نقي قابل للاختبار: مسودة قابلة للتعديل والحذف الناعم،
   وتصحيح موثق ينشئ نسخة جديدة مرتبطة بالأصل بسبب إلزامي، والمدفوع
   لا يُعدل ولا يُحذف. الحفظ عند الحساب لا يكون صامتاً أبداً. */

export interface ZakatRecordLike {
  id: string;
  year: number;
  capital_amount: number;
  annual_profits: number;
  zakat_amount: number;
  tax_amount: number;
  status: string | null;
  record_status?: string | null;
  correction_of?: string | null;
  correction_reason?: string | null;
  deleted_at?: string | null;
  notes?: string | null;
}

export const SIMULATION_NOTE = "محاكاة — ليست إقراراً ولا دفعاً";

export function zakatAmount(capital: number, profits: number): number {
  return Math.round(Math.max(0, (Number(capital) || 0) + (Number(profits) || 0)) * 0.025 * 100) / 100;
}

/** المسودة/المعلق فقط قابلان للتعديل والحذف الناعم؛ المدفوع لا يُمس. */
export function isEditableDraft(r: ZakatRecordLike): boolean {
  return r.status !== "paid" && !r.deleted_at;
}

export function partitionZakat<T extends ZakatRecordLike>(rows: T[]): { active: T[]; deleted: T[] } {
  return {
    active: rows.filter((r) => !r.deleted_at),
    deleted: rows.filter((r) => !!r.deleted_at),
  };
}

export interface ZakatEditValues {
  year: number;
  capital_amount: number;
  annual_profits: number;
  tax_amount: number;
}

/** جسم تحديث المسودة: الزكاة تُعاد حسابها من الوعاء لا تُدخل يدوياً. */
export function draftUpdateBody(v: ZakatEditValues) {
  return {
    year: Math.trunc(Number(v.year) || new Date().getFullYear()),
    capital_amount: Number(v.capital_amount) || 0,
    annual_profits: Number(v.annual_profits) || 0,
    tax_amount: Number(v.tax_amount) || 0,
    zakat_amount: zakatAmount(v.capital_amount, v.annual_profits),
  };
}

/** نسخة تصحيح موثقة مرتبطة بالأصل؛ السبب إلزامي والأصل لا يُعدل. */
export function correctionInsertBody(
  original: ZakatRecordLike,
  v: ZakatEditValues,
  reason: string,
  companyId: string | null,
  userId: string | null,
) {
  if (!reason?.trim()) throw new Error("سبب التصحيح الموثق إلزامي");
  return {
    company_id: companyId,
    user_id: userId,
    ...draftUpdateBody(v),
    status: "pending",
    record_status: "correction",
    correction_of: original.id,
    correction_reason: reason.trim(),
    notes: original.notes ?? null,
  };
}

/** جسم حفظ حساب جديد بعد تأكيد صريح فقط، مع وسم محاكاة عند اختيارها. */
export function newCalculationBody(
  v: ZakatEditValues & { zakat_amount: number },
  companyId: string | null,
  userId: string | null,
  simulation: boolean,
) {
  if (!companyId) throw new Error("لا شركة حالية محددة؛ لا يُحفظ سجل بلا شركة");
  return {
    company_id: companyId,
    user_id: userId,
    year: Math.trunc(Number(v.year) || new Date().getFullYear()),
    capital_amount: Number(v.capital_amount) || 0,
    annual_profits: Number(v.annual_profits) || 0,
    zakat_amount: Number(v.zakat_amount) || 0,
    tax_amount: Number(v.tax_amount) || 0,
    status: "pending",
    record_status: "draft",
    notes: simulation ? SIMULATION_NOTE : null,
  };
}

export const isSimulation = (r: ZakatRecordLike) => (r.notes ?? "").includes("محاكاة");
