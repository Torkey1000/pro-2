import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Calculator, FileText, Download, FileCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type ZakatCalculation = Database["public"]["Tables"]["zakat_calculations"]["Row"];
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
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { zakatFromLedger } from "@/components/finance/calc";

export default function ZakatPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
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
      return data;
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
      return data;
    }
  });

  // إضافة حساب زكاة جديد
  const addZakatCalculation = useMutation({
    mutationFn: async (values: { 
      capitalAmount: number;
      annualProfits: number;
      zakatAmount: number;
      taxAmount: number;
    }) => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error(tr("يجب تسجيل الدخول أولاً"));

      const company = await fetchCurrentCompany();
      const { data, error } = await supabase
        .from('zakat_calculations')
        .insert([{
          company_id: (company as { id?: string } | null)?.id ?? null,
          user_id: session.user.id,
          year: new Date().getFullYear(),
          capital_amount: values.capitalAmount,
          annual_profits: values.annualProfits,
          zakat_amount: values.zakatAmount,
          tax_amount: values.taxAmount,
          status: 'pending'
        }])
        .select();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zakat_calculations'] });
      toast({
        title: tr("تم حساب الزكاة بنجاح"),
        description: tr("تم حفظ نتائج الحساب في السجل"),
      });
      setLoading(false);
    },
    onError: (error: Error) => {
      toast({
        title: tr("حدث خطأ"),
        description: error.message || tr("لم نتمكن من حساب الزكاة. الرجاء المحاولة مرة أخرى."),
        variant: "destructive",
      });
      setLoading(false);
    }
  });

  // تحديث حالة دفع الزكاة
  const updateZakatStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const paymentData = status === 'paid' 
        ? { status, payment_date: new Date().toISOString() }
        : { status };
        
      const { data, error } = await supabase
        .from('zakat_calculations')
        .update(paymentData)
        .eq('id', id)
        .select();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zakat_calculations'] });
      queryClient.invalidateQueries({ queryKey: ['zakat_payments'] });
      toast({
        title: tr("تم تحديث الحالة"),
        description: tr("تم تحديث حالة دفع الزكاة بنجاح"),
      });
    },
    onError: (error: Error) => {
      toast({
        title: tr("حدث خطأ"),
        description: error.message || tr("لم نتمكن من تحديث الحالة. الرجاء المحاولة مرة أخرى."),
        variant: "destructive",
      });
    }
  });

  /* CRUD موثق: المسودة تُعدل وتُحذف حذفاً ناعماً، والمقدم/المدفوع لا يُمحى:
     تصحيح بنسخة جديدة مرتبطة بالأصل مع سبب إلزامي. */
  const looseDb = supabase as unknown as { from: (t: string) => {
    update: (v: Record<string, unknown>) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> };
    insert: (v: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
  } };
  const refreshZakat = () => {
    queryClient.invalidateQueries({ queryKey: ['zakat_calculations'] });
    queryClient.invalidateQueries({ queryKey: ['zakat_payments'] });
  };
  const editDraft = async (calc: ZakatCalculation) => {
    if (calc.status === 'paid') { toast({ title: tr("المدفوع لا يُعدل — استخدم تصحيحاً موثقاً"), variant: "destructive" }); return; }
    const capital = window.prompt(tr("رأس المال"), String(calc.capital_amount));
    if (capital === null) return;
    const profits = window.prompt(tr("الأرباح السنوية"), String(calc.annual_profits));
    if (profits === null) return;
    const cap = Number(capital) || 0, prof = Number(profits) || 0;
    const { error } = await looseDb.from('zakat_calculations').update({
      capital_amount: cap, annual_profits: prof,
      zakat_amount: Math.round(Math.max(0, cap + prof) * 0.025 * 100) / 100,
    }).eq('id', calc.id);
    if (error) { toast({ title: tr("حدث خطأ"), description: error.message, variant: "destructive" }); return; }
    toast({ title: tr("عُدلت المسودة") }); refreshZakat();
  };
  const softDeleteDraft = async (calc: ZakatCalculation) => {
    if (calc.status === 'paid') { toast({ title: tr("المدفوع لا يُحذف — استخدم تصحيحاً موثقاً"), variant: "destructive" }); return; }
    if (!window.confirm(tr("حذف ناعم قابل للاستعادة لهذه المسودة؟"))) return;
    const { error } = await looseDb.from('zakat_calculations')
      .update({ deleted_at: new Date().toISOString() }).eq('id', calc.id);
    if (error && /column|schema/i.test(error.message)) {
      toast({ title: tr("الحذف الناعم بعد تطبيق هجرة الحوكمة"), variant: "destructive" }); return;
    }
    if (error) { toast({ title: tr("حدث خطأ"), description: error.message, variant: "destructive" }); return; }
    toast({ title: tr("حُذفت المسودة حذفاً ناعماً") }); refreshZakat();
  };
  const correction = async (calc: ZakatCalculation) => {
    const reason = window.prompt(tr("سبب التصحيح الموثق (إلزامي)"));
    if (!reason?.trim()) return;
    const { data: { session } } = await supabase.auth.getSession();
    const company = await fetchCurrentCompany();
    const { error } = await looseDb.from('zakat_calculations').insert({
      company_id: (company as { id?: string } | null)?.id ?? null,
      user_id: session?.user.id, year: calc.year,
      capital_amount: calc.capital_amount, annual_profits: calc.annual_profits,
      zakat_amount: calc.zakat_amount, tax_amount: calc.tax_amount,
      status: 'pending', record_status: 'correction',
      correction_of: calc.id, correction_reason: reason,
    });
    if (error) { toast({ title: tr("حدث خطأ"), description: error.message, variant: "destructive" }); return; }
    toast({ title: tr("أُنشئ تصحيح موثق كنسخة جديدة") }); refreshZakat();
  };

  const handleCalculateZakat = async () => {
    if (!ledgerZakat) {
      toast({ title: tr("بيانات غير مكتملة"), description: ledgerError?.message || tr("تعذر قراءة الدفاتر المرحلة"), variant: "destructive" });
      return;
    }
    setLoading(true);
    addZakatCalculation.mutate({
      capitalAmount: ledgerZakat.equity,
      annualProfits: ledgerZakat.netProfit,
      zakatAmount: ledgerZakat.zakat,
      taxAmount: vatFromLedger ?? 0,
    });
  };

  // تنزيل تقرير الزكاة كملف نصي
  const handleDownloadReport = (item: ZakatCalculation) => {
    const reportContent = tr("\nتقرير حساب الزكاة والضريبة\n===============================\nالتاريخ: {0}\nالسنة المالية: {1}\n\nمعلومات الشركة:\n--------------\nاسم الشركة: {2}\nالرقم الضريبي: {3}\nالسجل التجاري: {4}\n\nتفاصيل الحساب:\n------------\nرأس المال: {5} ريال\nالأرباح السنوية: {6} ريال\nإجمالي الوعاء الزكوي: {7} ريال\n\nالمستحقات:\n---------\nمبلغ الزكاة (2.5%): {8} ريال\nضريبة الدخل (15% من الأرباح): {9} ريال\nالإجمالي المستحق: {10} ريال\n\nالحالة: {11}\nتاريخ الدفع: {12}\n    ", new Date().toLocaleDateString(currentLocale()), item.year, (companyInfo as unknown as {name?:string}|null)?.name || tr("غير متوفر"), (companyInfo as unknown as {tax_number?:string}|null)?.tax_number || tr("غير متوفر"), (companyInfo as unknown as {cr_number?:string}|null)?.cr_number || tr("غير متوفر"), item.capital_amount.toLocaleString(currentLocale()), item.annual_profits.toLocaleString(currentLocale()), (item.capital_amount + item.annual_profits).toLocaleString(currentLocale()), item.zakat_amount.toLocaleString(currentLocale()), item.tax_amount.toLocaleString(currentLocale()), (item.zakat_amount + item.tax_amount).toLocaleString(currentLocale()), item.status === 'paid' ? tr('مدفوع') : item.status === 'overdue' ? tr('متأخر') : tr('معلق'), item.payment_date ? new Date(item.payment_date).toLocaleDateString(currentLocale()) : tr('لم يتم الدفع بعد'));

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

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="calculator">
              <Calculator className="h-4 w-4 ms-2" />
              {' '}{tr("حاسبة الزكاة")}{' '}</TabsTrigger>
            <TabsTrigger value="history">
              <FileText className="h-4 w-4 ms-2" />
              {' '}{tr("سجل الحسابات")}{' '}</TabsTrigger>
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
                  <p className="text-xs text-muted-foreground">{tr("تقدير من القيود المرحلة فقط قبل خصومات الأصول الثابتة والتسويات النظامية، ويحتاج مراجعة محاسب قبل الإقرار.")}</p>

                  <Button 
                    className="w-full flex items-center gap-2"
                    onClick={handleCalculateZakat}
                    disabled={loading}
                  >
                    <Calculator className="h-4 w-4" />
                    {loading ? tr("جاري الحساب...") : tr("حساب الزكاة والضرائب")}
                  </Button>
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
                    {zakatHistory?.filter((c) => !(c as unknown as { deleted_at?: string }).deleted_at).map((calc) => (
                      <TableRow key={calc.id}>
                        <TableCell>{calc.year}</TableCell>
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
                            <Button variant="outline" size="sm" onClick={() => editDraft(calc)}>{tr("تعديل مسودة")}</Button>
                            <Button variant="outline" size="sm" onClick={() => softDeleteDraft(calc)}>{tr("حذف ناعم")}</Button>
                            <Button variant="outline" size="sm" onClick={() => correction(calc)}>{tr("تصحيح موثق")}</Button>
                            {calc.status !== 'paid' && (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="bg-green-50 text-green-600 hover:bg-green-100"
                                onClick={() => updateZakatStatus.mutate({ id: calc.id, status: 'paid' })}
                              >
                                {' '}{tr("تم الدفع")}{' '}</Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!zakatHistory?.length && (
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
                    {zakatPayments?.map((payment) => (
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
    </>
  );
}
