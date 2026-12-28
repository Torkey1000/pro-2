/* عمليات موجهة Guided Operations: منطق نقي قابل للاختبار.
   كل عملية خطوات مرقمة: لماذا، المطلوب بالضبط، مثال، منع خطأ قبل الحفظ،
   قائمة تحقق، ملخص تأكيد، نتيجة وما بعدها. عربي أولاً وإنجليزي ثانٍ،
   أرقام لاتينية. بيانات محاكاة موسومة فقط حتى تكتمل شروط التشغيل الحقيقي. */

export type BiText = { ar: string; en: string };
export type FieldKind = "text" | "number" | "select" | "check" | "date" | "time";
export type GuidedField = {
  key: string; label: BiText; kind: FieldKind; required?: boolean;
  options?: { value: string; label: BiText }[]; placeholder?: BiText;
  min?: number; hint?: BiText;
};
export type GuidedStep = {
  key: string; title: BiText; why: BiText; required: BiText; example: BiText;
  fields: GuidedField[]; checks: BiText[];
};
export type SalonRole = "cashier" | "barber" | "branch_manager" | "owner";
export type GuidedOperation = {
  key: string; title: BiText; purpose: BiText; moduleHref: string;
  roles: SalonRole[]; steps: GuidedStep[]; after: BiText[];
};

const T = (ar: string, en: string): BiText => ({ ar, en });

export const SALON_ROLES: { key: SalonRole; label: BiText; sees: BiText; does: BiText; cannot: BiText }[] = [
  { key: "cashier", label: T("كاشير", "Cashier"),
    sees: T("عمليات اليوم والحجوزات والفواتير المسودة", "Today's operations, bookings and draft invoices"),
    does: T("فتح اليوم، عميل وحجز، فاتورة ودفع، مصروف يومي، تجهيز الإقفال", "Open day, client and booking, invoice and payment, daily expense, prepare close"),
    cannot: T("لا حذف ولا تعديل فاتورة مدفوعة، لا اعتماد عكس، لا تعديل إقفال", "No deleting/editing a paid invoice, no approving reversals, no editing a close") },
  { key: "barber", label: T("حلاق", "Barber"),
    sees: T("حجوزاته وخدماته وعمولته وحضوره فقط", "Only own bookings, services, commission and attendance"),
    does: T("تأكيد حضور العميل وإنهاء الخدمة وتسجيل حضوره", "Confirm client arrival, finish service, record own attendance"),
    cannot: T("لا صندوق ولا أسعار ولا بيانات عملاء غيره ولا رواتب", "No cash drawer, pricing, other clients' data or payroll") },
  { key: "branch_manager", label: T("مدير فرع", "Branch manager"),
    sees: T("كل عمليات الفرع وتقارير اليوم والفروقات", "All branch operations, day reports and variances"),
    does: T("اعتماد عكس فاتورة موثق، تعديل إقفال بسبب، اعتماد مصروف وغياب", "Approve documented invoice reversal, edit close with reason, approve expenses and absence"),
    cannot: T("لا حذف صامت ولا تغيير صلاحيات ولا بيانات شركة أخرى", "No silent deletion, no permission changes, no other tenant's data") },
  { key: "owner", label: T("مالك", "Owner"),
    sees: T("كل شيء في شركته وسجل التدقيق والنسخ الاحتياطي", "Everything in own company, audit log and backups"),
    does: T("الصلاحيات والسياسات والاعتمادات النهائية والتصدير", "Permissions, policies, final approvals and export"),
    cannot: T("لا حذف مرحّل/مدفوع صامتاً؛ التصحيح بعكس موثق حتى للمالك", "No silent deletion of posted/paid records; documented reversal even for owner") },
];

export function salonCan(role: SalonRole, action: string): boolean {
  const matrix: Record<SalonRole, string[]> = {
    cashier: ["open_day", "client_booking", "invoice_pay", "product_sale", "daily_expense", "prepare_close", "attendance_self"],
    barber: ["client_booking", "attendance_self", "view_own_commission"],
    branch_manager: ["open_day", "client_booking", "invoice_pay", "product_sale", "daily_expense", "prepare_close", "attendance_self",
      "approve_reversal", "edit_close", "approve_expense", "approve_absence", "purchasing_receive"],
    owner: ["open_day", "client_booking", "invoice_pay", "product_sale", "daily_expense", "prepare_close", "attendance_self",
      "approve_reversal", "edit_close", "approve_expense", "approve_absence", "purchasing_receive",
      "permissions", "backup_export", "policies"],
  };
  return matrix[role].includes(action);
}

/* حسابات صالون نقية */
export const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** سعر شامل ضريبة القيمة المضافة 15%: استخراج الأساس والضريبة. */
export function vatFromInclusive(totalInclusive: number, rate = 15) {
  const total = round2(Math.max(0, totalInclusive));
  const taxable = round2(total / (1 + rate / 100));
  return { taxable, vat: round2(total - taxable), total, rate };
}

/** إجمالي صالون شامل: مسجل ضريبياً تُستخرج الضريبة، وغير المسجل
    الإجمالي كله إيراد بلا ضريبة مفروضة. */
export function salonInvoiceTotals(totalInclusive: number, vatRegistered: boolean) {
  return vatFromInclusive(totalInclusive, vatRegistered ? 15 : 0);
}

export function commissionAmount(serviceAmount: number, ratePercent: number) {
  const rate = Math.min(100, Math.max(0, ratePercent || 0));
  return round2(Math.max(0, serviceAmount || 0) * rate / 100);
}

/** دفع مقسم نقدي/شبكة: يجب أن يساوي مجموع الدفعات الإجمالي تماماً. */
export function validateSplitPayment(total: number, cash: number, card: number): string | null {
  if (total <= 0) return "total_positive";
  if (cash < 0 || card < 0) return "payment_negative";
  if (round2(cash + card) !== round2(total)) return "split_mismatch";
  return null;
}

/** إقفال صندوق: المتوقع = افتتاحي + نقدي مبيعات - مصروفات نقدية؛ الفرق = معدود - متوقع. */
export function cashClose(opening: number, cashSales: number, cashExpenses: number, counted: number, cardTotal: number) {
  const expectedCash = round2(opening + cashSales - cashExpenses);
  const variance = round2(counted - expectedCash);
  return { expectedCash, countedCash: round2(counted), cardTotal: round2(cardTotal),
    variance, balanced: variance === 0, needsManager: variance !== 0 };
}

export type Values = Record<string, string>;

/** منع خطأ قبل الحفظ: حقول إلزامية وأرقام وحدود وقائمة تحقق كاملة. */
export function validateStep(step: GuidedStep, values: Values): string[] {
  const errors: string[] = [];
  for (const f of step.fields) {
    const v = (values[f.key] ?? "").trim();
    if (f.required && !v) errors.push(`required:${f.key}`);
    if (v && f.kind === "number") {
      const n = Number(v.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)));
      if (!Number.isFinite(n)) errors.push(`number:${f.key}`);
      else if (f.min !== undefined && n < f.min) errors.push(`min:${f.key}`);
    }
    if (f.required && f.kind === "check" && v !== "yes") errors.push(`check:${f.key}`);
  }
  step.checks.forEach((_, i) => {
    if (values[`${step.key}_check_${i}`] !== "yes") errors.push(`checklist:${step.key}:${i}`);
  });
  return errors;
}

export function operationProgress(op: GuidedOperation, doneSteps: string[]) {
  const done = op.steps.filter((s) => doneSteps.includes(s.key)).length;
  return { done, total: op.steps.length, percent: op.steps.length ? Math.round(done / op.steps.length * 100) : 0 };
}

/** بيان نسخة احتياطية: عدّادات وبصمة بسيطة حتمية للتحقق من عدم تغير المحتوى. */
export function backupManifest(tables: Record<string, unknown[]>, companyName: string, atISO: string) {
  const counts: Record<string, number> = {};
  let hash = 5381;
  const payload = JSON.stringify(tables);
  for (let i = 0; i < payload.length; i++) hash = ((hash << 5) + hash + payload.charCodeAt(i)) >>> 0;
  for (const [k, v] of Object.entries(tables)) counts[k] = Array.isArray(v) ? v.length : 0;
  return { kind: "pro2-backup", version: 1, company: companyName, exported_at: atISO,
    simulation_only: true, counts, checksum: hash.toString(16).padStart(8, "0") };
}

const num = (key: string, ar: string, en: string, min = 0, required = true): GuidedField =>
  ({ key, label: T(ar, en), kind: "number", required, min });
const txt = (key: string, ar: string, en: string, required = true): GuidedField =>
  ({ key, label: T(ar, en), kind: "text", required });
const sel = (key: string, ar: string, en: string, options: [string, string, string][]): GuidedField =>
  ({ key, label: T(ar, en), kind: "select", required: true,
     options: options.map(([value, a, e]) => ({ value, label: T(a, e) })) });

export const SALON_OPERATIONS: GuidedOperation[] = [
  {
    key: "open_day", title: T("فتح اليوم والصندوق الافتتاحي", "Open day and opening cash"),
    purpose: T("بدء يوم تشغيل بلا غموض: من فتح، وكم في الصندوق، ومن مسؤول.", "Start the day with no ambiguity: who opened, how much cash, who is responsible."),
    moduleHref: "/financial", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "count", title: T("عدّ النقد الافتتاحي", "Count opening cash"),
        why: T("أي فرق عند الإقفال يُقاس من هذا الرقم، فلا يصح تقديره.", "Closing variance is measured from this figure, so it must not be estimated."),
        required: T("عدّ كل الفئات واكتب المجموع، واسم من عدّ معك إن وجد.", "Count every denomination, enter the total and a witness if present."),
        example: T("مثال محاكاة: 200 ريال فئات صغيرة للصرف.", "Simulation example: SAR 200 in small notes for change."),
        fields: [num("opening_cash", "النقد الافتتاحي (ريال)", "Opening cash (SAR)"), txt("witness", "شاهد العدّ (اختياري)", "Count witness (optional)", false)],
        checks: [T("عددت النقد فعلياً لا من ذاكرة أمس", "I physically counted the cash, not from yesterday's memory")] },
      { key: "ready", title: T("جاهزية المحل", "Shop readiness"),
        why: T("عميل يدخل محلاً غير جاهز يغادر ولا يعود.", "A client entering an unready shop leaves and does not return."),
        required: T("كراسي نظيفة، أدوات معقمة، شبكة دفع تعمل، أسعار ظاهرة.", "Clean chairs, sterilised tools, card terminal working, prices displayed."),
        example: T("مثال: جرّب الشبكة بعملية صفرية/اتصال قبل أول عميل.", "Example: test the terminal connection before the first client."),
        fields: [sel("terminal", "شبكة الدفع", "Card terminal", [["ok", "تعمل", "Working"], ["fault", "عطل — أبلغ المدير", "Fault — notify manager"]])],
        checks: [T("المحل نظيف والأدوات معقمة", "Shop clean and tools sterilised"), T("الأسعار ظاهرة للعميل", "Prices visible to clients")] },
    ],
    after: [T("يظهر اليوم مفتوحاً في عمليات الصالون", "Day shows open in Salon Operations"),
      T("أي فاتورة اليوم تُربط بهذا اليوم عند الإقفال", "Today's invoices tie to this day at close")],
  },
  {
    key: "client_booking", title: T("عميل جديد وحجز أو حضور بدون حجز", "New client, booking or walk-in"),
    purpose: T("لا عميل بلا اسم ووسيلة تواصل، ولا انتظار بلا ترتيب واضح.", "No client without a name and contact, no waiting without a clear order."),
    moduleHref: "/clients", roles: ["cashier", "barber", "branch_manager", "owner"],
    steps: [
      { key: "client", title: T("بيانات العميل", "Client details"),
        why: T("الاسم والجوال يمنعان الخلط بين عميلين ويتيحان تذكيراً لاحقاً بموافقته.", "Name and mobile prevent mix-ups and allow reminders with consent."),
        required: T("الاسم الأول على الأقل ورقم جوال صحيح من 10 أرقام يبدأ بـ 05.", "At least first name and a valid 10-digit mobile starting 05."),
        example: T("مثال محاكاة: عميل محاكاة — 0500000000.", "Simulation example: Simulation Client — 0500000000."),
        fields: [txt("client_name", "اسم العميل", "Client name"), txt("client_mobile", "رقم الجوال", "Mobile number")],
        checks: [T("سألت العميل إن كان زارنا قبلاً حتى لا يتكرر ملفه", "I asked if he visited before to avoid a duplicate file")] },
      { key: "booking", title: T("حجز أو بدون حجز", "Booking or walk-in"),
        why: T("ترتيب الدور العادل يمنع النزاع عند الازدحام.", "A fair queue order prevents disputes when busy."),
        required: T("اختر نوع الحضور والوقت والحلاق المطلوب إن حدده العميل.", "Choose arrival type, time and requested barber if specified."),
        example: T("مثال: بدون حجز، أول حلاق متاح، انتظار تقريبي يقال للعميل صراحة.", "Example: walk-in, first available barber, honest wait estimate told to client."),
        fields: [sel("arrival", "نوع الحضور", "Arrival type", [["booking", "حجز مسبق", "Booked"], ["walkin", "بدون حجز", "Walk-in"]]),
          { key: "time", label: T("الوقت", "Time"), kind: "time", required: true },
          txt("barber_name", "الحلاق المطلوب", "Requested barber", false)],
        checks: [T("أخبرت العميل بوقت الانتظار التقريبي بصراحة", "I told the client an honest wait estimate")] },
    ],
    after: [T("يظهر العميل في قائمة اليوم بترتيبه", "Client appears in today's queue in order"),
      T("عند بدء الخدمة انتقل لعملية اختيار الخدمة والحلاق", "When service starts, move to service and barber selection")],
  },
  {
    key: "service_commission", title: T("اختيار خدمة وحلاق وعمولة", "Service, barber and commission"),
    purpose: T("سعر معلوم قبل البدء، وحلاق مسؤول، وعمولة محسوبة لا مختلف عليها آخر الشهر.", "Known price before starting, accountable barber, commission calculated not disputed at month-end."),
    moduleHref: "/payroll", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "service", title: T("الخدمة والسعر", "Service and price"),
        why: T("الاتفاق على السعر قبل الخدمة يمنع اعتراض العميل عند الدفع.", "Agreeing the price before service prevents disputes at payment."),
        required: T("اختر الخدمة من قائمة الأسعار واكتب سعرها شامل الضريبة.", "Pick the service from the price list and enter its VAT-inclusive price."),
        example: T("مثال محاكاة: قص شعر 40 ريالاً شامل الضريبة.", "Simulation example: haircut SAR 40 VAT-inclusive."),
        fields: [txt("service_name", "الخدمة", "Service"), num("service_price", "السعر شامل الضريبة (ريال)", "VAT-inclusive price (SAR)", 0.01)],
        checks: [T("أخبرت العميل بالسعر قبل البدء ووافق", "I told the client the price before starting and he agreed")] },
      { key: "barber", title: T("الحلاق والعمولة", "Barber and commission"),
        why: T("العمولة تُحسب من الخدمة المنفذة فعلاً وتظهر للحلاق في ملفه.", "Commission is calculated from the actual service and shows in the barber's file."),
        required: T("اسم الحلاق ونسبة عمولته المعتمدة من الإدارة.", "Barber name and management-approved commission rate."),
        example: T("مثال محاكاة: عمولة 20% من 40 = 8 ريالات.", "Simulation example: 20% of 40 = SAR 8."),
        fields: [txt("barber_name", "الحلاق", "Barber"), num("commission_rate", "نسبة العمولة %", "Commission rate %")],
        checks: [T("النسبة هي المعتمدة في عقد/سياسة الحلاق لا اجتهاد اليوم", "Rate is the approved contract/policy rate, not today's guess")] },
    ],
    after: [T("تُربط العمولة بالفاتورة عند إصدارها", "Commission ties to the invoice when issued"),
      T("يرى الحلاق عمولته في ملفه دون رؤية رواتب غيره", "Barber sees own commission, not others' pay")],
  },
  {
    key: "invoice_pay", title: T("فاتورة مبسطة ودفع نقدي أو شبكة أو تقسيم", "Simplified invoice and cash/card/split payment"),
    purpose: T("فاتورة صحيحة من أول مرة ودفع مسجل بوسيلته، بلا تعديل صامت بعد الدفع.", "A correct invoice first time and payment recorded by method, no silent edits after payment."),
    moduleHref: "/financial", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "invoice", title: T("بنود الفاتورة", "Invoice lines"),
        why: T("الفاتورة المبسطة تجهيز محلي هنا؛ الإرسال الرسمي لزاتكا لا يتم إلا بعد الربط المعتمد.", "Simplified invoice is local preparation here; official ZATCA reporting only after approved integration."),
        required: T("اختر العميلة والخدمة المسجلتين أعلى العملية، واكتب وصفاً مختصراً والإجمالي كما اتفق مع العميلة؛ الضريبة حسب تسجيل المنشأة.", "Choose the registered client and service above, enter a short description and the agreed total; VAT follows establishment registration."),
        example: T("مثال: قص + ذقن 60 ريالاً.", "Example: cut + beard SAR 60."),
        fields: [txt("description", "وصف مختصر", "Short description"), num("total", "الإجمالي (ريال)", "Total (SAR)", 0.01)],
        checks: [T("راجعت البنود والسعر مع العميل قبل الإصدار", "I reviewed lines and price with the client before issuing")] },
      { key: "payment", title: T("وسيلة الدفع", "Payment method"),
        why: T("تسجيل الوسيلة بدقة هو ما يجعل إقفال الصندوق يطابق الشبكة والنقد.", "Recording the method accurately is what makes close match card and cash."),
        required: T("اكتب النقدي والشبكة؛ مجموعهما يجب أن يساوي الإجمالي تماماً.", "Enter cash and card; their sum must equal the total exactly."),
        example: T("مثال محاكاة: 60 = 20 نقداً + 40 شبكة.", "Simulation example: 60 = 20 cash + 40 card."),
        fields: [num("cash", "نقدي (ريال)", "Cash (SAR)"), num("card", "شبكة (ريال)", "Card (SAR)")],
        checks: [T("استلمت النقد أو رأيت قبول الشبكة قبل إغلاق الفاتورة", "I received cash or saw card approval before closing the invoice")] },
    ],
    after: [T("الفاتورة المدفوعة لا تُحذف ولا تُعدل؛ الخطأ بعكس موثق واعتماد مدير", "Paid invoice is never deleted/edited; errors via documented reversal and manager approval"),
      T("يُسلَّم العميل نسخته وتُحفظ نسخة النظام", "Client gets his copy; system copy is retained")],
  },
  {
    key: "product_sale_stock", title: T("بيع منتج واستهلاك مخزون", "Product sale and stock consumption"),
    purpose: T("كل منتج يخرج من الرف له حركة مخزون، فلا ينفد صنف فجأة.", "Every product leaving the shelf has a stock movement, so nothing runs out by surprise."),
    moduleHref: "/inventory", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "product", title: T("المنتج والكمية", "Product and quantity"),
        why: T("خصم المخزون لحظة البيع يجعل الرصيد صادقاً لطلب الشراء التالي.", "Deducting stock at sale keeps balances honest for the next purchase order."),
        required: T("اسم المنتج كما في المخزون والكمية المباعة أو المستهلكة في الخدمة.", "Product name as in inventory and quantity sold or consumed in service."),
        example: T("مثال محاكاة: علبة جل شعر واحدة بيعاً، أو شفرات استهلاكاً.", "Simulation example: one hair-gel tub sold, or blades consumed."),
        fields: [txt("product_name", "المنتج", "Product"), num("quantity", "الكمية", "Quantity", 0.01),
          sel("movement", "نوع الحركة", "Movement type", [["sale", "بيع لعميل", "Sale to client"], ["consumption", "استهلاك خدمة", "Service consumption"]])],
        checks: [T("تأكدت أن الرصيد المتاح يكفي قبل البيع", "I confirmed available stock covers the sale")] },
    ],
    after: [T("ينخفض رصيد المنتج ويظهر تنبيه عند حد الطلب", "Product balance drops and reorder alert appears at minimum"),
      T("البيع يرتبط بفاتورة، والاستهلاك بتكلفة الخدمة", "Sale ties to an invoice; consumption to service cost")],
  },
  {
    key: "daily_expense_purchasing", title: T("مصروف يومي ومشتريات واستلام", "Daily expense, purchasing and receiving"),
    purpose: T("لا مال يخرج بلا سبب ومستند، ولا بضاعة تدخل بلا عدّ.", "No money out without a reason and document, no goods in without counting."),
    moduleHref: "/purchasing", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "expense", title: T("المصروف أو الشراء", "Expense or purchase"),
        why: T("المصروف بلا وصف يتحول عند الإقفال إلى فرق مجهول.", "An undescribed expense becomes an unexplained variance at close."),
        required: T("الوصف والمبلغ والوسيلة، وصورة فاتورة/إيصال ترفق في المشتريات.", "Description, amount and method; invoice/receipt photo attached in Purchasing."),
        example: T("مثال محاكاة: مواد تنظيف 35 ريالاً نقداً بإيصال.", "Simulation example: cleaning supplies SAR 35 cash with receipt."),
        fields: [txt("description", "الوصف", "Description"), num("amount", "المبلغ (ريال)", "Amount (SAR)", 0.01),
          sel("method", "الوسيلة", "Method", [["cash", "نقدي من الصندوق", "Cash from drawer"], ["card", "شبكة/تحويل", "Card/transfer"]])],
        checks: [T("معي إيصال أو فاتورة بالمبلغ نفسه", "I hold a receipt/invoice for the same amount")] },
      { key: "receive", title: T("استلام وعدّ", "Receiving and counting"),
        why: T("الاستلام بالعدّ يمنع دفع ثمن بضاعة لم تصل.", "Counting on receipt prevents paying for goods that never arrived."),
        required: T("عدّ المستلم وقارنه بالفاتورة وسجل النقص فوراً.", "Count received goods, compare to invoice, record shortages immediately."),
        example: T("مثال: فاتورة 12 علبة والمستلم 11؛ يسجل نقص 1 ولا يدفع ثمنه.", "Example: invoice 12 tubs, received 11; record shortage of 1 and do not pay for it."),
        fields: [num("received_qty", "الكمية المستلمة فعلاً", "Quantity actually received")],
        checks: [T("عددت بنفسي ولم أعتمد كلام المورد", "I counted myself, not trusting the supplier's word")] },
    ],
    after: [T("المصروف النقدي ينقص متوقع الصندوق عند الإقفال", "Cash expense reduces expected drawer cash at close"),
      T("المستلم يدخل المخزون بحركة وارد مرتبطة بالمشتريات", "Received goods enter stock via an inbound movement tied to purchasing")],
  },
  {
    key: "attendance_absence", title: T("حضور موظف وغياب", "Employee attendance and absence"),
    purpose: T("حضور مسجل بوقته، وغياب له سبب ومستند، بلا خصم مفاجئ آخر الشهر.", "Attendance recorded on time, absence with reason and evidence, no surprise deduction at month-end."),
    moduleHref: "/attendance", roles: ["cashier", "barber", "branch_manager", "owner"],
    steps: [
      { key: "record", title: T("تسجيل اليوم", "Record the day"),
        why: T("سجل الحضور هو مرجع الراتب والعمولة والغياب، فلا يُكتب من الذاكرة.", "Attendance record drives pay, commission and absence, so never from memory."),
        required: T("اسم الموظف وحالته ووقت الحضور أو سبب الغياب.", "Employee name, status, and arrival time or absence reason."),
        example: T("مثال محاكاة: حضر 09:00، أو غائب بعذر طبي يرفق لاحقاً.", "Simulation example: present 09:00, or absent with medical excuse to attach."),
        fields: [txt("employee_name", "الموظف", "Employee"),
          sel("status", "الحالة", "Status", [["present", "حاضر", "Present"], ["late", "متأخر", "Late"], ["absent", "غائب", "Absent"]]),
          txt("note", "وقت الحضور أو سبب الغياب", "Arrival time or absence reason")],
        checks: [T("سجلت في نفس اليوم لا في نهاية الأسبوع", "Recorded same day, not at week-end")] },
    ],
    after: [T("الغياب يفتح حالة متابعة: سؤال عن السلامة والسبب وطلب إثبات", "Absence opens follow-up: welfare check, reason and evidence request"),
      T("لا جزاء ولا خصم تأديبي دون تحقيق واعتماد بشري ومرجع نظامي", "No penalty or disciplinary deduction without investigation, human approval and legal reference")],
  },
  {
    key: "close_day", title: T("إقفال صندوق وتسوية نقدي وشبكة وفروقات", "Close drawer, reconcile cash/card and variances"),
    purpose: T("نهاية يوم مطابقة: نقد معدود وشبكة مسواة وفرق مفسّر وموقّع.", "A reconciled day-end: counted cash, settled card, explained and signed variance."),
    moduleHref: "/financial", roles: ["cashier", "branch_manager", "owner"],
    steps: [
      { key: "count", title: T("عدّ وتسوية", "Count and reconcile"),
        why: T("الفرق الصغير اليوم إن سُكت عنه صار عادة وخسارة متراكمة.", "A small variance ignored today becomes a habit and accumulated loss."),
        required: T("النقد المعدود، إجمالي الشبكة من تقرير الجهاز، ومبيعات النقد ومصروفاته.", "Counted cash, card total from terminal report, cash sales and cash expenses."),
        example: T("مثال محاكاة: افتتاحي 200 + نقد مبيعات 300 - مصروف 35 = متوقع 465.", "Simulation example: opening 200 + cash sales 300 - expense 35 = expected 465."),
        fields: [num("opening_cash", "الافتتاحي (ريال)", "Opening (SAR)"), num("cash_sales", "مبيعات نقدية (ريال)", "Cash sales (SAR)"),
          num("cash_expenses", "مصروفات نقدية (ريال)", "Cash expenses (SAR)"), num("counted_cash", "النقد المعدود (ريال)", "Counted cash (SAR)"),
          num("card_total", "إجمالي الشبكة (ريال)", "Card total (SAR)")],
        checks: [T("عددت النقد مرتين", "I counted the cash twice"), T("طابقت الشبكة مع تقرير الجهاز لا مع ذاكرتي", "I matched card to the terminal report, not memory")] },
      { key: "variance", title: T("تفسير الفرق", "Explain variance"),
        why: T("فرق بلا تفسير مكتوب لا يُقفل؛ يصعّد لمدير الفرع في نفس اليوم.", "An unexplained variance does not close; it escalates to the branch manager same day."),
        required: T("سبب أي فرق، أو اكتب «لا فرق» إن طابق المعدود المتوقع.", "Reason for any variance, or write 'no variance' if counted equals expected."),
        example: T("مثال: فرق -5 بسبب صرف بلا فئات؛ يسجل ويعتمد المدير.", "Example: -5 variance from change shortage; recorded and manager-approved."),
        fields: [txt("variance_reason", "سبب الفرق", "Variance reason")],
        checks: [T("أبلغت مدير الفرع بأي فرق قبل مغادرة المحل", "I informed the branch manager of any variance before leaving")] },
    ],
    after: [T("الإقفال مقفل؛ تعديله لمدير فرع/مالك فقط وبسبب موثق", "Close is locked; only branch manager/owner edits it, with documented reason"),
      T("ملخص اليوم يظهر للمالك: مبيعات ووسائل دفع وفروقات وعمولات", "Owner sees day summary: sales, payment methods, variances and commissions")],
  },
];

export const TENANT_ISOLATION_PLAN: BiText[] = [
  T("إنشاء شركة ثانية محاكاة ومستخدمها، والتأكد أنه لا يرى أي صف من الشركة الأولى في العملاء والفواتير والمخزون والموظفين والتدقيق", "Create a second simulation company and its user; verify zero rows of company one in clients, invoices, stock, employees and audit"),
  T("محاولة قراءة وكتابة بمعرّف صف من الشركة الأخرى مباشرة؛ يجب أن يرفضها الخادم (RLS) لا الواجهة فقط", "Attempt direct read/write by another tenant's row id; server (RLS) must refuse, not only the UI"),
  T("موظف كاشير بلا صلاحية اعتماد عكس أو تعديل إقفال: محاولة خادمية مرفوضة ومسجلة في التدقيق", "Cashier without reversal/close-edit rights: server-side attempt refused and audit-logged"),
  T("نسخة احتياطية مصدّرة ومستعادة في بيئة محاكاة والتحقق من العدّادات والبصمة قبل أي بيانات حقيقية", "Backup exported and restored in simulation, counts and checksum verified before any real data"),
  T("توضيح تركي تاريخ وحالة بدء نشاط مؤسسة دايموند ليفل والترخيص البلدي، وقبوله الواجهات، قبل إنشاء مستأجر حقيقي أو إدخال بياناتها", "Torkey clarifies Diamond Level activity start date/status and municipal licence, and accepts the UI, before a real tenant or its data"),
];

/* خطة إعداد قبل افتتاح صالون مؤسسة دايموند ليفل (الطائف).
   توضيح تركي 2026-12-27: المؤسسة قائمة منذ سنة أو أكثر، النشاط لم يبدأ بعد،
   الافتتاح قبل رمضان، ويريد pro-2 من البداية. لا تعارض مع أساس اعتراض
   الزكاة حتى الآن. تاريخ بدء النشاط والترخيص البلدي يُسجلان عند حدوثهما
   ولا يُفترضان الآن. */
export const PREOPENING_PLAN: { phase: BiText; items: BiText[] }[] = [
  { phase: T("1) بيانات المنشأة والمستندات", "1) Establishment data and documents"), items: [
    T("اسم المنشأة والسجل والرقم الضريبي والعنوان كما في المستندات الرسمية، دون إدخال أي رقم غير مؤكد", "Establishment name, CR, VAT number and address exactly as official documents; no unconfirmed numbers"),
    T("رفع السجل والتراخيص والعقد في المستندات مع تواريخ انتهاء وتنبيهات 90/60/30", "Upload CR, licences and lease to Documents with expiry dates and 90/60/30 alerts"),
    T("تسجيل تاريخ بدء النشاط والترخيص البلدي عند حدوثهما فقط، لا افتراضاً الآن", "Record activity start date and municipal licence only when they occur, never assumed now"),
  ]},
  { phase: T("2) الخدمات والأسعار والعمولات", "2) Services, prices and commissions"), items: [
    T("قائمة خدمات الصالون بأسعار شاملة الضريبة ومدة كل خدمة، يعتمدها تركي قبل الإدخال", "Salon service list with VAT-inclusive prices and durations, approved by Torkey before entry"),
    T("نسبة عمولة كل حلاق أو قاعدة عمولة موحدة مكتوبة في سياسة معتمدة", "Each barber's commission rate or a written unified commission policy"),
    T("سياسة إلغاء حجز وعدم حضور وتصحيح فاتورة بعكس موثق واعتماد مدير", "Cancellation, no-show and invoice-correction policy via documented reversal and manager approval"),
  ]},
  { phase: T("3) الحلاقون والموظفون", "3) Barbers and staff"), items: [
    T("ملف كل موظف من نموذج الموارد البشرية المرحلي: عقد وراتب وآيبان وتأمينات ومستندات", "Each employee file via staged HR form: contract, salary, IBAN, GOSI and documents"),
    T("حساب نظام لكل موظف بدوره: كاشير أو حلاق أو مدير فرع أو مالك، بلا حساب مشترك", "A system account per employee with role: cashier, barber, branch manager or owner; no shared account"),
    T("جدول دوام وحضور وإجازات وفق نظام العمل ومراجعه في مركز الحوكمة", "Work schedule, attendance and leave per Labour Law references in Governance"),
  ]},
  { phase: T("4) المنتجات والموردون والصندوق", "4) Products, suppliers and drawer"), items: [
    T("منتجات البيع والاستهلاك بحد طلب أدنى ومستودع فرع واحد واضح", "Sale and consumption products with reorder minimum and one clear branch warehouse"),
    T("موردون وبياناتهم الضريبية وطريقة طلب واستلام موجهة بعدّ فعلي", "Suppliers with VAT details and guided ordering/receiving with physical counting"),
    T("صندوق افتتاحي وفئات صرف وشبكة دفع وحساب بنكي للتسوية اليومية", "Opening float, change denominations, card terminal and bank account for daily settlement"),
  ]},
  { phase: T("5) تدريب محاكاة بالعمليات الموجهة", "5) Simulation training with guided operations"), items: [
    T("كل موظف ينفذ العمليات الثماني محاكاة موسومة حتى يكملها بلا مساعدة", "Every employee runs all eight operations as labelled simulation until unaided"),
    T("يوم محاكاة كامل: فتح وحجوزات وخدمات وفواتير ومصروف وإقفال بفرق مفسّر", "A full simulation day: open, bookings, services, invoices, expense and explained-variance close"),
    T("تسجيل أخطاء التدريب وتصحيح الشرح أو الصلاحية، لا لوم الموظف على غموض النظام", "Log training errors and fix guidance or permissions; never blame staff for system ambiguity"),
  ]},
  { phase: T("6) بوابة الانتقال لبيانات حقيقية", "6) Gate to real data"), items: [
    T("عزل مستأجر ثانٍ مثبت خادمياً وصلاحيات موظف مرفوضة عند التجاوز", "Second-tenant isolation proven server-side and excess employee rights refused"),
    T("نسخة احتياطية مصدّرة ومستعادة مجربة بعدّادات وبصمة", "Backup exported and restore-tested with counts and checksum"),
    T("قبول تركي للواجهات وتسجيل بدء النشاط والترخيص عند حدوثهما، ثم إدخال حقيقي من أول يوم", "Torkey accepts the UI; activity start and licence recorded when they occur; then real entry from day one"),
  ]},
];

/* نموذج دخول المالك فقط — تصحيح تركي 2026-12-27:
   الدخول لموظف واحد هو المالك، والبقية لا يستخدمون النظام حالياً إلا
   لاحقاً عبر تطبيق/بوابة خدمة ذاتية لطلب إجازة أو سلفة أو خدمة.
   حتى 4 سجلات موظفين حالياً بلا دخول، ولا PIN مشغّل الآن.
   حدود العدد من اتفاقية العميل ديناميكياً لا ثابتاً في الكود، ولا سعر مفترض. */
export const OPERATOR_MODEL = {
  loginAccounts: 1, maxEmployeesNow: 4, ownerOnlyLogin: true, operatorPinRequired: false,
  note: T("الدخول للمالك فقط وينفذ العمليات الموجهة بنفسه؛ حتى 4 سجلات موظفين حالياً بلا دخول ولا PIN. لاحقاً بوابة خدمة ذاتية للموظف لطلب إجازة أو سلفة أو خدمة ببياناته فقط، يعتمدها المالك أو يرفضها بسبب.",
    "Owner-only login executing guided operations; up to 4 employee records for now with no login and no PIN. Later, an employee self-service portal for leave, advance or service requests on own data only, approved or rejected with reason by the owner."),
  sensitive: ["close_day", "invoice_reversal", "price_change", "commission_change"] as const,
};

export function validPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)));
}

/** بصمة PIN محفوظة لتصميم الخدمة الذاتية لاحقاً فقط؛ لا تُستخدم في دخول المالك الحالي. */
export function pinFingerprint(operatorKey: string, pin: string): string {
  let h = 5381;
  const s = `${operatorKey}:${pin}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** العمليات الحساسة يعتمدها المالك نفسه حالياً؛ لا PIN مدير منفصل. */
export function requiresManagerPin(_operationKey: string): boolean {
  return false;
}

export const EMPLOYEE_SELF_SERVICE_DESIGN: { title: BiText; items: BiText[] }[] = [
  { title: T("بوابة/تطبيق موظف خدمة ذاتية — لاحقاً لا الآن", "Employee self-service portal/app — later, not now"), items: [
    T("دخول موظف منفصل ببياناته فقط: ملفه وحضوره وإجازاته وسلفه وطلباته، لا عملاء ولا صندوق ولا رواتب غيره", "Separate employee login with own data only: profile, attendance, leave, advances and requests; no clients, drawer or others' pay"),
    T("طلب إجازة: نوع وتواريخ وسبب ومرفق، يتحقق النظام من الرصيد والتعارض قبل الإرسال", "Leave request: type, dates, reason and attachment; system checks balance and conflicts before sending"),
    T("طلب سلفة: مبلغ وسبب وخطة سداد مقترحة، يتحقق من سقف سياسة الشركة والسلف القائمة", "Advance request: amount, reason and proposed repayment; checks company policy cap and outstanding advances"),
    T("طلب خدمة عام: شهادة راتب أو تعديل بيانات أو مستند، بوصف ومرفق", "General service request: salary certificate, data change or document, with description and attachment"),
    T("يصل الطلب المالك في «يحتاج انتباهك» فيعتمد أو يرفض بسبب مكتوب، ويُشعر الموظف داخل البوابة", "Request reaches the owner in Needs Attention to approve or reject with a written reason; employee is notified in-portal"),
    T("بعد الاعتماد فقط يؤثر الطلب: إجازة تخصم الرصيد، سلفة تنشئ التزاماً وخصماً مجدولاً في الرواتب، وكل ذلك بسجل تدقيق قبل/بعد", "Only after approval does it take effect: leave deducts balance, advance creates a liability and scheduled payroll deduction, all audit-logged before/after"),
    T("إنفاذ خادمي RLS بمعرّف الموظف لا إخفاء شاشات، وحدود اتفاقية ديناميكية لمستخدمي الدخول منفصلة عن سجلات الموظفين", "Server-side RLS by employee id, not hidden screens; dynamic agreement limits for login users separate from employee records"),
  ]},
];

