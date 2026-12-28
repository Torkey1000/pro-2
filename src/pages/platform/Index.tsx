import { t as tr } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { trialState, type PlatformAction } from "@/lib/trial";
import { MODULE_KEYS } from "@/components/billing/agreementLimits";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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
    const res = await rpc.rpc("platform_clients");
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
  const [editId, setEditId] = useState("");
  const [months, setMonths] = useState("24");
  const [maxLogin, setMaxLogin] = useState("");
  const [maxEmp, setMaxEmp] = useState("");
  const [mods, setMods] = useState<Record<string, boolean>>({});
  const openEditor = (r: Row) => {
    setEditId(String(r.company_id));
    const from = r.effective_from ? new Date(String(r.effective_from)) : null;
    const to = r.effective_to ? new Date(String(r.effective_to)) : null;
    setMonths(from && to ? String(Math.max(1, Math.round((to.getTime()-from.getTime())/2592000000))) : "24");
    setMaxLogin(r.max_login_users == null ? "" : String(r.max_login_users));
    setMaxEmp(r.max_active_employees == null ? "" : String(r.max_active_employees));
    const m = (r.modules ?? {}) as Record<string, boolean>;
    setMods(Object.fromEntries(MODULE_KEYS.map((k) => [k, m[k] !== false])));
  };
  const saveEditor = async () => {
    const res = await rpc.rpc("platform_update_client", {
      p_company_id: editId, p_months: Number(months) || 24,
      p_max_login: maxLogin ? Number(maxLogin) : null,
      p_max_employees: maxEmp ? Number(maxEmp) : null,
      p_max_branches: null, p_full_access: false, p_modules: mods });
    toast({ title: res.error ? `${tr("تعذر الحفظ")}: ${res.error.message ?? ""}` : tr("حُفظت أقسام العميل وحدوده ومدته") });
    if (!res.error) { setEditId(""); void load(); }
  };
  if (denied) return <Card><CardContent className="py-8 text-center">
    {tr("هذه اللوحة لمالك النظام فقط، وصلاحيتها منفصلة عن مالك الشركة.")}</CardContent></Card>;
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold">{tr("لوحة مالك النظام — كل العملاء")}</h1>
      <p className="text-sm text-muted-foreground">
        {tr("تمديد التجربة أو فتح النظام للعميل بموافقتك يدوياً، دون بوابة دفع. الإيقاف لا يحذف بيانات.")}</p>
      {rows === null ? <p>{tr("جارٍ التحميل…")}</p> : rows.length === 0 ?
        <Card><CardContent className="py-8 text-center">{tr("لا عملاء بعد، أو هجرة محرر العملاء لم تُطبق بعد.")}</CardContent></Card> :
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
                <Button size="sm" variant="secondary" onClick={() => openEditor(r)}>{tr("تعديل الأقسام والحدود والمدة")}</Button>
                {st.status === "suspended"
                  ? <Button size="sm" variant="outline" onClick={() => void act(String(r.company_id), "resume")}>{tr("استئناف")}</Button>
                  : <Button size="sm" variant="destructive" onClick={() => void act(String(r.company_id), "suspend")}>{tr("إيقاف")}</Button>}
                {editId === String(r.company_id) && (
                  <div className="w-full space-y-3 rounded-md border p-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div><Label>{tr("المدة بالأشهر")}</Label><Input dir="ltr" inputMode="numeric" value={months} onChange={(e)=>setMonths(e.target.value)} /></div>
                      <div><Label>{tr("مستخدمو الدخول")}</Label><Input dir="ltr" inputMode="numeric" value={maxLogin} onChange={(e)=>setMaxLogin(e.target.value)} /></div>
                      <div><Label>{tr("الموظفون النشطون")}</Label><Input dir="ltr" inputMode="numeric" value={maxEmp} onChange={(e)=>setMaxEmp(e.target.value)} /></div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {MODULE_KEYS.map((k) => (
                        <label key={k} className="flex min-h-11 items-center gap-2 rounded border px-2 text-sm">
                          <input type="checkbox" checked={mods[k] !== false}
                            onChange={(e)=>setMods({...mods,[k]:e.target.checked})} />{tr(k)}
                        </label>))}
                    </div>
                    <Button size="sm" onClick={() => void saveEditor()}>{tr("حفظ للعميل")}</Button>
                  </div>)}
              </CardContent>
            </Card>);
        })}
    </div>
  );
}
