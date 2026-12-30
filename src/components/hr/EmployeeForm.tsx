import { t as tr } from "../../i18n";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useQueryClient } from "@tanstack/react-query";
import { subscriptionLimitError } from "@/lib/subscriptionGuard";
import { employeeCost } from "@/components/governance/calc";
import { fmt } from "@/lib/ops";
import { logAudit } from "@/lib/audit";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { normalizeDateInput } from "@/lib/display";
import {
  buildEmployeePayload,
  employeeFormValues,
  validateEmployeeForm,
  type EmployeeFormValues,
} from "./employeeFormModel";

type EmployeeRow = Database["public"]["Tables"]["employees"]["Row"];
type EmployeeInsert = Database["public"]["Tables"]["employees"]["Insert"];
type EmployeeUpdate = Database["public"]["Tables"]["employees"]["Update"];

/* نموذج موحد لإنشاء الموظف وتعديله؛ جميع البيانات الظاهرة تحفظ في عملية واحدة. */
const STEPS = ["الهوية والإقامة", "العقد والوظيفة", "الراتب والبدلات", "البنك والتأمينات", "المستندات والطوارئ"];
const STEP_KEYS = [
  ["name", "identity_number", "birth_date", "nationality", "email", "iqama_expiry", "passport_expiry"],
  ["contract_type", "joining_date", "contract_end_date", "probation_end_date"],
  ["base_salary", "housing_allowance", "transportation_allowance", "other_allowances"],
  ["iban", "medical_insurance_cost", "visa_fees", "labor_fees", "transfer_fees", "ticket_annual"],
  [],
];

export default function EmployeeForm({
  employee = null,
  onSuccess,
}: {
  employee?: EmployeeRow | null;
  onSuccess: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState<EmployeeFormValues>(() =>
    employeeFormValues(employee as unknown as Record<string, unknown> | null));
  const isEditing = Boolean(employee);
  const set = (key: string, value: string) => {
    setTouched((previous) => ({ ...previous, [key]: true }));
    setF((previous) => ({ ...previous, [key]: value }));
  };
  const num = (key: string) => Number(f[key]) || 0;
  const today = new Date().toISOString().slice(0, 10);
  const allErrors = useMemo(() => validateEmployeeForm(f, today), [f, today]);
  const errors = Object.fromEntries(
    Object.entries(allErrors).filter(([key]) => STEP_KEYS[step].includes(key)),
  );

  const cost = useMemo(() => {
    const number = (key: string) => Number(f[key]) || 0;
    return employeeCost({
      isSaudi: f.nationality === "سعودي",
      gosiNewSystem: f.gosi_new === "yes",
      basic: number("base_salary"),
      housing: number("housing_allowance"),
      transport: number("transportation_allowance"),
      otherAllowances: number("other_allowances"),
      medicalAnnual: number("medical_insurance_cost"),
      ticketAnnual: number("ticket_annual"),
      iqamaAnnual: number("visa_fees"),
      laborFeesMonthly: number("labor_fees"),
      transferFeeOnce: number("transfer_fees"),
      trainingAnnual: 0,
      leaveDays: 21,
      dailyHours: 8,
      yearsOfService: 0,
      wageCeiling: 45000,
    });
  }, [f]);

  const field = (label: string, key: string, type = "text", hint?: string, required = false) => (
    <div className="ds-field" key={key}>
      <Label htmlFor={`employee-${key}`}>
        {tr(label)}{" "}
        {required
          ? <span aria-label={tr("مطلوب")} className="text-destructive">*</span>
          : <span className="text-muted-foreground">({tr("اختياري")})</span>}
      </Label>
      <Input
        id={`employee-${key}`}
        type={type}
        value={f[key] ?? ""}
        onChange={(event) => set(key, event.target.value)}
        aria-invalid={Boolean(errors[key] && (touched[key] || attempted))}
      />
      {errors[key] && (touched[key] || attempted)
        ? <p className="ds-error" role="alert">{tr(errors[key])}</p>
        : hint ? <p className="ds-hint">{tr(hint)}</p> : null}
    </div>
  );

  const select = (label: string, key: string, options: [string, string][], required = false) => (
    <div className="ds-field" key={key}>
      <Label htmlFor={`employee-${key}`}>
        {tr(label)}{" "}
        {required
          ? <span aria-label={tr("مطلوب")} className="text-destructive">*</span>
          : <span className="text-muted-foreground">({tr("اختياري")})</span>}
      </Label>
      <select
        id={`employee-${key}`}
        value={f[key] ?? options[0][0]}
        onChange={(event) => set(key, event.target.value)}
      >
        {options.map(([value, text]) => <option key={value} value={value}>{tr(text)}</option>)}
      </select>
      {errors[key] && (touched[key] || attempted)
        ? <p className="ds-error" role="alert">{tr(errors[key])}</p>
        : null}
    </div>
  );

  async function submit() {
    const invalidKeys = Object.keys(allErrors);
    if (invalidKeys.length) {
      setAttempted(true);
      const target = STEP_KEYS.findIndex((keys) => keys.some((key) => invalidKeys.includes(key)));
      if (target >= 0) setStep(target);
      toast({ title: tr("أكمل الحقول المطلوبة"), description: tr(allErrors[invalidKeys[0]]), variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      if (!employee) {
        const limitError = await subscriptionLimitError("employees");
        if (limitError) {
          toast({ title: tr("حد الاشتراك"), description: tr(limitError), variant: "destructive" });
          return;
        }
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(tr("يجب تسجيل الدخول لحفظ بيانات الموظف"));
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("تعذر تحديد الشركة الحالية — أعد تسجيل الدخول"));

      const normalizedValues = {
        ...f,
        birth_date: normalizeDateInput(f.birth_date),
        joining_date: normalizeDateInput(f.joining_date),
        iqama_expiry: normalizeDateInput(f.iqama_expiry),
        passport_expiry: normalizeDateInput(f.passport_expiry),
        contract_end_date: normalizeDateInput(f.contract_end_date),
        probation_end_date: normalizeDateInput(f.probation_end_date),
      };
      const payload = buildEmployeePayload(
        normalizedValues,
        companyId,
        user.id,
        cost,
        isEditing ? "update" : "create",
        employee as unknown as Record<string, unknown> | null,
      );

      if (employee) {
        const { data, error } = await supabase
          .from("employees")
          .update(payload as EmployeeUpdate)
          .eq("id", employee.id)
          .eq("company_id", companyId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error(tr("لم يُحدّث الموظف ضمن الشركة الحالية؛ تحقق من الصلاحية أو أعد تحميل القائمة"));
      } else {
        const { error } = await supabase
          .from("employees")
          .insert(payload as EmployeeInsert);
        if (error) throw error;
      }

      await logAudit("الموارد البشرية", "employees", isEditing ? "تعديل موظف" : "إنشاء موظف");
      toast({ title: tr(isEditing ? "تم تحديث الموظف بنجاح" : "تم إضافة الموظف بنجاح") });
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      onSuccess();
    } catch (error) {
      toast({
        title: tr("خطأ في الحفظ"),
        description: error instanceof Error ? error.message : "",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="ds-hint">{tr("الحقول المعلّمة بنجمة مطلوبة؛ والحقول المعلّمة اختياري يمكن تركها فارغة.")}</p>
      <div className="flex flex-wrap gap-1">
        {STEPS.map((title, index) => (
          <Badge
            key={title}
            variant={index === step ? "default" : "outline"}
            className={index < step ? "cursor-pointer" : ""}
            onClick={() => {
              if (index < step) {
                setStep(index);
                setAttempted(false);
              }
            }}
          >
            <span dir="ltr">{index + 1}</span>. {tr(title)}
          </Badge>
        ))}
      </div>

      {step === 0 && <div className="ds-grid">
        {field("الاسم الكامل", "name", "text", undefined, true)}
        {field("رقم الهوية", "identity_number", "text", undefined, true)}
        {field("تاريخ الميلاد", "birth_date", "date", "YYYY-MM-DD", true)}
        {select("الجنسية", "nationality", [["سعودي", "سعودي"], ["غير سعودي", "غير سعودي"]], true)}
        {field("رقم الإقامة", "iqama_number")}
        {field("انتهاء الإقامة", "iqama_expiry", "date")}
        {field("رقم الجواز", "passport_number")}
        {field("انتهاء الجواز", "passport_expiry", "date")}
        {field("البريد الإلكتروني", "email", "email")}
        {field("الجوال", "phone", "tel")}
      </div>}

      {step === 1 && <div className="ds-grid">
        {field("المسمى الوظيفي", "position")}
        {field("القسم", "department")}
        {field("المدير المباشر", "manager_name")}
        {field("موقع العمل", "work_location")}
        {select("نوع العقد", "contract_type", [["full-time", "دوام كامل"], ["part-time", "دوام جزئي"], ["contract", "عقد محدد المدة"]], true)}
        {field("تاريخ المباشرة", "joining_date", "date", "YYYY-MM-DD", true)}
        {field("نهاية العقد", "contract_end_date", "date")}
        {field("نهاية فترة التجربة", "probation_end_date", "date")}
      </div>}

      {step === 2 && <div className="space-y-3">
        <div className="ds-grid">
          {field("الراتب الأساسي", "base_salary", "number", undefined, true)}
          {field("بدل السكن", "housing_allowance", "number")}
          {field("بدل النقل", "transportation_allowance", "number")}
          {field("بدلات أخرى", "other_allowances", "number")}
        </div>
        <p className="text-[13px]">
          {tr("الإجمالي الشهري")}: <b dir="ltr">{fmt(cost.grossMonthly)}</b> {tr("ريال")} —
          {tr("تكلفة الشركة الشهرية")}: <b dir="ltr">{fmt(cost.totalMonthly)}</b> {tr("ريال")}
        </p>
      </div>}

      {step === 3 && <div className="ds-grid">
        {field("البنك", "bank_name")}
        {field("الآيبان", "iban", "text", "SA ثم 22 رقماً")}
        {select("نظام التأمينات", "gosi_new", [["no", "اشتراك سابق قبل 2024-07-03"], ["yes", "مشترك جديد في النظام الجديد"]])}
        {field("التأمين الطبي السنوي", "medical_insurance_cost", "number")}
        {field("رسوم الإقامة/العمل السنوية", "visa_fees", "number")}
        {field("المقابل المالي الشهري", "labor_fees", "number")}
        {field("رسوم نقل الكفالة", "transfer_fees", "number")}
        {field("تذاكر سنوية", "ticket_annual", "number")}
      </div>}

      {step === 4 && <div className="space-y-3">
        <div className="ds-grid">
          {field("جهة الطوارئ", "emergency_name")}
          {field("جوال الطوارئ", "emergency_phone", "tel")}
          {select("وسيلة التواصل المفضلة", "preferred_channel", [["in_app", "داخل النظام"], ["email", "بريد إلكتروني"], ["whatsapp", "واتساب"]])}
        </div>
        <p className="ds-hint">{tr("المرفقات والعقود التفصيلية تُدار من ملف الموظف بعد الحفظ.")}</p>
        <div className="ds-grid">
          {[[tr("الأجر الخاضع للتأمينات"), cost.gosiWage], [tr("تأمينات صاحب العمل"), cost.gosiEmployer],
            [tr("تأمينات الموظف"), cost.gosiEmployee], [tr("استحقاق نهاية الخدمة الشهري"), cost.eosAccrualMonthly],
            [tr("تكلفة الشركة الشهرية"), cost.totalMonthly], [tr("تكلفة الشركة السنوية"), cost.totalAnnual]].map(([label, value], index) => (
            <div key={index} className="ds-kpi">
              <div className="ds-kpi-label">{label}</div>
              <div className="ds-kpi-value" dir="ltr">{fmt(Number(value))}</div>
            </div>
          ))}
        </div>
      </div>}

      <div className="flex justify-between gap-2">
        <Button variant="outline" disabled={step === 0 || saving} onClick={() => { setAttempted(false); setStep(step - 1); }}>
          {tr("السابق")}
        </Button>
        {step < STEPS.length - 1 && <Button disabled={saving} onClick={() => {
          if (Object.keys(errors).length) { setAttempted(true); return; }
          setAttempted(false);
          setStep(step + 1);
        }}>{tr("التالي")}</Button>}
        {step === STEPS.length - 1 && <Button disabled={saving} onClick={submit}>
          {saving ? tr("جاري الحفظ...") : tr(isEditing ? "حفظ تعديل الموظف" : "حفظ بيانات الموظف")}
        </Button>}
      </div>
    </div>
  );
}
