/* منطق مخزون نقي: أرصدة لكل منتج/مستودع من سجل الحركات، تقييم بالمتوسط
   المرجح (WAC) على مستوى المنتج، تنبيه حد أدنى، وقيود المخزون/التكلفة.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import type { JournalLineInput } from "../accounting/ledger/calc.ts";

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;
export const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;

export type MovementKind = "in" | "out" | "transfer_out" | "transfer_in" | "adjustment";

/** اليوم بتوقيت Asia/Riyadh بصيغة YYYY-MM-DD (لا UTC: بعد منتصف الليل
 *  بالرياض كان التاريخ الافتراضي يظهر يوماً سابقاً). */
export function riyadhToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA-u-nu-latn", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** مزامنة الاسم القديم: جدول products الحي فيه عمود name NOT NULL من
 *  مخطط أقدم لا تعبئه الواجهة، فيُكتب دائماً مساوياً name_ar إنشاءً وتعديلاً. */
export const syncProductName = (nameAr: string) => ({ name: nameAr, name_ar: nameAr });

export interface AccountLike {
  id: string; account_number: string; name_ar: string;
  account_type: string; is_postable: boolean; is_active: boolean;
}
const postableOf = (accounts: AccountLike[], type: string) =>
  accounts.filter((a) => a.is_postable && a.is_active && a.account_type === type);
const byNumbers = (list: AccountLike[], numbers: string[]) => {
  for (const n of numbers) {
    const hit = list.find((a) => a.account_number === n);
    if (hit) return hit.id;
  }
  return "";
};

/**
 * حساب المخزون الافتراضي: الاسم أولاً («مخزون» في أصل قابل للترحيل)، ثم
 * الأرقام بأولوية 1130 (حساب المخزون في الدليل الحي) قبل 1140/1150.
 * لا رجوع لـ«أول أصل» حتى لا يُلتقط حساب خاطئ بصمت؛ الفراغ يجبر الاختيار.
 */
export function pickInventoryAccount(accounts: AccountLike[]): string {
  const assets = postableOf(accounts, "asset");
  return assets.find((a) => a.name_ar.includes("مخزون"))?.id
    ?? byNumbers(assets, ["1130", "1140", "1150"]);
}

/**
 * حساب تكلفة البضاعة الافتراضي: «تكلفة البضاعة/المبيعات» بالاسم أولاً،
 * مع استبعاد حسابات الرواتب والأجور صراحة (5110 رواتب في الدليل الحي
 * وكان يُلتقط افتراضياً)، ثم 5100 إن وُجد قابلاً للترحيل وغير رواتب.
 */
export function pickCogsAccount(accounts: AccountLike[]): string {
  const expenses = postableOf(accounts, "expense")
    .filter((a) => !/رواتب|أجور|مرتبات/.test(a.name_ar));
  return expenses.find((a) => a.name_ar.includes("تكلفة البضاعة")
      || a.name_ar.includes("تكلفة المبيعات"))?.id
    ?? expenses.find((a) => a.name_ar.includes("تكلفة"))?.id
    ?? byNumbers(expenses, ["5100"]);
}

/** حساب تسوية الجرد الافتراضي: بالاسم فقط (تسوية/جرد)، لا «أي مصروف». */
export function pickAdjustmentAccount(accounts: AccountLike[]): string {
  const expenses = postableOf(accounts, "expense")
    .filter((a) => !/رواتب|أجور|مرتبات/.test(a.name_ar));
  return expenses.find((a) => a.name_ar.includes("تسوية") || a.name_ar.includes("جرد"))?.id
    ?? byNumbers(expenses, ["5190"]);
}

export interface Movement {
  product_id: string;
  warehouse_id: string;
  kind: MovementKind;
  quantity: number;   // موجبة دائماً إلا adjustment فموقعة
  unit_cost: number;  // تكلفة الوحدة عند الحركة
  movement_date: string;
  created_at?: string;
}

/** أثر الحركة على كمية مستودعها: دخول/تحويل وارد موجب، خروج/تحويل صادر سالب، تسوية كما هي. */
export function signedQty(m: Pick<Movement, "kind" | "quantity">): number {
  const q = Number(m.quantity) || 0;
  if (m.kind === "out" || m.kind === "transfer_out") return -Math.abs(q);
  if (m.kind === "adjustment") return q;
  return Math.abs(q);
}

export interface ProductStock {
  product_id: string;
  quantity: number;                 // إجمالي كل المستودعات
  avgCost: number;                  // المتوسط المرجح الحالي
  value: number;                    // quantity × avgCost
  byWarehouse: Map<string, number>;
}

/**
 * إعادة تشغيل الحركات زمنياً: الدخول (والتسوية الموجبة) يحدّث المتوسط المرجح،
 * والخروج (والتسوية السالبة) يخرج بالمتوسط الحالي دون تغييره، والتحويل لا يغيّر
 * الإجمالي ولا المتوسط. عند نفاد الكمية يبقى آخر متوسط مرجعاً للتكلفة.
 */
export function stockByProduct(movements: Movement[]): Map<string, ProductStock> {
  const sorted = [...movements].sort((a, b) =>
    (a.movement_date + (a.created_at ?? "")).localeCompare(b.movement_date + (b.created_at ?? "")));
  const map = new Map<string, ProductStock>();
  const get = (id: string) => {
    let s = map.get(id);
    if (!s) { s = { product_id: id, quantity: 0, avgCost: 0, value: 0, byWarehouse: new Map() }; map.set(id, s); }
    return s;
  };
  for (const m of sorted) {
    const s = get(m.product_id);
    const delta = signedQty(m);
    const isInflow = m.kind === "in" || (m.kind === "adjustment" && delta > 0);
    if (isInflow && delta > 0) {
      const cost = Number(m.unit_cost) || s.avgCost;
      const newQty = s.quantity + delta;
      s.avgCost = newQty > 0 ? round4((s.quantity * s.avgCost + delta * cost) / newQty) : cost;
    }
    s.quantity = round3(s.quantity + delta);
    s.byWarehouse.set(m.warehouse_id, round3((s.byWarehouse.get(m.warehouse_id) ?? 0) + delta));
  }
  for (const s of map.values()) s.value = round2(Math.max(0, s.quantity) * s.avgCost);
  return map;
}

export interface ProductLike {
  id: string;
  min_stock: number;
  is_stock_tracked: boolean;
  is_active: boolean;
}

/** تنبيه حد أدنى: منتج متتبَّع نشط حدّه > 0 وكميته الإجمالية عند الحد أو دونه. */
export function lowStock<T extends ProductLike>(products: T[], stock: Map<string, ProductStock>): T[] {
  return products.filter((p) =>
    p.is_active && p.is_stock_tracked && Number(p.min_stock) > 0
    && (stock.get(p.id)?.quantity ?? 0) <= Number(p.min_stock));
}

export const warehouseQty = (stock: Map<string, ProductStock>, productId: string, warehouseId: string) =>
  stock.get(productId)?.byWarehouse.get(warehouseId) ?? 0;

/** تحقق خروج/تحويل: كمية موجبة ولا تتجاوز رصيد المستودع المصدر. */
export function validateOutflow(available: number, quantity: number): string | null {
  if (!(quantity > 0)) return "الكمية يجب أن تكون أكبر من صفر";
  if (round3(quantity) > round3(available)) return "الكمية تتجاوز رصيد المستودع المتاح {0}";
  return null;
}

/** تكلفة خروج بالمتوسط المرجح الحالي. */
export const outflowCost = (stock: Map<string, ProductStock>, productId: string, quantity: number) =>
  round2((stock.get(productId)?.avgCost ?? 0) * (Number(quantity) || 0));

/** قيد تكلفة مبيعات: مدين تكلفة البضاعة المباعة / دائن المخزون. */
export function cogsJournalLines(amount: number, cogsAccountId: string, inventoryAccountId: string, project_id?: string | null): JournalLineInput[] {
  const amt = round2(amount);
  if (!(amt > 0)) return [];
  return [
    { account_id: cogsAccountId, debit: amt, credit: 0, project_id: project_id ?? null },
    { account_id: inventoryAccountId, debit: 0, credit: amt, project_id: project_id ?? null },
  ];
}

/** قيد دخول مخزون (استلام/مشتريات مباشرة): مدين المخزون / دائن الطرف المقابل (GRNI أو ذمم). */
export function stockInJournalLines(amount: number, inventoryAccountId: string, counterAccountId: string, project_id?: string | null): JournalLineInput[] {
  const amt = round2(amount);
  if (!(amt > 0)) return [];
  return [
    { account_id: inventoryAccountId, debit: amt, credit: 0, project_id: project_id ?? null },
    { account_id: counterAccountId, debit: 0, credit: amt, project_id: project_id ?? null },
  ];
}

/** قيد تسوية جرد: نقص مدين مصروف تسوية/دائن مخزون، وزيادة العكس. */
export function adjustmentJournalLines(deltaQty: number, unitCost: number, inventoryAccountId: string, adjustmentAccountId: string): JournalLineInput[] {
  const amt = round2(Math.abs(Number(deltaQty) || 0) * (Number(unitCost) || 0));
  if (!(amt > 0) || deltaQty === 0) return [];
  return deltaQty < 0
    ? [
        { account_id: adjustmentAccountId, debit: amt, credit: 0 },
        { account_id: inventoryAccountId, debit: 0, credit: amt },
      ]
    : [
        { account_id: inventoryAccountId, debit: amt, credit: 0 },
        { account_id: adjustmentAccountId, debit: 0, credit: amt },
      ];
}
