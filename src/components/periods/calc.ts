/* منطق إقفال فترات نقي — مرحلة 6: فترة مفتوحة/مقفلة تمنع قيوداً مرحلة
   بتاريخ داخلها، تقرير فترة من الدفاتر، وإقفال سنوي اختياري يُصفّي
   الإيرادات والمصروفات إلى الأرباح المحتجزة.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import { round2 } from "../finance/calc.ts";
import {
  accountBalances, type Account, type JournalEntry, type JournalLine,
  type JournalLineInput,
} from "../accounting/ledger/calc.ts";

export type PeriodStatus = "open" | "locked";

export interface AccountingPeriod {
  id?: string;
  name: string;
  start_date: string;           // YYYY-MM-DD شامل
  end_date: string;             // YYYY-MM-DD شامل
  status: PeriodStatus | string;
}

export const dateInPeriod = (date: string, p: AccountingPeriod) =>
  date >= p.start_date && date <= p.end_date;

/** الفترة المقفلة التي يقع التاريخ فيها، أو null إن كان الترحيل مسموحاً. */
export function lockedPeriodFor(date: string, periods: AccountingPeriod[]): AccountingPeriod | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  return periods.find((p) => p.status === "locked" && dateInPeriod(date, p)) ?? null;
}

export const isDateLocked = (date: string, periods: AccountingPeriod[]) =>
  lockedPeriodFor(date, periods) !== null;

/** رسالة منع الترحيل في فترة مقفلة (مفتاح ترجمة بمتغيرات). */
export function lockedPeriodMessage(date: string, periods: AccountingPeriod[]): string | null {
  const p = lockedPeriodFor(date, periods);
  return p
    ? `الفترة «${p.name}» (${p.start_date} إلى ${p.end_date}) مقفلة؛ لا يُرحَّل قيد بتاريخ ${date} فيها`
    : null;
}

/** أخطاء تحقق فترة جديدة: ترتيب التواريخ وعدم التداخل مع فترة قائمة. */
export function validatePeriod(
  candidate: AccountingPeriod, existing: AccountingPeriod[],
): string[] {
  const errors: string[] = [];
  if (!candidate.name.trim()) errors.push("اكتب اسم الفترة");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate.start_date || "")) errors.push("حدد تاريخ بداية الفترة");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate.end_date || "")) errors.push("حدد تاريخ نهاية الفترة");
  if (errors.length) return errors;
  if (candidate.end_date < candidate.start_date)
    errors.push("نهاية الفترة قبل بدايتها");
  const overlap = existing.find((p) => p.id !== candidate.id
    && candidate.start_date <= p.end_date && p.start_date <= candidate.end_date);
  if (overlap) errors.push(`تتداخل مع فترة «${overlap.name}» القائمة`);
  return errors;
}

/** حدود شهر كامل لفترة شهرية جاهزة. */
export function monthPeriod(year: number, month: number): AccountingPeriod {
  const mm = String(month).padStart(2, "0");
  const last = new Date(year, month, 0).getDate();
  return {
    name: `${year}/${mm}`,
    start_date: `${year}-${mm}-01`,
    end_date: `${year}-${mm}-${String(last).padStart(2, "0")}`,
    status: "open",
  };
}

export interface PeriodReport {
  entryCount: number;           // قيود مرحلة/معكوسة داخل الفترة
  draftCount: number;
  totalDebit: number;
  totalCredit: number;
  revenue: number;              // صافي إيرادات الفترة (دائن − مدين)
  expenses: number;             // صافي مصروفات الفترة (مدين − دائن)
  netProfit: number;
  rows: { account: Account; debit: number; credit: number; balance: number }[];
}

/**
 * تقرير فترة من الدفاتر: أرصدة حركة الفترة فقط (قيود مرحلة أو معكوسة
 * بتاريخ داخلها)، وإيراداتها ومصروفاتها وصافيها.
 */
export function periodReport(
  accounts: Account[], entries: JournalEntry[], lines: JournalLine[],
  startDate: string, endDate: string,
): PeriodReport {
  const inRange = entries.filter((e) => e.entry_date >= startDate && e.entry_date <= endDate);
  const effective = inRange.filter((e) => e.status === "posted" || e.status === "reversed");
  const rows = accountBalances(accounts, effective, lines);
  const sumType = (type: string) => round2(rows
    .filter((r) => r.account.account_type === type)
    .reduce((s, r) => s + r.balance, 0));
  const revenue = sumType("revenue");
  const expenses = sumType("expense");
  return {
    entryCount: effective.length,
    draftCount: inRange.filter((e) => e.status === "draft").length,
    totalDebit: round2(rows.reduce((s, r) => s + r.debit, 0)),
    totalCredit: round2(rows.reduce((s, r) => s + r.credit, 0)),
    revenue, expenses,
    netProfit: round2(revenue - expenses),
    rows,
  };
}

export interface AnnualClosing {
  revenue: number;
  expenses: number;
  netProfit: number;            // موجب ربح يزيد المحتجزة، سالب خسارة تنقصها
  lines: JournalLineInput[];    // قيد الإقفال متوازناً (فارغ إن لا حركة)
}

/**
 * إقفال سنوي اختياري: تصفير كل حساب إيراد ومصروف بحركته في السنة
 * (بعكس رصيده الفعلي مديناً كان أو دائناً) والفرق إلى الأرباح المحتجزة.
 * ربح: دائن محتجزة؛ خسارة: مدين محتجزة.
 */
export function annualClosing(
  accounts: Account[], entries: JournalEntry[], lines: JournalLine[],
  year: number, retainedEarningsAccountId: string,
): AnnualClosing {
  const report = periodReport(accounts, entries, lines, `${year}-01-01`, `${year}-12-31`);
  const closing: JournalLineInput[] = [];
  for (const row of report.rows) {
    if (row.account.account_type !== "revenue" && row.account.account_type !== "expense") continue;
    const net = round2(row.debit - row.credit); // موجب رصيد مدين
    if (net > 0) closing.push({ account_id: row.account.id, debit: 0, credit: net });
    else if (net < 0) closing.push({ account_id: row.account.id, debit: -net, credit: 0 });
  }
  if (closing.length && retainedEarningsAccountId) {
    if (report.netProfit > 0)
      closing.push({ account_id: retainedEarningsAccountId, debit: 0, credit: report.netProfit });
    else if (report.netProfit < 0)
      closing.push({ account_id: retainedEarningsAccountId, debit: -report.netProfit, credit: 0 });
  }
  return {
    revenue: report.revenue, expenses: report.expenses,
    netProfit: report.netProfit, lines: closing,
  };
}
