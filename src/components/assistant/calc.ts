/* مساعد النظام المحلي — مرحلة 9: قواعد استعلام آمنة بقائمة بيضاء فوق
   لقطة بيانات النظام الحالية. بلا نموذج لغوي خارجي وبلا مفتاح وبلا
   SQL حر: السؤال يُصنَّف إلى نية مدعومة أو يُرفض/يُحال للمساعدة،
   والإجابة أرقام من البيانات مع مصادرها وروابطها وإجراءات مقترحة
   لا تُنفَّذ. منطق نقي قابل للاختبار بلا واجهة أو قاعدة. */
import { normalizeSearchText } from "../search/calc.ts";
import { pipelineSummary } from "../crm/calc.ts";
import { stockByProduct, type Movement } from "../inventory/calc.ts";
import { computeHoldings } from "../partners/ownership/calc.ts";

export type Row = Record<string, unknown>;

export interface AssistantData {
  invoices: Row[];
  invoicePayments: Row[];
  clients: Row[];
  projects: Row[];
  employees: Row[];
  opportunities: Row[];
  documents: Row[];
  assets: Row[];
  products: Row[];
  stockMovements: Row[];
  partners: Row[];
  ownershipLines: Row[]; // مع status وeffective_date مدمجين من الحدث
  bankAccounts: Row[];
  bankTransactions: Row[];
}

export const EMPTY_DATA: AssistantData = {
  invoices: [], invoicePayments: [], clients: [], projects: [], employees: [],
  opportunities: [], documents: [], assets: [], products: [], stockMovements: [],
  partners: [], ownershipLines: [], bankAccounts: [], bankTransactions: [],
};

export interface AnswerLine { key: string; vars: (string | number)[] }
export interface AnswerSource { labelKey: string; route: string; count: number }
export interface AnswerAction { labelKey: string; route: string }
export interface AssistantAnswer {
  intent: string;
  titleKey: string;
  lines: AnswerLine[];
  sources: AnswerSource[];
  actions: AnswerAction[];
  refused: boolean;
}

export const EXAMPLE_QUESTIONS = [
  "ما الفواتير المتأخرة؟",
  "كم المستحقات غير المسددة من العملاء؟",
  "كم مبيعات هذا الشهر؟",
  "ما قيمة الفرص المفتوحة ومرجحها؟",
  "ما المستندات التي تنتهي قريباً؟",
  "كم عدد الموظفين في كل قسم؟",
  "ما حالة المشاريع؟",
  "من أكبر شريك وما نسبته؟",
  "ما المنتجات تحت حد المخزون الأدنى؟",
  "كم أرصدة الحسابات البنكية؟",
  "أعطني ملخصاً عاماً",
];

const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (rows: Row[], field: string) => round2(rows.reduce((s, r) => s + num(r[field]), 0));

/** استبعاد صفوف شركة أخرى صراحة؛ بلا company_id يبقى (بيانات قديمة). */
export function scopeCompany(rows: Row[], companyId: string | null): Row[] {
  if (!companyId) return rows;
  return rows.filter((r) => {
    const owner = r.company_id;
    return owner === null || owner === undefined || owner === "" || String(owner) === companyId;
  });
}

const DESTRUCTIVE = new Set([
  "احذف", "حذف", "عدل", "نفذ", "اضف", "انشئ", "اصدر", "رحل", "سدد", "ادفع",
  "الغ", "اعتمد", "وافق", "delete", "update", "insert", "drop", "truncate",
  "alter", "sql",
]);

export type Intent =
  | "refused" | "help" | "summary" | "overdue" | "receivables" | "payables"
  | "sales" | "purchases" | "pipeline" | "documents" | "employees"
  | "projects" | "clients" | "ownership" | "assets" | "inventory"
  | "bank" | "unknown";

/** تصنيف السؤال إلى نية من القائمة البيضاء فقط؛ لا يُفسَّر خارجها. */
export function classifyQuestion(question: string): Intent {
  const q = normalizeSearchText(question);
  const tokens = q.split(" ").filter(Boolean);
  if (!q) return "help";
  if (q.includes(";") || q.includes("select *") ||
      tokens.some((t) => DESTRUCTIVE.has(t))) return "refused";
  const has = (...words: string[]) => words.some((w) => q.includes(normalizeSearchText(w)));
  if (has("مساعدة", "ماذا تستطيع", "ما الذي تستطيع", "قدراتك", "help", "أسئلة مدعومة")) return "help";
  if (has("ملخص", "نظرة عامة", "overview", "summary")) return "summary";
  if (has("متأخر", "overdue", "تجاوزت الاستحقاق")) return "overdue";
  if (has("للموردين", "علينا", "دائنة", "payable")) return "payables";
  if (has("غير مسددة", "غير مدفوعة", "مستحقات", "ذمم", "تحصيل", "unpaid", "receivable", "مدينة")) return "receivables";
  if (has("فرص", "pipeline", "opportunit")) return "pipeline";
  if (has("مستند", "تراخيص", "رخصة", "document", "expir")) return "documents";
  if (has("موظف", "أقسام", "قسم", "employee", "headcount")) return "employees";
  if (has("مشاريع", "مشروع", "project")) return "projects";
  if (has("ملكية", "حصص", "شركاء", "شريك", "ownership", "shares")) return "ownership";
  if (has("أصول", "إهلاك", "asset", "depreciation")) return "assets";
  if (has("مخزون", "منتجات", "منتج", "inventory", "product", "stock")) return "inventory";
  if (has("بنك", "بنكية", "أرصدة", "رصيد", "bank", "balance")) return "bank";
  if (has("مشتريات", "مصروفات", "purchases", "expenses")) return "purchases";
  if (has("مبيعات", "إيرادات", "دخل", "sales", "revenue")) return "sales";
  if (has("عملاء", "عميل", "clients", "customer")) return "clients";
  if (has("فواتير", "فاتورة", "invoice")) return "receivables";
  return "unknown";
}

const OPEN_STATUSES = new Set(["issued", "partially_paid", "overdue"]);

function paidByInvoice(payments: Row[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of payments) {
    const id = str(p.invoice_id);
    if (id) map.set(id, round2((map.get(id) ?? 0) + num(p.amount)));
  }
  return map;
}

interface OpenInvoice { row: Row; outstanding: number }
function openInvoices(invoices: Row[], payments: Row[], kind: string): OpenInvoice[] {
  const paid = paidByInvoice(payments);
  return invoices
    .filter((i) => str(i.kind) === kind && OPEN_STATUSES.has(str(i.status)))
    .map((row) => ({ row, outstanding: round2(num(row.total) - (paid.get(str(row.id)) ?? 0)) }))
    .filter((o) => o.outstanding > 0);
}

const line = (key: string, ...vars: (string | number)[]): AnswerLine => ({ key, vars });
const answer = (
  intent: Intent, titleKey: string, lines: AnswerLine[],
  sources: AnswerSource[], actions: AnswerAction[], refused = false,
): AssistantAnswer => ({ intent, titleKey, lines, sources, actions, refused });

function helpAnswer(intent: Intent): AssistantAnswer {
  return answer(intent, "ما أستطيع الإجابة عنه من بيانات النظام", [
    line("أجيب بقواعد محلية عن: الفواتير المتأخرة والمستحقات، المبيعات والمشتريات، الفرص، المستندات المنتهية، الموظفين والأقسام، المشاريع، العملاء، الملكية والحصص، الأصول، المخزون، والأرصدة البنكية."),
    line("جرّب أحد الأسئلة المقترحة أسفل الصفحة، أو صِغ سؤالك بكلمات من هذه الموضوعات."),
    line("لا أنفّذ أي إجراء ولا أعدّل بيانات؛ أقترح الخطوة ورابطها فقط."),
  ], [], [{ labelKey: "لوحة المعلومات", route: "/dashboard" }]);
}

export function answerQuestion(
  question: string, raw: AssistantData, companyId: string | null, today: string,
): AssistantAnswer {
  const intent = classifyQuestion(question);
  const d: AssistantData = {
    invoices: scopeCompany(raw.invoices, companyId),
    invoicePayments: scopeCompany(raw.invoicePayments, companyId),
    clients: scopeCompany(raw.clients, companyId), projects: scopeCompany(raw.projects, companyId), employees: scopeCompany(raw.employees, companyId),
    opportunities: scopeCompany(raw.opportunities, companyId),
    documents: scopeCompany(raw.documents, companyId),
    assets: scopeCompany(raw.assets, companyId),
    products: scopeCompany(raw.products, companyId),
    stockMovements: scopeCompany(raw.stockMovements, companyId),
    partners: scopeCompany(raw.partners, companyId), ownershipLines: raw.ownershipLines,
    bankAccounts: scopeCompany(raw.bankAccounts, companyId),
    bankTransactions: scopeCompany(raw.bankTransactions, companyId),
  };
  const q = normalizeSearchText(question);

  switch (intent) {
    case "refused":
      return answer(intent, "لا أنفّذ إجراءات", [
        line("أنا مساعد قراءة فقط: لا أحذف ولا أعدّل ولا أرحّل ولا أسدد، ولا أقبل SQL أو أوامر تنفيذ."),
        line("نفّذ الإجراء بنفسك من القسم المختص بعد مراجعة الأرقام، وأستطيع قبلها أن أعرض لك البيانات ذات الصلة."),
      ], [], [
        { labelKey: "التقارير المالية", route: "/financial" },
        { labelKey: "المحاسبة والدفاتر", route: "/accounting" },
      ], true);
    case "help":
    case "unknown":
      return helpAnswer(intent);
    case "overdue":
    case "receivables":
    case "payables": {
      const kind = intent === "payables" ? "purchase" : "sales";
      let open = openInvoices(d.invoices, d.invoicePayments, kind);
      if (intent === "overdue") {
        open = open.filter((o) => str(o.row.due_date) && str(o.row.due_date) < today);
      }
      const total = round2(open.reduce((s, o) => s + o.outstanding, 0));
      const top = [...open].sort((a, b) => b.outstanding - a.outstanding).slice(0, 5);
      const titles = {
        overdue: "الفواتير المتأخرة عن الاستحقاق",
        receivables: "المستحقات غير المسددة من العملاء",
        payables: "المستحق للموردين",
      } as const;
      return answer(intent, titles[intent], [
        line("{0} فاتورة مفتوحة بإجمالي مستحق {1} ريال (الإجمالي ناقص الدفعات المسجلة).", open.length, total),
        ...top.map((o) => line("فاتورة {0} — {1}: مستحق {2} ريال، الاستحقاق {3}.",
          str(o.row.number) || "—", str(o.row.partner_name) || "—",
          o.outstanding, str(o.row.due_date) || "—")),
        ...(open.length > top.length
          ? [line("وعرضت أكبر {0} منها فقط؛ الباقي في صفحة الفواتير.", top.length)] : []),
      ], [
        { labelKey: "الفواتير", route: "/financial", count: d.invoices.length },
        { labelKey: "دفعات الفواتير", route: "/financial", count: d.invoicePayments.length },
      ], [
        { labelKey: intent === "payables" ? "المشتريات" : "التقارير المالية",
          route: intent === "payables" ? "/purchasing" : "/financial" },
      ]);
    }
    case "sales":
    case "purchases": {
      const kind = intent === "sales" ? "sales" : "purchase";
      const thisMonth = q.includes("شهر") || q.includes("month");
      const rows = d.invoices.filter((i) =>
        str(i.kind) === kind && !["draft", "cancelled"].includes(str(i.status)) &&
        (!thisMonth || str(i.issue_date).startsWith(today.slice(0, 7))));
      const paidIds = new Set(rows.map((r) => str(r.id)));
      const collected = round2(d.invoicePayments
        .filter((p) => paidIds.has(str(p.invoice_id)))
        .reduce((s, p) => s + num(p.amount), 0));
      return answer(intent, intent === "sales" ? "المبيعات" : "المشتريات", [
        line(thisMonth
          ? "في شهر {0}: {1} فاتورة بإجمالي {2} ريال شامل الضريبة (دون المسودات والملغاة)."
          : "إجمالاً: {1} فاتورة بإجمالي {2} ريال شامل الضريبة (دون المسودات والملغاة).",
          today.slice(0, 7), rows.length, sum(rows, "total")),
        line("المسدد منها فعلياً حسب الدفعات المسجلة: {0} ريال.", collected),
        ...(intent === "purchases"
          ? [line("تنبيه: هذا مجموع فواتير المشتريات فقط، وليس كل مصروفات الشركة من القيود.")] : []),
      ], [{ labelKey: "الفواتير", route: "/financial", count: d.invoices.length }],
      [{ labelKey: "التقارير المالية", route: "/financial" }]);
    }
    case "pipeline": {
      const s = pipelineSummary(d.opportunities.map((o) => ({
        stage: str(o.stage), value: num(o.value), probability: num(o.probability),
      })));
      return answer(intent, "خط فرص المبيعات", [
        line("{0} فرصة مفتوحة بقيمة {1} ريال، وقيمتها المرجحة بالاحتمالية {2} ريال.",
          s.openCount, s.openValue, s.weightedValue),
        line("المكسوبة {0} بقيمة {1} ريال، والخاسرة {2}، ونسبة الكسب {3}%.",
          s.wonCount, s.wonValue, s.lostCount, s.winRate),
      ], [{ labelKey: "علاقات العملاء CRM", route: "/crm", count: d.opportunities.length }],
      [{ labelKey: "علاقات العملاء CRM", route: "/crm" }]);
    }
    case "documents": {
      const in30 = new Date(`${today}T00:00:00Z`);
      in30.setUTCDate(in30.getUTCDate() + 30);
      const limit = in30.toISOString().slice(0, 10);
      const expired = d.documents.filter((x) => str(x.expiry_date) && str(x.expiry_date) < today);
      const soon = d.documents
        .filter((x) => str(x.expiry_date) >= today && str(x.expiry_date) <= limit)
        .sort((a, b) => str(a.expiry_date).localeCompare(str(b.expiry_date)));
      return answer(intent, "المستندات والتراخيص", [
        line("{0} مستند منتهٍ فعلاً، و{1} ينتهي خلال 30 يوماً (حتى {2}).",
          expired.length, soon.length, limit),
        ...soon.slice(0, 5).map((x) => line("{0} ينتهي في {1}.",
          str(x.title) || "—", str(x.expiry_date))),
        ...expired.slice(0, 3).map((x) => line("منتهٍ: {0} منذ {1}.",
          str(x.title) || "—", str(x.expiry_date))),
      ], [{ labelKey: "المستندات والتراخيص", route: "/documents", count: d.documents.length }],
      [{ labelKey: "المستندات والتراخيص", route: "/documents" }]);
    }
    case "employees": {
      const byDept = new Map<string, number>();
      for (const e of d.employees) {
        const dept = str(e.department) || "غير محدد";
        byDept.set(dept, (byDept.get(dept) ?? 0) + 1);
      }
      const rows = [...byDept.entries()].sort((a, b) => b[1] - a[1]);
      return answer(intent, "الموظفون والأقسام", [
        line("إجمالي الموظفين المسجلين {0} في {1} قسم.", d.employees.length, rows.length),
        ...rows.map(([dept, count]) => line("{0}: {1} موظف.", dept, count)),
      ], [{ labelKey: "الموارد البشرية", route: "/hr", count: d.employees.length }],
      [{ labelKey: "الموارد البشرية", route: "/hr" }]);
    }
    case "projects": {
      const byStatus = new Map<string, number>();
      for (const p of d.projects) {
        const status = str(p.status) || "غير محدد";
        byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
      }
      const STATUS_LABEL: Record<string, string> = {
        planned: "مخطط", in_progress: "قيد التنفيذ", completed: "مكتمل",
        on_hold: "موقوف مؤقتاً", cancelled: "ملغي",
      };
      return answer(intent, "حالة المشاريع", [
        line("{0} مشروع بميزانيات إجمالية {1} ريال.", d.projects.length, sum(d.projects, "budget")),
        ...[...byStatus.entries()].sort((a, b) => b[1] - a[1])
          .map(([status, count]) => line("الحالة {0}: {1} مشروع.", STATUS_LABEL[status] ?? status, count)),
      ], [{ labelKey: "المشاريع", route: "/projects", count: d.projects.length }],
      [{ labelKey: "المشاريع", route: "/projects" }]);
    }
    case "clients": {
      const sales = d.invoices.filter((i) =>
        str(i.kind) === "sales" && !["draft", "cancelled"].includes(str(i.status)));
      const byClient = new Map<string, number>();
      for (const i of sales) {
        const name = str(i.partner_name) || "غير محدد";
        byClient.set(name, round2((byClient.get(name) ?? 0) + num(i.total)));
      }
      const top = [...byClient.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      return answer(intent, "العملاء", [
        line("{0} عميل مسجل، وإجمالي فواتير المبيعات {1} ريال.", d.clients.length, sum(sales, "total")),
        ...top.map(([name, total]) => line("{0}: فواتير بقيمة {1} ريال.", name, total)),
      ], [
        { labelKey: "العملاء", route: "/clients", count: d.clients.length },
        { labelKey: "الفواتير", route: "/financial", count: d.invoices.length },
      ], [{ labelKey: "العملاء", route: "/clients" }]);
    }
    case "ownership": {
      const approved = d.ownershipLines.filter((l) =>
        str(l.status) === "approved" && str(l.effective_date) <= today);
      const holdings = computeHoldings(approved.map((l) => ({
        partnerId: str(l.partner_id), sharesDelta: num(l.shares_delta),
      }))).filter((h) => h.shares !== 0);
      const nameOf = (id: string) =>
        str(d.partners.find((p) => str(p.id) === id)?.name) || id;
      const totalShares = holdings.reduce((s, h) => s + h.shares, 0);
      return answer(intent, "الملكية والحصص", holdings.length ? [
        line("إجمالي الحصص من أحداث الملكية المعتمدة {0} حصة موزعة على {1} شريك.",
          totalShares, holdings.length),
        ...holdings.map((h) => line("{0}: {1} حصة ({2}%).",
          nameOf(h.partnerId), h.shares, round2(h.percentage))),
      ] : [
        line("لا أحداث ملكية معتمدة بعد في سجل الحصص، فلا نسب محسوبة. النسب المسجلة يدوياً على الشركاء لا تُعتمد هنا."),
        line("{0} شريك مسجل في النظام.", d.partners.length),
      ], [
        { labelKey: "سجل الحصص", route: "/partners", count: approved.length },
        { labelKey: "الشركاء والحصص", route: "/partners", count: d.partners.length },
      ], [{ labelKey: "الشركاء والحصص", route: "/partners" }]);
    }
    case "assets": {
      const active = d.assets.filter((a) => str(a.status) !== "disposed" && str(a.status) !== "scrapped");
      const cost = sum(active, "cost");
      const accumulated = sum(active, "accumulated_depreciation");
      return answer(intent, "الأصول الثابتة والإهلاك", [
        line("{0} أصل قائم بتكلفة {1} ريال، وإهلاك متراكم {2} ريال، وقيمة دفترية {3} ريال.",
          active.length, cost, accumulated, round2(cost - accumulated)),
      ], [{ labelKey: "الأصول الثابتة والإهلاك", route: "/assets", count: d.assets.length }],
      [{ labelKey: "الأصول الثابتة والإهلاك", route: "/assets" }]);
    }
    case "inventory": {
      const stock = stockByProduct(d.stockMovements as unknown as Movement[]);
      const active = d.products.filter((p) => p.is_active !== false);
      const low = active.filter((p) => {
        const qty = stock.get(str(p.id))?.quantity ?? 0;
        return num(p.min_stock) > 0 && qty <= num(p.min_stock);
      });
      const value = round2([...stock.values()].reduce((s, x) => s + x.value, 0));
      return answer(intent, "المخزون والمنتجات", [
        line("{0} منتج نشط، وقيمة المخزون بالمتوسط المرجح {1} ريال.", active.length, value),
        line("{0} منتج عند حد المخزون الأدنى أو دونه.", low.length),
        ...low.slice(0, 5).map((p) => line("{0}: الكمية {1} والحد الأدنى {2}.",
          str(p.name_ar) || str(p.sku), stock.get(str(p.id))?.quantity ?? 0, num(p.min_stock))),
      ], [
        { labelKey: "المخزون", route: "/inventory", count: d.products.length },
        { labelKey: "حركات المخزون", route: "/inventory", count: d.stockMovements.length },
      ], [{ labelKey: "المخزون", route: "/inventory" },
          { labelKey: "المشتريات", route: "/purchasing" }]);
    }
    case "bank": {
      const rows = d.bankAccounts.filter((b) => b.is_active !== false).map((b) => ({
        name: str(b.name) || str(b.bank_name) || "—",
        balance: round2(num(b.opening_balance) + d.bankTransactions
          .filter((t) => str(t.bank_account_id) === str(b.id))
          .reduce((s, t) => s + num(t.amount), 0)),
      }));
      return answer(intent, "الحسابات البنكية", [
        line("إجمالي أرصدة {0} حساب نشط: {1} ريال (رصيد افتتاحي زائد حركات مسجلة).",
          rows.length, round2(rows.reduce((s, r) => s + r.balance, 0))),
        ...rows.map((r) => line("{0}: {1} ريال.", r.name, r.balance)),
        line("هذا رصيد النظام من حركاته المسجلة، لا كشف البنك الفعلي."),
      ], [
        { labelKey: "الحسابات البنكية", route: "/financial", count: d.bankAccounts.length },
        { labelKey: "حركات البنك", route: "/financial", count: d.bankTransactions.length },
      ], [{ labelKey: "التقارير المالية", route: "/financial" }]);
    }
    case "summary": {
      const open = openInvoices(d.invoices, d.invoicePayments, "sales");
      const receivable = round2(open.reduce((s, o) => s + o.outstanding, 0));
      const overdue = open.filter((o) => str(o.row.due_date) && str(o.row.due_date) < today);
      const pipe = pipelineSummary(d.opportunities.map((o) => ({
        stage: str(o.stage), value: num(o.value), probability: num(o.probability),
      })));
      const soonDocs = d.documents.filter((x) => {
        const expiry = str(x.expiry_date);
        return expiry && expiry <= new Date(new Date(`${today}T00:00:00Z`)
          .getTime() + 30 * 86400000).toISOString().slice(0, 10);
      });
      return answer(intent, "ملخص عام من بيانات النظام", [
        line("مستحقات العملاء المفتوحة {0} ريال في {1} فاتورة، منها {2} متأخرة.",
          receivable, open.length, overdue.length),
        line("الفرص المفتوحة {0} بقيمة مرجحة {1} ريال.", pipe.openCount, pipe.weightedValue),
        line("العملاء {0}، المشاريع {1}، الموظفون {2}، المنتجات النشطة {3}.",
          d.clients.length, d.projects.length, d.employees.length,
          d.products.filter((p) => p.is_active !== false).length),
        line("{0} مستند منتهٍ أو ينتهي خلال 30 يوماً.", soonDocs.length),
      ], [
        { labelKey: "الفواتير", route: "/financial", count: d.invoices.length },
        { labelKey: "علاقات العملاء CRM", route: "/crm", count: d.opportunities.length },
        { labelKey: "المستندات والتراخيص", route: "/documents", count: d.documents.length },
      ], [
        { labelKey: "لوحة المعلومات", route: "/dashboard" },
        { labelKey: "التقارير المالية", route: "/financial" },
      ]);
    }
  }
}
