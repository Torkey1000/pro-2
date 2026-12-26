/* منطق أصول ثابتة نقي — مرحلة 5: قسط ثابت ومتناقص، جدول إهلاك شهري،
   قيود شراء وإهلاك واستبعاد (بيع/إتلاف) بربح أو خسارة.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { round2 } from "../finance/calc.ts";
import type { JournalLineInput } from "../accounting/ledger/calc.ts";

export type DepreciationMethod = "straight_line" | "declining_balance";
export type AssetStatus = "active" | "disposed" | "scrapped" | "fully_depreciated";

export interface FixedAssetInput {
  cost: number;                 // تكلفة الاقتناء دون ضريبة مدخلات قابلة للخصم
  salvageValue?: number;        // القيمة التخريدية في نهاية العمر
  usefulLifeYears: number;      // العمر الإنتاجي بالسنوات (كسور مسموحة)
  method: DepreciationMethod;
  decliningRatePercent?: number; // سنوي للمتناقص؛ الافتراضي ضعف معدل القسط الثابت
  acquisitionDate: string;      // YYYY-MM-DD؛ الإهلاك يبدأ من شهر الاقتناء كاملاً
}

export interface ScheduleRow {
  period: number;               // 1..عدد الأشهر
  year: number;
  month: number;                // 1-12
  amount: number;               // قسط الشهر
  accumulated: number;          // مجمع الإهلاك بعد هذا الشهر
  bookValue: number;            // القيمة الدفترية بعد هذا الشهر
}

export const lifeMonths = (a: FixedAssetInput) =>
  Math.max(1, Math.round((Number(a.usefulLifeYears) || 0) * 12));

/** المعدل السنوي للمتناقص: المُدخل إن وُجد، وإلا ضعف معدل القسط الثابت. */
export function decliningAnnualRate(a: FixedAssetInput): number {
  const entered = Number(a.decliningRatePercent) || 0;
  if (entered > 0) return Math.min(entered, 100) / 100;
  return Math.min(2 / Math.max(Number(a.usefulLifeYears) || 1, 0.01), 1);
}

/**
 * جدول الإهلاك الشهري كاملاً:
 * - القسط الثابت: (التكلفة − التخريدية) / أشهر العمر، والشهر الأخير يمتص التقريب.
 * - المتناقص: القيمة الدفترية × المعدل السنوي/12، ولا تنزل الدفترية عن
 *   التخريدية، والشهر الأخير يُقفل على التخريدية تماماً.
 */
export function depreciationSchedule(a: FixedAssetInput): ScheduleRow[] {
  const cost = round2(a.cost);
  const salvage = Math.min(round2(a.salvageValue ?? 0), cost);
  const months = lifeMonths(a);
  const start = new Date(`${a.acquisitionDate}T00:00:00`);
  const rows: ScheduleRow[] = [];
  let accumulated = 0;
  for (let i = 0; i < months; i++) {
    const bookBefore = round2(cost - accumulated);
    let amount: number;
    if (i === months - 1) {
      amount = round2(bookBefore - salvage);
    } else if (a.method === "declining_balance") {
      amount = round2(Math.min(bookBefore * decliningAnnualRate(a) / 12, bookBefore - salvage));
    } else {
      amount = round2(Math.min((cost - salvage) / months, bookBefore - salvage));
    }
    amount = Math.max(0, amount);
    accumulated = round2(accumulated + amount);
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    rows.push({
      period: i + 1, year: d.getFullYear(), month: d.getMonth() + 1,
      amount, accumulated, bookValue: round2(cost - accumulated),
    });
  }
  return rows;
}

/** قسط شهر محدد من الجدول (صفر خارج العمر أو قبل الاقتناء). */
export function depreciationForMonth(a: FixedAssetInput, year: number, month: number): number {
  return depreciationSchedule(a).find((r) => r.year === year && r.month === month)?.amount ?? 0;
}

/** مجمع الإهلاك حتى نهاية شهر محدد شاملاً، والقيمة الدفترية عنده. */
export function bookValueAt(a: FixedAssetInput, year: number, month: number) {
  const rows = depreciationSchedule(a).filter(
    (r) => r.year < year || (r.year === year && r.month <= month));
  const accumulated = rows.length ? rows[rows.length - 1].accumulated : 0;
  return { accumulated, bookValue: round2(round2(a.cost) - accumulated) };
}

export interface DisposalResult {
  accumulated: number;
  bookValue: number;
  proceeds: number;             // متحصلات البيع (صفر في الإتلاف)
  gainLoss: number;             // موجب ربح، سالب خسارة
}

/** استبعاد بيع أو إتلاف: الربح/الخسارة = المتحصلات − القيمة الدفترية. */
export function disposalResult(
  a: FixedAssetInput, accumulatedDepreciation: number, proceeds: number,
): DisposalResult {
  const accumulated = round2(Math.min(Math.max(accumulatedDepreciation, 0), round2(a.cost)));
  const bookValue = round2(round2(a.cost) - accumulated);
  const proc = round2(Math.max(proceeds, 0));
  return { accumulated, bookValue, proceeds: proc, gainLoss: round2(proc - bookValue) };
}

export interface AssetAccounts {
  asset: string;                // حساب الأصل
  accumulated: string;          // مجمع الإهلاك
  expense: string;              // مصروف الإهلاك
  payableOrCash: string;        // مورد/بنك/نقدية عند الشراء، وبنك/نقدية عند البيع
  vatInput?: string;            // ضريبة مدخلات عند الشراء إن وُجدت
  gain?: string;                // ربح استبعاد
  loss?: string;                // خسارة استبعاد
}

const line = (account_id: string, debit: number, credit: number): JournalLineInput =>
  ({ account_id, debit: round2(debit), credit: round2(credit) });
const nonZero = (lines: JournalLineInput[]) => lines.filter((l) => l.debit > 0 || l.credit > 0);

/** قيد الشراء: مدين أصل (+ ضريبة مدخلات) / دائن مورد أو بنك بالإجمالي. */
export function purchaseJournalLines(cost: number, vat: number, acc: AssetAccounts): JournalLineInput[] {
  const lines = [line(acc.asset, cost, 0)];
  if (vat > 0 && acc.vatInput) lines.push(line(acc.vatInput, vat, 0));
  lines.push(line(acc.payableOrCash, 0, round2(cost) + (vat > 0 && acc.vatInput ? round2(vat) : 0)));
  return nonZero(lines);
}

/** قيد الإهلاك الشهري: مدين مصروف إهلاك / دائن مجمع الإهلاك. */
export function depreciationJournalLines(amount: number, acc: AssetAccounts): JournalLineInput[] {
  if (!(amount > 0)) return [];
  return [line(acc.expense, amount, 0), line(acc.accumulated, 0, amount)];
}

/**
 * قيد الاستبعاد: مدين مجمع الإهلاك والمتحصلات وخسارة إن وُجدت /
 * دائن الأصل بالتكلفة وربح إن وُجد. الإتلاف متحصلاته صفر فخسارته
 * كامل القيمة الدفترية.
 */
export function disposalJournalLines(
  cost: number, result: DisposalResult, acc: AssetAccounts,
): JournalLineInput[] {
  const lines = [
    line(acc.accumulated, result.accumulated, 0),
    line(acc.payableOrCash, result.proceeds, 0),
  ];
  if (result.gainLoss < 0 && acc.loss) lines.push(line(acc.loss, -result.gainLoss, 0));
  lines.push(line(acc.asset, 0, cost));
  if (result.gainLoss > 0 && acc.gain) lines.push(line(acc.gain, 0, result.gainLoss));
  return nonZero(lines);
}

/** أخطاء تحقق أصل قبل الحفظ؛ مصفوفة فارغة تعني أصلاً سليماً. */
export function validateAsset(a: FixedAssetInput & { name?: string }): string[] {
  const errors: string[] = [];
  if (a.name !== undefined && !a.name.trim()) errors.push("اكتب اسم الأصل");
  if (!(Number(a.cost) > 0)) errors.push("تكلفة الأصل يجب أن تكون أكبر من صفر");
  if ((Number(a.salvageValue) || 0) < 0) errors.push("القيمة التخريدية لا تكون سالبة");
  if ((Number(a.salvageValue) || 0) >= Number(a.cost)) errors.push("القيمة التخريدية يجب أن تكون أقل من التكلفة");
  if (!(Number(a.usefulLifeYears) > 0)) errors.push("العمر الإنتاجي يجب أن يكون أكبر من صفر");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.acquisitionDate || "")) errors.push("حدد تاريخ اقتناء الأصل");
  if (a.method === "declining_balance" && (Number(a.decliningRatePercent) || 0) > 100)
    errors.push("معدل الإهلاك المتناقص لا يتجاوز 100%");
  return errors;
}

export interface AssetTotals {
  count: number; activeCount: number; totalCost: number;
  totalAccumulated: number; totalBookValue: number;
}

/** مجاميع سجل الأصول من التكلفة والمجمع المسجل لكل أصل. */
export function assetTotals(
  assets: { cost: number; accumulated_depreciation: number; status: string }[],
): AssetTotals {
  const active = assets.filter((a) => a.status === "active" || a.status === "fully_depreciated");
  return {
    count: assets.length,
    activeCount: active.length,
    totalCost: round2(active.reduce((s, a) => s + (Number(a.cost) || 0), 0)),
    totalAccumulated: round2(active.reduce((s, a) => s + (Number(a.accumulated_depreciation) || 0), 0)),
    totalBookValue: round2(active.reduce(
      (s, a) => s + (Number(a.cost) || 0) - (Number(a.accumulated_depreciation) || 0), 0)),
  };
}
