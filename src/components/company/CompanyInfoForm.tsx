import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { db, str } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";

/* ملف منشأة سعودية كامل: مصدر واحد لبيانات المنشأة، والآيبان مصدره
   حسابات البنوك في المالية لا هذا الملف. حفظ يدوي منضبط فقط،
   بلا حفظ تلقائي وبلا إنذار عند مغادرة بلا تعديل. */

const LEGAL = [
  ["sole_establishment", "مؤسسة فردية"], ["llc", "ذات مسؤولية محدودة"],
  ["jsc", "مساهمة"], ["sjsc", "مساهمة مبسطة"],
  ["general_partnership", "تضامن"], ["limited_partnership", "توصية بسيطة"],
  ["professional", "مهنية"],
] as const;

type F = Record<string, string>;
const FIELDS: [string, string, string?][] = [
  ["name", "الاسم النظامي *"], ["trade_name", "الاسم التجاري"], ["name_en", "الاسم بالإنجليزية"],
  ["activity", "النشاط حسب السجل *"], ["activity_code", "رمز النشاط (ISIC)"],
  ["cr_number", "الرقم الوطني الموحد / السجل (10 خانات)"], ["cr_city", "مدينة السجل"],
  ["phone", "الجوال"], ["email", "البريد الرسمي"], ["website", "الموقع الإلكتروني"],
  ["registered_capital", "رأس المال المسجل (ريال)"], ["branch_count", "عدد الفروع"],
  ["tax_number", "الرقم الضريبي"], ["vat_number", "رقم تسجيل ضريبة القيمة المضافة (15 خانة)"],
  ["region", "المنطقة"], ["city", "المدينة"], ["district", "الحي"],
  ["street", "الشارع"], ["building_no", "رقم المبنى"], ["additional_no", "الرقم الإضافي"],
  ["unit_no", "رقم الوحدة"], ["postal_code", "الرمز البريدي"],
];

export function CompanyInfoForm() {
  const { toast } = useToast();
  const [id, setId] = useState("");
  const [f, setF] = useState<F>({});
  const [legal, setLegal] = useState("");
  const [vatReg, setVatReg] = useState(false);
  const [fyMonth, setFyMonth] = useState("1");
  const [currency, setCurrency] = useState("SAR");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => { void (async () => {
    const c = await fetchCurrentCompany().catch(() => null);
    if (c) {
      setId(str(c.id)); setLegal(str(c.legal_form));
      setVatReg(Boolean(c.vat_registered));
      setFyMonth(String(c.fiscal_year_start_month ?? 1));
      setCurrency(str(c.currency) || "SAR");
      const addr = (c.address && typeof c.address === "object" ? c.address : {}) as Record<string, unknown>;
      const next: F = {};
      for (const [k] of FIELDS) next[k] = str(c[k]) || str(addr[k]) ||
        (k === "registered_capital" && c.registered_capital != null ? String(c.registered_capital) : "") ||
        (k === "branch_count" ? String(c.branch_count ?? 1) : "");
      setF(next);
    }
    setLoading(false);
  })(); }, []);

  const set = (k: string, v: string) => { setF((p) => ({ ...p, [k]: v })); setDirty(true); };
  const valid = f.name?.trim().length >= 2 && f.activity?.trim().length >= 2 && Boolean(legal);

  async function save() {
    if (!id || !valid) return;
    setSaving(true);
    const body: Record<string, unknown> = {
      name: f.name.trim(), trade_name: f.trade_name || null, name_en: f.name_en || null,
      legal_form: legal, activity: f.activity.trim(), activity_code: f.activity_code || null,
      cr_number: f.cr_number || null, cr_city: f.cr_city || f.city || null,
      phone: f.phone || null, email: f.email || null, website: f.website || null,
      registered_capital: f.registered_capital ? Number(f.registered_capital) : null,
      branch_count: Math.max(1, Number(f.branch_count) || 1),
      tax_number: f.tax_number || null, vat_registered: vatReg,
      vat_number: vatReg ? (f.vat_number || null) : null,
      fiscal_year_start_month: Number(fyMonth), currency,
      region: f.region || null, district: f.district || null,
      building_no: f.building_no || null, additional_no: f.additional_no || null,
      unit_no: f.unit_no || null, postal_code: f.postal_code || null,
      address: { city: f.city ?? "", district: f.district ?? "", street: f.street ?? "",
        building: f.building_no ?? "", postal_code: f.postal_code ?? "", country: "السعودية" },
      contact: { email: f.email ?? "", phone: f.phone ?? "", website: f.website ?? "" },
    };
    let r = await db.from("companies").update(body).eq("id", id);
    if (r.error && /column|schema/i.test(r.error.message)) {
      // قبل تطبيق هجرة الملف: احفظ الأساسي فقط وأخبر بصراحة.
      r = await db.from("companies").update({
        name: body.name, legal_form: legal, activity: body.activity,
        cr_number: body.cr_number, cr_city: body.cr_city,
        tax_number: body.tax_number, address: body.address, contact: body.contact,
      }).eq("id", id);
      if (!r.error) toast({ title: "حُفظ الأساسي؛ بقية الحقول تنتظر تطبيق هجرة ملف المنشأة" });
    }
    setSaving(false);
    if (r.error) { toast({ title: "تعذر الحفظ", description: r.error.message, variant: "destructive" }); return; }
    setDirty(false);
    toast({ title: "حُفظ ملف المنشأة" });
  }

  if (loading) return <p className="py-8 text-center text-sm text-muted-foreground">جارٍ التحميل…</p>;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label>الشكل القانوني *</Label>
          <select className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={legal}
            onChange={(e) => { setLegal(e.target.value); setDirty(true); }}>
            <option value="">اختر الشكل القانوني</option>
            {LEGAL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {FIELDS.map(([k, label]) => (
          <div key={k} className="space-y-1.5">
            <Label htmlFor={`pf-${k}`}>{label}</Label>
            <Input id={`pf-${k}`} value={f[k] ?? ""} dir={/number|code|phone|email|website|capital|count|_no/.test(k) ? "ltr" : undefined}
              inputMode={/capital|count/.test(k) ? "decimal" : undefined}
              onChange={(e) => set(k, e.target.value)} />
          </div>
        ))}
        <div className="space-y-1.5">
          <Label>بداية السنة المالية (شهر)</Label>
          <select className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={fyMonth}
            onChange={(e) => { setFyMonth(e.target.value); setDirty(true); }}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>العملة</Label>
          <select className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={currency}
            onChange={(e) => { setCurrency(e.target.value); setDirty(true); }}>
            <option value="SAR">ريال سعودي SAR</option><option value="USD">دولار USD</option>
          </select>
        </div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={vatReg}
            onChange={(e) => { setVatReg(e.target.checked); setDirty(true); }} />
          مسجلة في ضريبة القيمة المضافة
        </label>
      </div>
      <p className="text-[13px] text-muted-foreground">
        الآيبان مصدره واحد: حسابات البنوك في المالية، ويظهر على الفواتير منها.
        رأس المال المسجل مرجعي، ورأس المال التشغيلي من حساباتك الفعلية.
      </p>
      <div className="flex items-center gap-3">
        <Button disabled={!valid || !dirty || saving} onClick={() => void save()}>
          {saving ? "جارٍ الحفظ…" : "حفظ ملف المنشأة"}
        </Button>
        {dirty && <span className="text-[13px] text-muted-foreground">تعديلات غير محفوظة</span>}
        {!valid && <span className="text-[13px] text-muted-foreground">أكمل الاسم والشكل القانوني والنشاط</span>}
      </div>
    </div>
  );
}
export default CompanyInfoForm;
