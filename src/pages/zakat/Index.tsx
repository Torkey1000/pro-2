import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Calculator, FileText, Download, FileCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type ZakatCalculation = Database["public"]["Tables"]["zakat_calculations"]["Row"] & ZakatRecordLike;
import { useToast } from "@/hooks/useToast";
import { 
  Table, 
  TableBody, 
  TableCaption, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PageHeader from "@/components/PageHeader";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  correctionInsertBody, draftUpdateBody, hawlDays, hawlWarning, isEditableDraft,
  isSimulation, newCalculationBody, partitionZakat, zakatAmount, zakatBase,
  zakatPaymentLines, zakatRatePercent, type ZakatRecordLike,
} from "./calc";
import { defaultAccount, sourceKey } from "@/lib/accountRoles";
import { insertJournal } from "@/lib/ops";
import type { Account } from "@/components/accounting/ledger/calc";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { zakatFromLedger } from "@/components/finance/calc";

export default function ZakatPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("calculator");

  // حماية المسار تتم في الحارس العام RequireAuth (تحويل لصفحة الدخول دون جلسة)

  // جلب معلومات الشركة
  const { data: companyInfo } = useQuery({
    queryKey: ['company_info'],
    queryFn: async () => {
      return fetchCurrentCompany();
    }
  });

  // ضريبة القيمة المضافة من الدفاتر المرحَّلة (لا من حاسبة ضريبة الدخل اليدوية):
  // صافي دائن حسابات ضريبة القيمة المضافة في القيود posted/reversed.
  const { data: vatFromLedger } = useQuery({
    queryKey: ['vat_from_ledger'],
    queryFn: async () => {
      const loose = supabase as unknown as { from: (t: string) => { select: (c: string) => Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> } };
      const [acc, ent, lin] = await Promise.all([
        loose.from('chart_of_accounts').select('id,account_name,name_ar'),
        loose.from('journal_entries_v2').select('id,status'),
        loose.from('journal_lines').select('entry_id,account_id,debit,credit'),
      ]);
      if (acc.error || ent.error || lin.error) return null;
      const vatIds = new Set((acc.data ?? []).filter(a =>
        /ضريبة القيمة المضافة|value added|\bvat\b/i.test(`${a.account_name ?? ''} ${a.name_ar ?? ''}`)).map(a => a.id));
      const posted = new Set((ent.data ?? []).filter(e => e.status === 'posted' || e.status === 'reversed').map(e => e.id));
      return (lin.data ?? []).filter(l => posted.has(l.entry_id as string) && vatIds.has(l.account_id as string))
        .reduce((s, l) => s + (Number(l.credit) || 0) - (Number(l.debit) || 0), 0);
    }
  });

  // وعاء الزكاة من الدفاتر المرحلة فقط، بلا إدخال يدوي مخترع.
  const { data: ledgerZakat, error: ledgerError } = useQuery({
    queryKey: ['zakat_from_ledger'],
    queryFn: async () => {
      const loose = supabase as unknown as { from: (t: string) => { select: (c: string) => Promise<{ data: never[] | null; error: { message: string } | null }> } };
      const [acc, ent, lin] = await Promise.all([
        loose.from('chart_of_accounts').select('*'),
        loose.from('journal_entries_v2').select('*'),
        loose.from('journal_lines').select('*'),
      ]);
      const err = acc.error || ent.error || lin.error;
      if (err) throw new Error(err.message);
      return zakatFromLedger(acc.data ?? [], ent.data ?? [], lin.data ?? []);
    }
  });

  // جلب حسابات الزكاة السابقة
  const { data: zakatHistory } = useQuery({
    queryKey: ['zakat_calculations'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('zakat_calculations')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      return data as unknown as ZakatCalculation[];
    }
  });

  // جلب تاريخ دفع الزكاة
  const { data: zakatPayments } = useQuery({
    queryKey: ['zakat_payments'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('zakat_calculations')
        .select('*')
        .eq('status', 'paid')
        .order('payment_date', { ascending: false });
      
      if (error) throw error;
      return data as unknown as ZakatCalculation[];
    }
  });

  /* CRUD موثق فعلي بنماذج حوار لا prompt/confirm، وكل تحديث/إدراج يُتحقق
     من الصفوف العائدة فعلياً: تحديث بلا صفوف (RLS/شركة مختلفة) خطأ ظاهر
     لا نجاح صامت. المسودة تُعدل وتُحذف حذفاً ناعماً قابلاً للاستعادة،
     والتصحيح نسخة جديدة مرتبطة بالأصل بسبب إلزامي، وكل إجراء في audit_log. */
  type LooseResult = { data: Record<string, unknown>[] | null; error: { message: string } | null };
  const looseDb = supabase as unknown as { from: (t: string) => {
    update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => { select: (c: string) => Promise<LooseResult> } };
    insert: (v: Record<string, unknown>) => { select: (c: string) => Promise<LooseResult> };
  } };
  const refreshZakat = () => {
    queryClient.invalidateQueries({ queryKey: ['zakat_calculations'] });
    queryClient.invalidateQueries({ queryKey: ['zakat_payments'] });
  };
  const [form, setForm] = useState<null | {
    mode: "edit" | "correction" | "delete" | "save-new" | "pay";
    calc?: ZakatCalculation;
    year: number; capital: number; profits: number; tax: number;
    additions: number; deductions: number; hawlStart: string; hawlEnd: string;
    paySource: "bank" | "cash"; payDebit: "zakat_payable" | "other_expense";
    reason: string; simulation: boolean;
  }>(null);
  const [saving, setSaving] = useState(false);

  async function audit(action: string, calc: ZakatCalculation | null,
    before: unknown, after: unknown, reason?: string) {
    const { data: { session } } = await supabase.auth.getSession();
    const company = await fetchCurrentCompany();
    const { error } = await looseDb.from('audit_log').insert({
      company_id: (company as { id?: string } | null)?.id ?? null,
      actor_id: session?.user.id ?? null, module: "الزكاة والضرائب",
      entity: "zakat_calculations", entity_id: calc?.id ?? null, action,
      before_data: before ?? null, after_data: after ?? null,
      reason: reason ?? null, source: "web",
    }).select('id');
    if (error) toast({ title: tr("نُفذ الإجراء لكن تعذر كتابة سجل التدقيق"), description: error.message, variant: "destructive" });
  }
  const failNoRows = () => toast({
    title: tr("لم يتأثر أي سجل"),
    description: tr("قد يكون السجل لشركة أخرى أو بلا شركة أو خارج صلاحيتك؛ لم يُحفظ شيء."),
    variant: "destructive",
  });
  const openForm = (mode: "edit" | "correction" | "delete", calc: ZakatCalculation) => {
    if (mode !== "correction" && !isEditableDraft(calc)) {
      toast({ title: tr("المدفوع لا يُعدل ولا يُحذف — استخدم تصحيحاً موثقاً"), variant: "destructive" });
      return;
    }
    setForm({
      mode, calc, year: calc.year, capital: calc.capital_amount,
      profits: calc.annual_profits, tax: calc.tax_amount,
      additions: Number(calc.additions_amount) || 0,
      deductions: Number(calc.deductions_amount) || 0,
      hawlStart: calc.hawl_start ?? "", hawlEnd: calc.hawl_end ?? "",
      paySource: "bank", payDebit: "zakat_payable",
      reason: "", simulation: false,
    });
  };

  async function submitForm() {
    if (!form || saving) return;
    const values = { year: form.year, capital_amount: form.capital, annual_profits: form.profits,
      tax_amount: form.tax, additions_amount: form.additions, deductions_amount: form.deductions,
      hawl_start: form.hawlStart || null, hawl_end: form.hawlEnd || null };
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error(tr("يجب تسجيل الدخول أولاً"));
      const company = await fetchCurrentCompany();
      const companyId = (company as { id?: string } | null)?.id ?? null;
      if (form.mode === "save-new") {
        if (!ledgerZakat) throw new Error(tr("تعذر قراءة الدفاتر المرحلة"));
        const rate = zakatRatePercent(hawlDays(values.hawl_start, values.hawl_end));
        const body = newCalculationBody(
          { ...values, year: new Date().getFullYear(), capital_amount: ledgerZakat.equity,
            annual_profits: ledgerZakat.netProfit,
            zakat_amount: zakatAmount(ledgerZakat.equity, ledgerZakat.netProfit,
              form.additions, form.deductions, rate),
            tax_amount: vatFromLedger ?? 0 },
          companyId, session.user.id, form.simulation);
        const { data, error } = await looseDb.from('zakat_calculations').insert(body).select('id');
        if (error) throw new Error(error.message);
        if (!data?.length) { failNoRows(); return; }
        await audit("حفظ مسودة حساب زكاة معلقة", null, null, body,
          form.simulation ? tr("محاكاة موسومة") : tr("تأكيد صريح قبل الحفظ"));
        toast({ title: tr("حُفظت مسودة معلقة"), description: form.simulation ? tr("موسومة محاكاة — ليست إقراراً ولا دفعاً") : undefined });
      } else if (form.mode === "edit" && form.calc) {
        const body = draftUpdateBody(values);
        const { data, error } = await looseDb.from('zakat_calculations')
          .update(body).eq('id', form.calc.id).select('id');
        if (error) throw new Error(error.message);
        if (!data?.length) { failNoRows(); return; }
        await audit("تعديل مسودة زكاة", form.calc, form.calc, body);
        toast({ title: tr("عُدلت المسودة وحُفظ التعديل") });
      } else if (form.mode === "correction" && form.calc) {
        if (!form.reason.trim()) {
          toast({ title: tr("سبب التصحيح الموثق إلزامي"), variant: "destructive" });
          return;
        }
        const body = correctionInsertBody(form.calc, values, form.reason, companyId, session.user.id);
        const { data, error } = await looseDb.from('zakat_calculations').insert(body).select('id');
        if (error) throw new Error(error.message);
        if (!data?.length) { failNoRows(); return; }
        await audit("تصحيح موثق لزكاة", form.calc, form.calc, { ...body, id: data[0].id }, form.reason.trim());
        toast({ title: tr("أُنشئ تصحيح موثق كنسخة جديدة مرتبطة بالأصل") });
      } else if (form.mode === "pay" && form.calc) {
        if (isSimulation(form.calc)) throw new Error(tr("سجل محاكاة لا يُدفع ولا يُرحَّل له قيد"));
        const amount = Number(form.calc.zakat_amount) || 0;
        if (amount <= 0) throw new Error(tr("مبلغ الزكاة صفر؛ لا دفع ولا قيد"));
        const accRes = await (supabase as unknown as { from: (t: string) => { select: (c: string) => Promise<{ data: Account[] | null; error: { message: string } | null }> } })
          .from('chart_of_accounts').select('*');
        if (accRes.error) throw new Error(accRes.error.message);
        const accounts = accRes.data ?? [];
        const debitId = defaultAccount(accounts, form.payDebit);
        const sourceId = defaultAccount(accounts, form.paySource);
        if (!debitId || !sourceId) throw new Error(tr("اربط حساب الزكاة المستحقة/المصروف وحساب البنك/النقدية من خريطة الحسابات قبل الدفع"));
        const journal = await insertJournal(
          `${tr("دفع زكاة")} ${form.calc.year}`, new Date().toISOString().slice(0, 10),
          `zakat-${form.calc.id}`, zakatPaymentLines(amount, debitId, sourceId),
          { idempotencyKey: sourceKey("zakat-payment", form.calc.id) });
        if (!journal.id) throw new Error(journal.error ?? tr("فشل ترحيل قيد دفع الزكاة؛ لم تُعلَّم مدفوعة"));
        const { data, error } = await looseDb.from('zakat_calculations')
          .update({ status: 'paid', payment_date: new Date().toISOString(),
            payment_journal_entry_id: journal.id })
          .eq('id', form.calc.id).select('id');
        if (error || !data?.length) throw new Error(
          `${tr("رُحِّل قيد الدفع لكن تعذر تحديث حالة السجل؛ أعد المحاولة وسيُستخدم القيد نفسه دون تكرار")}: ${error?.message ?? ""}`);
        await audit("دفع زكاة بقيد", form.calc, { status: form.calc.status },
          { status: 'paid', journal_entry_id: journal.id, amount });
        toast({ title: tr("دُفعت الزكاة ورُحِّل قيدها") });
      } else if (form.mode === "delete" && form.calc) {
        const { data, error } = await looseDb.from('zakat_calculations')
          .update({ deleted_at: new Date().toISOString() }).eq('id', form.calc.id).select('id');
        if (error) throw new Error(error.message);
        if (!data?.length) { failNoRows(); return; }
        await audit("حذف ناعم لمسودة زكاة", form.calc, form.calc, { deleted_at: new Date().toISOString() }, form.reason.trim() || undefined);
        toast({ title: tr("حُذفت حذفاً ناعماً — تظهر في تبويب المحذوفات للاستعادة") });
      }
      setForm(null); refreshZakat();
    } catch (e) {
      toast({ title: tr("حدث خطأ"), description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function restoreDraft(calc: ZakatCalculation) {
    const { data, error } = await looseDb.from('zakat_calculations')
      .update({ deleted_at: null }).eq('id', calc.id).select('id');
    if (error) { toast({ title: tr("حدث خطأ"), description: error.message, variant: "destructive" }); return; }
    if (!data?.length) { failNoRows(); return; }
    await audit("استعادة مسودة زكاة محذوفة", calc, { deleted_at: calc.deleted_at }, { deleted_at: null });
    toast({ title: tr("استُعيدت المسودة إلى السجل") }); refreshZakat();
  }


  /* الحساب وحده لا يحفظ شيئاً: يعرض النتيجة، والحفظ مسودة معلقة بتأكيد
     صريح في حوار يبين المبالغ وخيار وسم المحاكاة. */
  const handleCalculateZakat = () => {
    if (!ledgerZakat) {
      toast({ title: tr("بيانات غير مكتملة"), description: ledgerError?.message || tr("تعذر قراءة الدفاتر المرحلة"), variant: "destructive" });
      return;
    }
    toast({
      title: tr("حُسبت الزكاة من الدفاتر — لم يُحفظ شيء بعد"),
      description: `${tr("الوعاء")}: ${ledgerZakat.base.toLocaleString(currentLocale())} · ${tr("الزكاة")}: ${ledgerZakat.zakat.toLocaleString(currentLocale())} ${tr("ريال")}`,
    });
  };
  const openSaveNew = () => {
    if (!ledgerZakat) {
      toast({ title: tr("بيانات غير مكتملة"), description: ledgerError?.message || tr("تعذر قراءة الدفاتر المرحلة"), variant: "destructive" });
      return;
    }
    setForm({ mode: "save-new", year: new Date().getFullYear(), capital: ledgerZakat.equity,
      profits: ledgerZakat.netProfit, tax: vatFromLedger ?? 0,
      additions: 0, deductions: 0, hawlStart: "", hawlEnd: "",
      paySource: "bank", payDebit: "zakat_payable", reason: "", simulation: false });
  };

  // تنزيل تقرير الزكاة كملف نصي
  const handleDownloadReport = (item: ZakatCalculation) => {
    const reportContent = tr("\nتقرير حساب الزكاة والضريبة\n===============================\nالتاريخ: {0}\nالسنة المالية: {1}\n\nمعلومات الشركة:\n--------------\nاسم الشركة: {2}\nالرقم الضريبي: {3}\nالسجل التجاري: {4}\n\nتفاصيل الحساب:\n------------\nرأس المال: {5} ريال\nالأرباح السنوية: {6} ريال\nإجمالي الوعاء الزكوي: {7} ريال\n\nالمستحقات:\n---------\nمبلغ الزكاة: {8} ريال\nضريبة مسجلة في السجل (ليست ضريبة دخل محسوبة هنا): {9} ريال\nملاحظة: لا يُجمع البندان مستحقاً واحداً؛ لكل منهما إقراره وجهته\n\nالحالة: {11}\nتاريخ الدفع: {12}\n    ", new Date().toLocaleDateString(currentLocale()), item.year, (companyInfo as unknown as {name?:string}|null)?.name || tr("غير متوفر"), (companyInfo as unknown as {tax_number?:string}|null)?.tax_number || tr("غير متوفر"), (companyInfo as unknown as {cr_number?:string}|null)?.cr_number || tr("غير متوفر"), item.capital_amount.toLocaleString(currentLocale()), item.annual_profits.toLocaleString(currentLocale()), zakatBase(item.capital_amount, item.annual_profits, Number(item.additions_amount)||0, Number(item.deductions_amount)||0).toLocaleString(currentLocale()), item.zakat_amount.toLocaleString(currentLocale()), item.tax_amount.toLocaleString(currentLocale()), (item.zakat_amount + item.tax_amount).toLocaleString(currentLocale()), item.status === 'paid' ? tr('مدفوع') : item.status === 'overdue' ? tr('متأخر') : tr('معلق'), item.payment_date ? new Date(item.payment_date).toLocaleDateString(currentLocale()) : tr('لم يتم الدفع بعد'));

    const element = document.createElement('a');
    const file = new Blob([reportContent], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = tr("تقرير_زكاة_{0}.txt", item.year);
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);

    toast({
      title: tr("تم تنزيل التقرير"),
      description: tr("تم تنزيل تقرير الزكاة بنجاح"),
    });
  };

  return (
    <>
      <div className="space-y-4">
<PageHeader title={tr("الزكاة والضرائب")} description={tr("حساب وإدارة مستحقات الزكاة وضريبة الدخل")} />
        <Button onClick={openSaveNew}>{tr("إنشاء سجل زكاة")}</Button>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="calculator">
              <Calculator className="h-4 w-4 ms-2" />
              {' '}{tr("حاسبة الزكاة")}{' '}</TabsTrigger>
            <TabsTrigger value="history">
              <FileText className="h-4 w-4 ms-2" />
              {' '}{tr("سجل الحسابات")}{' '}</TabsTrigger>
            <TabsTrigger value="deleted">
              <FileText className="h-4 w-4 ms-2" />
              {' '}{tr("المحذوفات القابلة للاستعادة")}{' '}</TabsTrigger>
            <TabsTrigger value="payments">
              <FileCheck className="h-4 w-4 ms-2" />
              {' '}{tr("المدفوعات")}{' '}</TabsTrigger>
          </TabsList>

          <TabsContent value="calculator">
            <Card className="mb-4">
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">{tr("ضريبة القيمة المضافة من الدفاتر المرحَّلة")}</p>
                <p className="text-xl font-bold">
                  {vatFromLedger == null ? tr("غير متاحة") : `${vatFromLedger.toLocaleString(currentLocale())} ${tr("ريال")}`}
                </p>
                <p className="text-xs text-muted-foreground">{tr("صافي حساب ضريبة القيمة المضافة في القيود المرحَّلة فقط، وتختلف عن تقدير ضريبة الدخل اليدوي أدناه.")}</p>
              </CardContent>
            </Card>
            {/* حاسبة الزكاة */}
            <Card>
              <CardHeader>
                <CardTitle className="text-primary flex items-center gap-2">
                  <Calculator className="h-5 w-5" />
                  {' '}{tr("حساب الزكاة والضرائب")}{' '}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {ledgerError ? (
                    <p className="text-sm text-destructive">{tr("تعذر قراءة الدفاتر المرحلة")}: {ledgerError.message}</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div><p className="text-sm text-muted-foreground">{tr("حقوق الملكية من الدفاتر")}</p>
                        <p className="font-semibold">{(ledgerZakat?.equity ?? 0).toLocaleString(currentLocale())} {tr("ريال")}</p></div>
                      <div><p className="text-sm text-muted-foreground">{tr("صافي ربح الفترة من القيود المرحلة")}</p>
                        <p className="font-semibold">{(ledgerZakat?.netProfit ?? 0).toLocaleString(currentLocale())} {tr("ريال")}</p></div>
                      <div><p className="text-sm text-muted-foreground">{tr("الوعاء الزكوي التقديري")}</p>
                        <p className="font-semibold">{(ledgerZakat?.base ?? 0).toLocaleString(currentLocale())} {tr("ريال")}</p></div>
                      <div><p className="text-sm text-muted-foreground">{tr("مبلغ الزكاة المتوقع (2.5%)")}</p>
                        <p className="font-semibold text-green-600">{(ledgerZakat?.zakat ?? 0).toLocaleString(currentLocale())} {tr("ريال")}</p></div>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">{tr("تقدير أولي من القيود المرحلة فقط: لا يشمل الإضافات والخصومات النظامية (أصول ثابتة واستثمارات ومخصصات وغيرها) ولا يتحقق من الحول، والنسبة 2.5% لحول هجري وتُعدَّل للمدة الأطول عند حفظ المسودة. راجع محاسباً قبل الإقرار.")}</p>

                  <div className="flex flex-wrap gap-2">
                    <Button className="flex items-center gap-2" variant="outline" onClick={handleCalculateZakat}>
                      <Calculator className="h-4 w-4" />
                      {tr("حساب فقط — دون حفظ")}
                    </Button>
                    <Button className="flex items-center gap-2" onClick={openSaveNew}>
                      {tr("حفظ مسودة معلقة…")}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{tr("الحساب لا يحفظ شيئاً. الحفظ يفتح تأكيداً صريحاً بالمبالغ، والسجل المحفوظ مسودة معلقة لا إقرار ولا دفع.")}</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history">
            {/* سجل حسابات الزكاة */}
            <Card>
              <CardHeader>
                <CardTitle className="text-primary flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  {' '}{tr("سجل حسابات الزكاة")}{' '}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableCaption>{tr("قائمة بجميع عمليات حساب الزكاة السابقة")}</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr("السنة")}</TableHead>
                      <TableHead>{tr("رأس المال")}</TableHead>
                      <TableHead>{tr("الأرباح")}</TableHead>
                      <TableHead>{tr("الزكاة")}</TableHead>
                      <TableHead>{tr("الضريبة")}</TableHead>
                      <TableHead>{tr("الحالة")}</TableHead>
                      <TableHead>{tr("التاريخ")}</TableHead>
                      <TableHead>{tr("الإجراءات")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {partitionZakat(zakatHistory ?? []).active.map((calc) => (
                      <TableRow key={calc.id}>
                        <TableCell>{calc.year}
                          {calc.record_status === 'correction' && <Badge variant="outline" className="ms-1">{tr("نسخة تصحيح")}</Badge>}
                          {isSimulation(calc) && <Badge variant="secondary" className="ms-1">{tr("محاكاة")}</Badge>}
                          {calc.correction_reason && <div className="text-xs text-muted-foreground">{tr("سبب التصحيح")}: {calc.correction_reason}</div>}
                        </TableCell>
                        <TableCell>{calc.capital_amount.toLocaleString(currentLocale())}</TableCell>
                        <TableCell>{calc.annual_profits.toLocaleString(currentLocale())}</TableCell>
                        <TableCell className="text-green-600">{calc.zakat_amount.toLocaleString(currentLocale())}</TableCell>
                        <TableCell className="text-blue-600">{calc.tax_amount.toLocaleString(currentLocale())}</TableCell>
                        <TableCell>
                          <span className={`text-xs px-2 py-1 rounded ${
                            calc.status === 'paid' ? 'bg-green-100 text-green-700' :
                            calc.status === 'overdue' ? 'bg-red-100 text-red-700' :
                            'bg-yellow-100 text-yellow-700'
                          }`}>
                            {calc.status === 'paid' ? tr("مدفوع") :
                            calc.status === 'overdue' ? tr("متأخر") : tr("معلق")}
                          </span>
                        </TableCell>
                        <TableCell>{new Date(calc.created_at).toLocaleDateString(currentLocale())}</TableCell>
                        <TableCell>
                          <div className="flex space-x-2 space-x-reverse">
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={() => handleDownloadReport(calc)}
                            >
                              <Download className="h-4 w-4" />
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => openForm("edit", calc)}>{tr("تعديل مسودة")}</Button>
                            <Button variant="outline" size="sm" onClick={() => openForm("delete", calc)}>{tr("حذف ناعم")}</Button>
                            <Button variant="outline" size="sm" onClick={() => openForm("correction", calc)}>{tr("تصحيح موثق")}</Button>
                            {calc.status !== 'paid' && (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="bg-green-50 text-green-600 hover:bg-green-100"
                                onClick={() => setForm({ mode: "pay", calc, year: calc.year,
                                  capital: calc.capital_amount, profits: calc.annual_profits,
                                  tax: calc.tax_amount, additions: Number(calc.additions_amount) || 0,
                                  deductions: Number(calc.deductions_amount) || 0,
                                  hawlStart: calc.hawl_start ?? "", hawlEnd: calc.hawl_end ?? "",
                                  paySource: "bank", payDebit: "zakat_payable",
                                  reason: "", simulation: false })}
                              >
                                {' '}{tr("تم الدفع")}{' '}</Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!partitionZakat(zakatHistory ?? []).active.length && (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-6">
                          {' '}{tr("لا توجد حسابات زكاة سابقة")}{' '}</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="deleted">
            <Card>
              <CardHeader><CardTitle className="text-primary">{tr("مسودات محذوفة حذفاً ناعماً")}</CardTitle></CardHeader>
              <CardContent>
                {partitionZakat(zakatHistory ?? []).deleted.length === 0
                  ? <p className="text-sm text-muted-foreground">{tr("لا محذوفات — الحذف الناعم يخفي المسودة من السجل ويبقيها هنا للاستعادة.")}</p>
                  : (
                  <Table><TableHeader><TableRow>
                    <TableHead>{tr("السنة")}</TableHead><TableHead>{tr("الزكاة")}</TableHead>
                    <TableHead>{tr("الحالة")}</TableHead><TableHead>{tr("حُذفت في")}</TableHead>
                    <TableHead>{tr("الإجراءات")}</TableHead>
                  </TableRow></TableHeader><TableBody>
                    {partitionZakat(zakatHistory ?? []).deleted.map((calc) => (
                      <TableRow key={calc.id}>
                        <TableCell>{calc.year}</TableCell>
                        <TableCell>{calc.zakat_amount.toLocaleString(currentLocale())}</TableCell>
                        <TableCell>{calc.status === 'paid' ? tr("مدفوع") : tr("معلق")}</TableCell>
                        <TableCell>{calc.deleted_at ? new Date(calc.deleted_at).toLocaleDateString(currentLocale()) : '-'}</TableCell>
                        <TableCell><Button variant="outline" size="sm" onClick={() => restoreDraft(calc)}>{tr("استعادة")}</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody></Table>)}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="payments">
            {/* سجل المدفوعات */}
            <Card>
              <CardHeader>
                <CardTitle className="text-primary flex items-center gap-2">
                  <FileCheck className="h-5 w-5" />
                  {' '}{tr("سجل مدفوعات الزكاة")}{' '}</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableCaption>{tr("سجل مدفوعات الزكاة والضرائب المسددة")}</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr("السنة")}</TableHead>
                      <TableHead>{tr("إجمالي المبلغ")}</TableHead>
                      <TableHead>{tr("الزكاة")}</TableHead>
                      <TableHead>{tr("الضريبة")}</TableHead>
                      <TableHead>{tr("تاريخ الدفع")}</TableHead>
                      <TableHead>{tr("الإجراءات")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {partitionZakat(zakatPayments ?? []).active.map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell>{payment.year}</TableCell>
                        <TableCell>{(payment.zakat_amount + payment.tax_amount).toLocaleString(currentLocale())} {' '}{tr("ريال")}</TableCell>
                        <TableCell>{payment.zakat_amount.toLocaleString(currentLocale())} {' '}{tr("ريال")}</TableCell>
                        <TableCell>{payment.tax_amount.toLocaleString(currentLocale())} {' '}{tr("ريال")}</TableCell>
                        <TableCell>{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(currentLocale()) : '-'}</TableCell>
                        <TableCell>
                          <Button 
                            variant="outline" 
                            size="sm"
                            onClick={() => handleDownloadReport(payment)}
                          >
                            <Download className="h-4 w-4 ms-2" />
                            {' '}{tr("التقرير")}{' '}</Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!zakatPayments?.length && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-6">
                          {' '}{tr("لا توجد مدفوعات مسجلة")}{' '}</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form?.mode === "edit" ? tr("تعديل مسودة زكاة")
                : form?.mode === "correction" ? tr("تصحيح موثق — نسخة جديدة مرتبطة بالأصل")
                : form?.mode === "pay" ? tr("دفع الزكاة بقيد محاسبي")
                : form?.mode === "delete" ? tr("حذف ناعم قابل للاستعادة")
                : tr("تأكيد حفظ مسودة معلقة")}
            </DialogTitle>
            <DialogDescription>
              {form?.mode === "correction" ? tr("الأصل لا يُعدل؛ تُنشأ نسخة معلقة جديدة مرتبطة به مع سبب إلزامي، ويُسجل الإجراء في سجل التدقيق.")
                : form?.mode === "delete" ? tr("تختفي المسودة من السجل وتبقى في تبويب المحذوفات للاستعادة، ويُسجل الحذف في سجل التدقيق.")
                : form?.mode === "pay" ? tr("سيُرحَّل قيد دفع (مدين زكاة مستحقة أو مصروف، دائن بنك أو نقدية) ثم تُعلَّم مدفوعة؛ إن فشل القيد لا تتغير الحالة. هذا تسجيل داخلي لا سداد عبر بوابة الهيئة.")
                : form?.mode === "save-new" ? tr("سيُحفظ سجل معلق بهذه المبالغ من الدفاتر المرحلة. هذا ليس إقراراً ولا دفعاً.")
                : tr("تعديل المسودة المعلقة فقط؛ الزكاة تُعاد حسابها من الوعاء بعد الإضافات والخصومات وبنسبة الحول، ويُسجل قبل/بعد في سجل التدقيق.")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              {form.mode !== "delete" && form.mode !== "save-new" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label>{tr("السنة")}</Label>
                    <Input type="number" value={form.year} onChange={(e) => setForm({ ...form, year: Number(e.target.value) || 0 })} /></div>
                  <div className="space-y-1"><Label>{tr("رأس المال / حقوق الملكية")}</Label>
                    <Input type="number" value={form.capital} onChange={(e) => setForm({ ...form, capital: Number(e.target.value) || 0 })} /></div>
                  <div className="space-y-1"><Label>{tr("الأرباح السنوية")}</Label>
                    <Input type="number" value={form.profits} onChange={(e) => setForm({ ...form, profits: Number(e.target.value) || 0 })} /></div>
                  <div className="space-y-1"><Label>{tr("الضريبة")}</Label>
                    <Input type="number" value={form.tax} onChange={(e) => setForm({ ...form, tax: Number(e.target.value) || 0 })} /></div>
                </div>
              )}
              {(form.mode === "edit" || form.mode === "correction" || form.mode === "save-new") && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label>{tr("إضافات نظامية للوعاء")}</Label>
                    <Input type="number" min="0" value={form.additions} onChange={(e) => setForm({ ...form, additions: Number(e.target.value) || 0 })} /></div>
                  <div className="space-y-1"><Label>{tr("خصومات نظامية من الوعاء")}</Label>
                    <Input type="number" min="0" value={form.deductions} onChange={(e) => setForm({ ...form, deductions: Number(e.target.value) || 0 })} /></div>
                  <div className="space-y-1"><Label>{tr("بداية الحول")}</Label>
                    <Input type="date" dir="ltr" value={form.hawlStart} onChange={(e) => setForm({ ...form, hawlStart: e.target.value })} /></div>
                  <div className="space-y-1"><Label>{tr("نهاية الحول")}</Label>
                    <Input type="date" dir="ltr" value={form.hawlEnd} onChange={(e) => setForm({ ...form, hawlEnd: e.target.value })} /></div>
                  <p className="col-span-2 text-xs text-muted-foreground">
                    {tr("الإضافات والخصومات يحددها المحاسب من القوائم (الدفاتر وحدها لا تعرفها). النسبة")}:{" "}
                    <b dir="ltr">{zakatRatePercent(hawlDays(form.hawlStart, form.hawlEnd))}%</b>
                    {hawlWarning(form.hawlStart, form.hawlEnd) && <> — {tr(hawlWarning(form.hawlStart, form.hawlEnd)!, hawlDays(form.hawlStart, form.hawlEnd) ?? 0)}</>}
                  </p>
                </div>
              )}
              {form.mode === "pay" && form.calc && (
                <div className="space-y-3 text-sm">
                  <p>{tr("مبلغ الزكاة")}: <b dir="ltr">{Number(form.calc.zakat_amount).toLocaleString(currentLocale())}</b> {tr("ريال")}</p>
                  <div className="space-y-1"><Label>{tr("الجانب المدين")}</Label>
                    <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={form.payDebit} onChange={(e) => setForm({ ...form, payDebit: e.target.value as typeof form.payDebit })}>
                      <option value="zakat_payable">{tr("تسوية زكاة مستحقة (إن سبق استحقاقها بقيد)")}</option>
                      <option value="other_expense">{tr("مصروف (إن لم يسبق استحقاق)")}</option>
                    </select></div>
                  <div className="space-y-1"><Label>{tr("مصدر الدفع")}</Label>
                    <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={form.paySource} onChange={(e) => setForm({ ...form, paySource: e.target.value as typeof form.paySource })}>
                      <option value="bank">{tr("البنك")}</option>
                      <option value="cash">{tr("النقدية بالخزنة")}</option>
                    </select></div>
                </div>
              )}
              {form.mode === "save-new" && ledgerZakat && (
                <div className="space-y-1 text-sm">
                  <p>{tr("حقوق الملكية من الدفاتر")}: <b dir="ltr">{ledgerZakat.equity.toLocaleString(currentLocale())}</b></p>
                  <p>{tr("صافي ربح الفترة من القيود المرحلة")}: <b dir="ltr">{ledgerZakat.netProfit.toLocaleString(currentLocale())}</b></p>
                  <p>{tr("الوعاء بعد الإضافات والخصومات")}: <b dir="ltr">{zakatBase(ledgerZakat.equity, ledgerZakat.netProfit, form.additions, form.deductions).toLocaleString(currentLocale())}</b></p>
                  <p>{tr("مبلغ الزكاة المتوقع")}: <b dir="ltr">{zakatAmount(ledgerZakat.equity, ledgerZakat.netProfit, form.additions, form.deductions, zakatRatePercent(hawlDays(form.hawlStart, form.hawlEnd))).toLocaleString(currentLocale())}</b> {tr("ريال")}</p>
                  <label className="flex items-center gap-2 pt-1">
                    <input type="checkbox" checked={form.simulation}
                      onChange={(e) => setForm({ ...form, simulation: e.target.checked })} />
                    {tr("وسم السجل محاكاة — ليست إقراراً ولا دفعاً")}
                  </label>
                </div>
              )}
              {(form.mode === "edit" || form.mode === "correction") && (
                <p className="text-sm">{tr("الزكاة بعد التعديل")}: <b dir="ltr">{zakatAmount(form.capital, form.profits, form.additions, form.deductions, zakatRatePercent(hawlDays(form.hawlStart, form.hawlEnd))).toLocaleString(currentLocale())}</b> {tr("ريال")}</p>
              )}
              {(form.mode === "correction" || form.mode === "delete") && (
                <div className="space-y-1">
                  <Label>{form.mode === "correction" ? tr("سبب التصحيح الموثق (إلزامي)") : tr("سبب الحذف (اختياري)")}</Label>
                  <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}
                    placeholder={tr("اكتب السبب كما سيظهر في سجل التدقيق")} />
                </div>
              )}
              <div className="flex gap-2">
                <Button disabled={saving || (form.mode === "correction" && !form.reason.trim())} onClick={submitForm}>
                  {saving ? tr("جاري الحفظ...") : form.mode === "delete" ? tr("تأكيد الحذف الناعم")
                    : form.mode === "pay" ? tr("ترحيل قيد الدفع وتعليمها مدفوعة")
                    : form.mode === "correction" ? tr("إنشاء نسخة التصحيح")
                    : form.mode === "save-new" ? tr("تأكيد الحفظ مسودة معلقة") : tr("حفظ تعديل المسودة")}
                </Button>
                <Button variant="outline" onClick={() => setForm(null)}>{tr("إلغاء")}</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
