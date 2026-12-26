/* منطق محاسبي نقي: توازن القيود، القيد العكسي، أرصدة الحسابات، ميزان المراجعة.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */

export interface Account {
  id: string;
  account_number: string;
  name_ar: string;
  account_type: "asset" | "liability" | "equity" | "revenue" | "expense";
  parent_account_id: string | null;
  is_postable: boolean;
  is_active: boolean;
}

export interface JournalLineInput {
  account_id: string;
  debit: number;
  credit: number;
  cost_center?: string | null;
  project_id?: string | null;
  line_description?: string | null;
}

export interface JournalEntry {
  id: string;
  entry_no: number;
  entry_date: string;
  description: string;
  status: "draft" | "posted" | "reversed";
  document_ref: string | null;
  reversal_of: string | null;
}

export interface JournalLine extends JournalLineInput {
  id: string;
  entry_id: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function entryTotals(lines: JournalLineInput[]) {
  return {
    debit: round2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0)),
    credit: round2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0)),
  };
}

/** أخطاء تحقق القيد قبل الحفظ/الترحيل؛ مصفوفة فارغة تعني قيداً سليماً متوازناً. */
export function validateEntry(lines: JournalLineInput[], accounts: Account[]): string[] {
  const errors: string[] = [];
  if (lines.length < 2) errors.push("القيد يحتاج بندين على الأقل");
  const byId = new Map(accounts.map((a) => [a.id, a]));
  lines.forEach((l, i) => {
    const d = Number(l.debit) || 0;
    const c = Number(l.credit) || 0;
    if (!l.account_id) errors.push(`البند ${i + 1}: اختر الحساب`);
    else {
      const acc = byId.get(l.account_id);
      if (!acc) errors.push(`البند ${i + 1}: حساب غير معروف`);
      else if (!acc.is_postable || !acc.is_active)
        errors.push(`البند ${i + 1}: الحساب «${acc.name_ar}» غير قابل للترحيل أو غير نشط`);
    }
    if (d < 0 || c < 0) errors.push(`البند ${i + 1}: المبلغ لا يكون سالباً`);
    if (d > 0 && c > 0) errors.push(`البند ${i + 1}: لا مدين ودائن معاً`);
    if (d === 0 && c === 0) errors.push(`البند ${i + 1}: مبلغ صفري`);
  });
  const { debit, credit } = entryTotals(lines);
  if (debit !== credit) errors.push(`قيد غير متوازن: مدين ${debit} ودائن ${credit}`);
  if (debit === 0) errors.push("إجمالي القيد صفر");
  return errors;
}

export const isBalanced = (lines: JournalLineInput[]) => {
  const { debit, credit } = entryTotals(lines);
  return debit > 0 && debit === credit;
};

/** بنود القيد العكسي: تبديل المدين والدائن في كل بند. */
export function reversalLines(lines: JournalLineInput[]): JournalLineInput[] {
  return lines.map((l) => ({
    ...l,
    debit: Number(l.credit) || 0,
    credit: Number(l.debit) || 0,
  }));
}

export interface AccountBalance {
  account: Account;
  debit: number;
  credit: number;
  /** رصيد طبيعي: موجب في اتجاه طبيعة الحساب (مدين للأصول والمصروفات، دائن لغيرها) */
  balance: number;
}

/** أرصدة الحسابات من بنود القيود المرحَّلة والمعكوسة فقط (المسودات لا تؤثر). */
export function accountBalances(
  accounts: Account[],
  entries: JournalEntry[],
  lines: JournalLine[],
): AccountBalance[] {
  const effective = new Set(
    entries.filter((e) => e.status === "posted" || e.status === "reversed").map((e) => e.id),
  );
  const sums = new Map<string, { debit: number; credit: number }>();
  for (const l of lines) {
    if (!effective.has(l.entry_id)) continue;
    const s = sums.get(l.account_id) ?? { debit: 0, credit: 0 };
    s.debit = round2(s.debit + (Number(l.debit) || 0));
    s.credit = round2(s.credit + (Number(l.credit) || 0));
    sums.set(l.account_id, s);
  }
  return accounts
    .filter((a) => sums.has(a.id))
    .map((account) => {
      const { debit, credit } = sums.get(account.id)!;
      const debitNature = account.account_type === "asset" || account.account_type === "expense";
      return {
        account,
        debit,
        credit,
        balance: round2(debitNature ? debit - credit : credit - debit),
      };
    })
    .sort((a, b) => a.account.account_number.localeCompare(b.account.account_number));
}

export interface TrialBalance {
  rows: AccountBalance[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

/** ميزان مراجعة: كل حساب برصيده في عموده الطبيعي، والمجموعان متساويان إن صحت القيود. */
export function trialBalance(
  accounts: Account[],
  entries: JournalEntry[],
  lines: JournalLine[],
): TrialBalance {
  const rows = accountBalances(accounts, entries, lines).filter(
    (r) => r.debit !== 0 || r.credit !== 0,
  );
  const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
  return { rows, totalDebit, totalCredit, balanced: totalDebit === totalCredit };
}

export interface LedgerFinancialSummary {
  total_income: number;
  total_expenses: number;
  net_profit: number;
  profit_margin: number;
}

/** مؤشرات اللوحة المالية من الدفاتر المزدوجة فقط: إيرادات ومصروفات القيود المرحَّلة/المعكوسة. */
export function financialSummaryFromLedger(
  accounts: Account[],
  entries: JournalEntry[],
  lines: JournalLine[],
): LedgerFinancialSummary {
  const balances = accountBalances(accounts, entries, lines);
  const total_income = round2(
    balances.filter((b) => b.account.account_type === "revenue").reduce((sum, b) => sum + b.balance, 0),
  );
  const total_expenses = round2(
    balances.filter((b) => b.account.account_type === "expense").reduce((sum, b) => sum + b.balance, 0),
  );
  const net_profit = round2(total_income - total_expenses);
  return {
    total_income,
    total_expenses,
    net_profit,
    profit_margin: total_income > 0 ? round2((net_profit / total_income) * 100) : 0,
  };
}
