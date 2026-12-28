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
  additions_amount?: number | null;
  deductions_amount?: number | null;
  hawl_start?: string | null;
  hawl_end?: string | null;
  rate_percent?: number | null;
  payment_journal_entry_id?: string | null;
  deleted_at?: string | null;
  notes?: string | null;
}

export const SIMULATION_NOTE = "محاكاة — ليست إقراراً ولا دفعاً";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** الوعاء = حقوق ملكية + ربح + إضافات نظامية − خصومات نظامية.
 * الإضافات/الخصومات إدخال صريح موثق من المحاسب؛ الدفاتر وحدها لا
 * تعرفها (أصول ثابتة، استثمارات، مخصصات…) فلا تُختلق ولا تُخفى. */
export function zakatBase(capital: number, profits: number,
  additions = 0, deductions = 0): number {
  return round2(Math.max(0, (Number(capital) || 0) + (Number(profits) || 0)
    + Math.max(0, Number(additions) || 0) - Math.max(0, Number(deductions) || 0)));
}

/** النسبة: 2.5% لحول هجري (354 يوماً)، وتُعدَّل تناسبياً لمدة أطول
 * (سنة ميلادية 365 يوماً ≈ 2.5777%) بدل ادعاء 2.5% لكل مدة. */
export function zakatRatePercent(hawlDays: number | null): number {
  if (!hawlDays || hawlDays <= 354) return 2.5;
  return Math.round(2.5 * hawlDays / 354 * 10000) / 10000;
}

export function hawlDays(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const d = Math.round((Date.parse(`${end.slice(0, 10)}T00:00:00Z`)
    - Date.parse(`${start.slice(0, 10)}T00:00:00Z`)) / 86400000);
  return Number.isFinite(d) ? d : null;
}

/** حول ناقص (<354 يوماً) أو تواريخ مقلوبة: تحذير صريح لا حساب مضلل. */
export function hawlWarning(start?: string | null, end?: string | null): string | null {
  const d = hawlDays(start, end);
  if (d === null) return "لم يُسجل الحول (بداية/نهاية)؛ النسبة 2.5% افتراض حول هجري كامل يحتاج تأكيد المحاسب";
  if (d < 0) return "تاريخ نهاية الحول قبل بدايته؛ صحح التواريخ قبل الاعتماد";
  if (d < 354) return "الحول ناقص ({0} يوماً من 354)؛ قد لا تجب الزكاة بعد أو تُحسب بنسبة مدة — راجع المحاسب قبل الإقرار";
  return null;
}

export function zakatAmount(capital: number, profits: number,
  additions = 0, deductions = 0, ratePercent = 2.5): number {
  return round2(zakatBase(capital, profits, additions, deductions)
    * (Number(ratePercent) || 0) / 100);
}

/** بنود قيد دفع الزكاة: مدين تسوية مستحقة أو مصروف، دائن بنك/نقدية. */
export function zakatPaymentLines(amount: number, debitAccountId: string,
  sourceAccountId: string) {
  const amt = round2(Math.max(0, Number(amount) || 0));
  if (!amt || !debitAccountId || !sourceAccountId) return [];
  return [
    { account_id: debitAccountId, debit: amt, credit: 0 },
    { account_id: sourceAccountId, debit: 0, credit: amt },
  ];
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
  additions_amount?: number;
  deductions_amount?: number;
  hawl_start?: string | null;
  hawl_end?: string | null;
}

/** جسم تحديث المسودة: الزكاة تُعاد حسابها من الوعاء لا تُدخل يدوياً،
 * مع إضافات/خصومات وحول ونسبة محفوظة كما حُسبت. */
export function draftUpdateBody(v: ZakatEditValues) {
  const rate = zakatRatePercent(hawlDays(v.hawl_start, v.hawl_end));
  return {
    year: Math.trunc(Number(v.year) || new Date().getFullYear()),
    capital_amount: Number(v.capital_amount) || 0,
    annual_profits: Number(v.annual_profits) || 0,
    tax_amount: Number(v.tax_amount) || 0,
    additions_amount: Math.max(0, Number(v.additions_amount) || 0),
    deductions_amount: Math.max(0, Number(v.deductions_amount) || 0),
    hawl_start: v.hawl_start || null,
    hawl_end: v.hawl_end || null,
    rate_percent: rate,
    zakat_amount: zakatAmount(v.capital_amount, v.annual_profits,
      v.additions_amount, v.deductions_amount, rate),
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
    additions_amount: Math.max(0, Number(v.additions_amount) || 0),
    deductions_amount: Math.max(0, Number(v.deductions_amount) || 0),
    hawl_start: v.hawl_start || null,
    hawl_end: v.hawl_end || null,
    rate_percent: zakatRatePercent(hawlDays(v.hawl_start, v.hawl_end)),
    status: "pending",
    record_status: "draft",
    notes: simulation ? SIMULATION_NOTE : null,
  };
}

export const isSimulation = (r: ZakatRecordLike) => (r.notes ?? "").includes("محاكاة");
