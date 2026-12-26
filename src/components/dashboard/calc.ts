/* منطق لوحة التحكم التنفيذية النقي: تجميع مؤشرات متخذ القرار من صفوف
   الجداول الحقيقية فقط، بلا أرقام مخترعة. كل مصدر إما صفوف أو null
   (فشل تحميله) فيبقى قسمه خطأً صريحاً في الواجهة لا فراغاً صامتاً.
   المال من القيود المرحَّلة/المعكوسة فقط، والذمم من الفواتير ودفعاتها. */
import {
  accountBalances, type Account, type JournalEntry, type JournalLine,
} from "../accounting/ledger/calc.ts";
import {
  aging, deriveStatus, remainingAmount, round2,
  type AgingBuckets, type InvoiceStatus,
} from "../finance/calc.ts";
import { bankLabel } from "../finance/bank.ts";
import { pipelineSummary, weightedValue, type PipelineSummary } from "../crm/calc.ts";
import { lowStock, stockByProduct, type Movement, type MovementKind } from "../inventory/calc.ts";
import { ownershipAsOf, type DatedHoldingLine } from "../partners/ownership/calc.ts";
import {
  daysRemaining, effectiveStatus, invoiceEffectiveStatus,
  type Subscription, type SubscriptionStatus,
} from "../billing/calc.ts";

export type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const dayOf = (v: unknown) => str(v).slice(0, 10);

export interface DashboardInput {
  companyId: string;
  accounts: Row[] | null;
  entries: Row[] | null;
  journalLines: Row[] | null;
  bankAccounts: Row[] | null;
  bankTransactions: Row[] | null;
  invoices: Row[] | null;
  invoicePayments: Row[] | null;
  projects: Row[] | null;
  crmActivities: Row[] | null;
  onboardingTasks: Row[] | null;
  companyDocuments: Row[] | null;
  employeeDocuments: Row[] | null;
  partners: Row[] | null;
  ownershipEvents: Row[] | null;
  ownershipLines: Row[] | null;
  employees: Row[] | null;
  attendanceRecords: Row[] | null;
  leaveRequests: Row[] | null;
  products: Row[] | null;
  stockMovements: Row[] | null;
  opportunities: Row[] | null;
  subscriptions: Row[] | null;
  subscriptionPlans: Row[] | null;
  subscriptionInvoices: Row[] | null;
}

/** صفوف الشركة الحالية: يُستبعد صف شركة أخرى صريحة، ويبقى القديم بلا company_id. */
function scoped(rows: Row[] | null, companyId: string): Row[] | null {
  if (!rows) return null;
  if (!companyId) return rows;
  return rows.filter((r) => {
    const cid = str(r.company_id);
    return !cid || cid === companyId;
  });
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/* ===== الدفاتر: ربح الفترة وسلسلة شهرية ===== */
export interface MonthPoint { month: string; revenue: number; expenses: number; net: number }
export interface LedgerModel {
  postedCount: number;
  draftCount: number;
  period: { revenue: number; expenses: number; net: number; margin: number };
  monthly: MonthPoint[];
  hasMonthlyData: boolean;
  cashBalance: number | null; // حساب النقدية 1110 من القيود المرحلة
}

function ledgerModel(input: DashboardInput, today: string): LedgerModel | null {
  const accounts = scoped(input.accounts, input.companyId);
  const entries = scoped(input.entries, input.companyId);
  const lines = scoped(input.journalLines, input.companyId);
  if (!accounts || !entries || !lines) return null;
  const acc = accounts as unknown as Account[];
  const ent = entries as unknown as JournalEntry[];
  const jl = lines as unknown as JournalLine[];
  const typeById = new Map(acc.map((a) => [a.id, a.account_type]));
  const effective = new Map(
    ent.filter((e) => e.status === "posted" || e.status === "reversed")
      .map((e) => [e.id, dayOf(e.entry_date)]),
  );
  // آخر 6 أشهر شاملة الشهر الحالي، حتى لو صفرية (محور زمني صادق).
  const months: MonthPoint[] = [];
  const base = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCMonth(d.getUTCMonth() - i);
    months.push({ month: d.toISOString().slice(0, 7), revenue: 0, expenses: 0, net: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  let hasMonthlyData = false;
  for (const l of jl) {
    const date = effective.get(l.entry_id);
    if (!date) continue; // مسودة: لا تؤثر أبداً
    const point = byMonth.get(date.slice(0, 7));
    if (!point) continue;
    const type = typeById.get(l.account_id);
    if (type === "revenue") {
      point.revenue = round2(point.revenue + num(l.credit) - num(l.debit));
      hasMonthlyData = true;
    } else if (type === "expense") {
      point.expenses = round2(point.expenses + num(l.debit) - num(l.credit));
      hasMonthlyData = true;
    }
  }
  months.forEach((m) => { m.net = round2(m.revenue - m.expenses); });
  const current = months[months.length - 1];
  const balances = accountBalances(acc, ent, jl);
  const cash = balances.find((b) => b.account.account_number === "1110");
  return {
    postedCount: effective.size,
    draftCount: ent.filter((e) => e.status === "draft").length,
    period: {
      revenue: current.revenue, expenses: current.expenses, net: current.net,
      margin: current.revenue > 0 ? round2((current.net / current.revenue) * 100) : 0,
    },
    monthly: months,
    hasMonthlyData,
    cashBalance: cash ? cash.balance : null,
  };
}

/* ===== النقد والبنوك =====
   رصيد البنك من حركات النظام المسجلة (افتتاحي + حركات) كما في صفحة
   المالية، والنقدية من الدفاتر المرحلة؛ لا جمع لحساب بنك الدفاتر معهما
   حتى لا يتضاعف التحصيل المقيّد في المكانين. */
export interface BankRowModel { id: string; label: string; balance: number; unreconciled: number }
export interface CashBankModel {
  total: number;
  cash: number | null;
  banks: BankRowModel[];
  banksTotal: number;
}

function cashBankModel(input: DashboardInput, ledger: LedgerModel | null): CashBankModel | null {
  const banks = scoped(input.bankAccounts, input.companyId);
  const txns = scoped(input.bankTransactions, input.companyId);
  if (!banks && !ledger) return null;
  const rows: BankRowModel[] = (banks ?? [])
    .filter((b) => b.is_active !== false)
    .map((b) => {
      const mine = (txns ?? []).filter((t) => str(t.bank_account_id) === str(b.id));
      const opening = b.opening_balance != null ? num(b.opening_balance)
        : mine.length ? 0 : num(b.current_balance ?? b.balance);
      return {
        id: str(b.id), label: bankLabel(b),
        balance: round2(opening + mine.reduce((s, t) => s + num(t.amount), 0)),
        unreconciled: mine.filter((t) => !t.reconciled).length,
      };
    })
    .sort((a, b) => b.balance - a.balance);
  const banksTotal = round2(rows.reduce((s, r) => s + r.balance, 0));
  const cash = ledger?.cashBalance ?? null;
  return { total: round2(banksTotal + (cash ?? 0)), cash, banks: rows, banksTotal };
}

/* ===== الفواتير والذمم ===== */
export interface DueInvoice {
  id: string; number: string; partner: string; kind: string;
  remaining: number; dueDate: string; status: InvoiceStatus; overdueDays: number;
}
export interface InvoicesModel {
  receivable: AgingBuckets;
  payable: AgingBuckets;
  dueSoon: DueInvoice[];   // مستحقة خلال 14 يوماً أو متأخرة، الأقرب أولاً
  overdueSales: DueInvoice[];
  overduePurchases: DueInvoice[];
  draftCount: number;
}

function invoicesModel(input: DashboardInput, today: string): InvoicesModel | null {
  const invoices = scoped(input.invoices, input.companyId);
  const payments = scoped(input.invoicePayments, input.companyId);
  if (!invoices || !payments) return null;
  const paidBy = new Map<string, number>();
  payments.forEach((p) => paidBy.set(str(p.invoice_id),
    round2((paidBy.get(str(p.invoice_id)) ?? 0) + num(p.amount))));
  const agingOf = (kind: string) => {
    const list = invoices.filter((i) => str(i.kind) === kind);
    return aging(
      list.map((i) => ({
        status: str(i.status) as InvoiceStatus, total: num(i.total),
        due_date: dayOf(i.due_date) || null, issue_date: dayOf(i.issue_date),
      })),
      paidBy, list.map((i) => str(i.id)), new Date(`${today}T00:00:00Z`),
    );
  };
  const open: DueInvoice[] = invoices.flatMap((i) => {
    const status = deriveStatus(
      { status: str(i.status) as InvoiceStatus, total: num(i.total), due_date: dayOf(i.due_date) || null },
      paidBy.get(str(i.id)) ?? 0, today,
    );
    const remaining = remainingAmount(num(i.total), paidBy.get(str(i.id)) ?? 0);
    if (status === "draft" || status === "cancelled" || status === "paid" || remaining <= 0) return [];
    const dueDate = dayOf(i.due_date) || dayOf(i.issue_date);
    return [{
      id: str(i.id), number: str(i.number) || "—",
      partner: str(i.partner_name) || "—", kind: str(i.kind),
      remaining, dueDate, status,
      overdueDays: dueDate ? Math.max(0, daysBetween(dueDate, today)) : 0,
    }];
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const horizon = addDays(today, 14);
  return {
    receivable: agingOf("sales"),
    payable: agingOf("purchase"),
    dueSoon: open.filter((i) => i.dueDate && i.dueDate <= horizon),
    overdueSales: open.filter((i) => i.kind === "sales" && i.status === "overdue"),
    overduePurchases: open.filter((i) => i.kind === "purchase" && i.status === "overdue"),
    draftCount: invoices.filter((i) => str(i.status) === "draft").length,
  };
}

/* ===== المشاريع والمهام والمستندات ===== */
export interface ProjectModel {
  id: string; title: string; status: string; progress: number;
  budget: number; endDate: string; overdue: boolean;
}
export interface ProjectsModel { active: ProjectModel[]; activeCount: number; totalCount: number; avgProgress: number; overdueCount: number }

const ACTIVE_PROJECT = ["active", "in-progress", "in_progress", "planned", "planning", "on_hold", "on-hold"];
function projectsModel(input: DashboardInput, today: string): ProjectsModel | null {
  const rows = scoped(input.projects, input.companyId);
  if (!rows) return null;
  const all: ProjectModel[] = rows.map((p) => {
    const endDate = dayOf(p.end_date);
    const status = str(p.status);
    return {
      id: str(p.id), title: str(p.title) || str(p.name) || "—", status,
      progress: Math.min(100, Math.max(0, num(p.progress))),
      budget: num(p.budget), endDate,
      overdue: !!endDate && endDate < today && ACTIVE_PROJECT.includes(status)
        && status !== "on_hold" && status !== "on-hold",
    };
  });
  const active = all.filter((p) => ACTIVE_PROJECT.includes(p.status))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.progress - b.progress);
  return {
    active, activeCount: active.length, totalCount: all.length,
    avgProgress: active.length
      ? round2(active.reduce((s, p) => s + p.progress, 0) / active.length) : 0,
    overdueCount: active.filter((p) => p.overdue).length,
  };
}

export interface TaskModel { id: string; title: string; dueDate: string; source: "crm" | "onboarding"; overdue: boolean; dueToday: boolean }
export interface TasksModel { open: TaskModel[]; overdueCount: number; todayCount: number; upcomingCount: number }

function tasksModel(input: DashboardInput, today: string): TasksModel | null {
  const crm = scoped(input.crmActivities, input.companyId);
  const onboarding = scoped(input.onboardingTasks, input.companyId);
  if (!crm && !onboarding) return null;
  const open: TaskModel[] = [
    ...(crm ?? []).filter((a) => !["done", "cancelled"].includes(str(a.status)))
      .map((a) => ({ id: str(a.id), title: str(a.title) || "—", dueDate: dayOf(a.due_date), source: "crm" as const })),
    ...(onboarding ?? []).filter((a) => !["done", "cancelled"].includes(str(a.status)))
      .map((a) => ({ id: str(a.id), title: str(a.title) || "—", dueDate: dayOf(a.due_date), source: "onboarding" as const })),
  ].map((t) => ({
    ...t,
    overdue: !!t.dueDate && t.dueDate < today,
    dueToday: t.dueDate === today,
  })).sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  return {
    open,
    overdueCount: open.filter((t) => t.overdue).length,
    todayCount: open.filter((t) => t.dueToday).length,
    upcomingCount: open.filter((t) => t.dueDate > today).length,
  };
}

export interface DocumentModel { id: string; title: string; expiryDate: string; daysLeft: number; source: "company" | "employee" }
export interface DocumentsModel { expired: DocumentModel[]; expiringSoon: DocumentModel[]; totalCount: number }

function documentsModel(input: DashboardInput, today: string): DocumentsModel | null {
  const company = scoped(input.companyDocuments, input.companyId);
  const employee = scoped(input.employeeDocuments, input.companyId);
  if (!company && !employee) return null;
  const all: DocumentModel[] = [
    ...(company ?? []).map((d) => ({
      id: str(d.id), title: str(d.title) || str(d.name) || "—",
      expiryDate: dayOf(d.expiry_date), source: "company" as const,
    })),
    ...(employee ?? []).map((d) => ({
      id: str(d.id), title: str(d.title) || str(d.name) || "—",
      expiryDate: dayOf(d.expiry_date), source: "employee" as const,
    })),
  ].filter((d) => d.expiryDate)
    .map((d) => ({ ...d, daysLeft: daysBetween(today, d.expiryDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    expired: all.filter((d) => d.daysLeft < 0),
    expiringSoon: all.filter((d) => d.daysLeft >= 0 && d.daysLeft <= 30),
    totalCount: (company?.length ?? 0) + (employee?.length ?? 0),
  };
}

/* ===== الملكية والشركاء ===== */
export interface OwnershipModel {
  partnersCount: number;
  totalShares: number;
  percentageSum: number;
  isComplete: boolean;
  fromLedger: boolean; // من سجل الملكية المعتمد، لا من نسبة مدخلة على الشريك
  rows: { id: string; name: string; shares: number; percentage: number }[];
}

function ownershipModel(input: DashboardInput, today: string): OwnershipModel | null {
  const partners = scoped(input.partners, input.companyId);
  if (!partners) return null;
  const events = scoped(input.ownershipEvents, input.companyId);
  const lines = scoped(input.ownershipLines, input.companyId);
  const nameOf = (id: string) => str(partners.find((p) => str(p.id) === id)?.name) || "—";
  if (events && lines) {
    const byId = new Map(events.map((e) => [str(e.id), e]));
    const dated: DatedHoldingLine[] = lines.flatMap((l) => {
      const event = byId.get(str(l.event_id));
      return event ? [{
        partnerId: str(l.partner_id), sharesDelta: num(l.shares_delta),
        effectiveDate: dayOf(event.effective_date), status: str(event.status),
      }] : [];
    });
    const report = ownershipAsOf(dated, today);
    if (report.holdings.length) {
      return {
        partnersCount: partners.length, totalShares: report.totalShares,
        percentageSum: round2(report.percentageSum), isComplete: report.isComplete,
        fromLedger: true,
        rows: report.holdings.map((h) => ({
          id: h.partnerId, name: nameOf(h.partnerId),
          shares: h.shares, percentage: round2(h.percentage),
        })),
      };
    }
  }
  // بلا أحداث معتمدة: النسب المدخلة على الشركاء كما هي، موسومة المصدر.
  const rows = partners
    .map((p) => ({
      id: str(p.id), name: str(p.name) || "—", shares: 0,
      percentage: round2(num(p.ownership_percentage)),
    }))
    .filter((r) => r.percentage > 0)
    .sort((a, b) => b.percentage - a.percentage);
  const sum = round2(rows.reduce((s, r) => s + r.percentage, 0));
  return {
    partnersCount: partners.length, totalShares: 0, percentageSum: sum,
    isComplete: rows.length > 0 && Math.abs(sum - 100) < 0.01,
    fromLedger: false, rows,
  };
}

/* ===== الموظفون والحضور والإجازات ===== */
export interface PeopleModel {
  employeesCount: number;
  departmentsCount: number;
  attendanceToday: { present: number; absent: number; leave: number; incomplete: number; notRecorded: number } | null;
  leaves: { pending: number; onLeaveNow: number; upcomingApproved: number } | null;
}

function peopleModel(input: DashboardInput, today: string): PeopleModel | null {
  const employees = scoped(input.employees, input.companyId);
  if (!employees) return null;
  const records = scoped(input.attendanceRecords, input.companyId);
  const leaves = scoped(input.leaveRequests, input.companyId);
  const todayRecords = records?.filter((r) => dayOf(r.work_date) === today) ?? null;
  const countStatus = (s: string) => todayRecords?.filter((r) => str(r.status) === s).length ?? 0;
  return {
    employeesCount: employees.length,
    departmentsCount: new Set(employees.map((e) => str(e.department)).filter(Boolean)).size,
    attendanceToday: todayRecords ? {
      present: countStatus("present"), absent: countStatus("absent"),
      leave: countStatus("leave"), incomplete: countStatus("incomplete"),
      notRecorded: Math.max(0, employees.length - new Set(todayRecords.map((r) => str(r.employee_id))).size),
    } : null,
    leaves: leaves ? {
      pending: leaves.filter((l) => str(l.status) === "pending").length,
      onLeaveNow: leaves.filter((l) => str(l.status) === "approved"
        && dayOf(l.start_date) <= today && dayOf(l.end_date) >= today).length,
      upcomingApproved: leaves.filter((l) => str(l.status) === "approved"
        && dayOf(l.start_date) > today).length,
    } : null,
  };
}

/* ===== المخزون وCRM والاشتراك ===== */
export interface InventoryModel {
  productsCount: number; stockValue: number;
  low: { id: string; name: string; quantity: number; minStock: number; unit: string }[];
}

function inventoryModel(input: DashboardInput): InventoryModel | null {
  const products = scoped(input.products, input.companyId);
  const movements = scoped(input.stockMovements, input.companyId);
  if (!products || !movements) return null;
  const stock = stockByProduct(movements.map((m) => ({
    product_id: str(m.product_id), warehouse_id: str(m.warehouse_id),
    kind: str(m.kind) as MovementKind, quantity: num(m.quantity),
    unit_cost: num(m.unit_cost), movement_date: dayOf(m.movement_date),
    created_at: str(m.created_at),
  } satisfies Movement)));
  const wrapped = products.map((p) => ({
    id: str(p.id), min_stock: num(p.min_stock),
    is_stock_tracked: p.is_stock_tracked !== false, is_active: p.is_active !== false, row: p,
  }));
  return {
    productsCount: products.filter((p) => p.is_active !== false).length,
    stockValue: round2([...stock.values()].reduce((s, x) => s + x.value, 0)),
    low: lowStock(wrapped, stock).map((p) => ({
      id: p.id, name: str(p.row.name_ar) || str(p.row.sku) || "—",
      quantity: stock.get(p.id)?.quantity ?? 0, minStock: p.min_stock,
      unit: str(p.row.unit),
    })).sort((a, b) => a.quantity - b.quantity),
  };
}

export interface CrmModel {
  summary: PipelineSummary;
  topOpen: { id: string; title: string; client: string; stage: string; value: number; weighted: number; closeDate: string }[];
}

function crmModel(input: DashboardInput): CrmModel | null {
  const rows = scoped(input.opportunities, input.companyId);
  if (!rows) return null;
  return {
    summary: pipelineSummary(rows.map((o) => ({
      stage: str(o.stage), value: num(o.value), probability: num(o.probability),
    }))),
    topOpen: rows
      .filter((o) => !["won", "lost"].includes(str(o.stage)))
      .map((o) => ({
        id: str(o.id), title: str(o.title) || "—", client: str(o.client_name),
        stage: str(o.stage), value: num(o.value),
        weighted: weightedValue(num(o.value), num(o.probability), str(o.stage)),
        closeDate: dayOf(o.expected_close_date),
      }))
      .sort((a, b) => b.weighted - a.weighted)
      .slice(0, 5),
  };
}

export interface SubscriptionModel {
  planName: string;
  status: SubscriptionStatus;
  daysLeft: number;
  periodEnd: string;
  unpaidInvoices: number;
  unpaidTotal: number;
}

function subscriptionModel(input: DashboardInput, today: string): SubscriptionModel | null | undefined {
  const subs = scoped(input.subscriptions, input.companyId);
  if (!subs) return null; // فشل تحميل
  const plans = scoped(input.subscriptionPlans, input.companyId) ?? [];
  const invoices = scoped(input.subscriptionInvoices, input.companyId) ?? [];
  const current = [...subs].sort((a, b) =>
    str(b.created_at).localeCompare(str(a.created_at)))[0];
  if (!current) return undefined; // لا اشتراك بعد: حالة فارغة لا خطأ
  const plan = plans.find((p) => str(p.id) === str(current.plan_id));
  const sub: Subscription = {
    status: str(current.status) as SubscriptionStatus,
    trialEndsAt: current.trial_ends_at == null ? null : str(current.trial_ends_at),
    periodStart: dayOf(current.current_period_start),
    periodEnd: dayOf(current.current_period_end),
    cancelAtPeriodEnd: current.cancel_at_period_end === true,
  };
  const unpaid = invoices.filter((i) =>
    ["issued", "overdue"].includes(invoiceEffectiveStatus(str(i.status), dayOf(i.due_date) || null, today)));
  return {
    planName: str(plan?.name_ar) || str(plan?.code) || "—",
    status: effectiveStatus(sub, today),
    daysLeft: daysRemaining(sub, today),
    periodEnd: sub.status === "trial" && sub.trialEndsAt ? dayOf(sub.trialEndsAt) : sub.periodEnd,
    unpaidInvoices: unpaid.length,
    unpaidTotal: round2(unpaid.reduce((s, i) => s + num(i.total), 0)),
  };
}

/* ===== «يحتاج قرارك» ===== */
export interface Decision {
  id: string;
  labelKey: string; // مفتاح عربي في القاموس، يُترجم في الواجهة
  count: number;
  amount: number | null;
  route: string;
  severity: "high" | "medium";
}

export interface DashboardModel {
  ledger: LedgerModel | null;
  cashBank: CashBankModel | null;
  invoices: InvoicesModel | null;
  projects: ProjectsModel | null;
  tasks: TasksModel | null;
  documents: DocumentsModel | null;
  ownership: OwnershipModel | null;
  people: PeopleModel | null;
  inventory: InventoryModel | null;
  crm: CrmModel | null;
  subscription: SubscriptionModel | null | undefined;
  decisions: Decision[];
}

export function buildDashboard(input: DashboardInput, today: string): DashboardModel {
  const ledger = ledgerModel(input, today);
  const cashBank = cashBankModel(input, ledger);
  const invoices = invoicesModel(input, today);
  const projects = projectsModel(input, today);
  const tasks = tasksModel(input, today);
  const documents = documentsModel(input, today);
  const ownership = ownershipModel(input, today);
  const people = peopleModel(input, today);
  const inventory = inventoryModel(input);
  const crm = crmModel(input);
  const subscription = subscriptionModel(input, today);

  const decisions: Decision[] = [];
  const push = (d: Decision) => { if (d.count > 0) decisions.push(d); };
  if (invoices) {
    push({
      id: "overdue-sales", labelKey: "فواتير مبيعات متأخرة التحصيل",
      count: invoices.overdueSales.length,
      amount: round2(invoices.overdueSales.reduce((s, i) => s + i.remaining, 0)),
      route: "/financial", severity: "high",
    });
    push({
      id: "overdue-purchases", labelKey: "فواتير مشتريات متأخرة السداد",
      count: invoices.overduePurchases.length,
      amount: round2(invoices.overduePurchases.reduce((s, i) => s + i.remaining, 0)),
      route: "/financial", severity: "high",
    });
    push({
      id: "draft-invoices", labelKey: "فواتير مسودة بانتظار الإصدار",
      count: invoices.draftCount, amount: null, route: "/financial", severity: "medium",
    });
  }
  if (documents) {
    push({
      id: "expired-docs", labelKey: "مستندات منتهية تحتاج تجديداً",
      count: documents.expired.length, amount: null, route: "/documents", severity: "high",
    });
    push({
      id: "expiring-docs", labelKey: "مستندات تنتهي خلال 30 يوماً",
      count: documents.expiringSoon.length, amount: null, route: "/documents", severity: "medium",
    });
  }
  if (tasks) {
    push({
      id: "overdue-tasks", labelKey: "مهام ومتابعات متأخرة",
      count: tasks.overdueCount, amount: null, route: "/crm", severity: "high",
    });
    push({
      id: "today-tasks", labelKey: "مهام مستحقة اليوم",
      count: tasks.todayCount, amount: null, route: "/crm", severity: "medium",
    });
  }
  if (people?.leaves) {
    push({
      id: "pending-leaves", labelKey: "طلبات إجازة بانتظار الاعتماد",
      count: people.leaves.pending, amount: null, route: "/hr", severity: "medium",
    });
  }
  if (inventory) {
    push({
      id: "low-stock", labelKey: "منتجات عند حد المخزون الأدنى أو دونه",
      count: inventory.low.length, amount: null, route: "/inventory", severity: "medium",
    });
  }
  if (projects) {
    push({
      id: "overdue-projects", labelKey: "مشاريع نشطة تجاوزت تاريخ انتهائها",
      count: projects.overdueCount, amount: null, route: "/projects", severity: "high",
    });
  }
  if (ledger) {
    push({
      id: "draft-entries", labelKey: "قيود مسودة بانتظار الترحيل",
      count: ledger.draftCount, amount: null, route: "/accounting", severity: "medium",
    });
  }
  if (cashBank) {
    const unreconciled = cashBank.banks.reduce((s, b) => s + b.unreconciled, 0);
    push({
      id: "unreconciled", labelKey: "حركات بنكية غير مسواة",
      count: unreconciled, amount: null, route: "/financial", severity: "medium",
    });
  }
  if (ownership && ownership.partnersCount > 0 && !ownership.isComplete) {
    push({
      id: "ownership-incomplete", labelKey: "ملكية غير مكتملة: النسب لا تجمع 100%",
      count: ownership.partnersCount, amount: null, route: "/partners", severity: "medium",
    });
  }
  if (subscription) {
    if (["past_due", "expired", "suspended"].includes(subscription.status)) {
      push({
        id: "subscription-status", labelKey: "اشتراك يحتاج معالجة",
        count: 1, amount: subscription.unpaidTotal || null, route: "/billing", severity: "high",
      });
    } else if (subscription.daysLeft <= 30) {
      push({
        id: "subscription-ending", labelKey: "اشتراك ينتهي خلال 30 يوماً",
        count: 1, amount: null, route: "/billing", severity: "medium",
      });
    }
    push({
      id: "subscription-invoices", labelKey: "فواتير اشتراك غير مسددة",
      count: subscription.unpaidInvoices, amount: subscription.unpaidTotal,
      route: "/billing", severity: "medium",
    });
  }
  decisions.sort((a, b) =>
    (a.severity === b.severity ? (b.amount ?? 0) - (a.amount ?? 0)
      : a.severity === "high" ? -1 : 1));

  return {
    ledger, cashBank, invoices, projects, tasks, documents, ownership,
    people, inventory, crm, subscription, decisions,
  };
}
