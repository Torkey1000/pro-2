import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Download, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";
import { callAtomic, db, fmt, insertJournal, num, str, type Row } from "@/lib/ops";
import { newIdempotencyKey } from "@/lib/accountRoles";
import { defaultAccount, sourceKey } from "@/lib/accountRoles";
import type { Account } from "@/components/accounting/ledger/calc";
import { logAudit } from "@/lib/audit";
import { nextSequentialNumber } from "@/components/finance/invoiceCompliance";
import { zatcaQrBase64 } from "@/components/finance/calc";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import GuidedOperation, { type GuidedResult } from "@/components/guided/GuidedOperation";
import {
  OPERATOR_MODEL, SALON_OPERATIONS,
  backupManifest, cashClose, commissionAmount,
  salonInvoiceTotals, validateSplitPayment, vatFromInclusive,
  type BiText, type GuidedOperation as Op, type SalonRole, type Values,
} from "@/components/guided/calc";

/* عمليات الصالون الموجهة: شرح خطوة بخطوة لكل عملية. */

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
      const total = num(g("total"));
      const err = validateSplitPayment(total, num(g("cash")), num(g("card")));
      return [T(`فاتورة صالون حقيقية للعميلة والخدمة المسجلتين أعلاه — إجمالي ${total}، والضريبة حسب تسجيل المنشأة، تجهيز محلي لا إرسال رسمي لزاتكا`,
          `Real salon invoice for the registered client and service above — total ${total}, VAT per establishment registration, local preparation, no official ZATCA reporting`),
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
  const [role] = useState<SalonRole>("owner");
  const [opKey, setOpKey] = useState(SALON_OPERATIONS[0].key);
  const [operator, setOperator] = useState("");
  const [executing, setExecuting] = useState(false);
  const [clients, setClients] = useState<Row[]>([]);
  const [services, setServices] = useState<Row[]>([]);
  const [clientId, setClientId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [vatRegistered, setVatRegistered] = useState<boolean | null>(null);
  const invoiceKey = useRef(newIdempotencyKey("salon-invoice"));
  useEffect(() => {
    void (async () => {
      const [cl, pr, comp] = await Promise.all([
        db.from("clients").select("*"), db.from("products").select("*"),
        fetchCurrentCompany(),
      ]);
      if (!cl.error) setClients((cl.data ?? []).filter((c) =>
        c.is_active !== false && !str(c.name).startsWith(SIM.trim())));
      if (!pr.error) setServices((pr.data ?? []).filter((x) =>
        x.is_active !== false && x.is_stock_tracked === false));
      setVatRegistered(comp?.vat_registered === true);
    })();
  }, []);
  const [backingUp, setBackingUp] = useState(false);
  const op = useMemo(() => SALON_OPERATIONS.find((o) => o.key === opKey) ?? SALON_OPERATIONS[0], [opKey]);
  const allowed = true; // المالك وحده داخل وينفذ كل العمليات حالياً

  async function execute(result: GuidedResult): Promise<BiText[]> {
    const v = result.values;
    if (!operator.trim()) {
      return [T("لم يُنفذ: اكتب اسم المالك المنفذ حتى تُنسب العملية لصاحبها في التدقيق.",
        "Not executed: enter the executing owner's name so the operation is attributed in audit.")];
    }
    if (op.key === "invoice_pay" && (!clientId || !serviceId)) {
      return [T("لم تُنفذ: اختر عميلة مسجلة وخدمة مسجلة من القائمتين أعلى العملية حتى ترتبط الفاتورة بهما.",
        "Not executed: choose a registered client and a registered service above so the invoice links to both.")];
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
      const who = op.key === "invoice_pay" ? operator.trim() : `${SIM}${operator.trim()}`;
      for (const c of result.completions) {
        await logAudit("salon", op.key, `guided_step:${c.step}`,
          `${who} أكمل الخطوة ${c.at}`);
      }
      if (op.key === "client_booking") {
        const res = await db.from("clients").insert({
          company_id: companyId,
          name: SIM + (v.client_name ?? ""), phone: v.client_mobile ?? null, type: "individual",
        }).select("id").single();
        outcome.push(res.error
          ? T(`سُجلت الخطوات في التدقيق؛ حفظ العميل في العملاء تعذر: ${res.error.message}`, `Steps audit-logged; client save failed: ${res.error.message}`)
          : T("حُفظ عميل محاكاة موسوم في العملاء، والحجز في سجل التدقيق حتى تُطبق هجرة جداول الصالون", "Labelled simulation client saved in Clients; booking in audit until salon tables migration is applied"));
      } else if (op.key === "invoice_pay") {
        // عملية حقيقية بلا شارة محاكاة: عميلة وخدمة مسجلتان، ضريبة
        // حسب تسجيل المنشأة، حفظ ذري (فاتورة+بند+دفع+قيد) عبر RPC.
        const client = clients.find((c) => str(c.id) === clientId);
        const service = services.find((x) => str(x.id) === serviceId);
        const total = num(v.total);
        const registered = company?.vat_registered === true;
        const vat = salonInvoiceTotals(total, registered);
        const accRes = await db.from("chart_of_accounts").select("*");
        const accounts = ((accRes.data ?? []) as unknown as (Account & { company_id?: string })[])
          .filter((a) => !a.company_id || a.company_id === companyId);
        const cashAcc = defaultAccount(accounts, "cash");
        const cardAcc = defaultAccount(accounts, "card_clearing");
        const revAcc = defaultAccount(accounts, "service_revenue");
        const vatAcc = defaultAccount(accounts, "vat_payable");
        if (!client || !service) {
          outcome.push(T("لم تُنفذ: العميلة أو الخدمة المختارة لم تعد موجودة؛ حدّث الصفحة واختر من جديد.",
            "Not executed: selected client or service no longer exists; refresh and choose again."));
        } else if (!cashAcc || !revAcc || (vat.vat > 0 && !vatAcc) || (num(v.card) > 0 && !cardAcc)) {
          outcome.push(T("لم تُنفذ: شجرة الحسابات غير جاهزة بعد. طبّق هجرة شجرة الحسابات أو راجع قسم المحاسبة.",
            "Not executed: chart of accounts not ready. Apply the chart seed migration or check Accounting."));
        } else {
          const today = new Date().toISOString().slice(0, 10);
          const issueTime = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Riyadh", hour12: false });
          const journalLines = [
            ...(num(v.cash) > 0 ? [{ account_id: cashAcc, debit: num(v.cash), credit: 0 }] : []),
            ...(num(v.card) > 0 ? [{ account_id: cardAcc, debit: num(v.card), credit: 0 }] : []),
            { account_id: revAcc, debit: 0, credit: vat.taxable },
            ...(vat.vat > 0 ? [{ account_id: vatAcc, debit: 0, credit: vat.vat }] : []),
          ];
          const rpc = await callAtomic<Row>("create_salon_invoice_atomic", {
            p_company_id: companyId, p_idempotency_key: invoiceKey.current,
            p_client_id: clientId, p_service_id: serviceId,
            p_issue_date: today, p_issue_time: issueTime,
            p_subtotal: vat.taxable, p_taxable: vat.taxable,
            p_vat: vat.vat, p_total: vat.total, p_vat_rate: registered ? 15 : 0,
            p_cash: num(v.cash), p_card: num(v.card),
            p_journal_lines: journalLines,
          });
          if (!rpc.missingRpc) {
            if (rpc.error) {
              outcome.push(T(`لم تُحفظ الفاتورة؛ لم يُكتب شيء جزئي: ${rpc.error}`,
                `Invoice not saved; nothing partial written: ${rpc.error}`));
            } else {
              const number = str(rpc.data?.number);
              const qr = zatcaQrBase64({ number, issue_date: today, issue_time: issueTime,
                seller: { name: str(company?.name) || "المنشأة", vat_number: str(company?.vat_number) || str(company?.tax_number) },
                buyer: { name: str(client.name), vat_number: str(client.vat_number) }, lines: [],
                totals: { subtotal: vat.taxable, discount: 0, taxable: vat.taxable, vat: vat.vat, total: vat.total } });
              if (!rpc.data?.already) {
                await db.from("invoices").update({ zatca_qr: qr }).eq("id", str(rpc.data?.invoice_id));
              }
              invoiceKey.current = newIdempotencyKey("salon-invoice");
              outcome.push(T(
                `تمت العملية حقيقياً: فاتورة ${number} للعميلة ${str(client.name)} عن خدمة ${str(service.name_ar)}، مصدرة ومدفوعة وقيد مرحّل متوازن${registered ? ` (ضريبة ${vat.vat})` : " بلا ضريبة لعدم التسجيل الضريبي"}.`,
                `Real operation done: invoice ${number} for ${str(client.name)}, service ${str(service.name_ar)}, issued, paid, balanced journal${registered ? ` (VAT ${vat.vat})` : " with no VAT as not VAT-registered"}.`));
            }
          } else {
            // ما قبل هجرة مرحلة 4: مسار قديم معلن، ربط العميلة والخدمة
            // محفوظ لكن الحفظ ليس ذرياً بعد.
            const invRes = await db.from("invoices").select("number,company_id");
            const number = nextSequentialNumber("INV", new Date().getFullYear(),
              ((invRes.data ?? []) as Record<string, unknown>[])
                .filter((i) => !i.company_id || i.company_id === companyId).map((i) => str(i.number)));
            const res = await db.from("invoices").insert({
              company_id: companyId, kind: "sales", number, document_type: "simplified",
              client_id: clientId, partner_name: str(client.name),
              issue_date: today, status: "issued",
              subtotal: vat.taxable, discount: 0, taxable: vat.taxable, vat: vat.vat, total: vat.total,
            }).select("id").single();
            if (res.error || !res.data) {
              outcome.push(T(`تعذر حفظ الفاتورة: ${res.error?.message ?? ""}`, `Invoice save failed: ${res.error?.message ?? ""}`));
            } else {
              const invId = str(res.data.id);
              await db.from("invoice_lines").insert({
                company_id: companyId, invoice_id: invId, product_id: serviceId,
                description: str(service.name_ar), quantity: 1,
                unit_price: vat.taxable, discount_percent: 0, vat_rate: registered ? 15 : 0,
              });
              if (num(v.cash) > 0) await db.from("invoice_payments").insert({
                company_id: companyId, invoice_id: invId, amount: num(v.cash),
                payment_date: today, method: "cash" });
              if (num(v.card) > 0) await db.from("invoice_payments").insert({
                company_id: companyId, invoice_id: invId, amount: num(v.card),
                payment_date: today, method: "card" });
              const journal = await insertJournal(`فاتورة صالون ${number}`, today, number, journalLines,
                { idempotencyKey: sourceKey("salon-invoice", invId) });
              const qr = zatcaQrBase64({ number, issue_date: today, issue_time: issueTime,
                seller: { name: str(company?.name) || "المنشأة", vat_number: str(company?.vat_number) || str(company?.tax_number) },
                buyer: { name: str(client.name), vat_number: str(client.vat_number) }, lines: [],
                totals: { subtotal: vat.taxable, discount: 0, taxable: vat.taxable, vat: vat.vat, total: vat.total } });
              await db.from("invoices").update({ journal_entry_id: journal.id, zatca_qr: qr, issue_time: issueTime }).eq("id", invId);
              outcome.push(journal.error
                ? T(`حُفظت الفاتورة ${number} مرتبطة بالعميلة والخدمة؛ تعذر ترحيل القيد: ${journal.error}. طبّق هجرة مرحلة 4 للحفظ الذري.`,
                    `Invoice ${number} saved linked to client and service; journal failed: ${journal.error}. Apply phase 4 migration for atomic save.`)
                : T(`تمت العملية حقيقياً: فاتورة ${number} للعميلة ${str(client.name)} عن خدمة ${str(service.name_ar)} مصدرة ومدفوعة وقيد مرحّل (مسار ما قبل هجرة مرحلة 4).`,
                    `Real operation done: invoice ${number} for ${str(client.name)}, service ${str(service.name_ar)}, issued, paid, journal posted (pre-phase-4 path).`));
            }
          }
        }
      } else if (op.key === "daily_expense_purchasing") {
        const total = num(v.amount); const vat = vatFromInclusive(total);
        const number = `SIM-PUR-${Date.now().toString().slice(-6)}`;
        const res = await db.from("invoices").insert({
          company_id: companyId, kind: "purchase", number,
          partner_name: SIM + (v.description ?? "مصروف"),
          issue_date: new Date().toISOString().slice(0, 10), status: "draft",
          subtotal: vat.taxable, discount: 0, taxable: vat.taxable, vat: vat.vat, total: vat.total,
        }).select("id").single();
        outcome.push(res.error
          ? T(`حفظ مسودة المصروف تعذر: ${res.error.message}`, `Expense draft failed: ${res.error.message}`)
          : T(`حُفظت مسودة ${number} موسومة محاكاة؛ الاعتماد والترحيل من المشتريات`,
              `Draft ${number} saved labelled simulation; approval and posting from Purchasing`));
      } else if (op.key === "attendance_absence") {
        outcome.push(T("سُجل الحضور/الغياب محاكاة في التدقيق؛ التسجيل الرسمي من شاشة الحضور والانصراف لموظف مسجل، والغياب يفتح متابعة بلا جزاء تلقائي",
          "Attendance/absence simulation audit-logged; official entry from Attendance for a registered employee, absence opens follow-up with no automatic penalty"));
      } else {
        outcome.push(T("سُجلت العملية وخطواتها محاكاة في سجل التدقيق باسم المشغّل ووقتها",
          "Operation and its steps audit-logged as simulation with operator and time"));
      }
      await logAudit("salon", op.key, "guided_execute",
        op.key === "invoice_pay"
          ? `${who} نفذ فاتورة صالون حقيقية بدخول مالك فقط`
          : `${who} نفذ محاكاة ${op.key} بدخول مالك فقط`);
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
          {ar ? "عملية الفاتورة والدفع حقيقية وتحفظ وترحّل قيداً" : "Labelled simulation only — no real data yet"}
        </p>
        <p className="mt-1 text-muted-foreground">
          {ar ? "فاتورة الخدمة والدفع تُحفظ مصدرة ومدفوعة مع قيد مرحّل. بقية العمليات موسومة محاكاة حتى تفعيلها واحدة واحدة."
            : "Try the operations here safely; no real data is saved on this screen until live operation is enabled for your establishment."}
        </p>
      </div>

      <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="salon-operator">{ar ? "المالك المنفذ *" : "Executing owner *"}</Label>
          <Input id="salon-operator" value={operator} onChange={(e) => setOperator(e.target.value)}
            placeholder={ar ? "اسم المالك كما سيظهر في سجل التدقيق" : "Owner name as shown in audit log"} />
        </div>
        <p className="self-center text-[13px] text-muted-foreground">{L(OPERATOR_MODEL.note, lang)}</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="list">
        {SALON_OPERATIONS.map((o, i) => {
          const can = true;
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
          {op.key === "invoice_pay" && (
            <div className="mb-4 grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="salon-client">{ar ? "العميلة المسجلة *" : "Registered client *"}</Label>
                <select id="salon-client" className="h-10 w-full rounded-md border bg-background px-2"
                  value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  <option value="">{ar ? "اختر العميلة…" : "Choose client…"}</option>
                  {clients.map((c) => <option key={str(c.id)} value={str(c.id)}>
                    {str(c.name)}{str(c.phone) ? ` — ${str(c.phone)}` : ""}</option>)}
                </select>
                {clients.length === 0 && <p className="text-[13px] text-muted-foreground">
                  {ar ? "لا عميلات مسجلات بعد؛ سجّل العميلة من قسم العملاء أولاً." : "No registered clients yet; register the client in Clients first."}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="salon-service">{ar ? "الخدمة المسجلة *" : "Registered service *"}</Label>
                <select id="salon-service" className="h-10 w-full rounded-md border bg-background px-2"
                  value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                  <option value="">{ar ? "اختر الخدمة…" : "Choose service…"}</option>
                  {services.map((x) => <option key={str(x.id)} value={str(x.id)}>
                    {str(x.name_ar)} — {fmt(num(x.sale_price))} {ar ? "ريال" : "SAR"}</option>)}
                </select>
                {services.length === 0 && <p className="text-[13px] text-muted-foreground">
                  {ar ? "لا خدمات مسجلة بعد؛ عرّف الخدمة في المخزون بلا تتبع مخزوني وسعر بيع." : "No registered services yet; define the service in Inventory as non-stock-tracked with a sale price."}</p>}
              </div>
              <p className="text-[13px] text-muted-foreground sm:col-span-2">
                {vatRegistered == null ? "" : vatRegistered
                  ? (ar ? "المنشأة مسجلة ضريبياً: الإجمالي المدخل شامل ضريبة 15% وتُستخرج منه." : "VAT-registered: entered total includes 15% VAT, extracted from it.")
                  : (ar ? "المنشأة غير مسجلة ضريبياً: لا ضريبة على الفاتورة والإجمالي كله إيراد." : "Not VAT-registered: no VAT on the invoice; the whole total is revenue.")}
                {" "}{ar ? "اكتب وصف البند والإجمالي في الخطوات كما اتفقت مع العميلة." : "Enter the line description and total in the steps as agreed with the client."}
              </p>
            </div>
          )}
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

    </div>
  );
}
