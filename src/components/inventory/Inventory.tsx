import { useSearchParams } from "react-router-dom";
import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { callAtomic, db, fmt, insertJournal, isMissingTable, num, str, type Row } from "@/lib/ops";
import { defaultAccount, newIdempotencyKey, selectorOptions, type AccountRole } from "@/lib/accountRoles";
import { logAudit } from "@/lib/audit";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Account } from "../accounting/ledger/calc";
import {
  adjustmentJournalLines, lowStock, outflowCost, riyadhToday, stockByProduct,
  syncProductName, validateOutflow, warehouseQty, type Movement, type MovementKind,
} from "./calc";

const KIND_LABEL: Record<MovementKind, string> = {
  in: "دخول", out: "خروج", transfer_out: "تحويل صادر",
  transfer_in: "تحويل وارد", adjustment: "تسوية جرد",
};

export default function Inventory() {
  const tabParam = useSearchParams()[0].get("tab");
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<Row[]>([]);
  const [warehouses, setWarehouses] = useState<Row[]>([]);
  const [movements, setMovements] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const today = riyadhToday(); // يوم الرياض لا UTC

  const [editId, setEditId] = useState("");
  const [sku, setSku] = useState(""); const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState(""); const [category, setCategory] = useState("");
  const [unit, setUnit] = useState("قطعة");
  const [salePrice, setSalePrice] = useState(0); const [purchasePrice, setPurchasePrice] = useState(0);
  const [minStock, setMinStock] = useState(0); const [tracked, setTracked] = useState(true);
  const [invAcc, setInvAcc] = useState(""); const [cogsAcc, setCogsAcc] = useState("");

  const [whCode, setWhCode] = useState(""); const [whName, setWhName] = useState("");
  const [whLocation, setWhLocation] = useState("");

  const [mvKind, setMvKind] = useState<"in" | "out" | "transfer" | "adjustment">("in");
  const [mvProduct, setMvProduct] = useState(""); const [mvWarehouse, setMvWarehouse] = useState("");
  const [mvToWarehouse, setMvToWarehouse] = useState("");
  const [mvQty, setMvQty] = useState(0); const [mvCost, setMvCost] = useState(0);
  const [mvCounted, setMvCounted] = useState(0); const [mvDate, setMvDate] = useState(today);
  const [mvNotes, setMvNotes] = useState(""); const [adjAcc, setAdjAcc] = useState("");
  const [mvKey, setMvKey] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [pr, wh, mv, acc, comp] = await Promise.all([
      db.from("products").select("*").order("created_at", { ascending: true }),
      db.from("warehouses").select("*").order("created_at", { ascending: true }),
      db.from("stock_movements").select("*").order("movement_date", { ascending: true }),
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      fetchCurrentCompany(),
    ]);
    // كل مجموعة تُحدَّث إن نجح استعلامها وحده: فشل جزئي لا يصفّر الملخص
    // ولا يخفي منتجات/أرصدة ظاهرة (سبب اختفاء ملخص سابق بعد إنشاء مستودع).
    if (!pr.error) setProducts(pr.data ?? []);
    if (!wh.error) setWarehouses(wh.data ?? []);
    if (!mv.error) setMovements(mv.data ?? []);
    const firstError = pr.error || wh.error || mv.error;
    setMissing(!!firstError && isMissingTable(firstError)
      && !pr.data && !wh.data && !mv.data);
    setError(firstError && !isMissingTable(firstError) ? firstError.message : null);
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    // افتراضيات بالمعنى لكل منشأة؛ الغائب فارغ صريح لا أول حساب من النوع.
    setInvAcc((v) => v || defaultAccount(accounts, "inventory"));
    setCogsAcc((v) => v || defaultAccount(accounts, "cogs"));
    setAdjAcc((v) => v || defaultAccount(accounts, "inventory_adjustment"));
  }, [accounts]);

  const stock = useMemo(() => stockByProduct(movements.map((m) => ({
    product_id: str(m.product_id), warehouse_id: str(m.warehouse_id),
    kind: str(m.kind) as MovementKind, quantity: num(m.quantity),
    unit_cost: num(m.unit_cost), movement_date: str(m.movement_date),
    created_at: str(m.created_at),
  } satisfies Movement))), [movements]);
  const alerts = useMemo(() => lowStock(products.map((p) => ({
    id: str(p.id), min_stock: num(p.min_stock),
    is_stock_tracked: p.is_stock_tracked !== false, is_active: p.is_active !== false, row: p,
  })), stock), [products, stock]);
  const totalValue = useMemo(() =>
    [...stock.values()].reduce((s, x) => s + x.value, 0), [stock]);
  const productName = (id: string) => str(products.find((p) => str(p.id) === id)?.name_ar) || id;
  const warehouseName = (id: string) => str(warehouses.find((w) => str(w.id) === id)?.name) || id;

  const accountSelect = (value: string, set: (v: string) => void, label: string, role: AccountRole) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الحساب…")}</option>
        {selectorOptions(accounts, role).map((a) => <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>)}
      </select></div>
  );

  async function saveProduct() {
    if (!sku.trim() || !nameAr.trim()) {
      toast({ title: tr("اكتب رمز المنتج واسمه"), variant: "destructive" }); return;
    }
    setSaving(true);
    const body: Row = {
      // name القديم NOT NULL في القاعدة الحية: يُزامَن دائماً مع name_ar.
      company_id: company?.id ?? null, sku: sku.trim(), ...syncProductName(nameAr.trim()),
      name_en: nameEn.trim() || null, category: category.trim() || null,
      unit: unit.trim() || "قطعة", sale_price: salePrice, purchase_price: purchasePrice,
      min_stock: minStock, is_stock_tracked: tracked,
      inventory_account_id: invAcc || null, cogs_account_id: cogsAcc || null,
      updated_at: new Date().toISOString(),
    };
    const res = editId
      ? await db.from("products").update(body).eq("id", editId)
      : await db.from("products").insert(body).select("id").single();
    setSaving(false);
    if (res.error) {
      toast({ title: tr("فشل حفظ المنتج"), description: res.error.message, variant: "destructive" }); return;
    }
    await logAudit("المخزون", "products", editId ? "تعديل صنف" : "إنشاء صنف",
      `${sku.trim()} — ${nameAr.trim()}`);
    toast({ title: tr("حُفظ المنتج") });
    setEditId(""); setSku(""); setNameAr(""); setNameEn(""); setCategory("");
    setSalePrice(0); setPurchasePrice(0); setMinStock(0);
    await load();
  }

  function editProduct(p: Row) {
    setEditId(str(p.id)); setSku(str(p.sku)); setNameAr(str(p.name_ar) || str(p.name));
    setNameEn(str(p.name_en)); setCategory(str(p.category)); setUnit(str(p.unit) || "قطعة");
    setSalePrice(num(p.sale_price)); setPurchasePrice(num(p.purchase_price));
    setMinStock(num(p.min_stock)); setTracked(p.is_stock_tracked !== false);
    setInvAcc(str(p.inventory_account_id) || invAcc); setCogsAcc(str(p.cogs_account_id) || cogsAcc);
  }

  async function toggleProduct(p: Row) {
    const res = await db.from("products").update({ is_active: p.is_active === false }).eq("id", str(p.id));
    if (res.error) toast({ title: tr("فشل تحديث المنتج"), description: res.error.message, variant: "destructive" });
    else await logAudit("المخزون", "products",
      p.is_active === false ? "تفعيل صنف" : "تعطيل صنف", str(p.sku));
    await load();
  }

  async function addWarehouse() {
    if (!whCode.trim() || !whName.trim()) {
      toast({ title: tr("اكتب رمز المستودع واسمه"), variant: "destructive" }); return;
    }
    const res = await db.from("warehouses").insert({
      company_id: company?.id ?? null, code: whCode.trim(), name: whName.trim(),
      location: whLocation.trim() || null,
    }).select("id").single();
    if (res.error) {
      toast({ title: tr("فشل حفظ المستودع"), description: res.error.message, variant: "destructive" }); return;
    }
    await logAudit("المخزون", "warehouses", "إنشاء مستودع", `${whCode.trim()} — ${whName.trim()}`);
    setWhCode(""); setWhName(""); setWhLocation("");
    toast({ title: tr("حُفظ المستودع") });
    await load();
  }

  async function toggleWarehouse(w: Row) {
    const res = await db.from("warehouses").update({ is_active: w.is_active === false }).eq("id", str(w.id));
    if (res.error) toast({ title: tr("فشل تحديث المستودع"), description: res.error.message, variant: "destructive" });
    else await logAudit("المخزون", "warehouses",
      w.is_active === false ? "تفعيل مستودع" : "تعطيل مستودع", str(w.code));
    await load();
  }

  async function recordMovement() {
    const product = products.find((p) => str(p.id) === mvProduct);
    if (!product || !mvWarehouse) {
      toast({ title: tr("اختر المنتج والمستودع"), variant: "destructive" }); return;
    }
    const available = warehouseQty(stock, mvProduct, mvWarehouse);
    const avg = stock.get(mvProduct)?.avgCost ?? 0;
    const { data: auth } = await db.auth.getUser();
    const base: Row = {
      company_id: company?.id ?? null, product_id: mvProduct, movement_date: mvDate,
      source_type: "manual", notes: mvNotes.trim() || null, created_by: auth.user?.id ?? null,
    };
    let rows: Row[] = [];
    let journalLines: ReturnType<typeof adjustmentJournalLines> = [];
    let journalDesc = "";
    if (mvKind === "in") {
      if (!(mvQty > 0)) { toast({ title: tr("الكمية يجب أن تكون أكبر من صفر"), variant: "destructive" }); return; }
      rows = [{ ...base, warehouse_id: mvWarehouse, kind: "in", quantity: mvQty, unit_cost: mvCost || num(product.purchase_price) }];
    } else if (mvKind === "out") {
      const invalid = validateOutflow(available, mvQty);
      if (invalid) { toast({ title: tr(invalid, fmt(available)), variant: "destructive" }); return; }
      rows = [{ ...base, warehouse_id: mvWarehouse, kind: "out", quantity: mvQty, unit_cost: avg }];
    } else if (mvKind === "transfer") {
      if (!mvToWarehouse || mvToWarehouse === mvWarehouse) {
        toast({ title: tr("اختر مستودعاً مقصداً مختلفاً عن المصدر"), variant: "destructive" }); return;
      }
      const invalid = validateOutflow(available, mvQty);
      if (invalid) { toast({ title: tr(invalid, fmt(available)), variant: "destructive" }); return; }
      const group = crypto.randomUUID();
      rows = [
        { ...base, warehouse_id: mvWarehouse, kind: "transfer_out", quantity: mvQty, unit_cost: avg, transfer_group_id: group },
        { ...base, warehouse_id: mvToWarehouse, kind: "transfer_in", quantity: mvQty, unit_cost: avg, transfer_group_id: group },
      ];
    } else {
      const delta = Math.round((mvCounted - available) * 1000) / 1000;
      if (delta === 0) { toast({ title: tr("الكمية المعدودة تساوي الرصيد؛ لا تسوية"), variant: "destructive" }); return; }
      const cost = mvCost || avg || num(product.purchase_price);
      rows = [{ ...base, warehouse_id: mvWarehouse, kind: "adjustment", quantity: delta, unit_cost: cost }];
      const invId = str(product.inventory_account_id) || invAcc;
      if (!invId || !adjAcc) {
        toast({ title: tr("اربط حسابي المخزون وتسوية الجرد من خريطة الحسابات قبل التسوية؛ لا تسوية بلا قيد"), variant: "destructive" });
        return;
      }
      journalLines = adjustmentJournalLines(delta, cost, invId, adjAcc);
      journalDesc = `${tr("تسوية جرد")} ${str(product.name_ar)}`;
    }
    const key = mvKey || newIdempotencyKey("stock-movement");
    setMvKey(key);
    setSaving(true);
    /* ذرياً: حركات + قيد تسوية بمفتاح محاولة النموذج، والخادم يعيد
       التحقق من رصيد المستودع تحت قفل فلا خروج زائد متزامن. */
    const rpc = await callAtomic<Row>("record_stock_movements_atomic", {
      p_company_id: company?.id ?? null, p_idempotency_key: key,
      p_movements: rows, p_journal_description: journalDesc || null,
      p_journal_date: mvDate, p_journal_lines: journalLines,
    });
    if (!rpc.missingRpc) {
      setSaving(false);
      if (rpc.error) {
        toast({ title: tr("فشل تسجيل الحركة ذرياً؛ لم يُكتب شيء جزئي"), description: rpc.error, variant: "destructive" });
        return;
      }
      await logAudit("المخزون", "stock_movements", `حركة مخزون: ${mvKind}`,
        `${str(product.sku)} × ${mvQty || mvCounted}`);
      setMvQty(0); setMvNotes(""); setMvKey("");
      toast({ title: tr("سُجلت الحركة") });
      await load();
      return;
    }
    // ما قبل هجرة مرحلة 3: مسار قديم معلن.
    const res = await db.from("stock_movements").insert(rows);
    if (res.error) {
      setSaving(false);
      toast({ title: tr("فشل تسجيل الحركة"), description: res.error.message, variant: "destructive" }); return;
    }
    let journalError: string | null = null;
    if (journalLines.length) {
      const journal = await insertJournal(journalDesc, mvDate, "ADJ", journalLines,
        { idempotencyKey: key });
      if (!journal.id) journalError = journal.error ?? tr("قيد التسوية لم يُرحَّل");
    }
    await logAudit("المخزون", "stock_movements", `حركة مخزون: ${mvKind}`,
      `${str(product.sku)} × ${mvQty || mvCounted}${journalError ? ` — فشل القيد: ${journalError}` : ""}`);
    setSaving(false); setMvQty(0); setMvNotes(""); setMvKey("");
    // لا نجاح وهمي: فشل القيد وحده يُعرض فشلاً جزئياً بلا إشعار حفظ.
    if (journalError) {
      toast({ title: tr("سُجلت التسوية لكن فشل قيدها"), description: journalError, variant: "destructive" });
    } else {
      toast({ title: tr("سُجلت الحركة") });
    }
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (error && !products.length && !warehouses.length && !movements.length) return (
    <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل المخزون")}</AlertTitle>
      <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
  );
  if (missing) return (
    <Alert><AlertTitle>{tr("المخزون غير مفعّل بعد")}</AlertTitle>
      <AlertDescription>{tr("جداول المنتجات والمستودعات والحركات لم تُطبَّق على قاعدة البيانات بعد. بعد تطبيق هجرة المخزون ستظهر هنا الأرصدة والتقييم بالمتوسط المرجح.")}</AlertDescription></Alert>
  );

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive"><AlertTitle>{tr("تعذر تحديث جزء من بيانات المخزون؛ المعروض آخر بيانات ناجحة")}</AlertTitle>
          <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("قيمة المخزون بالمتوسط المرجح")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(totalValue)} {tr("ريال")}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("منتجات نشطة")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(products.filter((p) => p.is_active !== false).length)}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("تنبيهات الحد الأدنى")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(alerts.length)}</p></CardContent></Card>
      </div>
      {alerts.length > 0 && (
        <Alert variant="destructive"><AlertTitle>{tr("منتجات عند الحد الأدنى أو دونه")}</AlertTitle>
          <AlertDescription>
            {alerts.map((a) => `${str(a.row.name_ar)}: ${fmt(stock.get(a.id)?.quantity ?? 0)} / ${fmt(num(a.row.min_stock))}`).join(" · ")}
          </AlertDescription></Alert>
      )}

      <Tabs defaultValue={tabParam === "products" ? "products" : "balances"}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="balances">{tr("الأرصدة والتقييم")}</TabsTrigger>
          <TabsTrigger value="products">{tr("المنتجات")}</TabsTrigger>
          <TabsTrigger value="warehouses">{tr("المستودعات")}</TabsTrigger>
          <TabsTrigger value="movements">{tr("الحركات")}</TabsTrigger>
        </TabsList>

        <TabsContent value="balances" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("رصيد كل منتج")}</CardTitle></CardHeader>
            <CardContent><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-sm">
              <thead><tr className="border-b text-start">
                <th className="py-2">{tr("الرمز")}</th><th>{tr("المنتج")}</th><th>{tr("الكمية")}</th>
                <th>{tr("متوسط التكلفة")}</th><th>{tr("القيمة")}</th><th>{tr("الحد الأدنى")}</th><th>{tr("حسب المستودع")}</th>
              </tr></thead>
              <tbody>
                {products.length === 0 && <tr><td colSpan={7} className="py-4 text-muted-foreground">{tr("لا منتجات بعد.")}</td></tr>}
                {products.map((p) => {
                  const s = stock.get(str(p.id));
                  const low = alerts.some((a) => a.id === str(p.id));
                  return (
                    <tr key={str(p.id)} className="border-b align-top">
                      <td className="py-2 font-semibold">{str(p.sku)}</td>
                      <td>{str(p.name_ar)} {low && <Badge variant="destructive">{tr("حد أدنى")}</Badge>}</td>
                      <td>{fmt(s?.quantity ?? 0)} {str(p.unit)}</td>
                      <td>{fmt(s?.avgCost ?? 0)}</td><td>{fmt(s?.value ?? 0)}</td>
                      <td>{fmt(num(p.min_stock))}</td>
                      <td>{warehouses.map((w) => `${str(w.name)}: ${fmt(warehouseQty(stock, str(p.id), str(w.id)))}`).join(" · ") || "—"}</td>
                    </tr>
                  );
                })}
              </tbody></table></div></CardContent></Card>
        </TabsContent>

        <TabsContent value="products" className="space-y-4">
          <Card><CardHeader><CardTitle>{editId ? tr("تعديل منتج") : tr("منتج جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("رمز المنتج SKU")}</Label>
                  <Input value={sku} onChange={(e) => setSku(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الاسم بالعربية")}</Label>
                  <Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الاسم بالإنجليزية")}</Label>
                  <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("التصنيف")}</Label>
                  <Input value={category} onChange={(e) => setCategory(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الوحدة")}</Label>
                  <Input value={unit} onChange={(e) => setUnit(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("سعر البيع")}</Label>
                  <Input type="number" min="0" step="0.01" value={salePrice || ""} onChange={(e) => setSalePrice(Number(e.target.value) || 0)} /></div>
                <div className="space-y-1"><Label>{tr("سعر الشراء المرجعي")}</Label>
                  <Input type="number" min="0" step="0.01" value={purchasePrice || ""} onChange={(e) => setPurchasePrice(Number(e.target.value) || 0)} /></div>
                <div className="space-y-1"><Label>{tr("الحد الأدنى للمخزون")}</Label>
                  <Input type="number" min="0" step="0.001" value={minStock || ""} onChange={(e) => setMinStock(Number(e.target.value) || 0)} /></div>
                {accountSelect(invAcc, setInvAcc, "حساب المخزون", "inventory")}
                {accountSelect(cogsAcc, setCogsAcc, "حساب تكلفة البضاعة المباعة", "cogs")}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={tracked} onChange={(e) => setTracked(e.target.checked)} />
                  {tr("تتبع مخزوني (خدمة بلا تتبع لا تُخصم)")}
                </label>
              </div>
              <div className="flex gap-2">
                <Button disabled={saving} onClick={() => void saveProduct()}>{tr("حفظ المنتج")}</Button>
                {editId && <Button variant="outline" onClick={() => { setEditId(""); setSku(""); setNameAr(""); }}>{tr("إلغاء التعديل")}</Button>}
              </div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("قائمة المنتجات")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {products.length === 0 && <p className="text-muted-foreground">{tr("لا منتجات بعد.")}</p>}
              {products.map((p) => (
                <div key={str(p.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(p.sku)}</span><span>{str(p.name_ar)}</span>
                  <Badge variant={p.is_active === false ? "outline" : "secondary"}>
                    {p.is_active === false ? tr("معطّل") : tr("نشط")}</Badge>
                  {p.is_stock_tracked === false && <Badge variant="outline">{tr("بلا تتبع")}</Badge>}
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => editProduct(p)}>{tr("تعديل")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void toggleProduct(p)}>
                    {p.is_active === false ? tr("تفعيل") : tr("تعطيل")}</Button>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="warehouses" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("مستودع جديد")}</CardTitle></CardHeader>
            <CardContent className="grid items-end gap-4 md:grid-cols-4">
              <div className="space-y-1"><Label>{tr("رمز المستودع")}</Label>
                <Input value={whCode} onChange={(e) => setWhCode(e.target.value)} /></div>
              <div className="space-y-1"><Label>{tr("اسم المستودع")}</Label>
                <Input value={whName} onChange={(e) => setWhName(e.target.value)} /></div>
              <div className="space-y-1"><Label>{tr("الموقع")}</Label>
                <Input value={whLocation} onChange={(e) => setWhLocation(e.target.value)} /></div>
              <Button onClick={() => void addWarehouse()}>{tr("إضافة مستودع")}</Button>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("قائمة المستودعات")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {warehouses.length === 0 && <p className="text-muted-foreground">{tr("لا مستودعات بعد.")}</p>}
              {warehouses.map((w) => (
                <div key={str(w.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(w.code)}</span><span>{str(w.name)}</span>
                  <span className="text-muted-foreground">{str(w.location)}</span>
                  <Badge variant={w.is_active === false ? "outline" : "secondary"}>
                    {w.is_active === false ? tr("معطّل") : tr("نشط")}</Badge>
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost" onClick={() => void toggleWarehouse(w)}>
                    {w.is_active === false ? tr("تفعيل") : tr("تعطيل")}</Button>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="movements" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("حركة مخزون يدوية")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("نوع الحركة")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={mvKind}
                    onChange={(e) => setMvKind(e.target.value as typeof mvKind)}>
                    <option value="in">{tr("دخول")}</option>
                    <option value="out">{tr("خروج")}</option>
                    <option value="transfer">{tr("تحويل بين مستودعين")}</option>
                    <option value="adjustment">{tr("تسوية جرد")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("المنتج")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={mvProduct} onChange={(e) => setMvProduct(e.target.value)}>
                    <option value="">{tr("اختر المنتج…")}</option>
                    {products.filter((p) => p.is_active !== false && p.is_stock_tracked !== false)
                      .map((p) => <option key={str(p.id)} value={str(p.id)}>{str(p.sku)} — {str(p.name_ar)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{mvKind === "transfer" ? tr("من مستودع") : tr("المستودع")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={mvWarehouse} onChange={(e) => setMvWarehouse(e.target.value)}>
                    <option value="">{tr("اختر المستودع…")}</option>
                    {warehouses.filter((w) => w.is_active !== false)
                      .map((w) => <option key={str(w.id)} value={str(w.id)}>{str(w.name)}</option>)}
                  </select></div>
                {mvKind === "transfer" && (
                  <div className="space-y-1"><Label>{tr("إلى مستودع")}</Label>
                    <select className="h-10 w-full rounded-md border bg-background px-2" value={mvToWarehouse} onChange={(e) => setMvToWarehouse(e.target.value)}>
                      <option value="">{tr("اختر المستودع…")}</option>
                      {warehouses.filter((w) => w.is_active !== false)
                        .map((w) => <option key={str(w.id)} value={str(w.id)}>{str(w.name)}</option>)}
                    </select></div>
                )}
                {mvKind !== "adjustment" ? (
                  <div className="space-y-1"><Label>{tr("الكمية")}</Label>
                    <Input type="number" min="0" step="0.001" value={mvQty || ""} onChange={(e) => setMvQty(Number(e.target.value) || 0)} /></div>
                ) : (
                  <div className="space-y-1"><Label>{tr("الكمية المعدودة فعلياً")}</Label>
                    <Input type="number" min="0" step="0.001" value={mvCounted || ""} onChange={(e) => setMvCounted(Number(e.target.value) || 0)} /></div>
                )}
                {(mvKind === "in" || mvKind === "adjustment") && (
                  <div className="space-y-1"><Label>{tr("تكلفة الوحدة")}</Label>
                    <Input type="number" min="0" step="0.0001" value={mvCost || ""} onChange={(e) => setMvCost(Number(e.target.value) || 0)} /></div>
                )}
                <div className="space-y-1"><Label>{tr("تاريخ الحركة")}</Label>
                  <Input type="date" value={mvDate} onChange={(e) => setMvDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("ملاحظات")}</Label>
                  <Input value={mvNotes} onChange={(e) => setMvNotes(e.target.value)} /></div>
                {mvKind === "adjustment" && accountSelect(adjAcc, setAdjAcc, "حساب تسوية الجرد", "inventory_adjustment")}
              </div>
              {mvProduct && mvWarehouse && (
                <p className="text-sm text-muted-foreground">
                  {tr("رصيد المستودع الحالي")}: {fmt(warehouseQty(stock, mvProduct, mvWarehouse))}
                  {" · "}{tr("متوسط التكلفة")}: {fmt(stock.get(mvProduct)?.avgCost ?? 0)}
                  {mvKind === "out" && mvQty > 0 && <>{" · "}{tr("تكلفة الخروج")}: {fmt(outflowCost(stock, mvProduct, mvQty))}</>}
                </p>
              )}
              <Button disabled={saving} onClick={() => void recordMovement()}>{tr("تسجيل الحركة")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("الحركات سجل لا يُحذف: التصحيح بحركة تسوية موثقة. الخروج والتحويل لا يتجاوزان رصيد المستودع، والتقييم بالمتوسط المرجح.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("سجل الحركات")}</CardTitle></CardHeader>
            <CardContent><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-sm">
              <thead><tr className="border-b text-start">
                <th className="py-2">{tr("التاريخ")}</th><th>{tr("المنتج")}</th><th>{tr("المستودع")}</th>
                <th>{tr("النوع")}</th><th>{tr("الكمية")}</th><th>{tr("تكلفة الوحدة")}</th>
                <th>{tr("المرجع")}</th><th>{tr("ملاحظات")}</th>
              </tr></thead>
              <tbody>
                {movements.length === 0 && <tr><td colSpan={8} className="py-4 text-muted-foreground">{tr("لا حركات بعد.")}</td></tr>}
                {[...movements].reverse().slice(0, 200).map((m) => (
                  <tr key={str(m.id)} className="border-b">
                    <td className="py-2">{str(m.movement_date)}</td>
                    <td>{productName(str(m.product_id))}</td>
                    <td>{warehouseName(str(m.warehouse_id))}</td>
                    <td><Badge variant="secondary">{tr(KIND_LABEL[str(m.kind) as MovementKind] ?? str(m.kind))}</Badge></td>
                    <td>{fmt(num(m.quantity))}</td><td>{fmt(num(m.unit_cost))}</td>
                    <td>{str(m.reference) || str(m.source_type)}</td><td>{str(m.notes)}</td>
                  </tr>
                ))}
              </tbody></table></div></CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
