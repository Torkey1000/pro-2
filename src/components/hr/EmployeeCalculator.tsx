import { t as tr } from "../../i18n";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { fmt } from "@/lib/ops";
import { VERIFIED_AT, employeeCost, endOfServiceAward } from "@/components/governance/calc";

/* حاسبة تكلفة موظف سعودية مهنية: نسب GOSI الرسمية المتحقق منها،
   نهاية خدمة وإجازات، سيناريوهات وحفظ محلي وطباعة. أرقام لاتينية فقط. */
export function EmployeeCostCalculator() {
  const [f, setF] = useState<Record<string, string>>({
    nationality: "saudi", gosi_new: "no", leave_days: "21", daily_hours: "8",
    years: "3", wage_ceiling: "45000",
  });
  const [scenarios, setScenarios] = useState<{ name: string; monthly: number; annual: number }[]>([]);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: string) => Number(f[k]) || 0;

  const cost = useMemo(() => employeeCost({
    isSaudi: f.nationality === "saudi", gosiNewSystem: f.gosi_new === "yes",
    basic: num("basic"), housing: num("housing"), transport: num("transport"),
    otherAllowances: num("other"), medicalAnnual: num("medical"),
    ticketAnnual: num("ticket"), iqamaAnnual: num("iqama"),
    laborFeesMonthly: num("labor"), transferFeeOnce: num("transfer"),
    trainingAnnual: num("training"), leaveDays: num("leave_days") || 21,
    dailyHours: num("daily_hours") || 8, yearsOfService: num("years"),
    wageCeiling: num("wage_ceiling") || 45000,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [f]);
  const eosEnd = endOfServiceAward(cost.grossMonthly, num("years"), "end");
  const eosResign = endOfServiceAward(cost.grossMonthly, num("years"), "resignation");

  const field = (label: string, key: string) => (
    <div className="ds-field"><Label>{tr(label)}</Label>
      <Input type="number" value={f[key] ?? ""} onChange={(e) => set(key, e.target.value)} /></div>
  );
  const row = (label: string, v: number, bold = false) => (
    <div className={`flex justify-between border-b py-1.5 text-[13px] ${bold ? "font-bold" : ""}`}>
      <span>{tr(label)}</span><span dir="ltr" className="tabular-nums">{fmt(v)} {tr("ريال")}</span>
    </div>
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-[15px]">{tr("حاسبة تكلفة الموظف السعودية")}</CardTitle>
        <p className="ds-hint">
          {tr("النسب من GOSI الرسمية، تحقق")} <span dir="ltr">{VERIFIED_AT}</span>:
          {tr("سعودي باشتراك سابق صاحب عمل 11.75% وموظف 9.75%، سعودي جديد 12.75%/10.75% في 2026، غير سعودي أخطار مهنية 2% صاحب عمل فقط، سقف الأجر الخاضع 45000. كل الافتراضات قابلة للتعديل.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="ds-grid">
          <div className="ds-field"><Label>{tr("الجنسية")}</Label>
            <select value={f.nationality} onChange={(e) => set("nationality", e.target.value)}>
              <option value="saudi">{tr("سعودي")}</option><option value="non-saudi">{tr("غير سعودي")}</option>
            </select></div>
          <div className="ds-field"><Label>{tr("نظام التأمينات")}</Label>
            <select value={f.gosi_new} onChange={(e) => set("gosi_new", e.target.value)}>
              <option value="no">{tr("اشتراك سابق قبل 2024-07-03")}</option>
              <option value="yes">{tr("مشترك جديد في النظام الجديد")}</option>
            </select></div>
          {field("الراتب الأساسي", "basic")}{field("بدل السكن", "housing")}
          {field("بدل النقل", "transport")}{field("بدلات أخرى", "other")}
          {field("تأمين طبي سنوي", "medical")}{field("تذاكر سنوية", "ticket")}
          {field("إقامة ورسوم عمل سنوية", "iqama")}{field("مقابل مالي شهري", "labor")}
          {field("نقل كفالة مرة واحدة", "transfer")}{field("تدريب سنوي", "training")}
          {field("أيام الإجازة السنوية", "leave_days")}{field("ساعات اليوم", "daily_hours")}
          {field("سنوات الخدمة", "years")}{field("سقف الأجر الخاضع", "wage_ceiling")}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            {row("الإجمالي الشهري للموظف", cost.grossMonthly)}
            {row("الأجر الخاضع للتأمينات (أساسي + سكن)", cost.gosiWage)}
            {row("تأمينات صاحب العمل", cost.gosiEmployer)}
            {row("تأمينات الموظف (تُخصم منه)", cost.gosiEmployee)}
            {row("صافي الموظف قبل خصومات أخرى", cost.netToEmployee)}
            {row("استحقاق نهاية الخدمة الشهري", cost.eosAccrualMonthly)}
            {row("استحقاق الإجازة الشهري", cost.leaveAccrualMonthly)}
            {row("بنود سنوية موزعة شهرياً", cost.monthlyExtras)}
          </div>
          <div>
            {row("تكلفة الشركة الشهرية", cost.totalMonthly, true)}
            {row("تكلفة الشركة السنوية", cost.totalAnnual, true)}
            {row("تكلفة اليوم", cost.dailyCost)}
            {row("تكلفة الساعة", cost.hourlyCost)}
            {row("مكافأة نهاية الخدمة عند الانتهاء", eosEnd)}
            {row("مكافأة نهاية الخدمة عند الاستقالة", eosResign)}
            <p className="ds-hint pt-2">{tr("المكافأة على الأجر الأخير: نصف شهر عن كل سنة من الخمس الأولى وشهر بعدها (مادة 84)، والاستقالة ثلث/ثلثان/كاملة (مادة 85). الإجازة 21 يوماً و30 بعد 5 سنوات (مادة 109).")}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setScenarios((s) => [...s, {
            name: `${tr("سيناريو")} ${s.length + 1}`, monthly: cost.totalMonthly, annual: cost.totalAnnual,
          }])}>{tr("حفظ كسيناريو للمقارنة")}</Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>{tr("طباعة")}</Button>
        </div>
        {scenarios.length > 0 && (
          <div className="overflow-x-auto rounded-xl border"><table className="w-full text-[13px]">
            <thead><tr><th>{tr("السيناريو")}</th><th>{tr("شهرياً")}</th><th>{tr("سنوياً")}</th></tr></thead>
            <tbody>{scenarios.map((s, i) => <tr key={i}><td>{s.name}</td>
              <td dir="ltr">{fmt(s.monthly)}</td><td dir="ltr">{fmt(s.annual)}</td></tr>)}</tbody>
          </table></div>
        )}
      </CardContent>
    </Card>
  );
}
