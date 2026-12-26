import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
import { logAudit } from "@/lib/audit";
import { invoiceTotals } from "../finance/calc";
import { riyadhToday } from "../inventory/calc";
import { canConvertRequest, requestLinesToPoLines } from "./calc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const STATUS: Record<string, string> = {
  draft: "مسودة", submitted: "بانتظار الاعتماد", approved: "معتمد",
  rejected: "مرفوض", converted: "حُوّل لأمر شراء", cancelled: "ملغي",
};

/** طلب شراء ← اعتماد ← تحويل لأمر شراء مرتبط (purchase_request_id على
 *  الأمر وconverted_po_id على الطلب، بلا إعادة إدخال يدوية ولا تحويل
 *  مكرر: فحص قبل الإنشاء وفهرس فريد جزئي في هجرة 20261227040000).
 *  الاستلام يرحّل للمخزون من تبويب الاستلام. */
export default function PurchaseRequests() {
  const { toast } = useToast();
  const [company, setCompany] = useState<Row | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [missing, setMissing] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const [suppliers, setSuppliers] = useState<Row[]>([]);
  const [warehouses, setWarehouses] = useState<Row[]>([]);
  const [requestLines, setRequestLines] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [convertSupplier, setConvertSupplier] = useState<Record<string, string>>({});
  const [convertWarehouse, setConvertWarehouse] = useState<Record<string, string>>({});
  const [converting, setConverting] = useState("");

  const load = useCallback(async () => {
    setCompany(await fetchCurrentCompany());
    const [res, sup, wh, lines, po] = await Promise.all([
      db.from("purchase_requests").select("*").order("created_at", { ascending: false }),
      db.from("suppliers").select("*"),
      db.from("warehouses").select("*"),
      db.from("purchase_request_lines").select("*"),
      db.from("purchase_orders").select("*"),
    ]);
    setMissing(isMissingTable(res.error));
    if (!res.error) setRows((res.data ?? []).filter((r) => !r.deleted_at));
    if (!sup.error) setSuppliers((sup.data ?? []).filter((x) => x.is_active !== false));
    if (!wh.error) setWarehouses((wh.data ?? []).filter((x) => x.is_active !== false));
    if (!lines.error) setRequestLines(lines.data ?? []);
    if (!po.error) setOrders(po.data ?? []);
  }, []);

  /** أمر الشراء المرتبط بطلب (من converted_po_id أو purchase_request_id). */
  const linkedPo = (r: Row): Row | undefined =>
    orders.find((o) => str(o.id) === str(r.converted_po_id)
      || (str(o.purchase_request_id) && str(o.purchase_request_id) === str(r.id)));
  useEffect(() => { void load(); }, [load]);

  async function create(status: string) {
    if (!f.title?.trim()) { toast({ title: tr("اكتب عنوان طلب الشراء"), variant: "destructive" }); return; }
    const { data: auth } = await db.auth.getUser();
    const total = (Number(f.quantity) || 1) * (Number(f.estimated_price) || 0);
    const res = await db.from("purchase_requests").insert({
      company_id: company?.id ?? null, title: f.title,
      justification: f.justification || null, needed_by: f.needed_by || null,
      estimated_total: total, status, requested_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) { toast({ title: tr("فشل إنشاء الطلب"), description: res.error.message, variant: "destructive" }); return; }
    const le = await db.from("purchase_request_lines").insert({
      company_id: company?.id ?? null, request_id: res.data?.id,
      description: f.line_description || f.title,
      quantity: Number(f.quantity) || 1, estimated_price: Number(f.estimated_price) || 0,
    });
    if (le.error) {
      toast({ title: tr("حُفظ رأس طلب الشراء وفشل بنده"), description: le.error.message, variant: "destructive" });
      await load(); return;
    }
    await logAudit("المشتريات", "purchase_requests",
      status === "submitted" ? "إنشاء طلب شراء وإرساله للاعتماد" : "إنشاء طلب شراء مسودة",
      f.title);
    toast({ title: tr("حُفظ طلب الشراء") }); setF({}); await load();
  }

  async function decide(r: Row, status: string) {
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("purchase_requests").update({
      status, approved_by: auth.user?.id ?? null, updated_at: new Date().toISOString(),
    }).eq("id", str(r.id));
    if (res.error) { toast({ title: tr("فشل القرار"), description: res.error.message, variant: "destructive" }); return; }
    await logAudit("المشتريات", "purchase_requests", `حالة طلب شراء: ${status}`, str(r.title));
    toast({ title: tr("حُفظ القرار") }); await load();
  }

  /**
   * تحويل طلب معتمد لأمر شراء مسودة مرتبط به، بنوده من بنود الطلب.
   * منع التكرار: إعادة قراءة الأوامر قبل الإنشاء؛ إن وُجد أمر مرتبط
   * (محاولة سابقة فشلت بعد إنشائه) يُستكمل ربطه/بنوده بدل إنشاء ثانٍ،
   * والفهرس الفريد على purchase_request_id حارس أخير في القاعدة.
   */
  async function convert(r: Row) {
    const requestId = str(r.id);
    const supplierId = convertSupplier[requestId] ?? "";
    if (!supplierId) { toast({ title: tr("اختر المورد قبل تحويل الطلب لأمر شراء"), variant: "destructive" }); return; }
    const lines = requestLinesToPoLines(requestLines
      .filter((l) => str(l.request_id) === requestId)
      .map((l) => ({
        product_id: str(l.product_id) || null, description: str(l.description),
        quantity: num(l.quantity), estimated_price: num(l.estimated_price),
      })));
    if (!lines.length) { toast({ title: tr("طلب الشراء بلا بنود صالحة للتحويل"), variant: "destructive" }); return; }
    setConverting(requestId);
    const fresh = await db.from("purchase_orders").select("*");
    const existing = (fresh.data ?? []).find((o) =>
      str(o.id) === str(r.converted_po_id)
      || (str(o.purchase_request_id) && str(o.purchase_request_id) === requestId));
    if (existing && str(r.status) === "converted") {
      setConverting("");
      toast({ title: tr("الطلب محوّل مسبقاً لأمر الشراء {0}", str(existing.number)), variant: "destructive" });
      await load(); return;
    }
    if (!existing && !canConvertRequest(str(r.status), null)) {
      setConverting("");
      toast({ title: tr("لا يُحوَّل إلا طلب معتمد"), variant: "destructive" });
      return;
    }
    const { data: auth } = await db.auth.getUser();
    let poId = existing ? str(existing.id) : "";
    let poNumber = existing ? str(existing.number) : "";
    if (!existing) {
      const today = riyadhToday();
      poNumber = `PO-${today.slice(0, 4)}-${String((fresh.data ?? []).length + 1).padStart(4, "0")}`;
      const res = await db.from("purchase_orders").insert({
        company_id: company?.id ?? null, number: poNumber, supplier_id: supplierId,
        warehouse_id: convertWarehouse[requestId] || null,
        purchase_request_id: requestId, order_date: today,
        expected_date: str(r.needed_by) || null, status: "draft",
        ...invoiceTotals(lines), created_by: auth.user?.id ?? null,
        notes: `${tr("محول من طلب شراء")}: ${str(r.title)}`,
      }).select("id").single();
      if (res.error || !res.data) {
        setConverting("");
        toast({ title: tr("فشل تحويل الطلب لأمر شراء"), description: res.error?.message, variant: "destructive" });
        await load(); return;
      }
      poId = str(res.data.id);
    }
    // بنود الأمر: تُدرج إن لم توجد (محاولة سابقة توقفت بعد الرأس).
    const existingLines = await db.from("purchase_order_lines").select("*");
    const hasLines = (existingLines.data ?? []).some((l) => str(l.purchase_order_id) === poId);
    if (!hasLines) {
      const le = await db.from("purchase_order_lines").insert(lines.map((l) => ({
        company_id: company?.id ?? null, purchase_order_id: poId, ...l,
      })));
      if (le.error) {
        setConverting("");
        toast({ title: tr("أُنشئ أمر الشراء {0} وفشلت بنوده؛ أعد التحويل لاستكماله لا لإنشاء آخر", poNumber),
          description: le.error.message, variant: "destructive" });
        await load(); return;
      }
    }
    const upd = await db.from("purchase_requests").update({
      status: "converted", converted_po_id: poId, updated_at: new Date().toISOString(),
    }).eq("id", requestId);
    setConverting("");
    if (upd.error) {
      toast({ title: tr("أُنشئ أمر الشراء {0} وفشل ربط الطلب به؛ أعد التحويل لاستكمال الربط", poNumber),
        description: upd.error.message, variant: "destructive" });
      await load(); return;
    }
    await logAudit("المشتريات", "purchase_requests", "تحويل طلب شراء لأمر شراء",
      `${str(r.title)} ← ${poNumber}`);
    toast({ title: tr("حُوّل الطلب لأمر الشراء {0} مسودة؛ راجعه وأرسله للاعتماد من تبويب أوامر الشراء", poNumber) });
    await load();
  }

  return (
    <div className="space-y-3">
      {missing && <Alert><AlertTitle>{tr("جدول طلبات الشراء لم يُطبق بعد")}</AlertTitle>
        <AlertDescription>{tr("يعمل بعد تطبيق هجرة 20261227010000 على Supabase. أوامر الشراء والاستلام والمطابقة في التبويبات المجاورة.")}</AlertDescription></Alert>}
      <Card><CardHeader className="pb-2"><CardTitle className="text-[15px]">{tr("طلب شراء جديد")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="ds-grid">
            <div className="ds-field"><Label>{tr("العنوان")}</Label><Input value={f.title ?? ""} onChange={(e) => set("title", e.target.value)} /></div>
            <div className="ds-field"><Label>{tr("المبرر")}</Label><Input value={f.justification ?? ""} onChange={(e) => set("justification", e.target.value)} /></div>
            <div className="ds-field"><Label>{tr("البند")}</Label><Input value={f.line_description ?? ""} onChange={(e) => set("line_description", e.target.value)} /></div>
            <div className="ds-field"><Label>{tr("الكمية")}</Label><Input type="number" value={f.quantity ?? ""} onChange={(e) => set("quantity", e.target.value)} /></div>
            <div className="ds-field"><Label>{tr("السعر التقديري")}</Label><Input type="number" value={f.estimated_price ?? ""} onChange={(e) => set("estimated_price", e.target.value)} /></div>
            <div className="ds-field"><Label>{tr("مطلوب قبل")}</Label><Input type="date" value={f.needed_by ?? ""} onChange={(e) => set("needed_by", e.target.value)} /></div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={missing} onClick={() => create("draft")}>{tr("حفظ مسودة")}</Button>
            <Button size="sm" disabled={missing} onClick={() => create("submitted")}>{tr("إرسال للاعتماد")}</Button>
          </div>
        </CardContent></Card>
      {rows.length === 0 ? <div className="ds-empty">{tr("لا طلبات شراء بعد")}</div> : (
        <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full text-[13px]">
          <thead><tr><th>{tr("الطلب")}</th><th>{tr("المبرر")}</th><th>{tr("التقديري")}</th><th>{tr("مطلوب قبل")}</th><th>{tr("الحالة")}</th><th>{tr("القرار")}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={str(r.id)}><td className="font-medium">{str(r.title)}</td>
            <td>{str(r.justification)}</td><td dir="ltr">{fmt(num(r.estimated_total))}</td>
            <td dir="ltr">{str(r.needed_by)}</td>
            <td><Badge variant="outline">{tr(STATUS[str(r.status)] ?? "مسودة")}</Badge></td>
            <td><div className="flex gap-1">
              {str(r.status) === "draft" && <Button size="sm" variant="outline" onClick={() => decide(r, "submitted")}>{tr("إرسال للاعتماد")}</Button>}
              {str(r.status) === "submitted" && <>
                <Button size="sm" onClick={() => decide(r, "approved")}>{tr("اعتماد")}</Button>
                <Button size="sm" variant="outline" onClick={() => decide(r, "rejected")}>{tr("رفض")}</Button></>}
              {str(r.status) === "approved" && !linkedPo(r) && <>
                <select className="h-8 rounded-md border bg-background px-1" aria-label={tr("المورد")}
                  value={convertSupplier[str(r.id)] ?? ""}
                  onChange={(e) => setConvertSupplier((p) => ({ ...p, [str(r.id)]: e.target.value }))}>
                  <option value="">{tr("اختر المورد…")}</option>
                  {suppliers.map((x) => <option key={str(x.id)} value={str(x.id)}>{str(x.name)}</option>)}
                </select>
                <select className="h-8 rounded-md border bg-background px-1" aria-label={tr("مستودع الاستلام")}
                  value={convertWarehouse[str(r.id)] ?? ""}
                  onChange={(e) => setConvertWarehouse((p) => ({ ...p, [str(r.id)]: e.target.value }))}>
                  <option value="">{tr("المستودع…")}</option>
                  {warehouses.map((x) => <option key={str(x.id)} value={str(x.id)}>{str(x.name)}</option>)}
                </select>
                <Button size="sm" disabled={converting === str(r.id)} onClick={() => void convert(r)}>
                  {tr("تحويل لأمر شراء")}</Button>
              </>}
              {(str(r.status) === "converted" || linkedPo(r)) &&
                <span className="ds-hint">{tr("أمر الشراء المرتبط")}: {str(linkedPo(r)?.number) || "—"}</span>}
            </div></td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}
