import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, findAccount, fmt, insertJournal, isMissingTable, num, str, type Row } from "@/lib/ops";
import { logAudit } from "@/lib/audit";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PurchaseRequests from "./PurchaseRequests";
import type { Account } from "../accounting/ledger/calc";
import {
  deriveStatus, invoiceTotals, issueJournalLines, paymentJournalLines,
  remainingAmount, validatePayment, type InvoiceStatus,
} from "../finance/calc";
import { adaptInsertBody, bankLabel, bankLedgerAccountId } from "../finance/bank";
import { pickCogsAccount, pickInventoryAccount, riyadhToday, stockInJournalLines } from "../inventory/calc";
import {
  derivePoStatus, normalizePoStatus, receivedByLine, remainingToReceive,
  supplierBalance, threeWayMatch, validateReceipt, type MatchStatus, type PoStatus,
} from "./calc";

const PO_LABEL: Record<PoStatus, string> = {
  draft: "مسودة", pending_approval: "بانتظار الاعتماد", approved: "معتمد",
  rejected: "مرفوض", partially_received: "مستلم جزئياً", received: "مستلم كاملاً",
  cancelled: "ملغى",
};
const MATCH_LABEL: Record<MatchStatus, string> = {
  matched: "مطابقة", qty_variance: "فرق كمية", price_variance: "فرق سعر",
  qty_and_price_variance: "فرق كمية وسعر",
};

interface DraftLine {
  key: number; product_id: string; description: string; quantity: number;
  unit_price: number; discount_percent: number; vat_rate: number;
  po_line_id?: string;
}
let lk = 0;
const emptyLine = (): DraftLine => ({
  key: ++lk, product_id: "", description: "", quantity: 1,
  unit_price: 0, discount_percent: 0, vat_rate: 15,
});

export default function Purchasing() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [poLines, setPoLines] = useState<Row[]>([]);
  const [receipts, setReceipts] = useState<Row[]>([]);
  const [receiptLines, setReceiptLines] = useState<Row[]>([]);
  const [invoices, setInvoices] = useState<Row[]>([]);
  const [invLines, setInvLines] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Row[]>([]);
  const [banks, setBanks] = useState<Row[]>([]);
  const [products, setProducts] = useState<Row[]>([]);
  const [warehouses, setWarehouses] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const today = riyadhToday(); // يوم الرياض لا UTC

  const [editSupplier, setEditSupplier] = useState("");
  const [supCode, setSupCode] = useState(""); const [supName, setSupName] = useState("");
  const [supVat, setSupVat] = useState(""); const [supEmail, setSupEmail] = useState("");
  const [supPhone, setSupPhone] = useState(""); const [supTerms, setSupTerms] = useState(30);

  const [poSupplier, setPoSupplier] = useState(""); const [poWarehouse, setPoWarehouse] = useState("");
  const [poDate, setPoDate] = useState(today); const [poExpected, setPoExpected] = useState("");
  const [poDraft, setPoDraft] = useState<DraftLine[]>([emptyLine()]);
  const [rejectReason, setRejectReason] = useState("");

  const [receiptPo, setReceiptPo] = useState("");
  const [receiptQty, setReceiptQty] = useState<Record<string, number>>({});
  const [grniAcc, setGrniAcc] = useState(""); const [invAcc, setInvAcc] = useState("");

  const [invPo, setInvPo] = useState(""); const [invSupplier, setInvSupplier] = useState("");
  const [invWarehouse, setInvWarehouse] = useState("");
  const [invDate, setInvDate] = useState(today); const [invDue, setInvDue] = useState("");
  const [invDraft, setInvDraft] = useState<DraftLine[]>([emptyLine()]);
  const [apAcc, setApAcc] = useState(""); const [expenseAcc, setExpenseAcc] = useState("");
  const [vatAcc, setVatAcc] = useState("");

  const [payFor, setPayFor] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState(0); const [payBank, setPayBank] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [sup, po, pol, gr, grl, inv, il, pay, bk, pr, wh, acc, comp] = await Promise.all([
      q("suppliers"), q("purchase_orders", "order_date"), q("purchase_order_lines"),
      q("goods_receipts", "receipt_date"), q("goods_receipt_lines"),
      q("invoices", "issue_date"), q("invoice_lines"), q("invoice_payments", "payment_date"),
      db.from("bank_accounts").select("*"), db.from("products").select("*"),
      db.from("warehouses").select("*"),
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      fetchCurrentCompany(),
    ]);
    // كل مجموعة تُحدَّث إن نجح استعلامها وحده: فشل جزئي لا يصفّر المعروض.
    if (!sup.error) setSuppliers(sup.data ?? []);
    if (!po.error) setOrders(po.data ?? []);
    if (!pol.error) setPoLines(pol.data ?? []);
    if (!gr.error) setReceipts(gr.data ?? []);
    if (!grl.error) setReceiptLines(grl.data ?? []);
    const firstError = sup.error || po.error || pol.error || gr.error || grl.error;
    setMissing(!!firstError && isMissingTable(firstError)
      && !sup.data && !po.data && !pol.data && !gr.data && !grl.data);
    setError(firstError && !isMissingTable(firstError) ? firstError.message : null);
    if (!inv.error) setInvoices((inv.data ?? []).filter((i) => i.kind === "purchase"));
    if (!il.error) setInvLines(il.data ?? []);
    if (!pay.error) setPayments(pay.data ?? []);
    if (!bk.error) setBanks(bk.data ?? []);
    if (!pr.error) setProducts(pr.data ?? []);
    if (!wh.error) setWarehouses(wh.data ?? []);
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    setApAcc((v) => v || findAccount(accounts, ["2110", "2120"], ["ذمم", "مورد", "دائن"], ["liability"]));
    setGrniAcc((v) => v || findAccount(accounts, ["2130"], ["استلام", "بضاعة مستلمة", "GRNI"], ["liability"]));
    setInvAcc((v) => v || pickInventoryAccount(accounts)); // مخزون 1130 بالاسم أولاً لا 1140
    setExpenseAcc((v) => v || pickCogsAccount(accounts)); // تكلفة بضاعة لا رواتب
    setVatAcc((v) => v || findAccount(accounts, ["2140", "2150"], ["ضريبة القيمة"], ["liability", "asset"]));
  }, [accounts]);

  const postable = accounts.filter((a) => a.is_postable && a.is_active);
  const received = useMemo(() => receivedByLine(receiptLines.map((l) => ({
    purchase_order_line_id: str(l.purchase_order_line_id), quantity_received: num(l.quantity_received),
  }))), [receiptLines]);
  const linesOfPo = useCallback((poId: string) => poLines.filter((l) => str(l.purchase_order_id) === poId), [poLines]);
  const poStatus = useCallback((po: Row): PoStatus => derivePoStatus(
    normalizePoStatus(str(po.status)),
    linesOfPo(str(po.id)).map((l) => ({ id: str(l.id), quantity: num(l.quantity), unit_price: num(l.unit_price) })),
    received), [linesOfPo, received]);
  const supplierName = (id: string) => str(suppliers.find((s) => str(s.id) === id)?.name) || id;
  const paidBy = useMemo(() => {
    const m = new Map<string, number>();
    payments.forEach((p) => m.set(str(p.invoice_id), Math.round(((m.get(str(p.invoice_id)) ?? 0) + num(p.amount)) * 100) / 100));
    return m;
  }, [payments]);
  /** المفوتر سابقاً على بند أمر شراء من فواتير غير ملغاة (عدا فاتورة مستثناة). */
  const invoicedOnPoLine = useCallback((poLineId: string, exceptInvoiceId = "") => {
    const cancelled = new Set(invoices.filter((i) => i.status === "cancelled").map((i) => str(i.id)));
    return invLines
      .filter((l) => str(l.purchase_order_line_id) === poLineId
        && !cancelled.has(str(l.invoice_id)) && str(l.invoice_id) !== exceptInvoiceId)
      .reduce((s, l) => s + num(l.quantity), 0);
  }, [invLines, invoices]);

  const accountSelect = (value: string, set: (v: string) => void, label: string) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الحساب…")}</option>
        {postable.map((a) => <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>)}
      </select></div>
  );

  const draftLinesEditor = (draft: DraftLine[], setDraft: (d: DraftLine[]) => void, priceFrom: "purchase_price") => (
    <div className="space-y-2">
      {draft.map((l) => (
        <div key={l.key} className="grid items-end gap-2 md:grid-cols-[2fr_2fr_1fr_1fr_1fr_1fr_auto]">
          <div className="space-y-1"><Label>{tr("المنتج (اختياري)")}</Label>
            <select className="h-10 w-full rounded-md border bg-background px-2" value={l.product_id}
              onChange={(e) => {
                const product = products.find((p) => str(p.id) === e.target.value);
                setDraft(draft.map((x) => x.key === l.key ? {
                  ...x, product_id: e.target.value,
                  description: x.description || str(product?.name_ar),
                  unit_price: x.unit_price || num(product?.[priceFrom]),
                } : x));
              }}>
              <option value="">{tr("بدون ربط")}</option>
              {products.filter((p) => p.is_active !== false)
                .map((p) => <option key={str(p.id)} value={str(p.id)}>{str(p.sku)} — {str(p.name_ar)}</option>)}
            </select></div>
          <div className="space-y-1"><Label>{tr("الوصف")}</Label>
            <Input value={l.description} onChange={(e) => setDraft(draft.map((x) => x.key === l.key ? { ...x, description: e.target.value } : x))} /></div>
          <div className="space-y-1"><Label>{tr("الكمية")}</Label>
            <Input type="number" min="0" step="0.001" value={l.quantity || ""}
              onChange={(e) => setDraft(draft.map((x) => x.key === l.key ? { ...x, quantity: Number(e.target.value) || 0 } : x))} /></div>
          <div className="space-y-1"><Label>{tr("سعر الوحدة")}</Label>
            <Input type="number" min="0" step="0.01" value={l.unit_price || ""}
              onChange={(e) => setDraft(draft.map((x) => x.key === l.key ? { ...x, unit_price: Number(e.target.value) || 0 } : x))} /></div>
          <div className="space-y-1"><Label>{tr("خصم %")}</Label>
            <Input type="number" min="0" max="100" step="0.01" value={l.discount_percent || ""}
              onChange={(e) => setDraft(draft.map((x) => x.key === l.key ? { ...x, discount_percent: Number(e.target.value) || 0 } : x))} /></div>
          <div className="space-y-1"><Label>{tr("ضريبة %")}</Label>
            <Input type="number" min="0" max="100" step="0.01" value={l.vat_rate}
              onChange={(e) => setDraft(draft.map((x) => x.key === l.key ? { ...x, vat_rate: Number(e.target.value) || 0 } : x))} /></div>
          <Button type="button" variant="ghost" disabled={draft.length <= 1}
            onClick={() => setDraft(draft.filter((x) => x.key !== l.key))}>{tr("حذف")}</Button>
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => setDraft([...draft, emptyLine()])}>{tr("إضافة بند")}</Button>
    </div>
  );

  async function saveSupplier() {
    if (!supCode.trim() || !supName.trim()) {
      toast({ title: tr("اكتب رمز المورد واسمه"), variant: "destructive" }); return;
    }
    const body: Row = {
      company_id: company?.id ?? null, code: supCode.trim(), name: supName.trim(),
      vat_number: supVat.trim() || null, email: supEmail.trim() || null,
      phone: supPhone.trim() || null, payment_terms_days: supTerms,
      updated_at: new Date().toISOString(),
    };
    const res = editSupplier
      ? await db.from("suppliers").update(body).eq("id", editSupplier)
      : await db.from("suppliers").insert(body).select("id").single();
    if (res.error) {
      toast({ title: tr("فشل حفظ المورد"), description: res.error.message, variant: "destructive" }); return;
    }
    await logAudit("المشتريات", "suppliers", editSupplier ? "تعديل مورد" : "إنشاء مورد",
      `${supCode.trim()} — ${supName.trim()}`);
    toast({ title: tr("حُفظ المورد") });
    setEditSupplier(""); setSupCode(""); setSupName(""); setSupVat(""); setSupEmail(""); setSupPhone("");
    await load();
  }

  async function createPo(submit: boolean) {
    if (!poSupplier) { toast({ title: tr("اختر المورد"), variant: "destructive" }); return; }
    const lines = poDraft.filter((l) => l.description.trim() && l.quantity > 0);
    if (!lines.length) { toast({ title: tr("أضف بنداً واحداً على الأقل بوصف وكمية وسعر"), variant: "destructive" }); return; }
    const totals = invoiceTotals(lines);
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const number = `PO-${today.slice(0, 4)}-${String(orders.length + 1).padStart(4, "0")}`;
    const res = await db.from("purchase_orders").insert({
      company_id: company?.id ?? null, number, supplier_id: poSupplier,
      warehouse_id: poWarehouse || null, order_date: poDate, expected_date: poExpected || null,
      status: submit ? "pending_approval" : "draft", ...totals,
      submitted_by: submit ? auth.user?.id ?? null : null, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ أمر الشراء"), description: res.error?.message, variant: "destructive" }); return;
    }
    const le = await db.from("purchase_order_lines").insert(lines.map((l) => ({
      company_id: company?.id ?? null, purchase_order_id: str(res.data?.id),
      product_id: l.product_id || null, description: l.description.trim(),
      quantity: l.quantity, unit_price: l.unit_price,
      discount_percent: l.discount_percent, vat_rate: l.vat_rate,
    })));
    setSaving(false);
    if (le.error) {
      // فشل جزئي: الأمر بلا بنود، لا إشعار نجاح والمسودة تبقى للإصلاح.
      await logAudit("المشتريات", "purchase_orders", "إنشاء أمر شراء فشل جزئياً",
        `${number} — فشل البنود: ${le.error.message}`);
      toast({ title: tr("حُفظ رأس أمر الشراء وفشلت بنوده؛ لم يُرسل للاعتماد"), description: le.error.message, variant: "destructive" });
      await load();
      return;
    }
    await logAudit("المشتريات", "purchase_orders",
      submit ? "إنشاء أمر شراء وإرساله للاعتماد" : "إنشاء أمر شراء مسودة", number);
    toast({ title: submit ? tr("أُرسل أمر الشراء للاعتماد") : tr("حُفظ أمر الشراء مسودة") });
    setPoDraft([emptyLine()]);
    await load();
  }

  async function transitionPo(po: Row, status: PoStatus) {
    const { data: auth } = await db.auth.getUser();
    const body: Row = { status, updated_at: new Date().toISOString() };
    if (status === "approved") { body.approved_by = auth.user?.id ?? null; body.approved_at = new Date().toISOString(); }
    if (status === "pending_approval") body.submitted_by = auth.user?.id ?? null;
    if (status === "rejected") body.rejection_reason = rejectReason.trim() || null;
    const res = await db.from("purchase_orders").update(body).eq("id", str(po.id));
    if (res.error) toast({ title: tr("فشل تحديث أمر الشراء"), description: res.error.message, variant: "destructive" });
    else {
      await logAudit("المشتريات", "purchase_orders", `حالة أمر شراء: ${status}`,
        `${str(po.number)}${status === "rejected" && rejectReason.trim() ? ` — ${rejectReason.trim()}` : ""}`);
      toast({ title: tr("حُدّث أمر الشراء") });
    }
    await load();
  }

  async function postReceipt() {
    const po = orders.find((o) => str(o.id) === receiptPo);
    if (!po) { toast({ title: tr("اختر أمر الشراء"), variant: "destructive" }); return; }
    const warehouseId = str(po.warehouse_id);
    const lines = linesOfPo(receiptPo)
      .map((l) => ({ line: l, qty: receiptQty[str(l.id)] ?? 0 }))
      .filter((x) => x.qty > 0);
    if (!lines.length) { toast({ title: tr("أدخل كمية استلام لبند واحد على الأقل"), variant: "destructive" }); return; }
    for (const { line, qty } of lines) {
      const invalid = validateReceipt(num(line.quantity), received.get(str(line.id)) ?? 0, qty);
      if (invalid) {
        const remaining = remainingToReceive(num(line.quantity), received.get(str(line.id)) ?? 0);
        toast({ title: tr(invalid, fmt(remaining)), variant: "destructive" }); return;
      }
    }
    const tracked = lines.filter(({ line }) => {
      const product = products.find((p) => str(p.id) === str(line.product_id));
      return product && product.is_stock_tracked !== false;
    });
    if (tracked.length && !warehouseId) {
      toast({ title: tr("أمر الشراء بلا مستودع؛ حدّد مستودعاً قبل استلام منتجات متتبعة"), variant: "destructive" }); return;
    }
    if (tracked.length && (!invAcc || !grniAcc)) {
      toast({ title: tr("اختر حسابي المخزون والبضاعة المستلمة غير المفوترة قبل الاستلام"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const number = `GRN-${today.slice(0, 4)}-${String(receipts.length + 1).padStart(4, "0")}`;
    const res = await db.from("goods_receipts").insert({
      company_id: company?.id ?? null, number, purchase_order_id: receiptPo,
      warehouse_id: warehouseId || null, receipt_date: today,
      created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ الاستلام"), description: res.error?.message, variant: "destructive" }); return;
    }
    const receiptId = str(res.data.id);
    const le = await db.from("goods_receipt_lines").insert(lines.map(({ line, qty }) => ({
      company_id: company?.id ?? null, goods_receipt_id: receiptId,
      purchase_order_line_id: str(line.id), product_id: str(line.product_id) || null,
      quantity_received: qty,
      unit_cost: Math.round(num(line.unit_price) * (1 - num(line.discount_percent) / 100) * 10000) / 10000,
    })));
    if (le.error) {
      setSaving(false);
      toast({ title: tr("فشل حفظ بنود الاستلام"), description: le.error.message, variant: "destructive" }); return;
    }
    const partialErrors: string[] = [];
    if (tracked.length) {
      const mv = await db.from("stock_movements").insert(tracked.map(({ line, qty }) => ({
        company_id: company?.id ?? null, product_id: str(line.product_id),
        warehouse_id: warehouseId, kind: "in", quantity: qty,
        unit_cost: Math.round(num(line.unit_price) * (1 - num(line.discount_percent) / 100) * 10000) / 10000,
        movement_date: today, source_type: "goods_receipt", source_id: receiptId,
        reference: number, created_by: auth.user?.id ?? null,
      })));
      if (mv.error) partialErrors.push(`${tr("إضافة المخزون")}: ${mv.error.message}`);
      const amount = Math.round(tracked.reduce((s, { line, qty }) =>
        s + qty * num(line.unit_price) * (1 - num(line.discount_percent) / 100), 0) * 100) / 100;
      const journal = await insertJournal(
        `${tr("استلام بضاعة")} ${number} — ${str(po.number)}`, today, number,
        stockInJournalLines(amount, invAcc, grniAcc));
      if (!journal.id) partialErrors.push(`${tr("قيد الاستلام")}: ${journal.error ?? ""}`);
      else {
        const link = await db.from("goods_receipts").update({ journal_entry_id: journal.id }).eq("id", receiptId);
        if (link.error) partialErrors.push(`${tr("ربط القيد بالاستلام")}: ${link.error.message}`);
      }
    }
    const newReceived = new Map(received);
    lines.forEach(({ line, qty }) => newReceived.set(str(line.id), (newReceived.get(str(line.id)) ?? 0) + qty));
    const status = derivePoStatus("approved",
      linesOfPo(receiptPo).map((l) => ({ id: str(l.id), quantity: num(l.quantity), unit_price: num(l.unit_price) })),
      newReceived);
    const statusRes = await db.from("purchase_orders")
      .update({ status, updated_at: new Date().toISOString() }).eq("id", receiptPo);
    if (statusRes.error) partialErrors.push(`${tr("حالة أمر الشراء")}: ${statusRes.error.message}`);
    await logAudit("المشتريات", "goods_receipts", "استلام بضاعة",
      `${number} — ${str(po.number)}${partialErrors.length ? ` — فشل جزئي: ${partialErrors.join("؛ ")}` : ""}`);
    setSaving(false); setReceiptQty({});
    // لا نجاح وهمي عند فشل جزئي (مخزون/قيد/حالة): إشعار فشل واحد مفصّل.
    if (partialErrors.length) {
      toast({ title: tr("حُفظ الاستلام مع فشل جزئي"), description: partialErrors.join("؛ "), variant: "destructive" });
    } else {
      toast({ title: tr("سُجل الاستلام وأُضيف المخزون ورُحِّل قيده") });
    }
    await load();
  }

  function loadPoIntoInvoice(poId: string) {
    setInvPo(poId);
    const po = orders.find((o) => str(o.id) === poId);
    if (!po) { setInvDraft([emptyLine()]); return; }
    setInvSupplier(str(po.supplier_id));
    setInvWarehouse(str(po.warehouse_id));
    setInvDraft(linesOfPo(poId).map((l) => ({
      key: ++lk, product_id: str(l.product_id), description: str(l.description),
      quantity: Math.max(0, (received.get(str(l.id)) ?? 0) - invoicedOnPoLine(str(l.id))),
      unit_price: num(l.unit_price), discount_percent: num(l.discount_percent),
      vat_rate: num(l.vat_rate), po_line_id: str(l.id),
    })));
  }

  /** مطابقة مسودة فاتورة المورد الحالية مقابل أمرها واستلامها. */
  const currentMatch = useMemo(() => {
    if (!invPo) return null;
    const inputs = invDraft.filter((l) => l.po_line_id).map((l) => {
      const poLine = poLines.find((p) => str(p.id) === l.po_line_id);
      return {
        orderedQty: num(poLine?.quantity), orderedPrice: num(poLine?.unit_price),
        receivedQty: received.get(l.po_line_id ?? "") ?? 0,
        invoicedQty: invoicedOnPoLine(l.po_line_id ?? "") + l.quantity,
        invoicePrice: l.unit_price,
      };
    });
    return inputs.length ? threeWayMatch(inputs) : null;
  }, [invPo, invDraft, poLines, received, invoicedOnPoLine]);

  async function createSupplierInvoice(issue: boolean) {
    const supplier = suppliers.find((s) => str(s.id) === invSupplier);
    if (!supplier) { toast({ title: tr("اختر المورد"), variant: "destructive" }); return; }
    const lines = invDraft.filter((l) => l.description.trim() && l.quantity > 0);
    if (!lines.length) { toast({ title: tr("أضف بنداً واحداً على الأقل بوصف وكمية وسعر"), variant: "destructive" }); return; }
    if (issue && invPo && currentMatch && currentMatch.status !== "matched") {
      toast({ title: tr("المطابقة الثلاثية غير مكتملة: {0}؛ احفظها مسودة وصحح الفرق قبل الإصدار", tr(MATCH_LABEL[currentMatch.status])), variant: "destructive" });
      return;
    }
    const counterAcc = invPo ? grniAcc : expenseAcc;
    if (issue && (!apAcc || !counterAcc)) {
      toast({ title: tr("اختر حساب الذمم الدائنة والحساب المقابل قبل الإصدار"), variant: "destructive" }); return;
    }
    const totals = invoiceTotals(lines);
    if (issue && totals.vat > 0 && !vatAcc) {
      toast({ title: tr("اختر حساب ضريبة القيمة المضافة"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const number = `PUR-${today.slice(0, 4)}-${String(invoices.length + 1).padStart(4, "0")}`;
    const res = await db.from("invoices").insert({
      company_id: company?.id ?? null, kind: "purchase", number,
      partner_name: str(supplier.name), partner_vat_number: str(supplier.vat_number) || null,
      supplier_id: invSupplier, purchase_order_id: invPo || null,
      issue_date: invDate, due_date: invDue || null, status: "draft", ...totals,
      receivable_payable_account_id: apAcc || null,
      revenue_expense_account_id: counterAcc || null, vat_account_id: vatAcc || null,
      match_status: invPo ? currentMatch?.status ?? null : "not_applicable",
      matched_at: invPo && currentMatch?.status === "matched" ? new Date().toISOString() : null,
      created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ فاتورة المورد"), description: res.error?.message, variant: "destructive" }); return;
    }
    const invoiceId = str(res.data.id);
    const le = await db.from("invoice_lines").insert(lines.map((l) => ({
      company_id: company?.id ?? null, invoice_id: invoiceId, description: l.description.trim(),
      quantity: l.quantity, unit_price: l.unit_price,
      discount_percent: l.discount_percent, vat_rate: l.vat_rate,
      ...(l.product_id ? { product_id: l.product_id } : {}),
      ...(invWarehouse ? { warehouse_id: invWarehouse } : {}),
      ...(l.po_line_id ? { purchase_order_line_id: l.po_line_id } : {}),
    })));
    if (le.error) {
      // فشل جزئي: لا إصدار ولا إشعار نجاح فوق فاتورة بلا بنود.
      setSaving(false);
      toast({ title: tr("حُفظ رأس فاتورة المورد وفشلت بنودها؛ لم تُصدر"), description: le.error.message, variant: "destructive" });
      await load();
      return;
    }
    await logAudit("المشتريات", "invoices", "إنشاء فاتورة مورد", number);
    if (issue) {
      await issueSupplierInvoice({
        id: invoiceId, number, partner_name: str(supplier.name), issue_date: invDate,
        purchase_order_id: invPo || null, ...totals,
        receivable_payable_account_id: apAcc, revenue_expense_account_id: counterAcc,
        vat_account_id: vatAcc,
      }, lines);
    } else toast({ title: tr("حُفظت فاتورة المورد مسودة") });
    setSaving(false); setInvDraft([emptyLine()]); setInvPo("");
    await load();
  }

  async function issueSupplierInvoice(inv: Row, passedLines?: DraftLine[]) {
    const poId = str(inv.purchase_order_id);
    const lines: DraftLine[] = passedLines ?? invLines
      .filter((l) => str(l.invoice_id) === str(inv.id))
      .map((l) => ({
        key: ++lk, product_id: str(l.product_id), description: str(l.description),
        quantity: num(l.quantity), unit_price: num(l.unit_price),
        discount_percent: num(l.discount_percent), vat_rate: num(l.vat_rate),
        po_line_id: str(l.purchase_order_line_id) || undefined,
      }));
    if (poId) {
      const match = threeWayMatch(lines.filter((l) => l.po_line_id).map((l) => {
        const poLine = poLines.find((p) => str(p.id) === l.po_line_id);
        return {
          orderedQty: num(poLine?.quantity), orderedPrice: num(poLine?.unit_price),
          receivedQty: received.get(l.po_line_id ?? "") ?? 0,
          invoicedQty: invoicedOnPoLine(l.po_line_id ?? "", str(inv.id)) + l.quantity,
          invoicePrice: l.unit_price,
        };
      }));
      if (match.status !== "matched") {
        toast({ title: tr("المطابقة الثلاثية غير مكتملة: {0}؛ صحح الفرق قبل الإصدار", tr(MATCH_LABEL[match.status])), variant: "destructive" });
        await db.from("invoices").update({ match_status: match.status }).eq("id", str(inv.id));
        await load();
        return;
      }
    }
    const totals = {
      subtotal: num(inv.subtotal), discount: num(inv.discount), taxable: num(inv.taxable),
      vat: num(inv.vat), total: num(inv.total),
    };
    /* فاتورة مباشرة بلا أمر شراء تضيف مخزون بنودها المتتبعة؛ المرتبطة بأمر
       أضافها الاستلام فلا إضافة ثانية. */
    if (!poId) {
      const tracked = lines.filter((l) => {
        const product = products.find((p) => str(p.id) === l.product_id);
        return product && product.is_stock_tracked !== false;
      });
      if (tracked.length && !invWarehouse) {
        toast({ title: tr("اختر مستودعاً لإضافة مخزون فاتورة المورد المباشرة"), variant: "destructive" }); return;
      }
      if (tracked.length) {
        const { data: auth } = await db.auth.getUser();
        const mv = await db.from("stock_movements").insert(tracked.map((l) => ({
          company_id: company?.id ?? null, product_id: l.product_id,
          warehouse_id: invWarehouse, kind: "in", quantity: l.quantity,
          unit_cost: Math.round(l.unit_price * (1 - l.discount_percent / 100) * 10000) / 10000,
          movement_date: str(inv.issue_date) || today, source_type: "purchase_invoice",
          source_id: str(inv.id), reference: str(inv.number), created_by: auth.user?.id ?? null,
        })));
        if (mv.error) {
          toast({ title: tr("فشل إضافة المخزون"), description: mv.error.message, variant: "destructive" }); return;
        }
      }
    }
    const journal = await insertJournal(
      `${tr("فاتورة مورد")} ${str(inv.number)} — ${str(inv.partner_name)}`,
      str(inv.issue_date) || today, str(inv.number),
      issueJournalLines("purchase", totals, {
        receivableOrPayable: str(inv.receivable_payable_account_id) || apAcc,
        revenueOrExpense: str(inv.revenue_expense_account_id) || (poId ? grniAcc : expenseAcc),
        vat: str(inv.vat_account_id) || vatAcc,
      }));
    if (!journal.id) {
      toast({ title: tr("فشل ترحيل قيد فاتورة المورد"), description: journal.error ?? undefined, variant: "destructive" }); return;
    }
    await db.from("invoices").update({
      status: "issued", journal_entry_id: journal.id,
      match_status: poId ? "matched" : "not_applicable",
      matched_at: poId ? new Date().toISOString() : null,
      stock_posted_at: new Date().toISOString(),
    }).eq("id", str(inv.id));
    toast({ title: tr("أُصدرت فاتورة المورد ورُحِّل قيدها") });
    await load();
  }

  async function recordPayment(inv: Row) {
    const paid = paidBy.get(str(inv.id)) ?? 0;
    const invalid = validatePayment(num(inv.total), paid, payAmount);
    if (invalid) { toast({ title: tr(invalid), variant: "destructive" }); return; }
    const bank = banks.find((b) => str(b.id) === payBank);
    const bankLedger = bankLedgerAccountId(bank) || findAccount(accounts, ["1110"], ["نقد"], ["asset"]);
    if (!bankLedger) { toast({ title: tr("اختر حساباً بنكياً أو نقدياً للدفعة"), variant: "destructive" }); return; }
    setSaving(true);
    const journal = await insertJournal(
      `${tr("سداد فاتورة مورد")} ${str(inv.number)}`, today, str(inv.number),
      paymentJournalLines("purchase", payAmount, bankLedger,
        str(inv.receivable_payable_account_id) || apAcc));
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل ترحيل قيد السداد"), description: journal.error ?? undefined, variant: "destructive" }); return;
    }
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("invoice_payments").insert({
      company_id: company?.id ?? null, invoice_id: str(inv.id),
      bank_account_id: payBank || null, amount: payAmount, payment_date: today,
      journal_entry_id: journal.id, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) {
      setSaving(false);
      toast({ title: tr("فشل حفظ السداد"), description: res.error.message, variant: "destructive" }); return;
    }
    let bankTxnError: string | null = null;
    if (res.data && payBank) {
      let body: Row = {
        company_id: company?.id ?? null, bank_account_id: payBank, txn_date: today,
        transaction_date: today, description: `${tr("سداد")} ${str(inv.number)}`,
        amount: -payAmount, invoice_payment_id: str(res.data.id),
        reconciled: true, reconciled_at: new Date().toISOString(),
      };
      for (let attempt = 0; attempt < 12; attempt++) {
        const bt = await db.from("bank_transactions").insert(body).select("id").single();
        if (!bt.error) break;
        const next = adaptInsertBody(body, bt.error.message || "");
        if (!next) { bankTxnError = bt.error.message; break; }
        body = next;
      }
    }
    const newStatus = deriveStatus(
      { status: "issued", total: num(inv.total), due_date: str(inv.due_date) || null }, paid + payAmount);
    await db.from("invoices").update({ status: newStatus }).eq("id", str(inv.id));
    await logAudit("المشتريات", "invoice_payments", "سداد فاتورة مورد",
      `${str(inv.number)} — ${payAmount}${bankTxnError ? ` — فشل حركة البنك: ${bankTxnError}` : ""}`);
    setSaving(false); setPayFor(null); setPayAmount(0);
    if (bankTxnError) {
      toast({ title: tr("سُجل السداد لكن فشل قيده في حركة البنك"), description: bankTxnError, variant: "destructive" });
    } else {
      toast({ title: tr("سُجل السداد ورُحِّل قيده") });
    }
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (error && !suppliers.length && !orders.length) return (
    <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل المشتريات")}</AlertTitle>
      <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
  );
  if (missing) return (
    <Alert><AlertTitle>{tr("المشتريات غير مفعّلة بعد")}</AlertTitle>
      <AlertDescription>{tr("جداول الموردين وأوامر الشراء والاستلام لم تُطبَّق على قاعدة البيانات بعد. بعد تطبيق هجرة المشتريات ستظهر هنا الدورة كاملة من الأمر إلى السداد.")}</AlertDescription></Alert>
  );

  const receivableOrders = orders.filter((o) => ["approved", "partially_received"].includes(poStatus(o)));
  const receiptPoRow = orders.find((o) => str(o.id) === receiptPo);
  const openInvoices = invoices.filter((i) => !["draft", "cancelled"].includes(str(i.status)));
  const totalPayable = openInvoices.reduce((s, i) =>
    s + remainingAmount(num(i.total), paidBy.get(str(i.id)) ?? 0), 0);

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive"><AlertTitle>{tr("تعذر تحديث جزء من بيانات المشتريات؛ المعروض آخر بيانات ناجحة")}</AlertTitle>
          <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("موردون نشطون")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(suppliers.filter((s) => s.is_active !== false).length)}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("أوامر بانتظار الاعتماد")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(orders.filter((o) => o.status === "pending_approval").length)}</p></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("ذمم دائنة للموردين")}</CardTitle></CardHeader>
          <CardContent><p className="text-xl font-bold">{fmt(totalPayable)} {tr("ريال")}</p></CardContent></Card>
      </div>

      <Tabs defaultValue="orders">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="requests">{tr("طلبات الشراء والاعتماد")}</TabsTrigger>
          <TabsTrigger value="suppliers">{tr("الموردون")}</TabsTrigger>
          <TabsTrigger value="orders">{tr("أوامر الشراء")}</TabsTrigger>
          <TabsTrigger value="receipts">{tr("الاستلام")}</TabsTrigger>
          <TabsTrigger value="invoices">{tr("فواتير الموردين والمطابقة")}</TabsTrigger>
          <TabsTrigger value="payments">{tr("السداد")}</TabsTrigger>
        </TabsList>

        <TabsContent value="requests" className="space-y-4"><PurchaseRequests /></TabsContent>
        <TabsContent value="suppliers" className="space-y-4">
          <Card><CardHeader><CardTitle>{editSupplier ? tr("تعديل مورد") : tr("مورد جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1"><Label>{tr("رمز المورد")}</Label>
                  <Input value={supCode} onChange={(e) => setSupCode(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("اسم المورد")}</Label>
                  <Input value={supName} onChange={(e) => setSupName(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الرقم الضريبي للمورد")}</Label>
                  <Input value={supVat} onChange={(e) => setSupVat(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("البريد الإلكتروني")}</Label>
                  <Input value={supEmail} onChange={(e) => setSupEmail(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("الهاتف")}</Label>
                  <Input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("أجل السداد بالأيام")}</Label>
                  <Input type="number" min="0" value={supTerms || ""} onChange={(e) => setSupTerms(Number(e.target.value) || 0)} /></div>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void saveSupplier()}>{tr("حفظ المورد")}</Button>
                {editSupplier && <Button variant="outline" onClick={() => { setEditSupplier(""); setSupCode(""); setSupName(""); }}>{tr("إلغاء التعديل")}</Button>}
              </div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("قائمة الموردين وأرصدتهم")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {suppliers.length === 0 && <p className="text-muted-foreground">{tr("لا موردين بعد.")}</p>}
              {suppliers.map((s) => (
                <div key={str(s.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                  <span className="font-semibold">{str(s.code)}</span><span>{str(s.name)}</span>
                  <Badge variant={s.is_active === false ? "outline" : "secondary"}>
                    {s.is_active === false ? tr("معطّل") : tr("نشط")}</Badge>
                  <span>{tr("الرصيد المستحق")}: {fmt(supplierBalance(
                    invoices.map((i) => ({ id: str(i.id), supplier_id: str(i.supplier_id) || null, status: str(i.status), total: num(i.total) })),
                    payments.map((p) => ({ invoice_id: str(p.invoice_id), amount: num(p.amount) })),
                    str(s.id)))} {tr("ريال")}</span>
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => {
                    setEditSupplier(str(s.id)); setSupCode(str(s.code)); setSupName(str(s.name));
                    setSupVat(str(s.vat_number)); setSupEmail(str(s.email)); setSupPhone(str(s.phone));
                    setSupTerms(num(s.payment_terms_days));
                  }}>{tr("تعديل")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void (async () => {
                    await db.from("suppliers").update({ is_active: s.is_active === false }).eq("id", str(s.id));
                    await load();
                  })()}>{s.is_active === false ? tr("تفعيل") : tr("تعطيل")}</Button>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="orders" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("أمر شراء جديد")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("المورد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={poSupplier} onChange={(e) => setPoSupplier(e.target.value)}>
                    <option value="">{tr("اختر المورد…")}</option>
                    {suppliers.filter((s) => s.is_active !== false)
                      .map((s) => <option key={str(s.id)} value={str(s.id)}>{str(s.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("مستودع الاستلام")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={poWarehouse} onChange={(e) => setPoWarehouse(e.target.value)}>
                    <option value="">{tr("اختر المستودع…")}</option>
                    {warehouses.filter((w) => w.is_active !== false)
                      .map((w) => <option key={str(w.id)} value={str(w.id)}>{str(w.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("تاريخ الأمر")}</Label>
                  <Input type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("التسليم المتوقع")}</Label>
                  <Input type="date" value={poExpected} onChange={(e) => setPoExpected(e.target.value)} /></div>
              </div>
              {draftLinesEditor(poDraft, setPoDraft, "purchase_price")}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-bold">{tr("الإجمالي")}: {fmt(invoiceTotals(poDraft).total)} {tr("ريال")}</span>
                <span className="flex-1" />
                <Button variant="secondary" disabled={saving} onClick={() => void createPo(false)}>{tr("حفظ مسودة")}</Button>
                <Button disabled={saving} onClick={() => void createPo(true)}>{tr("إرسال للاعتماد")}</Button>
              </div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("أوامر الشراء")}</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="space-y-1"><Label>{tr("سبب الرفض (عند الرفض)")}</Label>
                <Input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></div>
              {orders.length === 0 && <p className="text-muted-foreground">{tr("لا أوامر شراء بعد.")}</p>}
              {orders.map((po) => {
                const status = poStatus(po);
                return (
                  <div key={str(po.id)} className="space-y-1 border-b py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{str(po.number)}</span>
                      <span>{supplierName(str(po.supplier_id))}</span>
                      <span>{str(po.order_date)}</span>
                      <span className="font-semibold">{fmt(num(po.total))} {tr("ريال")}</span>
                      <Badge variant={status === "received" ? "default" : status === "rejected" || status === "cancelled" ? "destructive" : "secondary"}>
                        {tr(PO_LABEL[status])}</Badge>
                      <span className="flex-1" />
                      {status === "draft" && <Button size="sm" onClick={() => void transitionPo(po, "pending_approval")}>{tr("إرسال للاعتماد")}</Button>}
                      {status === "pending_approval" && <Button size="sm" onClick={() => void transitionPo(po, "approved")}>{tr("اعتماد")}</Button>}
                      {status === "pending_approval" && <Button size="sm" variant="outline" onClick={() => void transitionPo(po, "rejected")}>{tr("رفض")}</Button>}
                      {["draft", "pending_approval", "approved"].includes(status) &&
                        <Button size="sm" variant="ghost" onClick={() => void transitionPo(po, "cancelled")}>{tr("إلغاء")}</Button>}
                    </div>
                    <p className="text-muted-foreground">
                      {linesOfPo(str(po.id)).map((l) =>
                        `${str(l.description)}: ${fmt(received.get(str(l.id)) ?? 0)}/${fmt(num(l.quantity))} × ${fmt(num(l.unit_price))}`).join(" · ")}
                      {str(po.purchase_request_id) && <>{" · "}{tr("محول من طلب شراء معتمد")}</>}
                      {str(po.rejection_reason) && <>{" · "}{tr("سبب الرفض")}: {str(po.rejection_reason)}</>}
                    </p>
                  </div>
                );
              })}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="receipts" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("استلام بضاعة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1"><Label>{tr("أمر شراء معتمد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={receiptPo}
                    onChange={(e) => { setReceiptPo(e.target.value); setReceiptQty({}); }}>
                    <option value="">{tr("اختر أمر الشراء…")}</option>
                    {receivableOrders.map((o) => <option key={str(o.id)} value={str(o.id)}>
                      {str(o.number)} — {supplierName(str(o.supplier_id))}</option>)}
                  </select></div>
                {accountSelect(invAcc, setInvAcc, "حساب المخزون")}
                {accountSelect(grniAcc, setGrniAcc, "حساب بضاعة مستلمة غير مفوترة")}
              </div>
              {receiptPoRow && linesOfPo(receiptPo).map((l) => {
                const remaining = remainingToReceive(num(l.quantity), received.get(str(l.id)) ?? 0);
                return (
                  <div key={str(l.id)} className="grid items-end gap-2 md:grid-cols-[3fr_1fr_1fr_1fr]">
                    <span>{str(l.description)}</span>
                    <span>{tr("المطلوب")}: {fmt(num(l.quantity))}</span>
                    <span>{tr("المستلم")}: {fmt(received.get(str(l.id)) ?? 0)}</span>
                    <div className="space-y-1"><Label>{tr("استلام الآن (المتبقي {0})", fmt(remaining))}</Label>
                      <Input type="number" min="0" step="0.001" value={receiptQty[str(l.id)] || ""}
                        onChange={(e) => setReceiptQty((p) => ({ ...p, [str(l.id)]: Number(e.target.value) || 0 }))} /></div>
                  </div>
                );
              })}
              <Button disabled={saving || !receiptPo} onClick={() => void postReceipt()}>{tr("تسجيل الاستلام")}</Button>
              <p className="text-sm text-muted-foreground">
                {tr("الاستلام يضيف مخزون المنتجات المتتبعة ويولّد قيد مدين مخزون / دائن بضاعة مستلمة غير مفوترة، ولا يتجاوز المتبقي من الأمر.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("سجل الاستلامات")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {receipts.length === 0 && <p className="text-muted-foreground">{tr("لا استلامات بعد.")}</p>}
              {receipts.map((r) => (
                <div key={str(r.id)} className="flex flex-wrap gap-2 border-b py-2">
                  <span className="font-semibold">{str(r.number)}</span>
                  <span>{str(r.receipt_date)}</span>
                  <span>{receiptLines.filter((l) => str(l.goods_receipt_id) === str(r.id))
                    .map((l) => fmt(num(l.quantity_received))).join(" + ")}</span>
                </div>
              ))}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="invoices" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("فاتورة مورد جديدة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("أمر الشراء (اختياري)")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={invPo}
                    onChange={(e) => loadPoIntoInvoice(e.target.value)}>
                    <option value="">{tr("فاتورة مباشرة بلا أمر")}</option>
                    {orders.filter((o) => ["approved", "partially_received", "received"].includes(poStatus(o)))
                      .map((o) => <option key={str(o.id)} value={str(o.id)}>
                        {str(o.number)} — {supplierName(str(o.supplier_id))}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("المورد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={invSupplier} onChange={(e) => setInvSupplier(e.target.value)}>
                    <option value="">{tr("اختر المورد…")}</option>
                    {suppliers.filter((s) => s.is_active !== false)
                      .map((s) => <option key={str(s.id)} value={str(s.id)}>{str(s.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("المستودع")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={invWarehouse} onChange={(e) => setInvWarehouse(e.target.value)}>
                    <option value="">{tr("اختر المستودع…")}</option>
                    {warehouses.filter((w) => w.is_active !== false)
                      .map((w) => <option key={str(w.id)} value={str(w.id)}>{str(w.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("تاريخ الفاتورة")}</Label>
                  <Input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("تاريخ الاستحقاق")}</Label>
                  <Input type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} /></div>
                {accountSelect(apAcc, setApAcc, "حساب الذمم الدائنة")}
                {invPo
                  ? accountSelect(grniAcc, setGrniAcc, "حساب بضاعة مستلمة غير مفوترة")
                  : accountSelect(expenseAcc, setExpenseAcc, "حساب المصروف أو المخزون")}
                {accountSelect(vatAcc, setVatAcc, "حساب ضريبة القيمة المضافة")}
              </div>
              {draftLinesEditor(invDraft, setInvDraft, "purchase_price")}
              {currentMatch && (
                <Alert variant={currentMatch.status === "matched" ? "default" : "destructive"}>
                  <AlertTitle>{tr("المطابقة الثلاثية")}: {tr(MATCH_LABEL[currentMatch.status])}</AlertTitle>
                  <AlertDescription>
                    {currentMatch.lines.map((l, i) =>
                      `${i + 1}: ${tr(MATCH_LABEL[l.status])} (${tr("فرق كمية")} ${fmt(l.qtyVariance)}، ${tr("فرق سعر")} ${fmt(l.priceVariance)})`).join(" · ")}
                  </AlertDescription></Alert>
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-bold">{tr("الإجمالي")}: {fmt(invoiceTotals(invDraft).total)} {tr("ريال")}</span>
                <span className="flex-1" />
                <Button variant="secondary" disabled={saving} onClick={() => void createSupplierInvoice(false)}>{tr("حفظ مسودة")}</Button>
                <Button disabled={saving} onClick={() => void createSupplierInvoice(true)}>{tr("إصدار وترحيل القيد")}</Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {tr("فاتورة الأمر لا تُصدر إلا بمطابقة كمية لا تتجاوز المستلم وسعر يساوي سعر الأمر، وقيدها يقفل حساب البضاعة المستلمة غير المفوترة مقابل الذمم الدائنة والضريبة. الفاتورة المباشرة تضيف مخزون بنودها المتتبعة.")}
              </p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("فواتير الموردين")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {invoices.length === 0 && <p className="text-muted-foreground">{tr("لا فواتير موردين بعد.")}</p>}
              {invoices.map((inv) => {
                const paid = paidBy.get(str(inv.id)) ?? 0;
                const status = deriveStatus({ status: str(inv.status) as InvoiceStatus, total: num(inv.total), due_date: str(inv.due_date) || null }, paid);
                return (
                  <div key={str(inv.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                    <span className="font-semibold">{str(inv.number)}</span>
                    <span>{str(inv.partner_name)}</span><span>{str(inv.issue_date)}</span>
                    <span>{fmt(num(inv.total))} {tr("ريال")}</span>
                    <span>{tr("المتبقي")}: {fmt(remainingAmount(num(inv.total), paid))}</span>
                    <Badge variant="secondary">{tr(status === "draft" ? "مسودة" : status === "paid" ? "مدفوعة" : status === "overdue" ? "متأخرة" : status === "partially_paid" ? "مدفوعة جزئياً" : status === "cancelled" ? "ملغاة" : "مصدرة")}</Badge>
                    {str(inv.match_status) && str(inv.match_status) !== "not_applicable" &&
                      <Badge variant={inv.match_status === "matched" ? "default" : "destructive"}>
                        {tr(MATCH_LABEL[str(inv.match_status) as MatchStatus] ?? str(inv.match_status))}</Badge>}
                    <span className="flex-1" />
                    {inv.status === "draft" &&
                      <Button size="sm" onClick={() => void issueSupplierInvoice(inv)}>{tr("إصدار وترحيل")}</Button>}
                  </div>
                );
              })}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("سداد فواتير الموردين")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {openInvoices.length === 0 && <p className="text-muted-foreground">{tr("لا فواتير مصدرة بانتظار السداد.")}</p>}
              {openInvoices.map((inv) => {
                const paid = paidBy.get(str(inv.id)) ?? 0;
                const remaining = remainingAmount(num(inv.total), paid);
                return (
                  <div key={str(inv.id)} className="space-y-2 border-b py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{str(inv.number)}</span>
                      <span>{str(inv.partner_name)}</span>
                      <span>{tr("الاستحقاق")}: {str(inv.due_date) || "—"}</span>
                      <span>{tr("المتبقي")}: {fmt(remaining)} {tr("ريال")}</span>
                      <span className="flex-1" />
                      {remaining > 0 &&
                        <Button size="sm" variant="outline" onClick={() => { setPayFor(str(inv.id)); setPayAmount(remaining); }}>
                          {tr("سداد")}</Button>}
                    </div>
                    {payFor === str(inv.id) && (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="space-y-1"><Label>{tr("المبلغ")}</Label>
                          <Input type="number" min="0" step="0.01" className="w-32" value={payAmount || ""}
                            onChange={(e) => setPayAmount(Number(e.target.value) || 0)} /></div>
                        <div className="space-y-1"><Label>{tr("الحساب البنكي")}</Label>
                          <select className="h-10 rounded-md border bg-background px-2" value={payBank} onChange={(e) => setPayBank(e.target.value)}>
                            <option value="">{tr("نقدية")}</option>
                            {banks.map((b) => <option key={str(b.id)} value={str(b.id)}>{bankLabel(b)}</option>)}
                          </select></div>
                        <Button size="sm" disabled={saving} onClick={() => void recordPayment(inv)}>{tr("تسجيل وترحيل")}</Button>
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="text-muted-foreground">
                {tr("كل سداد يولّد قيد مدين ذمم دائنة / دائن بنك أو نقدية وحركة بنكية مسواة عند اختيار حساب بنكي.")}
              </p>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
