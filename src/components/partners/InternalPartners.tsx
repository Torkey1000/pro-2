import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentMembership } from "@/lib/currentCompany";
import { LEGAL_FORMS } from "@/lib/trial";
import {
  conversionPlan, distributeProfit, partnerStatement, shareTotalWarning,
  totalPaidAmount, totalSharePercent, validateInternalPartner,
  type InternalPartner,
} from "@/lib/internalPartners";
import { AlertTriangle, Download, Lock, Plus } from "lucide-react";

type Row = Record<string, unknown>;
type Q = Promise<{ data: Row[] | null; error: { message: string } | null }>;
const db = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => { eq: (c: string, v: string) => { order: (c: string, o: object) => Q } };
    insert: (v: Row | Row[]) => Promise<{ error: { message: string } | null }>;
    update: (v: Row) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> } };
  };
  storage: { from: (b: string) => { upload: (p: string, f: File) => Promise<{ error: { message: string } | null }> } };
};
const fmt = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <details className="rounded-lg border p-3" open={n === 1}>
      <summary className="cursor-pointer font-medium">
        <span dir="ltr">{n}.</span> {title}
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}

export default function InternalPartners() {
  const { toast } = useToast();
  const [rows, setRows] = useState<InternalPartner[]>([]);
  const [payments, setPayments] = useState<Row[]>([]);
  const [changes, setChanges] = useState<Row[]>([]);
  const [dists, setDists] = useState<Row[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [company, setCompany] = useState<Row>({});
  const [role, setRole] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState("");
  const [f, setF] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));
  const val = (k: string) => f[k] ?? "";

  const load = useCallback(async () => {
    const m = await fetchCurrentMembership();
    if (!m) return;
    setCompanyId(m.companyId); setRole(m.role); setCompany(m.company as Row);
    const [p, pay, ch, di] = await Promise.all([
      db.from("internal_partners").select("*").eq("company_id", m.companyId).order("created_at", { ascending: true }),
      db.from("internal_partner_payments").select("*").eq("company_id", m.companyId).order("paid_date", { ascending: true }),
      db.from("internal_partner_share_changes").select("*").eq("company_id", m.companyId).order("effective_date", { ascending: true }),
      db.from("internal_partner_distributions").select("*").eq("company_id", m.companyId).order("created_at", { ascending: true }),
    ]);
    if (p.error) { setMissing(true); return; }
    setMissing(false);
    setRows((p.data ?? []).map((r) => ({
      id: String(r.id), name: String(r.name ?? ""),
      sharePercent: Number(r.share_percent ?? 0), paidAmount: Number(r.paid_amount ?? 0),
      paidDate: (r.paid_date as string) ?? null, notes: (r.notes as string) ?? null,
      status: String(r.status ?? "active"), deletedAt: (r.deleted_at as string) ?? null,
    })));
    setPayments(pay.data ?? []); setChanges(ch.data ?? []); setDists(di.data ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const partner = rows.find((r) => r.id === selected) ?? rows[0];
  const warning = shareTotalWarning(rows);
  const dist = useMemo(() => distributeProfit(rows, Number(val("profit")) || 0), [rows, f]);
  const statement = partner ? partnerStatement(partner,
    payments.filter((x) => x.internal_partner_id === partner.id)
      .map((x) => ({ amount: Number(x.amount), paidDate: x.paid_date as string, method: x.method as string })),
    changes.filter((x) => x.internal_partner_id === partner.id)
      .map((x) => ({ oldPercent: Number(x.old_percent), newPercent: Number(x.new_percent), effectiveDate: String(x.effective_date), reason: x.reason as string })),
    dists.filter((x) => x.internal_partner_id === partner.id)
      .map((x) => ({ periodLabel: String(x.period_label), amount: Number(x.amount) }))) : null;

  const fail = (e: { message: string }) =>
    toast({ title: tr("تعذر الحفظ"), description: e.message, variant: "destructive" });
  const done = (title: string) => { toast({ title }); void load(); };

  async function addPartner() {
    if (!companyId) return;
    const input = { name: val("name"), sharePercent: Number(val("share")) || 0, paidAmount: Number(val("paid")) || 0 };
    if (validateInternalPartner(input)) {
      toast({ title: tr("راجع البيانات"), description: tr("الاسم والنسبة بين 0 و100 والمبلغ المدفوع لا يكون سالباً"), variant: "destructive" });
      return;
    }
    let path: string | null = null;
    if (file) {
      path = `internal-partners/${companyId}/${Date.now()}-${file.name}`;
      const up = await db.storage.from("documents").upload(path, file);
      if (up.error) return fail(up.error);
    }
    const { error } = await db.from("internal_partners").insert({
      company_id: companyId, name: input.name.trim(), share_percent: input.sharePercent,
      paid_amount: input.paidAmount, paid_date: val("paidDate") || null,
      notes: val("notes") || null, document_name: file?.name ?? null, document_path: path,
    });
    if (error) return fail(error);
    setF({}); setFile(null); done(tr("حُفظ الشريك الداخلي"));
  }

  async function editPartner() {
    if (!companyId || !partner?.id) return;
    const { error } = await db.from("internal_partners").update({
      name: val("editName") || partner.name, notes: val("editNotes") || partner.notes,
      updated_at: new Date().toISOString(),
    }).eq("id", partner.id).eq("company_id", companyId);
    if (error) return fail(error);
    done(tr("حُفظ التعديل"));
  }

  async function exitPartner() {
    if (!companyId || !partner?.id) return;
    const { error } = await db.from("internal_partners").update({
      status: "ended", exit_date: val("exitDate") || today(),
      exit_reason: val("exitReason") || null,
      exit_settlement: Number(val("exitSettlement")) || 0,
      updated_at: new Date().toISOString(),
    }).eq("id", partner.id).eq("company_id", companyId);
    if (error) return fail(error);
    done(tr("سُجل خروج الشريك وحُفظ تاريخه"));
  }

  async function addPayment() {
    if (!companyId || !partner?.id || !(Number(val("payAmount")) !== 0)) return;
    const { error } = await db.from("internal_partner_payments").insert({
      company_id: companyId, internal_partner_id: partner.id,
      amount: Number(val("payAmount")), paid_date: val("payDate") || today(),
      method: val("payMethod") || null, notes: val("payNotes") || null,
    });
    if (error) return fail(error);
    const total = statement!.paidTotal + Number(val("payAmount"));
    await db.from("internal_partners").update({ paid_amount: total, updated_at: new Date().toISOString() })
      .eq("id", partner.id).eq("company_id", companyId);
    done(tr("حُفظت الدفعة"));
  }

  async function changeShare() {
    if (!companyId || !partner?.id) return;
    const next = Number(val("newShare"));
    if (!(next >= 0 && next <= 100)) return;
    const { error } = await db.from("internal_partner_share_changes").insert({
      company_id: companyId, internal_partner_id: partner.id,
      old_percent: partner.sharePercent, new_percent: next,
      effective_date: val("shareDate") || today(), reason: val("shareReason") || null,
    });
    if (error) return fail(error);
    await db.from("internal_partners").update({ share_percent: next, updated_at: new Date().toISOString() })
      .eq("id", partner.id).eq("company_id", companyId);
    done(tr("حُفظ تغيير النسبة بتاريخ سريانه"));
  }

  async function saveDistribution() {
    if (!companyId || !(Number(val("profit")) !== 0) || !val("period").trim()) {
      toast({ title: tr("راجع البيانات"), description: tr("أدخل مبلغ الربح واسم الفترة"), variant: "destructive" });
      return;
    }
    const active = rows.filter((r) => r.id && !r.deletedAt && (r.status ?? "active") === "active");
    const { error } = await db.from("internal_partner_distributions").insert(active.map((r) => ({
      company_id: companyId, internal_partner_id: r.id, period_label: val("period").trim(),
      profit_amount: Number(val("profit")), share_percent: r.sharePercent,
      amount: Math.round(Number(val("profit")) * r.sharePercent) / 100,
      paid_date: val("distDate") || null,
    })));
    if (error) return fail(error);
    done(tr("حُفظ تقرير التوزيع"));
  }

  function exportCsv() {
    const lines = [
      "name,share_percent,paid_amount,status",
      ...rows.map((r) => `"${r.name.replace(/"/g, '""')}",${r.sharePercent},${r.paidAmount},${r.status ?? "active"}`),
      "", "payments", "partner,amount,date,method",
      ...payments.map((x) => `"${rows.find((r) => r.id === x.internal_partner_id)?.name ?? ""}",${x.amount},${x.paid_date ?? ""},"${String(x.method ?? "")}"`),
      "", "share_changes", "partner,old,new,effective_date,reason",
      ...changes.map((x) => `"${rows.find((r) => r.id === x.internal_partner_id)?.name ?? ""}",${x.old_percent},${x.new_percent},${x.effective_date},"${String(x.reason ?? "")}"`),
      "", "distributions", "partner,period,amount",
      ...dists.map((x) => `"${rows.find((r) => r.id === x.internal_partner_id)?.name ?? ""}","${x.period_label}",${x.amount}`),
    ];
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "internal-partners.csv"; a.click();
    URL.revokeObjectURL(a.href);
  }

  async function convert() {
    if (!companyId) return;
    const target = val("targetForm") || "llc";
    const plan = conversionPlan(rows, target);
    const snapshot = {
      taken_at: new Date().toISOString(), company,
      internal_partners: rows, payments, share_changes: changes, distributions: dists, plan,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "pre-conversion-backup.json"; a.click();
    URL.revokeObjectURL(a.href);
    const { error } = await db.from("establishment_conversions").insert({
      company_id: companyId, from_legal_form: (company.legal_form as string) ?? null,
      to_legal_form: target, new_cr_number: val("newCr") || null,
      new_cr_city: val("newCrCity") || null, new_cr_expiry: val("newCrExpiry") || null,
      snapshot, status: "prepared",
    });
    if (error) return fail(error);
    const upd = await db.from("companies").update({
      legal_form: target, cr_number: val("newCr") || company.cr_number,
      cr_city: val("newCrCity") || company.cr_city,
      cr_expiry: val("newCrExpiry") || company.cr_expiry,
    }).eq("id", companyId).eq("id", companyId);
    if (upd.error) return fail(upd.error);
    done(tr("حُفظت نسخة قبل التحويل وحُدث الشكل القانوني والسجل"));
  }

  if (role && role !== "owner" && role !== "admin") {
    return <Card><CardContent className="pt-6 text-sm">{tr("هذا القسم سري لمالك المنشأة ومديرها فقط")}</CardContent></Card>;
  }
  const field = (label: string, k: string, props: Record<string, string> = {}) => (
    <div className="space-y-1"><Label>{label}</Label>
      <Input value={val(k)} onChange={set(k)} {...props} /></div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base">
          <Lock className="h-4 w-4" />{tr("شركاء داخليون / اتفاقيون")}
        </CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            {tr("سجل داخلي سري داخل حساب منشأتك فقط، منفصل عن الشركاء المسجلين في السجل التجاري وسجل الحصص الرسمي. الحفظ هنا لمتابعة الأنصبة والمبالغ المدفوعة فقط، ولا ينشئ تسجيلاً رسمياً ولا أثراً قانونياً.")}
          </p>
          {missing && <p className="text-destructive">{tr("جدول الشركاء الداخليين غير مطبق بعد على قاعدة البيانات")}</p>}
          <div className="flex flex-wrap gap-4" dir="ltr">
            <span>{tr("مجموع النسب")}: <b>{fmt(totalSharePercent(rows))}%</b></span>
            <span>{tr("مجموع المدفوع")}: <b>{fmt(totalPaidAmount(rows))}</b></span>
          </div>
          {warning !== "ok" && warning !== "empty" && (
            <p className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              {warning === "over" ? tr("تنبيه: مجموع النسب تجاوز 100%، راجع الأنصبة")
                : tr("تنبيه: مجموع النسب لم يكتمل 100% بعد")}
            </p>
          )}
          <div className="grid gap-2">
            {rows.filter((r) => !r.deletedAt).map((r) => (
              <button key={r.id} onClick={() => setSelected(r.id ?? "")}
                className={`rounded-lg border p-3 text-start ${partner?.id === r.id ? "border-primary bg-primary/5" : ""}`}>
                <b>{r.name}</b> · <span dir="ltr">{fmt(r.sharePercent)}% · {fmt(r.paidAmount)}</span>
                {" · "}{r.status === "ended" ? tr("منتهٍ") : tr("نشط")}
              </button>
            ))}
            {!rows.length && <p className="text-muted-foreground">{tr("لا شركاء داخليون بعد")}</p>}
          </div>
          <Button variant="outline" onClick={exportCsv} className="gap-2">
            <Download className="h-4 w-4" />{tr("تصدير الشركاء والدفعات والتوزيعات")}
          </Button>
        </CardContent>
      </Card>

      <Step n={1} title={tr("إضافة شريك داخلي")}>
        <div className="grid gap-3 sm:grid-cols-2">
          {field(tr("الاسم"), "name")}
          {field(tr("النسبة %"), "share", { inputMode: "decimal", dir: "ltr" })}
          {field(tr("المبلغ المدفوع"), "paid", { inputMode: "decimal", dir: "ltr" })}
          {field(tr("تاريخ الدفع"), "paidDate", { placeholder: "2026-12-28", dir: "ltr" })}
          <div className="space-y-1"><Label>{tr("مستند الاتفاق (اختياري)")}</Label>
            <Input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          {field(tr("ملاحظات"), "notes")}
        </div>
        <Button onClick={() => void addPartner()} className="gap-2"><Plus className="h-4 w-4" />{tr("حفظ الشريك الداخلي")}</Button>
      </Step>

      <Step n={2} title={tr("تعديل أو خروج شريك")}>
        <p className="text-sm text-muted-foreground">{tr("اختر الشريك من القائمة أعلاه أولاً")}: <b>{partner?.name ?? "—"}</b></p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field(tr("الاسم الجديد"), "editName")}
          {field(tr("ملاحظات"), "editNotes")}
        </div>
        <Button variant="outline" onClick={() => void editPartner()}>{tr("حفظ التعديل")}</Button>
        <div className="grid gap-3 sm:grid-cols-3">
          {field(tr("تاريخ الخروج"), "exitDate", { placeholder: "2026-12-28", dir: "ltr" })}
          {field(tr("سبب الخروج"), "exitReason")}
          {field(tr("مبلغ التسوية"), "exitSettlement", { inputMode: "decimal", dir: "ltr" })}
        </div>
        <Button variant="outline" onClick={() => void exitPartner()}>{tr("تسجيل خروج الشريك")}</Button>
      </Step>

      <Step n={3} title={tr("دفعة جديدة من الشريك")}>
        <div className="grid gap-3 sm:grid-cols-2">
          {field(tr("مبلغ الدفعة"), "payAmount", { inputMode: "decimal", dir: "ltr" })}
          {field(tr("تاريخ الدفع"), "payDate", { placeholder: "2026-12-28", dir: "ltr" })}
          {field(tr("طريقة الدفع"), "payMethod")}
          {field(tr("ملاحظات"), "payNotes")}
        </div>
        <Button onClick={() => void addPayment()}>{tr("حفظ الدفعة")}</Button>
      </Step>

      <Step n={4} title={tr("تغيير النسبة بتاريخ سريان")}>
        <p className="text-sm">{tr("النسبة الحالية")}: <b dir="ltr">{partner ? fmt(partner.sharePercent) : 0}%</b></p>
        <div className="grid gap-3 sm:grid-cols-3">
          {field(tr("النسبة الجديدة %"), "newShare", { inputMode: "decimal", dir: "ltr" })}
          {field(tr("تاريخ السريان"), "shareDate", { placeholder: "2026-12-28", dir: "ltr" })}
          {field(tr("سبب التغيير"), "shareReason")}
        </div>
        <Button onClick={() => void changeShare()}>{tr("حفظ تغيير النسبة")}</Button>
        <p className="text-xs text-muted-foreground">{tr("يبقى التغيير السابق محفوظاً في كشف حساب الشريك")}</p>
      </Step>

      <Step n={5} title={tr("توزيع أرباح أو خسائر")}>
        <div className="grid gap-3 sm:grid-cols-3">
          {field(tr("مبلغ الربح القابل للتوزيع"), "profit", { inputMode: "decimal", dir: "ltr" })}
          {field(tr("الفترة"), "period", { placeholder: "2026-Q4", dir: "ltr" })}
          {field(tr("تاريخ الدفع"), "distDate", { placeholder: "2026-12-28", dir: "ltr" })}
        </div>
        <p className="text-xs text-muted-foreground">{tr("للخسارة أدخل المبلغ بالسالب")}</p>
        {dist.lines.map((l) => (
          <div key={l.name} className="flex justify-between border-b py-1 text-sm">
            <span>{l.name}</span><span dir="ltr">{fmt(l.sharePercent)}% = {fmt(l.amount)}</span>
          </div>
        ))}
        {!!dist.lines.length && <p dir="ltr" className="text-sm text-muted-foreground">
          {tr("الموزع")}: {fmt(dist.distributed)} · {tr("الباقي")}: {fmt(dist.remainder)}</p>}
        <Button variant="outline" onClick={() => void saveDistribution()}>{tr("حفظ التقرير")}</Button>
      </Step>

      <Step n={6} title={tr("كشف حساب الشريك")}>
        {statement ? (
          <div className="space-y-2 text-sm">
            <p><b>{statement.name}</b> · <span dir="ltr">{fmt(statement.sharePercent)}%</span></p>
            <p dir="ltr">{tr("مجموع المدفوع")}: {fmt(statement.paidTotal)} · {tr("مجموع التوزيعات")}: {fmt(statement.distributedTotal)} · {tr("صافي الموقف")}: {fmt(statement.netPosition)}</p>
            {statement.payments.map((p, i) => <p key={i} dir="ltr">{p.paidDate ?? ""} · {fmt(p.amount)} · {p.method ?? ""}</p>)}
            {statement.changes.map((c, i) => <p key={i} dir="ltr">{c.effectiveDate} · {fmt(c.oldPercent)}% → {fmt(c.newPercent)}% · {c.reason ?? ""}</p>)}
            {statement.distributions.map((d, i) => <p key={i}>{d.periodLabel} · <span dir="ltr">{fmt(d.amount)}</span></p>)}
          </div>
        ) : <p className="text-sm text-muted-foreground">{tr("لا شركاء داخليون بعد")}</p>}
      </Step>

      <Step n={7} title={tr("تحويل المؤسسة إلى شركة")}>
        <p className="text-sm text-muted-foreground">
          {tr("نحفظ نسخة كاملة قبل التحويل ونصدّرها، ثم نحدّث الشكل القانوني والسجل، وتبقى أنصبة الشركاء الاتفاقيين ودفعاتهم وتاريخهم محفوظة لتنقل إلى سجل ملكية الشركة دون فقدان.")}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>{tr("الشكل القانوني الجديد")}</Label>
            <select value={val("targetForm") || "llc"} onChange={set("targetForm")}
              className="h-10 w-full rounded-md border bg-background px-3">
              {LEGAL_FORMS.filter((x) => x.v !== "sole_establishment").map((x) =>
                <option key={x.v} value={x.v}>{tr(x.ar)}</option>)}
            </select></div>
          {field(tr("رقم السجل الجديد"), "newCr", { dir: "ltr" })}
          {field(tr("مدينة السجل"), "newCrCity")}
          {field(tr("انتهاء السجل"), "newCrExpiry", { placeholder: "2028-12-28", dir: "ltr" })}
        </div>
        <Button onClick={() => void convert()}>{tr("حفظ نسخة وتصديرها ثم التحويل")}</Button>
      </Step>
    </div>
  );
}
