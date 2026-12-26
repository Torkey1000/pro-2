import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Download, Scissors, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";
import { db, num, str } from "@/lib/ops";
import { logAudit } from "@/lib/audit";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import GuidedOperation, { type GuidedResult } from "@/components/guided/GuidedOperation";
import {
  OPERATOR_MODEL, PREOPENING_PLAN, SALON_OPERATIONS, SALON_ROLES,
  TENANT_ISOLATION_PLAN, backupManifest, cashClose, commissionAmount,
  requiresManagerPin, salonCan, validPin, validateSplitPayment, vatFromInclusive,
  type BiText, type GuidedOperation as Op, type SalonRole, type Values,
} from "@/components/guided/calc";

/* عمليات الصالون الموجهة: شرح خطوة بخطوة حتى لا يكون للموظف عذر.
   محاكاة موسومة فقط: لا بيانات حقيقية لمؤسسة دايموند ليفل قبل عزل مستأجر
   وصلاحيات ونسخ احتياطي وقبول تركي وتسجيل بدء النشاط/الترخيص عند حدوثهما.
   حساب دخول واحد وحتى 4 موظفين حالياً، وكل عملية منسوبة لمشغّل برمز PIN. */

const L = (t: BiText, lang: string) => (lang === "en" ? t.en : t.ar);
const T = (ar: string, en: string): BiText => ({ ar, en });
const SIM = "محاكاة — ";

function summaryFor(op: Op, v: Values): BiText[] {
  const g = (k: string) => v[k] ?? "";
  switch (op.key) {
    case "open_day": return [T(`نقد افتتاحي معدود: ${g("opening_cash")} ريال`, `Counted opening cash: SAR ${g("opening_cash")}`),
      T(`شبكة الدفع: ${g("terminal") === "ok" ? "تعمل" : "عطل مبلغ للمدير"}`, `Card terminal: ${g("terminal")}`)];
    case "client_booking": return [T(`عميل محاكاة: ${g("client_name")} — ${g("client_mobile")}`, `Simulation client: ${g("client_name")} — ${g("client_mobile")}`),
      T(`${g("arrival") === "booking" ? "حجز مسبق" : "بدون حجز"} الساعة ${g("time")}`, `${g("arrival")} at ${g("time")}`)];
    case "service_commission": {
      const price = num(g("service_price")); const vat = vatFromInclusive(price);
      const comm = commissionAmount(price, num(g("commission_rate")));
      return [T(`${g("service_name")} بسعر ${price} شامل الضريبة (أساس ${vat.taxable} + ضريبة ${vat.vat})`,
          `${g("service_name")} at SAR ${price} VAT-inclusive (base ${vat.taxable} + VAT ${vat.vat})`),
        T(`عمولة ${g("barber_name")}: ${comm} ريال (${g("commission_rate")}%)`, `Commission for ${g("barber_name")}: SAR ${comm} (${g("commission_rate")}%)`)];
    }
    case "invoice_pay": {
      const total = num(g("total")); const vat = vatFromInclusive(total);
      const err = validateSplitPayment(total, num(g("cash")), num(g("card")));
      return [T(`فاتورة مبسطة محاكاة: ${g("description")} — إجمالي ${total} (أساس ${vat.taxable} + ضريبة ${vat.vat})، تجهيز محلي لا إرسال رسمي لزاتكا`,
          `Simulation simplified invoice: ${g("description")} — total ${total} (base ${vat.taxable} + VAT ${vat.vat}), local preparation, no official ZATCA reporting`),
        err ? T("تنبيه: مجموع النقدي والشبكة لا يساوي الإجمالي؛ صحّح قبل التنفيذ", "Warning: cash + card does not equal total; fix before executing")
            : T(`دفع: نقدي ${g("cash")} + شبكة ${g("card")} = ${total}`, `Payment: cash ${g("cash")} + card ${g("card")} = ${total}`)];
    }
    case "product_sale_stock": return [T(`${g("movement") === "sale" ? "بيع" : "استهلاك"} ${g("product_name")} بكمية ${g("quantity")}`,
      `${g("movement")} ${g("product_name")} qty ${g("quantity")}`)];
    case "daily_expense_purchasing": return [T(`${g("description")} بمبلغ ${g("amount")} ريال (${g("method") === "cash" ? "نقدي" : "شبكة/تحويل"})`,
        `${g("description")} SAR ${g("amount")} (${g("method")})`),
      T(`مستلم فعلياً بعد العدّ: ${g("received_qty")}`, `Actually received after counting: ${g("received_qty")}`)];
    case "attendance_absence": return [T(`${g("employee_name")}: ${g("status")} — ${g("note")}`, `${g("employee_name")}: ${g("status")} — ${g("note")}`)];
    case "close_day": {
      const c = cashClose(num(g("opening_cash")), num(g("cash_sales")), num(g("cash_expenses")),
        num(g("counted_cash")), num(g("card_total")));
      return [T(`متوقع نقدي ${c.expectedCash}، معدود ${c.countedCash}، شبكة ${c.cardTotal}`,
          `Expected cash ${c.expectedCash}, counted ${c.countedCash}, card ${c.cardTotal}`),
        c.balanced ? T("لا فرق؛ إقفال مطابق", "No variance; balanced close")
          : T(`فرق ${c.variance} ريال يحتاج تفسيراً واعتماد مدير: ${g("variance_reason")}`,
              `Variance SAR ${c.variance} needs explanation and manager approval: ${g("variance_reason")}`)];
    }
    default: return [T("عملية محاكاة موسومة", "Labelled simulation operation")];
  }
}

export default function SalonOperations() {
  const { lang } = useLanguage();
  const ar = lang !== "en";
  const { toast } = useToast();
  const [role, setRole] = useState<SalonRole>("cashier");
  const [opKey, setOpKey] = useState(SALON_OPERATIONS[0].key);
  const [operator, setOperator] = useState("");
  const [pin, setPin] = useState("");
  const [managerPin, setManagerPin] = useState("");
  const [executing, setExecuting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const op = useMemo(() => SALON_OPERATIONS.find((o) => o.key === opKey) ?? SALON_OPERATIONS[0], [opKey]);
  const allowed = op.roles.includes(role);

  async function execute(result: GuidedResult): Promise<BiText[]> {
    const v = result.values;
    if (!operator.trim() || !validPin(pin)) {
      return [T("لم يُنفذ: اكتب اسم المشغّل ورمز PIN من 4 إلى 6 أرقام؛ الحساب الواحد لا يعني عملية بلا صاحب.",
        "Not executed: enter operator name and a 4-6 digit PIN; one login never means an ownerless operation.")];
    }
    if (requiresManagerPin(op.key) && !validPin(managerPin)) {
      return [T("لم يُنفذ: هذه عملية حساسة تتطلب رمز PIN مدير إضافة إلى مشغّلها.",
        "Not executed: this sensitive operation requires a manager PIN in addition to its operator.")];
    }
    if (op.key === "invoice_pay" && validateSplitPayment(num(v.total), num(v.cash), num(v.card))) {
      return [T("لم يُنفذ: مجموع النقدي والشبكة لا يساوي إجمالي الفاتورة. صحّح الدفع ثم أعد التأكيد.",
        "Not executed: cash + card does not equal the invoice total. Fix payment and reconfirm.")];
    }
    setExecuting(true);
    const outcome: BiText[] = [];
    try {
      const company = await fetchCurrentCompany();
      const companyId = str(company?.id) || null;
      const who = `${SIM}${operator.trim()}`;
      for (const c of result.completions) {
        await logAudit("salon", op.key, `guided_step:${c.step}`,
          `${who} أكمل الخطوة ${c.at}`);
      }
      if (op.key === "client_booking") {
        const res = await db.from("clients").insert({
          name: SIM + (v.client_name ?? ""), phone: v.client_mobile ?? null, type: "individual",
        }).select("id").single();
        outcome.push(res.error
          ? T(`سُجلت الخطوات في التدقيق؛ حفظ العميل في العملاء تعذر: ${res.error.message}`, `Steps audit-logged; client save failed: ${res.error.message}`)
          : T("حُفظ عميل محاكاة موسوم في العملاء، والحجز في سجل التدقيق حتى تُطبق هجرة جداول الصالون", "Labelled simulation client saved in Clients; booking in audit until salon tables migration is applied"));
      } else if (op.key === "invoice_pay" || op.key === "daily_expense_purchasing") {
        const isSale = op.key === "invoice_pay";
        const total = isSale ? num(v.total) : num(v.amount);
        const vat = vatFromInclusive(total);
        const number = `${isSale ? "SIM-INV" : "SIM-PUR"}-${Date.now().toString().slice(-6)}`;
        const res = await db.from("invoices").insert({
          company_id: companyId, kind: isSale ? "sales" : "purchase", number,
          partner_name: SIM + (isSale ? "عميل صالون" : (v.description ?? "مصروف")),
          issue_date: new Date().toISOString().slice(0, 10), status: "draft",
          subtotal: vat.taxable, discount: 0, taxable: vat.taxable, vat: vat.vat, total: vat.total,
        }).select("id").single();
        if (!res.error && res.data) {
          await db.from("invoice_lines").insert({
            company_id: companyId, invoice_id: str(res.data.id),
            description: SIM + (v.description ?? ""), quantity: 1,
            unit_price: vat.taxable, discount_percent: 0, vat_rate: 15,
          });
        }
        outcome.push(res.error
          ? T(`سُجلت الخطوات في التدقيق؛ حفظ مسودة الفاتورة تعذر: ${res.error.message}`, `Steps audit-logged; draft invoice save failed: ${res.error.message}`)
          : T(`حُفظت مسودة ${number} موسومة محاكاة في الفواتير؛ لا إصدار ولا دفع مرحّل ولا إرسال زاتكا في المحاكاة`,
              `Draft ${number} saved labelled simulation in Invoices; no issue, posted payment or ZATCA reporting in simulation`));
      } else if (op.key === "attendance_absence") {
        outcome.push(T("سُجل الحضور/الغياب محاكاة في التدقيق؛ التسجيل الرسمي من شاشة الحضور والانصراف لموظف مسجل، والغياب يفتح متابعة بلا جزاء تلقائي",
          "Attendance/absence simulation audit-logged; official entry from Attendance for a registered employee, absence opens follow-up with no automatic penalty"));
      } else {
        outcome.push(T("سُجلت العملية وخطواتها محاكاة في سجل التدقيق باسم المشغّل ووقتها",
          "Operation and its steps audit-logged as simulation with operator and time"));
      }
      await logAudit("salon", op.key, "guided_execute",
        `${who} نفذ محاكاة ${op.key} بدور ${role}${requiresManagerPin(op.key) ? " وباعتماد PIN مدير" : ""}`);
      outcome.push(T("كل خطوة مسجلة بمن أكملها ومتى في سجل التدقيق (الحوكمة)", "Every step recorded with who completed it and when in the audit log (Governance)"));
    } finally {
      setExecuting(false);
    }
    return outcome;
  }

  async function exportBackup() {
    setBackingUp(true);
    try {
      const tables: Record<string, unknown[]> = {};
      for (const t of ["clients", "invoices", "invoice_lines", "products", "stock_movements", "employees", "audit_log"]) {
        const res = await db.from(t).select("*");
        tables[t] = res.error ? [] : (res.data ?? []);
      }
      const company = await fetchCurrentCompany();
      const manifest = backupManifest(tables, str(company?.name) || "pro-2", new Date().toISOString());
      const blob = new Blob([JSON.stringify({ manifest, tables }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `pro2-backup-simulation-${manifest.checksum}.json`; a.click();
      URL.revokeObjectURL(url);
      await logAudit("salon", "backup", "export", `${SIM}تصدير نسخة بعدّادات ${JSON.stringify(manifest.counts)} بصمة ${manifest.checksum}`);
      toast({ title: ar ? "صُدّرت نسخة احتياطية محاكاة بعدّادات وبصمة" : "Simulation backup exported with counts and checksum" });
    } finally {
      setBackingUp(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Scissors className="h-5 w-5" />
            {ar ? "عمليات الصالون الموجهة" : "Guided Salon Operations"}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            {ar ? "كل عملية تشرح خطواتها: لماذا، والمطلوب بالضبط، ومثال عملي، وقائمة تحقق تمنع الحفظ الناقص، وملخص تأكيد، ونتيجة وما بعدها — حتى لا يكون للموظف عذر."
              : "Every operation explains its steps: why, exactly what is required, a worked example, a checklist blocking incomplete saves, a confirmation summary, and the result and what follows — so no employee has an excuse."}
          </p>
        </div>
        <Button type="button" variant="outline" disabled={backingUp} onClick={() => void exportBackup()}>
          <Download className="h-4 w-4" />
          {ar ? "تصدير نسخة احتياطية (محاكاة)" : "Export backup (simulation)"}
        </Button>
      </div>

      <div className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-4 text-sm" role="note">
        <p className="flex items-center gap-2 font-bold">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {ar ? "محاكاة موسومة فقط — لا بيانات حقيقية بعد" : "Labelled simulation only — no real data yet"}
        </p>
        <p className="mt-1 text-muted-foreground">
          {ar ? "مؤسسة دايموند ليفل قائمة منذ سنة أو أكثر ونشاطها لم يبدأ بعد، وافتتاح صالون الطائف قبل رمضان ويريد استخدام النظام من البداية. تاريخ بدء النشاط والترخيص البلدي يُسجلان عند حدوثهما ولا يُفترضان الآن. الانتقال لبيانات حقيقية بعد عزل مستأجر ثانٍ وصلاحيات موظف ونسخ احتياطي مجرّب وقبول تركي للواجهات. حساب دخول واحد وحتى 4 موظفين حالياً، ولكل مشغّل رمز PIN؛ لا سعر اشتراك مفترض هنا."
            : "Diamond Level has existed for a year or more, activity not yet started, Taif salon opening before Ramadan, to use the system from day one. Activity start and municipal licence are recorded when they occur, never assumed now. Real data only after second-tenant isolation, employee permissions, tested backup and Torkey's UI acceptance. One login, up to 4 employees for now, a PIN per operator; no subscription price assumed here."}
        </p>
      </div>

      <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="salon-role">{ar ? "دور المشغّل (معاينة صلاحيات)" : "Operator role (permission preview)"}</Label>
          <select id="salon-role" value={role} onChange={(e) => setRole(e.target.value as SalonRole)}
            className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            {SALON_ROLES.map((r) => <option key={r.key} value={r.key}>{L(r.label, lang)}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="salon-operator">{ar ? "اسم المشغّل *" : "Operator name *"}</Label>
          <Input id="salon-operator" value={operator} onChange={(e) => setOperator(e.target.value)}
            placeholder={ar ? "مثال محاكاة: كاشير 1" : "Simulation example: Cashier 1"} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="salon-pin">{ar ? "رمز PIN المشغّل (4-6 أرقام) *" : "Operator PIN (4-6 digits) *"}</Label>
          <Input id="salon-pin" type="password" dir="ltr" inputMode="numeric" lang="en-GB-u-nu-latn"
            value={pin} onChange={(e) => setPin(e.target.value.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="salon-manager-pin">
            {ar ? "رمز PIN مدير (للحساسة: إقفال/عكس/سعر/عمولة)" : "Manager PIN (sensitive: close/reversal/price/commission)"}
          </Label>
          <Input id="salon-manager-pin" type="password" dir="ltr" inputMode="numeric" lang="en-GB-u-nu-latn"
            value={managerPin} onChange={(e) => setManagerPin(e.target.value.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)))} />
        </div>
        <p className="text-[13px] text-muted-foreground sm:col-span-2 lg:col-span-4">{L(OPERATOR_MODEL.note, lang)}</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="list">
        {SALON_OPERATIONS.map((o, i) => {
          const can = o.roles.includes(role);
          return (
            <button key={o.key} type="button" disabled={!can} onClick={() => setOpKey(o.key)}
              className={`rounded-lg border p-3 text-start text-sm transition-colors ${
                o.key === opKey ? "border-primary bg-primary/10" : "hover:bg-muted/60"} ${can ? "" : "cursor-not-allowed opacity-50"}`}>
              <span className="flex items-center gap-2 font-semibold">
                <span dir="ltr" className="tabular-nums">{i + 1}</span>{L(o.title, lang)}
              </span>
              <span className="mt-1 block text-[13px] text-muted-foreground">{L(o.purpose, lang)}</span>
              {!can && <Badge variant="outline" className="mt-2">{ar ? "خارج صلاحية هذا الدور" : "Outside this role"}</Badge>}
            </button>
          );
        })}
      </div>

      {allowed ? (
        <div className="rounded-lg border p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">{L(op.title, lang)}</h3>
            <Link to={op.moduleHref} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              {ar ? "فتح وحدة النظام المرتبطة" : "Open the linked system module"}
            </Link>
          </div>
          <GuidedOperation key={`${op.key}-${role}`} op={op}
            summaryLines={(v) => summaryFor(op, v)}
            onExecute={execute} executing={executing} />
        </div>
      ) : (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          {ar ? "هذا الدور لا ينفذ هذه العملية؛ اختر دوراً مخولاً أو عملية ضمن صلاحيته."
            : "This role does not run this operation; pick an authorised role or an operation within its rights."}
        </p>
      )}

      <section className="space-y-3 rounded-lg border p-4">
        <h3 className="flex items-center gap-2 font-bold">
          <ShieldCheck className="h-5 w-5" />
          {ar ? "صلاحيات موظف الصالون" : "Salon employee permissions"}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-start">
                <th className="p-2 text-start">{ar ? "الدور" : "Role"}</th>
                <th className="p-2 text-start">{ar ? "يرى" : "Sees"}</th>
                <th className="p-2 text-start">{ar ? "يفعل" : "Does"}</th>
                <th className="p-2 text-start">{ar ? "لا يستطيع" : "Cannot"}</th>
              </tr>
            </thead>
            <tbody>
              {SALON_ROLES.map((r) => (
                <tr key={r.key} className="border-b align-top last:border-0">
                  <td className="p-2 font-semibold">{L(r.label, lang)}</td>
                  <td className="p-2 text-muted-foreground">{L(r.sees, lang)}</td>
                  <td className="p-2 text-muted-foreground">{L(r.does, lang)}</td>
                  <td className="p-2 text-muted-foreground">{L(r.cannot, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[13px] text-muted-foreground">
          {ar ? `فحص سريع: كاشير يعتمد عكساً؟ ${salonCan("cashier", "approve_reversal") ? "نعم" : "لا"} — مدير فرع يعدل إقفالاً بسبب؟ ${salonCan("branch_manager", "edit_close") ? "نعم" : "لا"}. الإنفاذ الخادمي الكامل بالأدوار شرط قبل البيانات الحقيقية؛ الواجهة وحدها لا تكفي.`
            : `Quick check: cashier approves reversal? ${salonCan("cashier", "approve_reversal") ? "yes" : "no"} — branch manager edits close with reason? ${salonCan("branch_manager", "edit_close") ? "yes" : "no"}. Full server-side role enforcement is required before real data; UI alone is not enough.`}
        </p>
      </section>

      <section className="space-y-4 rounded-lg border p-4">
        <h3 className="font-bold">{ar ? "خطة الإعداد قبل الافتتاح" : "Pre-opening setup plan"}</h3>
        {PREOPENING_PLAN.map((phase) => (
          <div key={phase.phase.ar}>
            <p className="font-semibold">{L(phase.phase, lang)}</p>
            <ul className="mt-1 list-inside list-disc space-y-1 text-sm text-muted-foreground">
              {phase.items.map((item, i) => <li key={i}>{L(item, lang)}</li>)}
            </ul>
          </div>
        ))}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <h3 className="font-bold">{ar ? "بوابة عزل المستأجر والبيانات الحقيقية" : "Tenant isolation and real-data gate"}</h3>
        <ol className="list-inside list-decimal space-y-1.5 text-sm text-muted-foreground">
          {TENANT_ISOLATION_PLAN.map((item, i) => <li key={i}>{L(item, lang)}</li>)}
        </ol>
      </section>
    </div>
  );
}
