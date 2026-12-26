import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, isMissingTable, num, str, type Row } from "@/lib/ops";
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

/** طلب شراء ← اعتماد ← تحويل لأمر شراء. الاستلام يرحّل للمخزون من تبويب الاستلام. */
export default function PurchaseRequests() {
  const { toast } = useToast();
  const [company, setCompany] = useState<Row | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [missing, setMissing] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    setCompany(await fetchCurrentCompany());
    const res = await db.from("purchase_requests").select("*").order("created_at", { ascending: false });
    setMissing(isMissingTable(res.error));
    setRows((res.data ?? []).filter((r) => !r.deleted_at));
  }, []);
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
    await db.from("purchase_request_lines").insert({
      company_id: company?.id ?? null, request_id: res.data?.id,
      description: f.line_description || f.title,
      quantity: Number(f.quantity) || 1, estimated_price: Number(f.estimated_price) || 0,
    });
    toast({ title: tr("حُفظ طلب الشراء") }); setF({}); await load();
  }

  async function decide(r: Row, status: string) {
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("purchase_requests").update({
      status, approved_by: auth.user?.id ?? null, updated_at: new Date().toISOString(),
    }).eq("id", str(r.id));
    if (res.error) { toast({ title: tr("فشل القرار"), description: res.error.message, variant: "destructive" }); return; }
    toast({ title: tr("حُفظ القرار") }); await load();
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
              {str(r.status) === "approved" && <span className="ds-hint">{tr("أنشئ أمر الشراء من تبويب أوامر الشراء ثم الاستلام يرحّل للمخزون")}</span>}
            </div></td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}
