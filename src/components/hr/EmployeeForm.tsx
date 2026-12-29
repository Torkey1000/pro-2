import { t as tr } from "../../i18n";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { subscriptionLimitError } from "@/lib/subscriptionGuard";
import { employeeCost } from "@/components/governance/calc";
import { fmt } from "@/lib/ops";
import { logAudit } from "@/lib/audit";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { normalizeDateInput } from "@/lib/display";

/* نموذج موظف مرحلي مرتب: هوية ← عقد ووظيفة ← راتب وبدلات ← بنك وتأمينات
   ← مستندات وطوارئ. تحقق فوري، أرقام لاتينية، وملخص تكلفة قبل الحفظ. */
const STEPS = ["الهوية والإقامة", "العقد والوظيفة", "الراتب والبدلات", "البنك والتأمينات", "المستندات والطوارئ"];

export default function EmployeeForm({ onSuccess }: { onSuccess: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState<Record<string, string>>({
    contract_type: "full-time", nationality: "سعودي", preferred_channel: "in_app",
  });
  const set = (k: string, v: string) => { setTouched((p) => ({ ...p, [k]: true })); setF((p) => ({ ...p, [k]: v })); };
  const num = (k: string) => Number(f[k]) || 0;

  // تحقق كل الخطوات دفعة واحدة (لا خطوة العرض فقط): حقول القاعدة
  // الإلزامية (name/identity/birth/joining/salary) كانت تُرسل فارغة
  // فيفشل الحفظ كله برسالة قاعدة غامضة. التواريخ تُطبَّع وتُفحص
  // صلاحيتها وترتيبها قبل أي إرسال.
  const allErrors = useMemo(() => {
    const e: Record<string, string> = {};
    const today = new Date().toISOString().slice(0, 10);
    const date = (k: string) => normalizeDateInput(f[k] ?? "");
    if (!f.name?.trim()) e.name = "الاسم مطلوب";
    if (!/^\d{10}$/.test((f.identity_number ?? "").replace(/\s/g, "")))
      e.identity_number = "رقم الهوية/الإقامة 10 أرقام لاتينية";
    if (!date("birth_date")) e.birth_date = "تاريخ ميلاد صحيح بصيغة YYYY-MM-DD مطلوب";
    else if (date("birth_date") >= today) e.birth_date = "تاريخ الميلاد قبل اليوم";
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = "بريد غير صحيح";
    for (const k of ["iqama_expiry", "passport_expiry"]) {
      if (f[k] && !date(k)) e[k] = "تاريخ صحيح بصيغة YYYY-MM-DD";
    }
    if (!date("joining_date")) e.joining_date = "تاريخ مباشرة صحيح بصيغة YYYY-MM-DD مطلوب";
    if (f.contract_end_date && !date("contract_end_date")) e.contract_end_date = "تاريخ صحيح بصيغة YYYY-MM-DD";
    else if (date("contract_end_date") && date("joining_date") && date("contract_end_date") < date("joining_date"))
      e.contract_end_date = "نهاية العقد بعد تاريخ المباشرة";
    if (f.probation_end_date && !date("probation_end_date")) e.probation_end_date = "تاريخ صحيح بصيغة YYYY-MM-DD";
    else if (date("probation_end_date") && date("joining_date") && date("probation_end_date") < date("joining_date"))
      e.probation_end_date = "نهاية التجربة بعد تاريخ المباشرة";
    if (num("base_salary") <= 0) e.base_salary = "الراتب الأساسي أكبر من صفر";
    if (f.iban && !/^SA\d{22}$/.test(f.iban.replace(/\s/g, ""))) e.iban = "آيبان سعودي يبدأ SA ثم 22 رقماً";
    return e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);
  const STEP_KEYS: string[][] = [
    ["name", "identity_number", "birth_date", "email", "iqama_expiry", "passport_expiry"],
    ["joining_date", "contract_end_date", "probation_end_date"],
    ["base_salary"], ["iban"], [],
  ];
  const errors = Object.fromEntries(
    Object.entries(allErrors).filter(([k]) => STEP_KEYS[step].includes(k)));

  const cost = useMemo(() => employeeCost({
    isSaudi: f.nationality === "سعودي", gosiNewSystem: f.gosi_new === "yes",
    basic: num("base_salary"), housing: num("housing_allowance"),
    transport: num("transportation_allowance"), otherAllowances: num("other_allowances"),
    medicalAnnual: num("medical_insurance_cost"), ticketAnnual: num("ticket_annual"),
    iqamaAnnual: num("visa_fees"), laborFeesMonthly: num("labor_fees"),
    transferFeeOnce: num("transfer_fees"), trainingAnnual: 0,
    leaveDays: 21, dailyHours: 8, yearsOfService: 0, wageCeiling: 45000,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [f]);

  const field = (label: string, key: string, type = "text", hint?: string) => (
    <div className="ds-field">
      <Label>{tr(label)}</Label>
      <Input type={type} value={f[key] ?? ""} onChange={(e) => set(key, e.target.value)} />
      {errors[key] && (touched[key] || attempted) ? <p className="ds-error">{tr(errors[key])}</p> : hint ? <p className="ds-hint">{tr(hint)}</p> : null}
    </div>
  );
  const select = (label: string, key: string, opts: [string, string][]) => (
    <div className="ds-field"><Label>{tr(label)}</Label>
      <select value={f[key] ?? opts[0][0]} onChange={(e) => set(key, e.target.value)}>
        {opts.map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
      </select></div>
  );

  async function submit() {
    const bad = Object.keys(allErrors);
    if (bad.length) {
      setAttempted(true);
      const target = STEP_KEYS.findIndex((keys) => keys.some((k) => bad.includes(k)));
      if (target >= 0) setStep(target);
      toast({ title: tr("أكمل الحقول المطلوبة"), description: tr(allErrors[bad[0]]), variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const limitError = await subscriptionLimitError("employees");
      if (limitError) { toast({ title: tr("حد الاشتراك"), description: tr(limitError), variant: "destructive" }); return; }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(tr("يجب تسجيل الدخول لإضافة موظف"));
      const gross = num("base_salary") + num("housing_allowance") + num("transportation_allowance") + num("other_allowances");
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("تعذر تحديد الشركة الحالية — أعد تسجيل الدخول"));
      const d = (k: string) => normalizeDateInput(f[k] ?? "") || null;
      const base: Record<string, unknown> = {
        company_id: companyId,
        name: f.name.trim(), identity_number: f.identity_number.replace(/\s/g, ""),
        birth_date: d("birth_date"), nationality: f.nationality,
        // أعمدة نصية NOT NULL قديمة: "" بدل null حتى لا يفشل الحفظ
        // قبل هجرة تخفيف القيد، والاختياري يبقى اختيارياً في الواجهة.
        position: f.position?.trim() ?? "", department: f.department?.trim() ?? "",
        salary: gross, joining_date: d("joining_date"),
        contract_type: f.contract_type, email: f.email?.trim() ?? "", phone: f.phone?.trim() ?? "",
        base_salary: num("base_salary"), housing_allowance: num("housing_allowance"),
        transportation_allowance: num("transportation_allowance"),
        other_allowances: num("other_allowances") > 0 ? [{ name: "بدلات أخرى", amount: num("other_allowances") }] : [],
        gosi_subscription: cost.gosiWage,
        employee_gosi_contribution: cost.gosiEmployee,
        company_gosi_contribution: cost.gosiEmployer,
        medical_insurance_cost: num("medical_insurance_cost"),
        visa_fees: num("visa_fees"), transfer_fees: num("transfer_fees"),
        labor_fees: num("labor_fees"), created_by: user.id,
      };
      const extra: Record<string, unknown> = {
        iqama_number: f.iqama_number || null, iqama_expiry: d("iqama_expiry"),
        passport_number: f.passport_number || null, passport_expiry: d("passport_expiry"),
        manager_name: f.manager_name || null, work_location: f.work_location || null,
        contract_end_date: d("contract_end_date"),
        probation_end_date: d("probation_end_date"),
        iban: f.iban?.replace(/\s/g, "") || null, bank_name: f.bank_name || null,
        emergency_name: f.emergency_name || null, emergency_phone: f.emergency_phone || null,
        preferred_channel: f.preferred_channel,
        // مرحلة 4: نظام التأمينات والبدلات الرقمية تُحفظ وتصل الرواتب.
        gosi_new_system: f.gosi_new === "yes",
        other_allowances_amount: num("other_allowances"),
      };
      const loose = supabase as unknown as { from: (t: string) => { insert: (v: unknown) => Promise<{ error: { message: string } | null }> } };
      let res = await loose.from("employees").insert([{ ...base, ...extra }]);
      if (res.error && /column|schema/i.test(res.error.message)) {
        res = await loose.from("employees").insert([base]);
        if (!res.error) toast({ title: tr("حُفظ الأساسي — الحقول الموسعة بعد تطبيق الهجرة") });
      }
      if (res.error) throw new Error(res.error.message);
      await logAudit("الموارد البشرية", "employees", "إنشاء موظف", f.name);
      toast({ title: tr("تم إضافة الموظف بنجاح") });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      onSuccess();
    } catch (e) {
      toast({ title: tr("خطأ في الحفظ"), description: e instanceof Error ? e.message : "", variant: "destructive" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1">
        {STEPS.map((s, i) => (
          <Badge key={s} variant={i === step ? "default" : "outline"} className={i < step ? "cursor-pointer" : ""}
            onClick={() => { if (i < step) { setStep(i); setAttempted(false); } }}><span dir="ltr">{i + 1}</span>. {tr(s)}</Badge>
        ))}
      </div>

      {step === 0 && <div className="ds-grid">
        {field("الاسم الكامل *", "name")}{field("رقم الهوية *", "identity_number")}
        {field("تاريخ الميلاد *", "birth_date", "date", "YYYY-MM-DD")}
        {select("الجنسية", "nationality", [["سعودي", "سعودي"], ["غير سعودي", "غير سعودي"]])}
        {field("رقم الإقامة", "iqama_number")}{field("انتهاء الإقامة", "iqama_expiry", "date")}
        {field("رقم الجواز", "passport_number")}{field("انتهاء الجواز", "passport_expiry", "date")}
        {field("البريد الإلكتروني", "email", "email")}{field("الجوال", "phone", "tel")}
      </div>}
      {step === 1 && <div className="ds-grid">
        {field("المسمى الوظيفي", "position")}{field("القسم", "department")}
        {field("المدير المباشر", "manager_name")}{field("موقع العمل", "work_location")}
        {select("نوع العقد", "contract_type", [["full-time", "دوام كامل"], ["part-time", "دوام جزئي"], ["contract", "عقد محدد المدة"]])}
        {field("تاريخ المباشرة *", "joining_date", "date", "YYYY-MM-DD")}
        {field("نهاية العقد", "contract_end_date", "date")}
        {field("نهاية فترة التجربة", "probation_end_date", "date")}
      </div>}
      {step === 2 && <div className="space-y-3"><div className="ds-grid">
        {field("الراتب الأساسي *", "base_salary", "number")}
        {field("بدل السكن", "housing_allowance", "number")}
        {field("بدل النقل", "transportation_allowance", "number")}
        {field("بدلات أخرى", "other_allowances", "number")}
      </div>
        <p className="text-[13px]">{tr("الإجمالي الشهري")}: <b dir="ltr">{fmt(cost.grossMonthly)}</b> {tr("ريال")} —
          {tr("تكلفة الشركة الشهرية")}: <b dir="ltr">{fmt(cost.totalMonthly)}</b> {tr("ريال")}</p>
      </div>}
      {step === 3 && <div className="ds-grid">
        {field("البنك", "bank_name")}{field("الآيبان", "iban", "text", "SA ثم 22 رقماً")}
        {select("نظام التأمينات", "gosi_new", [["no", "اشتراك سابق قبل 2024-07-03"], ["yes", "مشترك جديد في النظام الجديد"]])}
        {field("التأمين الطبي السنوي", "medical_insurance_cost", "number")}
        {field("رسوم الإقامة/العمل السنوية", "visa_fees", "number")}
        {field("المقابل المالي الشهري", "labor_fees", "number")}
        {field("رسوم نقل الكفالة", "transfer_fees", "number")}
        {field("تذاكر سنوية", "ticket_annual", "number")}
      </div>}
      {step === 4 && <div className="space-y-3"><div className="ds-grid">
        {field("جهة الطوارئ", "emergency_name")}{field("جوال الطوارئ", "emergency_phone", "tel")}
        {select("وسيلة التواصل المفضلة", "preferred_channel",
          [["in_app", "داخل النظام"], ["email", "بريد إلكتروني"], ["whatsapp", "واتساب"]])}
      </div>
        <p className="ds-hint">{tr("المستندات تُرفع وتُربط من ملف الموظف الشامل بعد الحفظ، مع تنبيهات انتهاء الهوية والإقامة والجواز.")}</p>
        <div className="ds-grid">
          {[[tr("الأجر الخاضع للتأمينات"), cost.gosiWage], [tr("تأمينات صاحب العمل"), cost.gosiEmployer],
            [tr("تأمينات الموظف"), cost.gosiEmployee], [tr("استحقاق نهاية الخدمة الشهري"), cost.eosAccrualMonthly],
            [tr("تكلفة الشركة الشهرية"), cost.totalMonthly], [tr("تكلفة الشركة السنوية"), cost.totalAnnual]].map(([l, v], i) => (
            <div key={i} className="ds-kpi"><div className="ds-kpi-label">{l}</div>
              <div className="ds-kpi-value" dir="ltr">{fmt(Number(v))}</div></div>
          ))}
        </div>
      </div>}

      <div className="flex justify-between gap-2">
        <Button variant="outline" disabled={step === 0} onClick={() => { setAttempted(false); setStep(step - 1); }}>{tr("السابق")}</Button>
        {step < STEPS.length - 1 && <Button onClick={() => { if (Object.keys(errors).length) { setAttempted(true); return; } setAttempted(false); setStep(step + 1); }}>{tr("التالي")}</Button>}
        {step === STEPS.length - 1 && <Button disabled={saving} onClick={submit}>{saving ? tr("جاري الحفظ...") : tr("حفظ بيانات الموظف")}</Button>}
      </div>
    </div>
  );
}
