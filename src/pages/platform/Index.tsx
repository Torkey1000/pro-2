import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { trialState, type PlatformAction } from "@/lib/trial";

type Row = Record<string, unknown>;
const rpc = supabase as unknown as {
  rpc: (f: string, a?: object) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

/** لوحة مالك النظام: شركات التجربة وتمديد/فتح/إيقاف بموافقته، بلا دفع. */
export default function PlatformPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [denied, setDenied] = useState(false);
  const { toast } = useToast();
  const load = useCallback(async () => {
    const owner = await rpc.rpc("is_platform_owner");
    if (owner.error || owner.data !== true) { setDenied(true); setRows([]); return; }
    const res = await rpc.rpc("platform_trial_companies");
    setRows(res.error ? [] : ((res.data as Row[]) ?? []));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (companyId: string, action: PlatformAction) => {
    const days = action === "extend_trial" ? 14 : action === "activate_paid" ? 365 : 1;
    const res = await rpc.rpc("platform_subscription_action",
      { p_company_id: companyId, p_action: action, p_days: days });
    toast({ title: res.error ? tr("تعذر تنفيذ الإجراء") : tr("نُفذ الإجراء وسُجل في التدقيق") });
    if (!res.error) void load();
  };
  if (denied) return <Card><CardContent className="py-8 text-center">
    {tr("هذه اللوحة لمالك النظام فقط، وصلاحيتها منفصلة عن مالك الشركة.")}</CardContent></Card>;
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{tr("لوحة مالك النظام — الشركات والتجارب")}</h1>
      <p className="text-sm text-muted-foreground">
        {tr("تمديد التجربة أو فتح النظام للعميل بموافقتك يدوياً، دون بوابة دفع. الإيقاف لا يحذف بيانات.")}</p>
      {rows === null ? <p>{tr("جارٍ التحميل…")}</p> : rows.length === 0 ?
        <Card><CardContent className="py-8 text-center">{tr("لا شركات تجربة بعد.")}</CardContent></Card> :
        rows.map((r) => {
          const st = trialState(String(r.status ?? "trial"),
            r.trial_ends_at ? String(r.trial_ends_at) : null, new Date().toISOString());
          return (
            <Card key={String(r.company_id)}>
              <CardHeader className="pb-2"><CardTitle className="text-base">
                {String(r.name ?? "")} — {tr(st.status === "trial" ? "تجربة" :
                  st.status === "active" ? "نشط" : st.status === "suspended" ? "موقوف" : "منتهي")}
                {st.daysLeft !== null && <> ({tr("المتبقي")} <span dir="ltr">{st.daysLeft}</span> {tr("يوم")})</>}
              </CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void act(String(r.company_id), "extend_trial")}>
                  {tr("تمديد التجربة 14 يوماً")}</Button>
                <Button size="sm" onClick={() => void act(String(r.company_id), "activate_paid")}>
                  {tr("فتح النظام / تفعيل مدفوع سنة")}</Button>
                {st.status === "suspended"
                  ? <Button size="sm" variant="outline" onClick={() => void act(String(r.company_id), "resume")}>{tr("استئناف")}</Button>
                  : <Button size="sm" variant="destructive" onClick={() => void act(String(r.company_id), "suspend")}>{tr("إيقاف")}</Button>}
              </CardContent>
            </Card>);
        })}
    </div>
  );
}
