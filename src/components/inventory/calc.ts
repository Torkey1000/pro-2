/* منطق مخزون نقي: أرصدة لكل منتج/مستودع من سجل الحركات، تقييم بالمتوسط
   المرجح (WAC) على مستوى المنتج، تنبيه حد أدنى، وقيود المخزون/التكلفة.
   لا يعتمد على الواجهة أو القاعدة حتى يُختبر مستقلاً. */
import type { JournalLineInput } from "../accounting/ledger/calc.ts";

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;
export const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;

export type MovementKind = "in" | "out" | "transfer_out" | "transfer_in" | "adjustment";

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
