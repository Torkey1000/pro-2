/* خريطة حسابات افتراضية بالمعنى لا بالرقم (مرحلة 3).
   كل منشأة تربط «الدور» المحاسبي (نقدية/ذمم/مخزون/ضريبة…) بحسابها
   في عمود chart_of_accounts.account_role، فلا يهم اختلاف الترقيم بين
   شجرة عين الحية والشجرة المزروعة لدايموند ليفل.
   الحل بلا رجوع صامت: ربط صريح أولاً، ثم مطابقة اسم لا لبس فيها
   (مرشح واحد فقط ضمن النوع الصحيح)، وإلا فراغ صريح يجبر الاختيار
   من منتقي مصفى أو الربط من خريطة الحسابات. لا رقم حساب ولا
   «أول حساب من النوع» في أي مسار. منطق نقي قابل للاختبار. */
import type { Account, JournalLineInput } from "../components/accounting/ledger/calc.ts";

export type AccountRole =
  | "cash" | "bank" | "card_clearing" | "receivables" | "inventory"
  | "vat_input" | "prepaid" | "fixed_assets" | "accumulated_depreciation"
  | "payables" | "grni" | "vat_payable" | "salaries_payable"
  | "gosi_payable" | "deductions_payable" | "eos_payable" | "zakat_payable"
  | "capital" | "retained_earnings" | "owner_drawings"
  | "service_revenue" | "sales_revenue" | "other_income" | "gain_disposal"
  | "cogs" | "purchase_expense" | "salaries_expense" | "gosi_expense"
  | "depreciation_expense" | "inventory_adjustment" | "loss_disposal"
  | "other_expense";

export interface RoleMeta {
  label: string;
  types: Account["account_type"][];
  /** أنماط اسم (عربي/إنجليزي) للمطابقة غير الملتبسة والاقتراح فقط. */
  patterns: string[];
  /** أنماط تستبعد الحساب من هذا الدور ولو طابق نمطاً. */
  exclude?: string[];
}

export const ACCOUNT_ROLES: Record<AccountRole, RoleMeta> = {
  cash: { label: "النقدية بالخزنة", types: ["asset"], patterns: ["النقدية", "نقدية بالخزنة", "الخزنة", "الصندوق", "cash"], exclude: ["بنك", "شبكة"] },
  bank: { label: "البنك", types: ["asset"], patterns: ["البنك", "حساب بنكي", "bank"], exclude: ["شبكة", "مستحقة"] },
  card_clearing: { label: "شبكة الدفع المستحقة", types: ["asset"], patterns: ["شبكة الدفع", "شبكة", "card clearing"], exclude: [] },
  receivables: { label: "العملاء والذمم المدينة", types: ["asset"], patterns: ["ذمم مدينة", "العملاء", "مدينون", "receivable"], exclude: ["مورد", "دائنة"] },
  inventory: { label: "المخزون", types: ["asset"], patterns: ["مخزون", "inventory"], exclude: ["تسوية", "جرد"] },
  vat_input: { label: "ضريبة القيمة المضافة المدخلات", types: ["asset"], patterns: ["ضريبة مدخلات", "المدخلات", "vat input"], exclude: ["مستحقة", "مخرجات"] },
  prepaid: { label: "مصروفات مدفوعة مقدماً", types: ["asset"], patterns: ["مدفوعة مقدم", "مقدماً", "prepaid"] },
  fixed_assets: { label: "الأصول الثابتة والمعدات", types: ["asset"], patterns: ["معدات", "أصول ثابتة", "اثاث", "أثاث", "سيارات", "equipment"], exclude: ["مجمع", "إهلاك"] },
  accumulated_depreciation: { label: "مجمع الإهلاك", types: ["asset"], patterns: ["مجمع الإهلاك", "مجمع إهلاك", "إهلاك متراكم", "accumulated depreciation"] },
  payables: { label: "الموردون والذمم الدائنة", types: ["liability"], patterns: ["موردون", "ذمم دائنة", "دائنون", "payable"], exclude: ["رواتب", "ضريبة", "تأمينات", "بضاعة مستلمة", "خصومات", "نهاية الخدمة", "زكاة"] },
  grni: { label: "بضاعة مستلمة غير مفوترة", types: ["liability"], patterns: ["بضاعة مستلمة", "غير مفوترة", "grni", "goods received"] },
  vat_payable: { label: "ضريبة القيمة المضافة المستحقة", types: ["liability"], patterns: ["ضريبة القيمة المضافة المستحقة", "ضريبة مستحقة", "vat payable"], exclude: ["مدخلات"] },
  salaries_payable: { label: "رواتب مستحقة", types: ["liability"], patterns: ["رواتب مستحقة", "مستحقات موظفين", "salaries payable"], exclude: ["تأمينات", "خصومات"] },
  gosi_payable: { label: "تأمينات اجتماعية مستحقة", types: ["liability"], patterns: ["تأمينات اجتماعية مستحقة", "تأمينات مستحقة", "gosi payable"], exclude: ["مصروف"] },
  deductions_payable: { label: "خصومات واستقطاعات مستحقة", types: ["liability"], patterns: ["خصومات", "استقطاعات", "deductions"] },
  eos_payable: { label: "مخصص مكافأة نهاية الخدمة", types: ["liability"], patterns: ["نهاية الخدمة", "end of service"] },
  zakat_payable: { label: "زكاة مستحقة", types: ["liability"], patterns: ["زكاة مستحقة", "zakat payable"] },
  capital: { label: "رأس المال", types: ["equity"], patterns: ["رأس المال", "capital"], exclude: ["مسحوبات"] },
  retained_earnings: { label: "الأرباح المحتجزة", types: ["equity"], patterns: ["أرباح محتجزة", "أرباح مبقاة", "retained"] },
  owner_drawings: { label: "مسحوبات المالك", types: ["equity"], patterns: ["مسحوبات", "drawings"] },
  service_revenue: { label: "إيرادات الخدمات", types: ["revenue"], patterns: ["إيرادات الخدمات", "إيراد خدمات", "service revenue"], exclude: ["مبيعات", "أخرى", "استبعاد"] },
  sales_revenue: { label: "إيرادات المبيعات", types: ["revenue"], patterns: ["إيرادات المبيعات", "مبيعات", "sales revenue"], exclude: ["خدمات", "تكلفة"] },
  other_income: { label: "إيرادات أخرى", types: ["revenue"], patterns: ["إيرادات أخرى", "other income"], exclude: ["استبعاد"] },
  gain_disposal: { label: "أرباح استبعاد أصول", types: ["revenue"], patterns: ["أرباح استبعاد", "أرباح بيع أصول", "gain"] },
  cogs: { label: "تكلفة المبيعات", types: ["expense"], patterns: ["تكلفة البضاعة المباعة", "تكلفة المبيعات", "تكلفة بضاعة", "cost of sales", "cogs"], exclude: ["رواتب", "أجور"] },
  purchase_expense: { label: "مصروف المشتريات", types: ["expense"], patterns: ["مصروف مشتريات", "مصروفات مشتريات", "مشتريات", "purchase expense"], exclude: ["تكلفة", "رواتب"] },
  salaries_expense: { label: "الرواتب والأجور", types: ["expense"], patterns: ["رواتب وأجور", "الرواتب والأجور", "رواتب", "أجور", "salaries"], exclude: ["مستحقة", "تأمينات"] },
  gosi_expense: { label: "مصروف التأمينات الاجتماعية", types: ["expense"], patterns: ["مصروف التأمينات", "تأمينات اجتماعية", "gosi expense"], exclude: ["مستحقة"] },
  depreciation_expense: { label: "مصروف الإهلاك", types: ["expense"], patterns: ["مصروف الإهلاك", "إهلاك", "depreciation expense"], exclude: ["مجمع"] },
  inventory_adjustment: { label: "تسوية الجرد", types: ["expense"], patterns: ["تسوية جرد", "تسوية مخزون", "فروقات جرد", "inventory adjustment"] },
  loss_disposal: { label: "خسائر استبعاد أصول", types: ["expense"], patterns: ["خسائر استبعاد", "خسائر بيع أصول", "loss"] },
  other_expense: { label: "مصروفات أخرى", types: ["expense"], patterns: ["مصروفات أخرى", "other expense"], exclude: ["استبعاد"] },
};

export const ROLE_KEYS = Object.keys(ACCOUNT_ROLES) as AccountRole[];
export const isAccountRole = (v: unknown): v is AccountRole =>
  typeof v === "string" && v in ACCOUNT_ROLES;

/** تطبيع اسم للمقارنة: همزات وتاء مربوطة وتشكيل، بلا مساس بالمعروض. */
export function normalizeName(s: string): string {
  return (s ?? "")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .toLowerCase().trim();
}

const postable = (a: Account) => a.is_postable && a.is_active;
const nameOf = (a: Account) => normalizeName(`${a.name_ar ?? ""} ${a.account_name ?? ""}`);

function matchesRole(a: Account, role: AccountRole): boolean {
  const meta = ACCOUNT_ROLES[role];
  if (!postable(a) || !meta.types.includes(a.account_type)) return false;
  const name = nameOf(a);
  if ((meta.exclude ?? []).some((x) => name.includes(normalizeName(x)))) return false;
  return meta.patterns.some((p) => name.includes(normalizeName(p)));
}

export type RoleResolution =
  | { accountId: string; source: "explicit" | "name"; reason: null }
  | { accountId: ""; source: null; reason: "unmapped" | "ambiguous" | "inactive" | "duplicate" };

/**
 * حل دور لحساب منشأة واحدة (القائمة يجب أن تكون حسابات المنشأة الحالية).
 * صريح (account_role) أولاً؛ تكراره أو تعطيله خطأ صريح لا تخمين.
 * بلا ربط: مطابقة اسم وحيدة فقط، والالتباس أو الغياب = فراغ مع سبب.
 */
export function resolveRole(accounts: Account[], role: AccountRole): RoleResolution {
  const explicit = accounts.filter((a) => a.account_role === role);
  if (explicit.length > 1) return { accountId: "", source: null, reason: "duplicate" };
  if (explicit.length === 1) {
    return postable(explicit[0])
      ? { accountId: explicit[0].id, source: "explicit", reason: null }
      : { accountId: "", source: null, reason: "inactive" };
  }
  const candidates = accounts.filter((a) => matchesRole(a, role));
  if (candidates.length === 1) return { accountId: candidates[0].id, source: "name", reason: null };
  return { accountId: "", source: null, reason: candidates.length ? "ambiguous" : "unmapped" };
}

/** الحساب الافتراضي لدور، أو "" صريحة عند غياب ربط لا لبس فيه. */
export const defaultAccount = (accounts: Account[], role: AccountRole): string =>
  resolveRole(accounts, role).accountId;

/** أول دور متاح من قائمة أدوار مرتبة قصداً (مثلاً إيراد خدمات ثم مبيعات). */
export function defaultAccountOf(accounts: Account[], roles: AccountRole[]): string {
  for (const role of roles) {
    const id = defaultAccount(accounts, role);
    if (id) return id;
  }
  return "";
}

/**
 * خيارات منتقي مصفاة: قابل للترحيل ونشط وضمن أنواع الدور فقط،
 * والمربوط صراحة بالدور أولاً. لا يعرض حسابات نوع آخر أبداً.
 */
export function selectorOptions(accounts: Account[], role: AccountRole): Account[] {
  const meta = ACCOUNT_ROLES[role];
  return accounts
    .filter((a) => postable(a) && meta.types.includes(a.account_type))
    .sort((x, y) =>
      Number(y.account_role === role) - Number(x.account_role === role)
      || x.account_number.localeCompare(y.account_number, "en", { numeric: true }));
}

/** خيارات منتقي بأنواع صريحة (حين يقبل الحقل أكثر من دور). */
export function selectorOptionsByType(
  accounts: Account[], types: Account["account_type"][],
): Account[] {
  return accounts
    .filter((a) => postable(a) && types.includes(a.account_type))
    .sort((x, y) => x.account_number.localeCompare(y.account_number, "en", { numeric: true }));
}

/** اقتراح دور لحساب من اسمه ونوعه (لشاشة الخريطة والبذر)، أو null. */
export function suggestRole(a: Account): AccountRole | null {
  if (!postable(a)) return null;
  const hits = ROLE_KEYS.filter((role) => matchesRole(a, role));
  return hits.length === 1 ? hits[0] : null;
}

/** أدوار لم تُحل بعد مع سببها، لتنبيه صريح بدل ترحيل خاطئ. */
export function unresolvedRoles(
  accounts: Account[], roles: AccountRole[] = ROLE_KEYS,
): { role: AccountRole; reason: string }[] {
  return roles.flatMap((role) => {
    const r = resolveRole(accounts, role);
    return r.accountId ? [] : [{ role, reason: r.reason ?? "unmapped" }];
  });
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface PurchaseSplit {
  /** خاضع للضريبة من بنود متتبعة مخزونياً: أصل مخزون لا مصروف. */
  trackedTaxable: number;
  /** خاضع من بنود غير متتبعة: مصروف/GRNI حسب المسار. */
  untrackedTaxable: number;
}

/**
 * تقسيم خاضع فاتورة مشتريات بين مخزون ومصروف من بنودها نفسها.
 * هذا منع ازدواج مصروف المشتريات: البند المتتبع يُرسمل مخزوناً عند
 * الشراء ثم تكلفة عند البيع، ولا يُحمَّل مصروفاً في المرتين.
 */
export function purchaseSplit(
  lines: { quantity: number; unit_price: number; discount_percent?: number; tracked: boolean }[],
  taxableTotal: number,
): PurchaseSplit {
  const lineTaxable = (l: (typeof lines)[number]) =>
    round2(round2((Number(l.quantity) || 0) * (Number(l.unit_price) || 0))
      * (1 - (Number(l.discount_percent) || 0) / 100));
  const tracked = round2(lines.filter((l) => l.tracked).reduce((s, l) => s + lineTaxable(l), 0));
  const total = round2(taxableTotal);
  const trackedTaxable = Math.min(tracked, total);
  return { trackedTaxable, untrackedTaxable: round2(total - trackedTaxable) };
}

/**
 * قيد فاتورة مشتريات مقسوم: مدين مخزون (متتبع) + مصروف/GRNI (غير
 * متتبع) + ضريبة مدخلات، دائن ذمم مورد. فارغ الحساب المطلوب = لا
 * بنود (المستدعي يوقف برسالة صريحة قبل الترحيل).
 */
export function purchaseJournalLines(
  totals: { taxable: number; vat: number; total: number },
  split: PurchaseSplit,
  acc: { inventory: string; expenseOrGrni: string; vatInput: string; payables: string },
  projectId?: string | null,
): JournalLineInput[] {
  const lines: JournalLineInput[] = [];
  if (split.trackedTaxable > 0)
    lines.push({ account_id: acc.inventory, debit: split.trackedTaxable, credit: 0, project_id: projectId ?? null });
  if (split.untrackedTaxable > 0)
    lines.push({ account_id: acc.expenseOrGrni, debit: split.untrackedTaxable, credit: 0, project_id: projectId ?? null });
  if (totals.vat > 0)
    lines.push({ account_id: acc.vatInput, debit: round2(totals.vat), credit: 0, project_id: projectId ?? null });
  lines.push({ account_id: acc.payables, debit: 0, credit: round2(totals.total), project_id: projectId ?? null });
  return lines.filter((l) => l.debit > 0 || l.credit > 0);
}

/** مفتاح منع تكرار لمحاولة واحدة: يُولد عند فتح النموذج ويبقى لإعادتها. */
export function newIdempotencyKey(prefix: string): string {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${id}`;
}

/** مفتاح حتمي لمصدر واحد لا يتكرر (إصدار فاتورة، قيد تكلفة…). */
export const sourceKey = (prefix: string, sourceId: string) => `${prefix}:${sourceId}`;
