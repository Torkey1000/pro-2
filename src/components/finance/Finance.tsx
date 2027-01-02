import { useSearchParams } from "react-router-dom";
import { t as tr, currentLocale, DateText } from "../../i18n";
import { renderSVG } from "uqr";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { callAtomic, insertJournal } from "@/lib/ops";
import {
  defaultAccount, defaultAccountOf, newIdempotencyKey, purchaseJournalLines,
  purchaseSplit, selectorOptions, selectorOptionsByType, sourceKey, type AccountRole,
} from "@/lib/accountRoles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Account, JournalEntry, JournalLine } from "../accounting/ledger/calc";
import {
  aging, deriveStatus, invoiceTotals, issueJournalLines, paymentJournalLines,
  remainingAmount, statements, validatePayment, zatcaQrBase64, zatcaUblXml,
  type InvoiceKind, type InvoiceLineInput, type InvoiceStatus,
} from "./calc";
import { adaptInsertBody, bankInsertPayload, bankLabel, bankLedgerAccountId, txnDate } from "./bank";
import { classifyDocument, complianceGaps, creditNoteCap, DOC_TITLE, linesByVatRegistration, nextSequentialNumber, noteJournalLines, stockReturnCap, type DocumentType } from "./invoiceCompliance";
import { cogsJournalLines, stockByProduct, validateOutflow, warehouseQty, type Movement, type MovementKind } from "../inventory/calc";
import { LiveKpi } from "../live/LiveKpi";
import { lastMonths, monthlySums } from "../live/calc";

type Row = Record<string, unknown>;
type Loose = {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: Row[] | null; error: { message: string } | null }> & { order: (c: string, o: { ascending: boolean }) => Promise<{ data: Row[] | null; error: { message: string } | null }> };
    insert: (v: Row | Row[]) => { select: (c: string) => { single: () => Promise<{ data: Row | null; error: { message: string } | null }> } } & Promise<{ error: { message: string } | null }>;
    update: (v: Row) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> };
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
const db = supabase as unknown as Loose;
const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** إدراج متكيف مع بنية القاعدة القائمة: يحذف عموداً غير معروف يسميه الخطأ صراحة،
    ويملأ NOT NULL بافتراضي آمن، ولا يحذف company_id/bank_name أبداً (خطؤهما يُعرض). */
async function insertAdaptive(table: string, payload: Row) {
  let body = { ...payload };
  for (let attempt = 0; attempt < 16; attempt++) {
    const res = await db.from(table).insert(body).select("*").single();
    if (!res.error) return res;
    const next = adaptInsertBody(body, res.error.message || "");
    if (!next) return res;
    body = next;
  }
  return { data: null, error: { message: "insert" } };
}

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "مسودة", issued: "مصدرة", partially_paid: "مدفوعة جزئياً",
  paid: "مدفوعة", overdue: "متأخرة", cancelled: "ملغاة",
};

interface DraftLine extends InvoiceLineInput { key: number; product_id: string; warehouse_id: string }
let lk = 0;
const emptyLine = (): DraftLine => ({ key: ++lk, description: "", quantity: 1, unit_price: 0, discount_percent: 0, vat_rate: 15, product_id: "", warehouse_id: "" });

export default function Finance() {
  const tabParam = useSearchParams()[0].get("tab");
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [journalLines, setJournalLines] = useState<JournalLine[]>([]);
  const [invoices, setInvoices] = useState<Row[]>([]);
  const [invLines, setInvLines] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Row[]>([]);
  const [banks, setBanks] = useState<Row[]>([]);
  const [bankTxns, setBankTxns] = useState<Row[]>([]);
  const [bankError, setBankError] = useState<string | null>(null);
  const [clients, setClients] = useState<Row[]>([]);
  const [products, setProducts] = useState<Row[]>([]);
  const [warehouses, setWarehouses] = useState<Row[]>([]);
  const [projects, setProjects] = useState<Row[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [kind, setKind] = useState<InvoiceKind>("sales");
  const [partnerName, setPartnerName] = useState("");
  const [partnerVat, setPartnerVat] = useState("");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState("");
  const [draftLines, setDraftLines] = useState<DraftLine[]>([emptyLine()]);
  const [accRP, setAccRP] = useState("");
  const [accRE, setAccRE] = useState("");
  const [accVat, setAccVat] = useState("");
  const [payFor, setPayFor] = useState<string | null>(null);
  const [payKey, setPayKey] = useState("");
  const [payAmount, setPayAmount] = useState(0);
  const [payBank, setPayBank] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankNumber, setBankNumber] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [txnBank, setTxnBank] = useState("");
  const [txnAmount, setTxnAmount] = useState(0);
  const [txnDesc, setTxnDesc] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [acc, ent, jl, inv, il, pay, bk, bt, cl, pr, comp] = await Promise.all([
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      q("journal_entries_v2", "entry_no"), q("journal_lines"), q("invoices", "issue_date"),
      q("invoice_lines"), q("invoice_payments", "payment_date"), db.from("bank_accounts").select("*"),
      db.from("bank_transactions").select("*"), q("clients"), q("projects"), fetchCurrentCompany(),
    ]);
    // منتجات/مستودعات اختيارية: غياب هجرة المخزون لا يعطل الفواتير.
    const [prodRes, whRes] = await Promise.all([
      db.from("products").select("*"), db.from("warehouses").select("*"),
    ]);
    if (!prodRes.error) setProducts(prodRes.data ?? []);
    if (!whRes.error) setWarehouses(whRes.data ?? []);
    const invError = inv.error || il.error || pay.error;
    if (invError) {
      const m = invError.message || "";
      const isMissing = /does not exist|not find the table|schema cache|42P01|PGRST205/i.test(m);
      setMissing(isMissing);
      setError(isMissing ? null : m);
    } else {
      setMissing(false); setError(null);
      setInvoices(inv.data ?? []); setInvLines(il.data ?? []); setPayments(pay.data ?? []);
      
    }
    // خطأ البنوك لا يُبتلع: كان يترك القائمة وخيار التحصيل فارغين بلا سبب ظاهر.
    if (!bk.error) setBanks(bk.data ?? []);
    if (!bt.error) setBankTxns((bt.data ?? []).sort((a, b) => txnDate(a).localeCompare(txnDate(b))));
    setBankError(bk.error?.message ?? bt.error?.message ?? null);
    // أخطاء الدفاتر لا تُبتلع: ابتلاعها كان يفرّغ التقارير بلا سبب ظاهر بعد العزل.
    const ledgerError = acc.error || ent.error || jl.error;
    if (ledgerError && !invError) setError(ledgerError.message);
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    if (!ent.error) setEntries((ent.data as unknown as JournalEntry[]) ?? []);
    if (!jl.error) setJournalLines((jl.data as unknown as JournalLine[]) ?? []);
    if (!cl.error) setClients(cl.data ?? []);
    if (!pr.error) setProjects(pr.data ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    // افتراضيات بالمعنى لكل منشأة؛ الغائب فارغ صريح يجبر الاختيار.
    setAccRP(defaultAccount(accounts, kind === "sales" ? "receivables" : "payables"));
    setAccRE(kind === "sales"
      ? defaultAccountOf(accounts, ["service_revenue", "sales_revenue"])
      : defaultAccount(accounts, "purchase_expense"));
    setAccVat(defaultAccount(accounts, kind === "sales" ? "vat_payable" : "vat_input"));
    setBankAccountId((v) => v || defaultAccountOf(accounts, ["bank", "cash"]));
  }, [kind, accounts]);

  const paidBy = useMemo(() => {
    const m = new Map<string, number>();
    payments.forEach((p) => m.set(str(p.invoice_id), Math.round(((m.get(str(p.invoice_id)) ?? 0) + num(p.amount)) * 100) / 100));
    return m;
  }, [payments]);

  const vatRegistered = company?.vat_registered === true;
  const effectiveDraftLines = linesByVatRegistration(draftLines, vatRegistered);
  const totals = invoiceTotals(effectiveDraftLines);
  const invoiceFormValid = !!(partnerName.trim() || clientId)
    && effectiveDraftLines.some((l) => l.description.trim() && num(l.quantity) > 0 && num(l.unit_price) > 0);
  const invoiceIssueValid = invoiceFormValid && !!accRP && !!accRE && (totals.vat <= 0 || !!accVat);
  const sales = invoices.filter((i) => i.kind === "sales");
  const purchases = invoices.filter((i) => i.kind === "purchase");
  const agingOf = (list: Row[]) => aging(
    list.map((i) => ({ status: str(i.status) as InvoiceStatus, total: num(i.total), due_date: str(i.due_date) || null, issue_date: str(i.issue_date) })),
    paidBy, list.map((i) => str(i.id)),
  );
  const recvAging = agingOf(sales);
  const payAging = agingOf(purchases);
  const cashIds = useMemo(() => {
    const ids = new Set<string>(banks.map((b) => bankLedgerAccountId(b)).filter(Boolean));
    const cash = defaultAccount(accounts, "cash");
    if (cash) ids.add(cash);
    const bank = defaultAccount(accounts, "bank");
    if (bank) ids.add(bank);
    return [...ids];
  }, [banks, accounts]);
  const stmts = useMemo(() => statements(accounts, entries, journalLines, cashIds), [accounts, entries, journalLines, cashIds]);

  /* ملخص حي من فواتير/دفعات الشاشة نفسها: مفوتر ومحصّل الشهر الحالي
     مقابل الشهر السابق بسلسلة 6 أشهر من التواريخ الحقيقية؛ شهر سابق
     بلا صفوف = لا مقارنة بعد. المسودات والملغاة خارج المفوتر. */
  const liveSummary = useMemo(() => {
    const months = lastMonths(today, 6);
    const issuedSales = sales.filter((i) => !["draft", "cancelled"].includes(str(i.status)));
    const invoiced = monthlySums(
      issuedSales.map((i) => ({ date: str(i.issue_date), amount: num(i.total) })), months);
    const salesIds = new Set(sales.map((i) => str(i.id)));
    const salesPayments = payments.filter((pay) => salesIds.has(str(pay.invoice_id)));
    const collected = monthlySums(
      salesPayments.map((pay) => ({ date: str(pay.payment_date), amount: num(pay.amount) })), months);
    const last = months.length - 1;
    return {
      invoicedNow: invoiced.series[last],
      invoicedPrev: invoiced.hasRows[last - 1] ? invoiced.series[last - 1] : null,
      invoicedSeries: invoiced.series,
      invoicedCount: issuedSales.filter((i) => str(i.issue_date).slice(0, 7) === months[last]).length,
      collectedNow: collected.series[last],
      collectedPrev: collected.hasRows[last - 1] ? collected.series[last - 1] : null,
      collectedSeries: collected.series,
      collectedCount: salesPayments.filter((pay) => str(pay.payment_date).slice(0, 7) === months[last]).length,
      overdueSales: sales.filter((i) =>
        deriveStatus({ status: str(i.status) as InvoiceStatus, total: num(i.total), due_date: str(i.due_date) || null },
          paidBy.get(str(i.id)) ?? 0, today) === "overdue"),
    };
  }, [sales, payments, paidBy, today]);

  async function createInvoice(issue: boolean) {
    const name = partnerName.trim() || str(clients.find((c) => str(c.id) === clientId)?.name);
    if (!name) { toast({ title: tr("اكتب اسم العميل أو المورد"), variant: "destructive" }); return; }
    if (totals.total <= 0 || !effectiveDraftLines.some((l) => l.description.trim() && num(l.quantity) > 0 && num(l.unit_price) > 0)) {
      toast({ title: tr("أضف بنداً واحداً على الأقل بوصف وكمية وسعر"), variant: "destructive" }); return;
    }
    if (issue && (!accRP || !accRE || (totals.vat > 0 && !accVat))) {
      toast({ title: tr("اختر حسابات الذمم والإيراد أو المصروف والضريبة"), variant: "destructive" }); return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const prefix = kind === "sales" ? "INV" : "PUR";
    const number = nextSequentialNumber(prefix, new Date().getFullYear(),
      invoices.filter((i) => i.kind === kind).map((i) => str(i.number)));
    const buyerBusiness = !!partnerVat.trim() || !!str(clients.find((c) => str(c.id) === clientId)?.cr_number);
    const documentType = kind === "sales" ? classifyDocument({ buyerIsBusiness: buyerBusiness, total: totals.total }) : "standard";
    const rpc = await callAtomic<Row>("create_invoice_atomic", {
      p_invoice: {
        company_id: company?.id ?? null, kind, number, document_type: documentType,
        client_id: clientId || null, partner_name: name,
        partner_vat_number: partnerVat.trim() || null,
        project_id: projectId || null, issue_date: issueDate, due_date: dueDate || null,
        status: "draft", subtotal: totals.subtotal, discount: totals.discount,
        taxable: totals.taxable, vat: totals.vat, total: totals.total,
        receivable_payable_account_id: accRP || null,
        revenue_expense_account_id: accRE || null, vat_account_id: accVat || null,
        created_by: auth.user?.id ?? null,
      },
      p_lines: effectiveDraftLines.filter((l) => l.description.trim()).map((l) => ({
        description: l.description.trim(), quantity: num(l.quantity),
        unit_price: num(l.unit_price), discount_percent: num(l.discount_percent),
        vat_rate: l.vat_rate ?? 15,
        ...(l.product_id ? { product_id: l.product_id } : {}),
        ...(l.warehouse_id ? { warehouse_id: l.warehouse_id } : {}),
      })),
    });
    if (rpc.error || !rpc.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ الفاتورة"), description: rpc.error ?? undefined, variant: "destructive" });
      return;
    }
    const invoiceId = str(rpc.data.invoice_id);
    if (issue) await issueInvoice({ id: invoiceId, kind, number, partner_name: name, issue_date: issueDate, ...totals, project_id: projectId || null,
      receivable_payable_account_id: accRP, revenue_expense_account_id: accRE, vat_account_id: accVat, partner_vat_number: partnerVat, document_type: documentType },
      effectiveDraftLines.filter((l) => l.description.trim()).map((l) => ({ ...l })));
    else toast({ title: tr("حُفظت الفاتورة مسودة") });
    setSaving(false);
    setPartnerName(""); setPartnerVat(""); setDraftLines([emptyLine()]);
    await load();
  }

  async function issueInvoice(inv: Row, passedLines?: Row[]) {
    const docType = (str(inv.document_type) || "simplified") as DocumentType;
    const invLineRows = passedLines ?? invLines.filter((l) => str(l.invoice_id) === str(inv.id));
    if (inv.kind === "sales") {
      const sellerAddress = [str(company?.district), str(company?.cr_city), str(company?.address)].filter(Boolean).join("، ");
      const gaps = complianceGaps({
        documentType: docType,
        seller: { name: str(company?.name), vat_number: str(company?.vat_number) || str(company?.tax_number),
          vat_registered: company?.vat_registered === true, address: sellerAddress },
        buyer: { name: str(inv.partner_name), vat_number: str(inv.partner_vat_number),
          cr_number: str(inv.partner_cr_number), address: str(inv.partner_address) },
        lines: invLineRows.map((l) => ({
          description: str(l.description), quantity: num(l.quantity), unit_price: num(l.unit_price),
          discount_percent: num(l.discount_percent), vat_rate: num(l.vat_rate) })),
        issueDate: str(inv.issue_date) || today,
        originalNumber: str(inv.original_number), noteReason: str(inv.note_reason),
      });
      const blocking = gaps.filter((g) => !g.startsWith("عنوان البائع"));
      if (blocking.length) {
        toast({ title: tr("عناصر فاتورة إلزامية ناقصة"), description: blocking.join("؛ "), variant: "destructive" });
        return;
      }
    }
    const t = { subtotal: num(inv.subtotal), discount: num(inv.discount), taxable: num(inv.taxable), vat: num(inv.vat), total: num(inv.total) };
    const isNote = docType === "credit_note" || docType === "debit_note";
    /* بنود متتبعة مخزونياً: مبيعات تخصم + تكلفة، ومشتريات مباشرة تضيف
       وتُرسمل مخزوناً لا مصروفاً (منع الازدواج). مرتبطة بأمر شراء:
       الاستلام أضاف ورسمل، فالمقابل GRNI للمتتبع ومصروف لغيره. */
    const tracked = (isNote && docType !== "credit_note") ? [] : invLineRows.filter((l) => {
      const product = products.find((p) => str(p.id) === str(l.product_id));
      return product && product.is_stock_tracked !== false;
    });
    const skipStockIn = inv.kind === "purchase" && !!str(inv.purchase_order_id);
    const split = purchaseSplit(invLineRows.map((l) => ({
      quantity: num(l.quantity), unit_price: num(l.unit_price),
      discount_percent: num(l.discount_percent), tracked: tracked.includes(l),
    })), t.taxable);
    const inventoryAcc = defaultAccount(accounts, "inventory");
    const lines = isNote
      ? noteJournalLines(docType, t, { receivable: str(inv.receivable_payable_account_id),
          revenue: str(inv.revenue_expense_account_id), vat: str(inv.vat_account_id),
          project_id: str(inv.project_id) || null })
      : inv.kind === "purchase"
        ? purchaseJournalLines(t, split, {
            inventory: skipStockIn
              ? defaultAccount(accounts, "grni") || str(inv.revenue_expense_account_id)
              : inventoryAcc,
            expenseOrGrni: str(inv.revenue_expense_account_id),
            vatInput: str(inv.vat_account_id),
            payables: str(inv.receivable_payable_account_id),
          }, str(inv.project_id) || null)
        : issueJournalLines("sales", t, {
            receivableOrPayable: str(inv.receivable_payable_account_id),
            revenueOrExpense: str(inv.revenue_expense_account_id),
            vat: str(inv.vat_account_id), project_id: str(inv.project_id) || null,
          });
    if (lines.some((l) => !l.account_id)) {
      toast({ title: tr("حساب افتراضي غير مربوط لهذه المنشأة؛ اربطه من خريطة الحسابات في المحاسبة ثم أعد الإصدار"), variant: "destructive" });
      return;
    }
    // حركات المخزون وقيد التكلفة يُجهزان قبل أي كتابة حتى لا فشل جزئي صامت.
    let movementRows: Row[] = [];
    let cogsLines: ReturnType<typeof cogsJournalLines> = [];
    if (tracked.length && !skipStockIn) {
      if (tracked.some((l) => !str(l.warehouse_id))) {
        toast({ title: tr("بند مرتبط بمنتج بلا مستودع؛ اختر المستودع قبل الإصدار"), variant: "destructive" });
        return;
      }
      const mvRes = await db.from("stock_movements").select("*");
      if (mvRes.error) {
        toast({ title: tr("تعذر قراءة حركات المخزون قبل الإصدار"), description: mvRes.error.message, variant: "destructive" });
        return;
      }
      const allMovements = (mvRes.data ?? []) as Row[];
      const alreadyPosted = allMovements.some((m) => str(m.source_id) === str(inv.id));
      if (!alreadyPosted) {
        const stock = stockByProduct(allMovements.map((m) => ({
          product_id: str(m.product_id), warehouse_id: str(m.warehouse_id),
          kind: str(m.kind) as MovementKind, quantity: num(m.quantity),
          unit_cost: num(m.unit_cost), movement_date: str(m.movement_date), created_at: str(m.created_at),
        } satisfies Movement)));
        const { data: auth } = await db.auth.getUser();
        if (docType === "credit_note") {
          // عودة مخزون بسقف المباع أصلاً، بتكلفة حركة الخروج الأصلية،
          // وقيد عكس تكلفة (مدين مخزون / دائن تكلفة بضاعة مباعة).
          const originalId = str(inv.original_invoice_id);
          const soldOut = allMovements.filter((m) =>
            str(m.source_id) === originalId && str(m.kind) === "out");
          const priorReturns = allMovements.filter((m) =>
            str(m.kind) === "in" && str(m.source_id) !== str(inv.id)
            && invoices.some((x) => str(x.id) === str(m.source_id)
              && str(x.document_type) === "credit_note"
              && str(x.original_invoice_id) === originalId
              && str(x.status) !== "cancelled" && str(x.status) !== "draft"));
          let returnCost = 0;
          for (const l of tracked) {
            const pid = str(l.product_id); const wid = str(l.warehouse_id);
            const soldQty = soldOut.filter((m) => str(m.product_id) === pid && str(m.warehouse_id) === wid)
              .reduce((sum, m) => sum + num(m.quantity), 0);
            const returnedQty = priorReturns.filter((m) => str(m.product_id) === pid && str(m.warehouse_id) === wid)
              .reduce((sum, m) => sum + num(m.quantity), 0);
            const cap = stockReturnCap(soldQty, returnedQty, num(l.quantity));
            if (cap.error) {
              toast({ title: tr(cap.error), variant: "destructive" });
              return;
            }
            const orig = soldOut.find((m) => str(m.product_id) === pid && str(m.warehouse_id) === wid);
            const unitCost = orig ? num(orig.unit_cost) : (stock.get(pid)?.avgCost ?? 0);
            returnCost = Math.round((returnCost + unitCost * num(l.quantity)) * 100) / 100;
            movementRows.push({
              company_id: company?.id ?? null, product_id: pid, warehouse_id: wid,
              kind: "in", quantity: num(l.quantity), unit_cost: unitCost,
              movement_date: str(inv.issue_date) || today,
              source_type: "sales_invoice", source_id: str(inv.id),
              reference: str(inv.number), created_by: auth.user?.id ?? null,
              notes: `عودة مخزون إشعار دائن عن ${str(inv.original_number)}`,
            });
          }
          const firstProduct = products.find((pp) => str(pp.id) === str(tracked[0].product_id));
          const cogsId = str(firstProduct?.cogs_account_id) || defaultAccount(accounts, "cogs");
          const invAccId = str(firstProduct?.inventory_account_id) || inventoryAcc;
          if (returnCost > 0 && (!cogsId || !invAccId)) {
            toast({ title: tr("اربط حسابي المخزون وتكلفة البضاعة المباعة من خريطة الحسابات قبل الإصدار"), variant: "destructive" });
            return;
          }
          if (returnCost > 0) {
            cogsLines = [
              { account_id: invAccId, debit: returnCost, credit: 0, project_id: str(inv.project_id) || null },
              { account_id: cogsId, debit: 0, credit: returnCost, project_id: str(inv.project_id) || null },
            ];
          }
        } else if (inv.kind === "sales") {
          const needed = new Map<string, number>();
          tracked.forEach((l) => {
            const k = `${str(l.product_id)}|${str(l.warehouse_id)}`;
            needed.set(k, (needed.get(k) ?? 0) + num(l.quantity));
          });
          for (const [k, qty] of needed) {
            const [pid, wid] = k.split("|");
            const available = warehouseQty(stock, pid, wid);
            const invalid = validateOutflow(available, qty);
            if (invalid) {
              const name = str(products.find((p) => str(p.id) === pid)?.name_ar);
              toast({ title: tr("مخزون غير كافٍ للمنتج {0}: المتاح {1}", name, fmt(available)), variant: "destructive" });
              return;
            }
          }
          let cogsTotal = 0;
          movementRows = tracked.map((l) => {
            const avg = stock.get(str(l.product_id))?.avgCost ?? 0;
            cogsTotal = Math.round((cogsTotal + avg * num(l.quantity)) * 100) / 100;
            return {
              company_id: company?.id ?? null, product_id: str(l.product_id),
              warehouse_id: str(l.warehouse_id), kind: "out", quantity: num(l.quantity),
              unit_cost: avg, movement_date: str(inv.issue_date) || today,
              source_type: "sales_invoice", source_id: str(inv.id),
              reference: str(inv.number), created_by: auth.user?.id ?? null,
            };
          });
          const firstProduct = products.find((p) => str(p.id) === str(tracked[0].product_id));
          const cogsId = str(firstProduct?.cogs_account_id) || defaultAccount(accounts, "cogs");
          const invId = str(firstProduct?.inventory_account_id) || inventoryAcc;
          if (cogsTotal > 0 && (!cogsId || !invId)) {
            toast({ title: tr("اربط حسابي المخزون وتكلفة البضاعة المباعة من خريطة الحسابات قبل الإصدار"), variant: "destructive" });
            return;
          }
          if (cogsTotal > 0)
            cogsLines = cogsJournalLines(cogsTotal, cogsId, invId, str(inv.project_id) || null);
        } else {
          movementRows = tracked.map((l) => ({
            company_id: company?.id ?? null, product_id: str(l.product_id),
            warehouse_id: str(l.warehouse_id), kind: "in", quantity: num(l.quantity),
            unit_cost: Math.round(num(l.unit_price) * (1 - num(l.discount_percent) / 100) * 10000) / 10000,
            movement_date: str(inv.issue_date) || today,
            source_type: "purchase_invoice", source_id: str(inv.id),
            reference: str(inv.number), created_by: auth.user?.id ?? null,
          }));
        }
      }
    }
    const issueTime = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Riyadh", hour12: false });
    const qr = zatcaQrBase64({
      number: str(inv.number), issue_date: str(inv.issue_date) || today, issue_time: issueTime,
      seller: { name: str(company?.name) || tr("الشركة"), vat_number: str(company?.vat_number) || str(company?.tax_number) },
      buyer: { name: str(inv.partner_name), vat_number: str(inv.partner_vat_number) },
      lines: [], totals: t,
    });
    const journalDesc = `${inv.kind === "sales" ? tr("فاتورة مبيعات") : tr("فاتورة مشتريات")} ${str(inv.number)} — ${str(inv.partner_name)}`;
    /* ذرياً: قيد + حركات + قيد تكلفة + حالة في معاملة واحدة بمفتاح
       حتمي للفاتورة، فإعادة الإصدار لا تكرر شيئاً. */
    const rpc = await callAtomic<Row>("issue_invoice_atomic", {
      p_invoice_id: str(inv.id),
      p_idempotency_key: sourceKey("invoice-issue", str(inv.id)),
      p_journal_description: journalDesc,
      p_journal_date: str(inv.issue_date) || today,
      p_journal_lines: lines,
      p_stock_movements: movementRows,
      p_stock_journal_description: `${docType === "credit_note" ? tr("عودة مخزون إشعار دائن") : tr("تكلفة بضاعة مباعة")} ${str(inv.number)}`,
      p_stock_journal_lines: cogsLines,
      p_zatca_qr: qr, p_issue_time: issueTime, p_match_status: null,
    });
    if (!rpc.missingRpc) {
      if (rpc.error) {
        toast({ title: tr("فشل إصدار الفاتورة ذرياً؛ لم يُكتب شيء جزئي"), description: rpc.error, variant: "destructive" });
        return;
      }
      toast({ title: tr("أُصدرت الفاتورة ورُحِّل قيدها") });
      await load();
      return;
    }
    // ما قبل هجرة مرحلة 3: مسار قديم معلن بمفاتيح قيد حتمية وحراس تكرار.
    let stockJournalId: string | null = null;
    if (movementRows.length) {
      const mvInsert = await db.from("stock_movements").insert(movementRows);
      if (mvInsert.error) {
        toast({ title: tr("فشل حركة المخزون"), description: mvInsert.error.message, variant: "destructive" });
        return;
      }
      if (cogsLines.length) {
        const cogsJournal = await insertJournal(
          `${docType === "credit_note" ? tr("عودة مخزون إشعار دائن") : tr("تكلفة بضاعة مباعة")} ${str(inv.number)}`, str(inv.issue_date) || today,
          str(inv.number), cogsLines, { idempotencyKey: sourceKey("invoice-cogs", str(inv.id)) });
        if (!cogsJournal.id) {
          toast({ title: tr("خُصم المخزون لكن فشل قيد التكلفة؛ أعد الإصدار ولن يُخصم مرتين"), description: cogsJournal.error ?? undefined, variant: "destructive" });
          return;
        }
        stockJournalId = cogsJournal.id;
      }
    }
    const journal = await insertJournal(journalDesc, str(inv.issue_date) || today,
      str(inv.number), lines, { idempotencyKey: sourceKey("invoice-issue", str(inv.id)) });
    if (!journal.id) {
      toast({ title: tr("فشل ترحيل قيد الفاتورة"), description: journal.error ?? undefined, variant: "destructive" });
      return;
    }
    const updateRes = await db.from("invoices").update({
      status: "issued", journal_entry_id: journal.id, zatca_qr: qr, issue_time: issueTime,
      ...(stockJournalId ? { stock_journal_entry_id: stockJournalId } : {}),
      ...(tracked.length ? { stock_posted_at: new Date().toISOString() } : {}),
    }).eq("id", str(inv.id));
    if (updateRes.error) {
      await db.from("invoices").update({ status: "issued", journal_entry_id: journal.id, zatca_qr: qr }).eq("id", str(inv.id));
    }
    toast({ title: tr("أُصدرت الفاتورة ورُحِّل قيدها") });
    await load();
  }

  async function cancelInvoice(inv: Row) {
    if (inv.status === "draft") {
      await db.from("invoices").update({ status: "cancelled" }).eq("id", str(inv.id));
      await load();
      return;
    }
    if (inv.status === "partially_paid" || inv.status === "paid") {
      toast({ title: tr("فاتورة عليها دفع لا تُلغى؛ رد الدفع بقيد عكسي أولاً"), variant: "destructive" });
      return;
    }
    // المصدرة تُلغى ذرياً فقط: قيد عكسي مرحل مرتبط ثم إلغاء، أو لا شيء.
    const rpc = await callAtomic<Row>("cancel_invoice_atomic", {
      p_invoice_id: str(inv.id), p_idempotency_key: `invoice-cancel:${str(inv.id)}`,
    });
    if (rpc.error) {
      toast({ title: tr("تعذر إلغاء الفاتورة ذرياً؛ لم يُكتب شيء"), description: rpc.error, variant: "destructive" });
      return;
    }
    toast({ title: tr("أُلغيت الفاتورة بقيد عكسي مرحل مرتبط بها") });
    await load();
  }

  async function recordPayment(inv: Row) {
    const paid = paidBy.get(str(inv.id)) ?? 0;
    const invalid = validatePayment(num(inv.total), paid, payAmount);
    if (invalid) { toast({ title: tr(invalid), variant: "destructive" }); return; }
    const bank = banks.find((b) => str(b.id) === payBank);
    const bankLedger = bankLedgerAccountId(bank) || defaultAccount(accounts, "cash");
    if (!bankLedger) { toast({ title: tr("اربط حساب النقدية من خريطة الحسابات أو اختر حساباً بنكياً"), variant: "destructive" }); return; }
    if (!str(inv.receivable_payable_account_id)) {
      toast({ title: tr("الفاتورة بلا حساب ذمم مربوط؛ صححها قبل الدفعة"), variant: "destructive" }); return;
    }
    const key = payKey || newIdempotencyKey("invoice-payment");
    setPayKey(key);
    setSaving(true);
    const journalLines = paymentJournalLines(str(inv.kind) as InvoiceKind, payAmount, bankLedger,
      str(inv.receivable_payable_account_id), str(inv.project_id) || null);
    const journalDesc = `${inv.kind === "sales" ? tr("تحصيل فاتورة") : tr("سداد فاتورة")} ${str(inv.number)}`;
    /* ذرياً: دفعة + قيد + حركة بنك + حالة، بمفتاح محاولة النموذج نفسه
       فالنقر المزدوج وإعادة المحاولة لا يكرران الدفعة. */
    const rpc = await callAtomic<Row>("record_invoice_payment_atomic", {
      p_invoice_id: str(inv.id), p_idempotency_key: key,
      p_amount: payAmount, p_payment_date: today,
      p_bank_account_id: payBank || null,
      p_journal_description: journalDesc, p_journal_lines: journalLines,
    });
    if (!rpc.missingRpc) {
      setSaving(false);
      if (rpc.error) {
        toast({ title: tr("فشل تسجيل الدفعة ذرياً؛ لم يُكتب شيء جزئي"), description: rpc.error, variant: "destructive" });
        return;
      }
      setPayFor(null); setPayAmount(0); setPayKey("");
      toast({ title: tr("سُجلت الدفعة ورُحِّل قيدها") });
      await load();
      return;
    }
    // ما قبل هجرة مرحلة 3: مسار قديم معلن.
    const journal = await insertJournal(journalDesc, today, str(inv.number), journalLines,
      { idempotencyKey: key });
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل ترحيل قيد الدفعة"), description: journal.error ?? undefined, variant: "destructive" });
      return;
    }
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("invoice_payments").insert({
      company_id: company?.id ?? null, invoice_id: str(inv.id),
      bank_account_id: payBank || null, amount: payAmount, payment_date: today,
      journal_entry_id: journal.id, created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error) {
      setSaving(false);
      toast({ title: tr("رُحِّل القيد وفشل حفظ الدفعة؛ لا تعيد المحاولة قبل مراجعة الدفاتر"), description: res.error.message, variant: "destructive" });
      await load();
      return;
    }
    if (res.data && payBank) {
      const btRes = await insertAdaptive("bank_transactions", {
        company_id: company?.id ?? null, bank_account_id: payBank, txn_date: today, transaction_date: today,
        description: `${inv.kind === "sales" ? tr("تحصيل") : tr("سداد")} ${str(inv.number)}`,
        amount: inv.kind === "sales" ? payAmount : -payAmount,
        invoice_payment_id: str(res.data.id), reconciled: true, reconciled_at: new Date().toISOString(),
      });
      if (btRes.error) toast({ title: tr("سُجلت الدفعة لكن فشل قيدها في حركة البنك"), description: btRes.error.message, variant: "destructive" });
    }
    const newStatus = deriveStatus(
      { status: "issued", total: num(inv.total), due_date: str(inv.due_date) || null }, paid + payAmount);
    await db.from("invoices").update({ status: newStatus }).eq("id", str(inv.id));
    setSaving(false); setPayFor(null); setPayAmount(0); setPayKey("");
    toast({ title: tr("سُجلت الدفعة ورُحِّل قيدها") });
    await load();
  }

  function downloadXml(inv: Row) {
    const lines = invLines.filter((l) => str(l.invoice_id) === str(inv.id)).map((l) => ({
      description: str(l.description), quantity: num(l.quantity), unit_price: num(l.unit_price),
      discount_percent: num(l.discount_percent), vat_rate: num(l.vat_rate),
    }));
    const xml = zatcaUblXml({
      number: str(inv.number), issue_date: str(inv.issue_date),
      document_type: (str(inv.document_type) || "simplified") as DocumentType,
      original_number: str(inv.original_number) || undefined, note_reason: str(inv.note_reason) || undefined,
      supply_date: str(inv.supply_date) || undefined, issue_time: str(inv.issue_time) || undefined,
      uuid: str(inv.document_uuid) || undefined, id: str(inv.id) || undefined,
      seller: { name: str(company?.name), vat_number: str(company?.vat_number) || str(company?.tax_number), cr_number: str(company?.cr_number) },
      buyer: { name: str(inv.partner_name), vat_number: str(inv.partner_vat_number), cr_number: str(inv.partner_cr_number), address: str(inv.partner_address) },
      lines, totals: { subtotal: num(inv.subtotal), discount: num(inv.discount), taxable: num(inv.taxable), vat: num(inv.vat), total: num(inv.total) },
    });
    const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${str(inv.number)}.xml`; a.click();
    URL.revokeObjectURL(url);
  }

  async function createNote(inv: Row, type: "credit_note" | "debit_note") {
    const reason = window.prompt(tr("سبب الإشعار"));
    if (!reason?.trim()) return;
    const srcLines = invLines.filter((l) => str(l.invoice_id) === str(inv.id));
    let noteLines = srcLines.map((l) => ({
      description: str(l.description), quantity: num(l.quantity),
      unit_price: num(l.unit_price), discount_percent: num(l.discount_percent),
      vat_rate: num(l.vat_rate), product_id: str(l.product_id),
      warehouse_id: str(l.warehouse_id),
    }));
    if (type === "credit_note") {
      const prior = invoices.filter((x) => str(x.document_type) === "credit_note"
        && str(x.original_invoice_id) === str(inv.id) && str(x.status) !== "cancelled")
        .reduce((sum, x) => sum + num(x.total), 0);
      const cap0 = creditNoteCap(num(inv.total), prior, 1);
      if (cap0.remaining <= 0) {
        toast({ title: tr("بلغت الإشعارات الدائنة سقف الفاتورة الأصلية؛ لا متبقي"), variant: "destructive" });
        return;
      }
      const amountText = window.prompt(
        tr("مبلغ الإشعار الدائن (المتبقي القابل للإشعار {0})", fmt(cap0.remaining)),
        String(cap0.remaining));
      if (amountText == null) return;
      const amount = Number(amountText) || 0;
      const cap = creditNoteCap(num(inv.total), prior, amount);
      if (cap.error) { toast({ title: tr(cap.error), variant: "destructive" }); return; }
      // إشعار جزئي: تُنسب كميات البنود للمبلغ، فتعود للمخزون بنسبتها.
      const factor = num(inv.total) > 0 ? amount / num(inv.total) : 0;
      noteLines = noteLines.map((l) => ({
        ...l, quantity: Math.round(l.quantity * factor * 1000) / 1000,
      })).filter((l) => l.quantity > 0);
      if (!noteLines.length) {
        toast({ title: tr("مبلغ الإشعار صغير لا ينتج بنداً"), variant: "destructive" });
        return;
      }
    }
    const noteTotals = invoiceTotals(noteLines);
    const prefix = type === "credit_note" ? "CN" : "DN";
    const number = nextSequentialNumber(prefix, new Date().getFullYear(), invoices.map((i) => str(i.number)));
    const rpc = await callAtomic<Row>("create_invoice_atomic", {
      p_invoice: {
        company_id: company?.id ?? null, kind: "sales", number, document_type: type,
        client_id: str(inv.client_id) || null, partner_name: str(inv.partner_name),
        partner_vat_number: str(inv.partner_vat_number) || null,
        project_id: str(inv.project_id) || null, issue_date: today, status: "draft",
        subtotal: noteTotals.subtotal, discount: noteTotals.discount, taxable: noteTotals.taxable,
        vat: noteTotals.vat, total: noteTotals.total,
        receivable_payable_account_id: str(inv.receivable_payable_account_id) || null,
        revenue_expense_account_id: str(inv.revenue_expense_account_id) || null,
        vat_account_id: str(inv.vat_account_id) || null,
        original_invoice_id: str(inv.id), original_number: str(inv.number), note_reason: reason.trim(),
        notes: `${tr(DOC_TITLE[type])} — ${tr("مرجع")} ${str(inv.number)}: ${reason.trim()}`,
      },
      p_lines: noteLines.map((l) => ({
        description: l.description, quantity: l.quantity, unit_price: l.unit_price,
        discount_percent: l.discount_percent, vat_rate: l.vat_rate,
        ...(l.product_id ? { product_id: l.product_id } : {}),
        ...(l.warehouse_id ? { warehouse_id: l.warehouse_id } : {}),
      })),
    });
    if (rpc.error || !rpc.data) { toast({ title: tr("فشل إنشاء الإشعار"), description: rpc.error ?? undefined, variant: "destructive" }); return; }
    toast({ title: type === "credit_note"
      ? tr("أُنشئ الإشعار الدائن مسودة بسقف الأصلية؛ إصداره يعيد المخزون المتتبع ويعكس تكلفته")
      : tr("أُنشئ الإشعار مسودة؛ راجعه ثم أصدره ورحّل قيده") });
    await load();
  }

  function printInvoice(inv: Row) {
    const docType = (str(inv.document_type) || "simplified") as DocumentType;
    const lines = invLines.filter((l) => str(l.invoice_id) === str(inv.id));
    const esc = (v: unknown) => str(v).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const qrSvg = str(inv.zatca_qr) ? renderSVG(str(inv.zatca_qr), { ecc: "M", border: 2 }) : "";
    const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(inv.number)}</title>
      <style>body{font-family:sans-serif;margin:32px;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px;text-align:right}.num{direction:ltr;text-align:left}</style></head><body>
      <h1>${tr(DOC_TITLE[docType])}</h1>
      <p>${tr("رقم الفاتورة")}: <b class="num">${esc(inv.number)}</b> · ${tr("تاريخ الإصدار")}: ${esc(inv.issue_date)} ${esc(inv.issue_time)}</p>
      <p><b>${esc(company?.name)}</b> · ${tr("الرقم الضريبي")}: ${esc(company?.vat_number) || esc(company?.tax_number)} · ${tr("السجل التجاري")}: ${esc(company?.cr_number)}</p>
      <p>${tr("العميل")}: ${esc(inv.partner_name)} ${str(inv.partner_vat_number) ? `· ${tr("الرقم الضريبي")}: ${esc(inv.partner_vat_number)}` : ""}</p>
      ${str(inv.original_number) ? `<p>${tr("مرجع الفاتورة الأصلية")}: ${esc(inv.original_number)} · ${tr("السبب")}: ${esc(inv.note_reason)}</p>` : ""}
      <table><thead><tr><th>${tr("الوصف")}</th><th>${tr("الكمية")}</th><th>${tr("سعر الوحدة")}</th><th>${tr("الخصم")}</th><th>${tr("نسبة الضريبة")}</th></tr></thead>
      <tbody>${lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="num">${num(l.quantity)}</td><td class="num">${num(l.unit_price).toFixed(2)}</td><td class="num">${num(l.discount_percent)}%</td><td class="num">${num(l.vat_rate)}%</td></tr>`).join("")}</tbody></table>
      <p>${tr("المبلغ الخاضع للضريبة")}: <b class="num">${num(inv.taxable).toFixed(2)}</b> ${tr("ريال")}</p>
      <p>${tr("ضريبة القيمة المضافة")}: <b class="num">${num(inv.vat).toFixed(2)}</b> ${tr("ريال")}</p>
      <p>${tr("الإجمالي شامل الضريبة")}: <b class="num">${num(inv.total).toFixed(2)}</b> ${tr("ريال")}</p>
      <div style="width:140px">${qrSvg}</div>
      <p style="color:#555">${tr("تجهيز محلي: غير مربوط بمنصة فاتورة، لا اعتماد ولا إبلاغ مدعى.")}</p>
      <script>window.print()</` + `script></body></html>`;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  }

  async function addBank() {
    if (!bankName.trim()) return;
    if (!bankAccountId) {
      toast({ title: tr("اختر حساب الدفاتر المرتبط بالحساب البنكي أولاً"), variant: "destructive" });
      return;
    }
    const comp = company ?? await fetchCurrentCompany();
    if (comp) setCompany(comp);
    if (!comp?.id) { toast({ title: tr("تعذر تحديد الشركة الحالية لحفظ الحساب البنكي"), variant: "destructive" }); return; }
    const res = await insertAdaptive("bank_accounts", bankInsertPayload({
      companyId: str(comp.id), label: bankName.trim(), glAccountId: bankAccountId, accountNumber: bankNumber,
    }));
    if (res.error || !res.data) {
      toast({ title: tr("فشل حفظ الحساب البنكي"), description: res.error?.message, variant: "destructive" });
      return;
    }
    // يظهر فوراً في القائمة وخيار التحصيل حتى لو تعثرت إعادة التحميل بعدها.
    setBanks((prev) => [...prev.filter((b) => str(b.id) !== str(res.data?.id)), res.data as Row]);
    setBankName(""); setBankNumber("");
    toast({ title: tr("حُفظ الحساب البنكي") });
    await load();
  }

  async function addTxn() {
    if (!txnBank || txnAmount === 0) return;
    const res = await insertAdaptive("bank_transactions", {
      company_id: company?.id ?? null, bank_account_id: txnBank, txn_date: today, transaction_date: today,
      description: txnDesc.trim(), amount: txnAmount,
    });
    if (res.error) { toast({ title: tr("فشل حفظ الحركة البنكية"), description: res.error.message, variant: "destructive" }); return; }
    setTxnAmount(0); setTxnDesc("");
    await load();
  }

  async function toggleReconciled(txn: Row) {
    await db.from("bank_transactions").update({
      reconciled: !txn.reconciled,
      reconciled_at: txn.reconciled ? null : new Date().toISOString(),
    }).eq("id", str(txn.id));
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (error) return (
    <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل المالية")}</AlertTitle>
      <AlertDescription>{error}<Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button></AlertDescription></Alert>
  );
  if (missing) return (
    <Alert><AlertTitle>{tr("المرحلة 2 غير مفعّلة بعد")}</AlertTitle>
      <AlertDescription>{tr("جداول الفواتير والدفعات والبنوك لم تُطبَّق على قاعدة البيانات بعد. بعد تطبيق الهجرة ستظهر هنا الفواتير والذمم والقوائم.")}</AlertDescription></Alert>
  );

  const accountSelect = (value: string, set: (v: string) => void, label: string, role: AccountRole) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الحساب…")}</option>
        {(role === "bank" ? selectorOptionsByType(accounts, ["asset"])
          : selectorOptions(accounts, role)).map((a) =>
          <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>)}
      </select></div>
  );

  const agingCard = (title: string, b: ReturnType<typeof agingOf>) => (
    <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr(title)}</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p dir="ltr" style={{ unicodeBidi: "isolate" }}
          className="flex items-baseline gap-1.5 whitespace-nowrap text-xl font-bold tabular-nums">
          <span>{fmt(b.total)}</span>
          <span className="text-[12px] font-medium text-muted-foreground">{tr("ريال")}</span>
        </p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
          {[[tr("جارية"), b.current], [tr("1-30 يوم"), b.d1_30], [tr("31-60 يوم"), b.d31_60],
            [tr("61-90 يوم"), b.d61_90], [tr("أكثر من 90 يوم"), b.over90]].map(([l, v]) => (
            <li key={String(l)} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
              <span className="break-words text-muted-foreground">{l}</span>
              <span dir="ltr" style={{ unicodeBidi: "isolate" }} className="whitespace-nowrap font-semibold tabular-nums">{fmt(Number(v))}</span>
            </li>
          ))}
        </ul>
      </CardContent></Card>
  );

  const invoiceTable = (list: Row[]) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm">
      <thead><tr className="border-b text-start">
        <th className="py-2">{tr("الرقم")}</th><th>{tr("العميل / المورد")}</th><th>{tr("الإصدار")}</th>
        <th>{tr("الاستحقاق")}</th><th>{tr("الإجمالي")}</th><th>{tr("المدفوع")}</th><th>{tr("المتبقي")}</th>
        <th>{tr("الحالة")}</th><th>{tr("إجراءات")}</th></tr></thead>
      <tbody>
        {list.length === 0 && <tr><td colSpan={9} className="py-4 text-muted-foreground">{tr("لا فواتير بعد.")}</td></tr>}
        {list.map((inv) => {
          const paid = paidBy.get(str(inv.id)) ?? 0;
          const status = deriveStatus({ status: str(inv.status) as InvoiceStatus, total: num(inv.total), due_date: str(inv.due_date) || null }, paid);
          return (
            <tr key={str(inv.id)} className="border-b align-top">
              <td className="py-2 font-semibold">{str(inv.number)}</td>
              <td>{str(inv.partner_name)}</td><td className="whitespace-nowrap"><DateText value={str(inv.issue_date)} className="whitespace-nowrap" /></td><td className="whitespace-nowrap">{str(inv.due_date) ? <DateText value={str(inv.due_date)} className="whitespace-nowrap" /> : "—"}</td>
              <td dir="ltr" className="whitespace-nowrap tabular-nums">{fmt(num(inv.total))}</td><td dir="ltr" className="whitespace-nowrap tabular-nums">{fmt(paid)}</td>
              <td dir="ltr" className="whitespace-nowrap tabular-nums">{fmt(remainingAmount(num(inv.total), paid))}</td>
              <td><Badge variant={status === "paid" ? "default" : status === "overdue" ? "destructive" : "secondary"}>{tr(STATUS_LABEL[status])}</Badge></td>
              <td><div className="flex flex-wrap gap-1">
                {inv.status === "draft" && <Button size="sm" onClick={() => void issueInvoice(inv)}>{tr("إصدار وترحيل")}</Button>}
                {inv.status === "draft" && <Button size="sm" variant="outline" onClick={() => void cancelInvoice(inv)}>{tr("إلغاء")}</Button>}
                {status !== "paid" && status !== "cancelled" && inv.status !== "draft" && (
                  <Button size="sm" variant="outline" onClick={() => { setPayFor(str(inv.id)); setPayKey(newIdempotencyKey("invoice-payment")); setPayAmount(remainingAmount(num(inv.total), paid)); }}>
                    {inv.kind === "sales" ? tr("تحصيل") : tr("سداد")}</Button>)}
                {inv.kind === "sales" && inv.status !== "draft" && (
                  <Button size="sm" variant="ghost" onClick={() => downloadXml(inv)}>{tr("XML فاتورة")}</Button>)}
                {inv.kind === "sales" && inv.status !== "draft" && (
                  <Button size="sm" variant="ghost" onClick={() => printInvoice(inv)}>{tr("طباعة الفاتورة")}</Button>)}
                {inv.kind === "sales" && inv.status !== "draft" && !["credit_note", "debit_note"].includes(str(inv.document_type)) && (
                  <Button size="sm" variant="ghost" onClick={() => void createNote(inv, "credit_note")}>{tr("إشعار دائن")}</Button>)}
                {inv.kind === "sales" && inv.status !== "draft" && !["credit_note", "debit_note"].includes(str(inv.document_type)) && (
                  <Button size="sm" variant="ghost" onClick={() => void createNote(inv, "debit_note")}>{tr("إشعار مدين")}</Button>)}
                {str(inv.zatca_qr) && (
                  <figure className="mt-2 w-28 rounded-md border bg-white p-2 text-center text-black">
                    <div aria-label={tr("رمز QR للفاتورة")} dangerouslySetInnerHTML={{ __html: renderSVG(str(inv.zatca_qr), { ecc: "M", border: 2 }) }} />
                    <figcaption className="mt-1 text-[11px]">{tr("رمز QR للفاتورة")}</figcaption>
                  </figure>)}
              </div>
              {payFor === str(inv.id) && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="space-y-1"><Label>{tr("المبلغ")}</Label>
                    <Input type="number" min="0" step="0.01" className="w-32" value={payAmount || ""}
                      onChange={(e) => setPayAmount(Number(e.target.value) || 0)} /></div>
                  <div className="space-y-1"><Label>{tr("الحساب البنكي")}</Label>
                    <select className="h-10 rounded-md border bg-background px-2" value={payBank} onChange={(e) => setPayBank(e.target.value)}>
                      <option value="">{tr("نقدية")}</option>
                      {banks.map((b) => <option key={str(b.id)} value={str(b.id)}>{bankLabel(b)}</option>)}
                    </select></div>
                  <Button size="sm" disabled={saving} onClick={() => void recordPayment(inv)}>{tr("تسجيل وترحيل")}</Button>
                </div>)}
              </td>
            </tr>
          );
        })}
      </tbody></table></div>
  );

  const overdueSalesTotal = liveSummary.overdueSales
    .reduce((sum, i) => sum + remainingAmount(num(i.total), paidBy.get(str(i.id)) ?? 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <LiveKpi label={tr("صافي الربح من الدفاتر")} value={stmts.income.net} mode="signed"
          threshold={{ value: 0, when: "below" }}
          alertText={stmts.income.net < 0 ? tr("الدفاتر خسارة: المصروفات أعلى من الإيرادات") : undefined}
          reason={tr("إيرادات − مصروفات من القيود المرحلة، تراكمياً لا شهرياً")}
          source={{ title: tr("حسابات الإيراد والمصروف المرحلة"), lines: [
            { label: tr("إجمالي الإيرادات"), value: fmt(stmts.income.revenue) },
            { label: tr("إجمالي المصروفات"), value: fmt(stmts.income.expenses) },
            ...stmts.income.rows.slice(0, 6).map((r) => ({ label: r.name, value: fmt(r.balance) })),
          ] }} />
        <LiveKpi label={tr("مفوتر مبيعات الشهر")} value={liveSummary.invoicedNow} mode="inflow"
          previous={liveSummary.invoicedPrev} previousLabel={tr("الشهر السابق")}
          series={liveSummary.invoicedSeries} seriesLabel={tr("مفوتر كل شهر — آخر 6 أشهر")}
          reason={tr("{0} فاتورة مبيعات مصدرة هذا الشهر، بلا مسودات", fmt(liveSummary.invoicedCount))}
          source={{ lines: [
            { label: tr("ذمم مدينة متبقية"), value: fmt(recvAging.total) },
            { label: tr("فواتير مبيعات مصدرة كلها"), value: fmt(sales.filter((i) => !["draft", "cancelled"].includes(str(i.status))).length) },
          ] }} />
        <LiveKpi label={tr("محصّل الشهر")} value={liveSummary.collectedNow} mode="inflow"
          previous={liveSummary.collectedPrev} previousLabel={tr("الشهر السابق")}
          series={liveSummary.collectedSeries} seriesLabel={tr("محصّل كل شهر — آخر 6 أشهر")}
          reason={tr("{0} دفعة تحصيل مسجلة هذا الشهر", fmt(liveSummary.collectedCount))}
          source={{ lines: [
            { label: tr("مفوتر مبيعات الشهر"), value: fmt(liveSummary.invoicedNow) },
            { label: tr("ذمم مدينة متبقية"), value: fmt(recvAging.total) },
          ] }} />
        <LiveKpi label={tr("متبقي التحصيل")} value={recvAging.total} mode="neutral" direction="lower-better"
          alertText={overdueSalesTotal > 0 ? tr("متأخر منه {0}", fmt(overdueSalesTotal)) : undefined}
          reason={tr("ذمم مدينة بعد الدفعات المسجلة")}
          source={{ lines: [
            { label: tr("جارية"), value: fmt(recvAging.current) },
            { label: "1-30", value: fmt(recvAging.d1_30) },
            { label: "31-60", value: fmt(recvAging.d31_60) },
            { label: "61-90", value: fmt(recvAging.d61_90) },
            { label: tr("أكثر من 90 يوم"), value: fmt(recvAging.over90) },
            { label: tr("فواتير متأخرة التحصيل"), value: fmt(liveSummary.overdueSales.length) },
          ] }} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {agingCard("ذمم مدينة — أعمار الديون", recvAging)}
        {agingCard("ذمم دائنة — أعمار الديون", payAging)}
      </div>

      <Tabs defaultValue={tabParam === "banks" ? "banks" : "invoices"}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="invoices">{tr("الفواتير")}</TabsTrigger>
          <TabsTrigger value="banks">{tr("البنوك والتسوية")}</TabsTrigger>
          <TabsTrigger value="statements">{tr("القوائم المالية")}</TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="space-y-4">
          <Card>
            <CardHeader><CardTitle>{tr("فاتورة جديدة")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1"><Label>{tr("النوع")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={kind}
                    onChange={(e) => setKind(e.target.value as InvoiceKind)}>
                    <option value="sales">{tr("فاتورة مبيعات")}</option>
                    <option value="purchase">{tr("فاتورة مشتريات")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("العميل / المورد")}</Label>
                  <Input value={partnerName} onChange={(e) => setPartnerName(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("عميل مسجل (اختياري)")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    <option value="">{tr("بدون ربط")}</option>
                    {clients.map((c) => <option key={str(c.id)} value={str(c.id)}>{str(c.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("المشروع (اختياري)")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                    <option value="">{tr("بدون ربط")}</option>
                    {projects.map((p) => <option key={str(p.id)} value={str(p.id)}>{str(p.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("الرقم الضريبي للطرف")}</Label>
                  <Input value={partnerVat} onChange={(e) => setPartnerVat(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("تاريخ الإصدار")}</Label>
                  <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></div>
                <div className="space-y-1"><Label>{tr("تاريخ الاستحقاق")}</Label>
                  <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
              </div>

              <div className="space-y-2">
                {draftLines.map((l) => (
                  <div key={l.key} className="grid items-end gap-2 md:grid-cols-[2fr_2fr_2fr_1fr_1fr_1fr_1fr_auto]">
                    <div className="space-y-1"><Label>{tr("الوصف")}</Label>
                      <Input value={l.description} onChange={(e) => setDraftLines((p) => p.map((x) => x.key === l.key ? { ...x, description: e.target.value } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("المنتج (اختياري)")}</Label>
                      <select className="h-10 w-full rounded-md border bg-background px-2" value={l.product_id}
                        onChange={(e) => {
                          const product = products.find((p) => str(p.id) === e.target.value);
                          setDraftLines((prev) => prev.map((x) => x.key === l.key ? {
                            ...x, product_id: e.target.value,
                            description: x.description || str(product?.name_ar),
                            unit_price: x.unit_price || num(kind === "sales" ? product?.sale_price : product?.purchase_price),
                          } : x));
                        }}>
                        <option value="">{tr("بدون ربط")}</option>
                        {products.filter((p) => p.is_active !== false)
                          .map((p) => <option key={str(p.id)} value={str(p.id)}>{str(p.sku)} — {str(p.name_ar)}</option>)}
                      </select></div>
                    <div className="space-y-1"><Label>{tr("المستودع")}</Label>
                      <select className="h-10 w-full rounded-md border bg-background px-2" value={l.warehouse_id}
                        onChange={(e) => setDraftLines((prev) => prev.map((x) => x.key === l.key ? { ...x, warehouse_id: e.target.value } : x))}>
                        <option value="">{tr("اختر المستودع…")}</option>
                        {warehouses.filter((w) => w.is_active !== false)
                          .map((w) => <option key={str(w.id)} value={str(w.id)}>{str(w.name)}</option>)}
                      </select></div>
                    <div className="space-y-1"><Label>{tr("الكمية")}</Label>
                      <Input type="number" min="0" step="0.001" value={l.quantity || ""}
                        onChange={(e) => setDraftLines((p) => p.map((x) => x.key === l.key ? { ...x, quantity: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("سعر الوحدة")}</Label>
                      <Input type="number" min="0" step="0.01" value={l.unit_price || ""}
                        onChange={(e) => setDraftLines((p) => p.map((x) => x.key === l.key ? { ...x, unit_price: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("خصم %")}</Label>
                      <Input type="number" min="0" max="100" step="0.01" value={l.discount_percent || ""}
                        onChange={(e) => setDraftLines((p) => p.map((x) => x.key === l.key ? { ...x, discount_percent: Number(e.target.value) || 0 } : x))} /></div>
                    <div className="space-y-1"><Label>{tr("ضريبة %")}</Label>
                      <Input type="number" min="0" max="100" step="0.01" disabled={!vatRegistered}
                        value={vatRegistered ? (l.vat_rate ?? 15) : 0}
                        onChange={(e) => setDraftLines((p) => p.map((x) => x.key === l.key ? { ...x, vat_rate: Number(e.target.value) || 0 } : x))} /></div>
                    <Button type="button" variant="ghost" disabled={draftLines.length <= 1}
                      onClick={() => setDraftLines((p) => p.filter((x) => x.key !== l.key))}>{tr("حذف")}</Button>
                  </div>
                ))}
                <Button type="button" variant="outline" onClick={() => setDraftLines((p) => [...p, emptyLine()])}>{tr("إضافة بند")}</Button>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                {accountSelect(accRP, setAccRP, kind === "sales" ? "حساب الذمم المدينة" : "حساب الذمم الدائنة", kind === "sales" ? "receivables" : "payables")}
                {accountSelect(accRE, setAccRE, kind === "sales" ? "حساب الإيراد" : "حساب مصروف المشتريات (غير المتتبع)", kind === "sales" ? "service_revenue" : "purchase_expense")}
                {accountSelect(accVat, setAccVat, kind === "sales" ? "حساب ضريبة المخرجات المستحقة" : "حساب ضريبة المدخلات", kind === "sales" ? "vat_payable" : "vat_input")}
              </div>

              {!vatRegistered && (
                <Alert><AlertTitle>{tr("المنشأة غير مسجلة في ضريبة القيمة المضافة")}</AlertTitle>
                  <AlertDescription>{tr("لا ضريبة تُفرض على المبيعات ولا مدخلات تُسترد في المشتريات؛ أدخل سعر البند شاملاً ما دفعته. إن كانت مسجلة ففعّل التسجيل من معلومات الشركة أولاً.")}</AlertDescription></Alert>
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>{tr("قبل الضريبة")}: {fmt(totals.taxable)}</span>
                <span>{tr("الخصم")}: {fmt(totals.discount)}</span>
                <span>{tr("الضريبة")}: {fmt(totals.vat)}</span>
                <span className="font-bold">{tr("الإجمالي")}: {fmt(totals.total)} {tr("ريال")}</span>
                <span className="flex-1" />
                <Button variant="secondary" disabled={saving || !invoiceFormValid} onClick={() => void createInvoice(false)}>{tr("حفظ مسودة")}</Button>
                <Button disabled={saving || !invoiceIssueValid} onClick={() => void createInvoice(true)}>{tr("إصدار وترحيل القيد")}</Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {tr("الإصدار يولّد قيداً مرحَّلاً مرتبطاً بالفاتورة، وكل تحصيل أو سداد يولّد قيده. تجهيز ZATCA محلي: QR وXML فقط، غير مربوط بمنصة فاتورة ولا اعتماد مدعى.")}
                {" "}{tr("البند المرتبط بمنتج متتبَّع يخصم المخزون ويولّد قيد تكلفة عند إصدار المبيعات، ويضيفه عند مشتريات مباشرة.")}
              </p>
            </CardContent>
          </Card>

          <Card><CardHeader><CardTitle>{tr("فواتير المبيعات")}</CardTitle></CardHeader>
            <CardContent>{invoiceTable(sales)}</CardContent></Card>
          <Card><CardHeader><CardTitle>{tr("فواتير المشتريات")}</CardTitle></CardHeader>
            <CardContent>{invoiceTable(purchases)}</CardContent></Card>
        </TabsContent>

        <TabsContent value="banks" className="space-y-4">
          {bankError && (
            <Alert variant="destructive"><AlertTitle>{tr("تعذر تحميل الحسابات البنكية أو حركاتها")}</AlertTitle>
              <AlertDescription>{bankError}
                <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
              </AlertDescription></Alert>
          )}
          <Card><CardHeader><CardTitle>{tr("حساب بنكي جديد")}</CardTitle></CardHeader>
            <CardContent className="grid items-end gap-4 md:grid-cols-4">
              <div className="space-y-1"><Label>{tr("اسم الحساب")}</Label>
                <Input value={bankName} onChange={(e) => setBankName(e.target.value)} /></div>
              <div className="space-y-1"><Label>{tr("رقم الحساب / IBAN (اختياري)")}</Label>
                <Input dir="ltr" value={bankNumber} onChange={(e) => setBankNumber(e.target.value)} placeholder="SA…" /></div>
              {accountSelect(bankAccountId, setBankAccountId, "حساب الدفاتر المرتبط", "bank")}
              <Button onClick={() => void addBank()}>{tr("إضافة حساب بنكي")}</Button>
            </CardContent></Card>

          {banks.map((bank) => {
            const txns = bankTxns.filter((t) => str(t.bank_account_id) === str(bank.id));
            const opening = bank.opening_balance != null ? num(bank.opening_balance) : txns.length ? 0 : num(bank.balance);
            const balance = Math.round((opening + txns.reduce((s, t) => s + num(t.amount), 0)) * 100) / 100;
            const unreconciled = txns.filter((t) => !t.reconciled).length;
            return (
              <Card key={str(bank.id)}>
                <CardHeader><CardTitle>{bankLabel(bank)} — {fmt(balance)} {tr("ريال")}
                  {unreconciled > 0 && <Badge variant="secondary" className="ms-2">{tr("{0} حركة غير مسواة", unreconciled)}</Badge>}
                </CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {txns.length === 0 && <p className="text-muted-foreground">{tr("لا حركات بعد.")}</p>}
                  {txns.map((t) => (
                    <div key={str(t.id)} className="flex flex-wrap items-center gap-2 border-b py-2">
                      <span>{txnDate(t)}</span><span>{str(t.description)}</span>
                      <span className={num(t.amount) >= 0 ? "font-semibold text-green-600" : "font-semibold text-destructive"}>{fmt(num(t.amount))}</span>
                      <span className="flex-1" />
                      <Badge variant={t.reconciled ? "default" : "outline"}>{t.reconciled ? tr("مسواة") : tr("غير مسواة")}</Badge>
                      <Button size="sm" variant="outline" onClick={() => void toggleReconciled(t)}>
                        {t.reconciled ? tr("إلغاء التسوية") : tr("تسوية")}</Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })}

          <Card><CardHeader><CardTitle>{tr("حركة بنكية يدوية")}</CardTitle></CardHeader>
            <CardContent className="grid items-end gap-4 md:grid-cols-4">
              <div className="space-y-1"><Label>{tr("الحساب البنكي")}</Label>
                <select className="h-10 w-full rounded-md border bg-background px-2" value={txnBank} onChange={(e) => setTxnBank(e.target.value)}>
                  <option value="">{tr("اختر الحساب…")}</option>
                  {banks.map((b) => <option key={str(b.id)} value={str(b.id)}>{bankLabel(b)}</option>)}
                </select></div>
              <div className="space-y-1"><Label>{tr("المبلغ (سالب للسحب)")}</Label>
                <Input type="number" step="0.01" value={txnAmount || ""} onChange={(e) => setTxnAmount(Number(e.target.value) || 0)} /></div>
              <div className="space-y-1"><Label>{tr("الوصف")}</Label>
                <Input value={txnDesc} onChange={(e) => setTxnDesc(e.target.value)} /></div>
              <Button onClick={() => void addTxn()}>{tr("إضافة حركة")}</Button>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="statements" className="space-y-4">
          <p className="text-sm text-muted-foreground">{tr("كل القوائم من القيود المرحَّلة فقط، والمسودات لا تؤثر.")}</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader><CardTitle>{tr("قائمة الدخل")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {stmts.income.rows.map((r) => <p key={r.name} className="flex justify-between border-b py-1"><span>{r.name}</span><span>{fmt(r.balance)}</span></p>)}
                <p className="flex justify-between pt-2"><span>{tr("إجمالي الإيرادات")}</span><b>{fmt(stmts.income.revenue)}</b></p>
                <p className="flex justify-between"><span>{tr("إجمالي المصروفات")}</span><b>{fmt(stmts.income.expenses)}</b></p>
                <p className="flex justify-between text-base"><span>{tr("صافي الربح")}</span><b>{fmt(stmts.income.net)} {tr("ريال")}</b></p>
              </CardContent></Card>
            <Card><CardHeader><CardTitle>{tr("المركز المالي")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {stmts.balanceSheet.rows.map((r) => <p key={r.name} className="flex justify-between border-b py-1"><span>{r.name}</span><span>{fmt(r.balance)}</span></p>)}
                <p className="flex justify-between pt-2"><span>{tr("الأصول")}</span><b>{fmt(stmts.balanceSheet.assets)}</b></p>
                <p className="flex justify-between"><span>{tr("الخصوم")}</span><b>{fmt(stmts.balanceSheet.liabilities)}</b></p>
                <p className="flex justify-between"><span>{tr("حقوق الملكية")}</span><b>{fmt(stmts.balanceSheet.equity)}</b></p>
                <p className="flex justify-between"><span>{tr("أرباح الفترة")}</span><b>{fmt(stmts.balanceSheet.retainedNet)}</b></p>
                <Badge variant={stmts.balanceSheet.balanced ? "default" : "destructive"}>
                  {stmts.balanceSheet.balanced ? tr("متوازن") : tr("غير متوازن")}</Badge>
              </CardContent></Card>
            <Card><CardHeader><CardTitle>{tr("التدفق النقدي")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="flex justify-between"><span>{tr("تدفقات داخلة")}</span><b>{fmt(stmts.cashFlow.inflows)}</b></p>
                <p className="flex justify-between"><span>{tr("تدفقات خارجة")}</span><b>{fmt(stmts.cashFlow.outflows)}</b></p>
                <p className="flex justify-between text-base"><span>{tr("صافي التغير النقدي")}</span><b>{fmt(stmts.cashFlow.netChange)} {tr("ريال")}</b></p>
                <p className="text-muted-foreground">{tr("من حركات حسابات النقدية والبنوك المرتبطة في القيود المرحَّلة، بطريقة مباشرة مبسطة.")}</p>
              </CardContent></Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
