import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { db, fmt, insertJournal, isMissingTable, num, str, type Row } from "@/lib/ops";
import { defaultAccount, defaultAccountOf, selectorOptions, selectorOptionsByType, sourceKey, type AccountRole } from "@/lib/accountRoles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Account } from "../accounting/ledger/calc";
import {
  assetTotals, depreciationForMonth, depreciationJournalLines, depreciationSchedule,
  disposalJournalLines, disposalResult, purchaseJournalLines, validateAsset,
  type DepreciationMethod, type FixedAssetInput,
} from "./calc";

const STATUS_LABEL: Record<string, string> = {
  active: "نشط", disposed: "مستبعد بيعاً", scrapped: "متلف",
  fully_depreciated: "مهلك كاملاً",
};
const METHOD_LABEL: Record<string, string> = {
  straight_line: "قسط ثابت", declining_balance: "قسط متناقص",
};

const toInput = (r: Row): FixedAssetInput => ({
  cost: num(r.cost), salvageValue: num(r.salvage_value),
  usefulLifeYears: num(r.useful_life_years),
  method: (str(r.depreciation_method) || "straight_line") as DepreciationMethod,
  decliningRatePercent: num(r.declining_rate_percent) || undefined,
  acquisitionDate: str(r.acquisition_date),
});

export default function Assets() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [assets, setAssets] = useState<Row[]>([]);
  const [depEntries, setDepEntries] = useState<Row[]>([]);
  const [disposals, setDisposals] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [company, setCompany] = useState<Row | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const [code, setCode] = useState(""); const [name, setName] = useState("");
  const [category, setCategory] = useState(""); const [location, setLocation] = useState("");
  const [supplier, setSupplier] = useState("");
  const [acqDate, setAcqDate] = useState(today);
  const [cost, setCost] = useState(0); const [vat, setVat] = useState(0);
  const [salvage, setSalvage] = useState(0); const [life, setLife] = useState(5);
  const [method, setMethod] = useState<DepreciationMethod>("straight_line");
  const [rate, setRate] = useState(0);
  const [postPurchase, setPostPurchase] = useState(true);
  const [assetAcc, setAssetAcc] = useState(""); const [accumAcc, setAccumAcc] = useState("");
  const [expenseAcc, setExpenseAcc] = useState(""); const [payableAcc, setPayableAcc] = useState("");
  const [vatAcc, setVatAcc] = useState("");
  const [gainAcc, setGainAcc] = useState(""); const [lossAcc, setLossAcc] = useState("");
  const [cashAcc, setCashAcc] = useState("");

  const [selectedId, setSelectedId] = useState("");
  const now = new Date();
  const [depYear, setDepYear] = useState(now.getFullYear());
  const [depMonth, setDepMonth] = useState(now.getMonth() + 1);

  const [dispAssetId, setDispAssetId] = useState("");
  const [dispType, setDispType] = useState<"sale" | "scrap">("sale");
  const [dispDate, setDispDate] = useState(today);
  const [proceeds, setProceeds] = useState(0);
  const [buyer, setBuyer] = useState(""); const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const q = (t: string, c = "created_at") => db.from(t).select("*").order(c, { ascending: true });
    const [as, dep, dis, acc, comp] = await Promise.all([
      q("fixed_assets", "asset_code"), q("depreciation_entries", "period_year"),
      q("asset_disposals", "disposal_date"),
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      fetchCurrentCompany(),
    ]);
    if (as.error) {
      setMissing(isMissingTable(as.error));
      setError(isMissingTable(as.error) ? null : as.error.message);
    } else {
      setMissing(false); setError(null);
      setAssets(as.data ?? []); setDepEntries(dep.data ?? []); setDisposals(dis.data ?? []);
    }
    if (!acc.error) setAccounts((acc.data as unknown as Account[]) ?? []);
    setCompany(comp);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accounts.length) return;
    setAssetAcc((v) => v || defaultAccount(accounts, "fixed_assets"));
    setAccumAcc((v) => v || defaultAccount(accounts, "accumulated_depreciation"));
    setExpenseAcc((v) => v || defaultAccount(accounts, "depreciation_expense"));
    setPayableAcc((v) => v || defaultAccount(accounts, "payables"));
    setVatAcc((v) => v || defaultAccount(accounts, "vat_input"));
    setGainAcc((v) => v || defaultAccount(accounts, "gain_disposal"));
    setLossAcc((v) => v || defaultAccount(accounts, "loss_disposal"));
    setCashAcc((v) => v || defaultAccountOf(accounts, ["cash", "bank"]));
  }, [accounts]);

  const totals = useMemo(() => assetTotals(assets.map((a) => ({
    cost: num(a.cost), accumulated_depreciation: num(a.accumulated_depreciation),
    status: str(a.status),
  }))), [assets]);
  const selected = assets.find((a) => str(a.id) === selectedId);
  const schedule = useMemo(
    () => (selected ? depreciationSchedule(toInput(selected)) : []), [selected]);
  const dispAsset = assets.find((a) => str(a.id) === dispAssetId);
  const dispPreview = dispAsset
    ? disposalResult(toInput(dispAsset), num(dispAsset.accumulated_depreciation),
        dispType === "scrap" ? 0 : proceeds)
    : null;

  const accountSelect = (label: string, value: string, set: (v: string) => void, role: AccountRole) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <select className="h-10 w-full rounded-md border bg-background px-2" value={value}
        onChange={(e) => set(e.target.value)}>
        <option value="">{tr("اختر الحساب…")}</option>
        {(role === "payables"
          ? selectorOptionsByType(accounts, ["liability", "asset"])
          : selectorOptions(accounts, role)).map((a) => (
          <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>))}
      </select></div>
  );
  const textField = (label: string, value: string, set: (v: string) => void) => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <Input value={value} onChange={(e) => set(e.target.value)} /></div>
  );
  const numField = (label: string, value: number, set: (n: number) => void, step = "0.01") => (
    <div className="space-y-1"><Label>{tr(label)}</Label>
      <Input type="number" step={step} value={value}
        onChange={(e) => set(Number(e.target.value) || 0)} /></div>
  );

  async function createAsset() {
    const input: FixedAssetInput & { name: string } = {
      name, cost, salvageValue: salvage, usefulLifeYears: life, method,
      decliningRatePercent: method === "declining_balance" && rate > 0 ? rate : undefined,
      acquisitionDate: acqDate,
    };
    const errors = validateAsset(input);
    if (!code.trim()) errors.unshift(tr("اكتب رمز الأصل"));
    if (postPurchase && (!assetAcc || !payableAcc || (vat > 0 && !vatAcc)))
      errors.push(tr("اختر حسابات الأصل والمورد أو البنك وضريبة المدخلات قبل ترحيل قيد الشراء"));
    if (errors.length) {
      toast({ title: tr("لا يمكن حفظ الأصل"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    const res = await db.from("fixed_assets").insert({
      company_id: company?.id ?? null, asset_code: code.trim(), name: name.trim(),
      category: category.trim(), location: location.trim() || null,
      supplier_name: supplier.trim() || null, acquisition_date: acqDate,
      cost, vat_amount: vat, salvage_value: salvage, useful_life_years: life,
      depreciation_method: method,
      declining_rate_percent: input.decliningRatePercent ?? null,
      asset_account_id: assetAcc || null, accumulated_account_id: accumAcc || null,
      expense_account_id: expenseAcc || null, payable_account_id: payableAcc || null,
      created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (res.error || !res.data) {
      setSaving(false);
      toast({ title: tr("فشل حفظ الأصل"), description: res.error?.message, variant: "destructive" });
      return;
    }
    if (postPurchase) {
      const journal = await insertJournal(
        `${tr("شراء أصل ثابت")} ${code.trim()} — ${name.trim()}`, acqDate, code.trim(),
        purchaseJournalLines(cost, vat, {
          asset: assetAcc, accumulated: accumAcc, expense: expenseAcc,
          payableOrCash: payableAcc, vatInput: vatAcc,
        }), { idempotencyKey: sourceKey("asset-purchase", str(res.data.id)) });
      if (journal.id) {
        await db.from("fixed_assets")
          .update({ purchase_journal_entry_id: journal.id }).eq("id", str(res.data.id));
        toast({ title: tr("حُفظ الأصل ورُحِّل قيد الشراء") });
      } else {
        toast({ title: tr("حُفظ الأصل وفشل قيد الشراء"), description: journal.error ? tr(journal.error) : undefined, variant: "destructive" });
      }
    } else {
      toast({ title: tr("حُفظ الأصل دون قيد شراء") });
    }
    setSaving(false); setCode(""); setName("");
    await load();
  }

  /** ترحيل إهلاك شهر لكل الأصول النشطة التي لم تُهلَك فيه بعد، قيداً لكل أصل. */
  async function runDepreciation() {
    if (!expenseAcc || !accumAcc) {
      toast({ title: tr("اختر حسابي مصروف الإهلاك ومجمع الإهلاك"), variant: "destructive" });
      return;
    }
    const periodEnd = new Date(depYear, depMonth, 0).toISOString().slice(0, 10);
    const done = new Set(depEntries
      .filter((d) => num(d.period_year) === depYear && num(d.period_month) === depMonth)
      .map((d) => str(d.asset_id)));
    const due = assets.filter((a) => str(a.status) === "active" && !done.has(str(a.id)))
      .map((a) => ({ asset: a, amount: depreciationForMonth(toInput(a), depYear, depMonth) }))
      .filter((x) => x.amount > 0);
    if (!due.length) {
      toast({ title: tr("لا إهلاك مستحقاً في هذا الشهر أو سبق ترحيله كله") });
      return;
    }
    setSaving(true);
    const { data: auth } = await db.auth.getUser();
    let posted = 0; let failed = "";
    for (const { asset, amount } of due) {
      const journal = await insertJournal(
        `${tr("إهلاك")} ${str(asset.asset_code)} — ${str(asset.name)} ${depYear}/${depMonth}`,
        periodEnd, str(asset.asset_code),
        depreciationJournalLines(amount, {
          asset: str(asset.asset_account_id) || assetAcc,
          accumulated: str(asset.accumulated_account_id) || accumAcc,
          expense: str(asset.expense_account_id) || expenseAcc,
          payableOrCash: payableAcc,
        }), { idempotencyKey: sourceKey(`depreciation-${depYear}-${depMonth}`, str(asset.id)) });
      if (!journal.id) { failed = journal.error ?? ""; break; }
      const accumulatedAfter = Math.round((num(asset.accumulated_depreciation) + amount) * 100) / 100;
      const ins = await db.from("depreciation_entries").insert({
        company_id: company?.id ?? null, asset_id: str(asset.id),
        period_year: depYear, period_month: depMonth, amount,
        accumulated_after: accumulatedAfter,
        book_value_after: Math.round((num(asset.cost) - accumulatedAfter) * 100) / 100,
        journal_entry_id: journal.id, created_by: auth.user?.id ?? null,
      });
      if (ins.error) { failed = ins.error.message; break; }
      const fully = accumulatedAfter >= num(asset.cost) - num(asset.salvage_value) - 0.005;
      await db.from("fixed_assets").update({
        accumulated_depreciation: accumulatedAfter,
        status: fully ? "fully_depreciated" : "active",
        updated_at: new Date().toISOString(),
      }).eq("id", str(asset.id));
      posted += 1;
    }
    setSaving(false);
    if (failed) {
      toast({ title: tr("توقف ترحيل الإهلاك بعد {0} أصل", posted), description: failed, variant: "destructive" });
    } else {
      toast({ title: tr("رُحِّل إهلاك {0} أصل لشهر {1}/{2}", posted, depMonth, depYear) });
    }
    await load();
  }

  async function disposeAsset() {
    if (!dispAsset || !dispPreview) {
      toast({ title: tr("اختر الأصل المراد استبعاده"), variant: "destructive" }); return;
    }
    if (str(dispAsset.status) !== "active" && str(dispAsset.status) !== "fully_depreciated") {
      toast({ title: tr("هذا الأصل مستبعد أصلاً"), variant: "destructive" }); return;
    }
    const aAsset = str(dispAsset.asset_account_id) || assetAcc;
    const aAccum = str(dispAsset.accumulated_account_id) || accumAcc;
    if (!aAsset || !aAccum || (dispPreview.proceeds > 0 && !cashAcc)
      || (dispPreview.gainLoss > 0 && !gainAcc) || (dispPreview.gainLoss < 0 && !lossAcc)) {
      toast({ title: tr("اختر حسابات الأصل والمجمع والنقدية والربح أو الخسارة"), variant: "destructive" });
      return;
    }
    setSaving(true);
    const journal = await insertJournal(
      `${dispType === "sale" ? tr("بيع أصل ثابت") : tr("إتلاف أصل ثابت")} ${str(dispAsset.asset_code)} — ${str(dispAsset.name)}`,
      dispDate, str(dispAsset.asset_code),
      disposalJournalLines(num(dispAsset.cost), dispPreview, {
        asset: aAsset, accumulated: aAccum, expense: expenseAcc,
        payableOrCash: cashAcc, gain: gainAcc, loss: lossAcc,
      }), { idempotencyKey: sourceKey("asset-disposal", str(dispAsset.id)) });
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل قيد الاستبعاد"), description: journal.error ? tr(journal.error) : undefined, variant: "destructive" });
      return;
    }
    const { data: auth } = await db.auth.getUser();
    const ins = await db.from("asset_disposals").insert({
      company_id: company?.id ?? null, asset_id: str(dispAsset.id),
      disposal_type: dispType, disposal_date: dispDate,
      proceeds: dispPreview.proceeds,
      accumulated_at_disposal: dispPreview.accumulated,
      book_value: dispPreview.bookValue, gain_loss: dispPreview.gainLoss,
      buyer_name: dispType === "sale" ? buyer.trim() || null : null,
      reason: reason.trim() || null, cash_account_id: cashAcc || null,
      gain_account_id: gainAcc || null, loss_account_id: lossAcc || null,
      journal_entry_id: journal.id, created_by: auth.user?.id ?? null,
    });
    if (ins.error) {
      setSaving(false);
      toast({ title: tr("رُحِّل القيد وفشل حفظ سجل الاستبعاد"), description: ins.error.message, variant: "destructive" });
      await load(); return;
    }
    await db.from("fixed_assets").update({
      status: dispType === "sale" ? "disposed" : "scrapped",
      updated_at: new Date().toISOString(),
    }).eq("id", str(dispAsset.id));
    setSaving(false);
    toast({ title: dispPreview.gainLoss >= 0
      ? tr("استُبعد الأصل بربح {0}", fmt(dispPreview.gainLoss))
      : tr("استُبعد الأصل بخسارة {0}", fmt(-dispPreview.gainLoss)) });
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;
  if (missing) return (
    <Alert>
      <AlertTitle>{tr("جداول الأصول غير موجودة بعد")}</AlertTitle>
      <AlertDescription>
        {tr("طبّق هجرة مرحلة الأصول 5 على قاعدة البيانات ثم أعد تحميل الصفحة.")}
        {" "}<span dir="ltr">20261226120000_fixed_assets_phase5.sql</span>
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );
  if (error) return (
    <Alert variant="destructive">
      <AlertTitle>{tr("تعذر تحميل الأصول")}</AlertTitle>
      <AlertDescription>{error}
        <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
      </AlertDescription>
    </Alert>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [tr("أصول نشطة"), fmt(totals.activeCount)],
          [tr("إجمالي التكلفة"), fmt(totals.totalCost)],
          [tr("مجمع الإهلاك"), fmt(totals.totalAccumulated)],
          [tr("القيمة الدفترية"), fmt(totals.totalBookValue)],
        ].map(([label, value]) => (
          <Card key={label}><CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-xl font-bold">{value}</p>
          </CardContent></Card>
        ))}
      </div>

      <Tabs defaultValue="register">
        <TabsList>
          <TabsTrigger value="register">{tr("سجل الأصول")}</TabsTrigger>
          <TabsTrigger value="schedule">{tr("جدول الإهلاك")}</TabsTrigger>
          <TabsTrigger value="run">{tr("ترحيل إهلاك شهري")}</TabsTrigger>
          <TabsTrigger value="disposal">{tr("استبعاد بيع أو إتلاف")}</TabsTrigger>
        </TabsList>

        <TabsContent value="register" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("إضافة أصل ثابت")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {textField("رمز الأصل", code, setCode)}
                {textField("اسم الأصل", name, setName)}
                {textField("الفئة", category, setCategory)}
                {textField("الموقع", location, setLocation)}
                {textField("المورد", supplier, setSupplier)}
                <div className="space-y-1"><Label>{tr("تاريخ الاقتناء")}</Label>
                  <Input type="date" value={acqDate} onChange={(e) => setAcqDate(e.target.value)} /></div>
                {numField("التكلفة دون الضريبة", cost, setCost)}
                {numField("ضريبة مدخلات الشراء", vat, setVat)}
                {numField("القيمة التخريدية", salvage, setSalvage)}
                {numField("العمر الإنتاجي بالسنوات", life, setLife, "0.5")}
                <div className="space-y-1"><Label>{tr("طريقة الإهلاك")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={method}
                    onChange={(e) => setMethod(e.target.value as DepreciationMethod)}>
                    <option value="straight_line">{tr("قسط ثابت")}</option>
                    <option value="declining_balance">{tr("قسط متناقص")}</option>
                  </select></div>
                {method === "declining_balance" &&
                  numField("معدل المتناقص السنوي % (صفر = ضعف الثابت)", rate, setRate)}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {accountSelect("حساب الأصل", assetAcc, setAssetAcc, "fixed_assets")}
                {accountSelect("حساب مجمع الإهلاك", accumAcc, setAccumAcc, "accumulated_depreciation")}
                {accountSelect("حساب مصروف الإهلاك", expenseAcc, setExpenseAcc, "depreciation_expense")}
                {accountSelect("حساب المورد أو البنك", payableAcc, setPayableAcc, "payables")}
                {accountSelect("حساب ضريبة المدخلات", vatAcc, setVatAcc, "vat_input")}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={postPurchase}
                  onChange={(e) => setPostPurchase(e.target.checked)} />
                {tr("ترحيل قيد الشراء فوراً")}
              </label>
              <Button onClick={() => void createAsset()} disabled={saving}>{tr("حفظ الأصل")}</Button>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("سجل الأصول الثابتة")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-start">
                  {[tr("الرمز"), tr("الاسم"), tr("الفئة"), tr("الاقتناء"), tr("التكلفة"),
                    tr("الطريقة"), tr("المجمع"), tr("الدفترية"), tr("الحالة"), ""].map((h, i) => (
                    <th key={i} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={str(a.id)} className="border-b">
                      <td className="px-2 py-2">{str(a.asset_code)}</td>
                      <td className="px-2 py-2">{str(a.name)}</td>
                      <td className="px-2 py-2">{str(a.category)}</td>
                      <td className="px-2 py-2">{str(a.acquisition_date)}</td>
                      <td className="px-2 py-2">{fmt(num(a.cost))}</td>
                      <td className="px-2 py-2">{tr(METHOD_LABEL[str(a.depreciation_method)] ?? str(a.depreciation_method))}</td>
                      <td className="px-2 py-2">{fmt(num(a.accumulated_depreciation))}</td>
                      <td className="px-2 py-2">{fmt(num(a.cost) - num(a.accumulated_depreciation))}</td>
                      <td className="px-2 py-2"><Badge variant="secondary">
                        {tr(STATUS_LABEL[str(a.status)] ?? str(a.status))}</Badge></td>
                      <td className="px-2 py-2">
                        <Button variant="outline" size="sm"
                          onClick={() => setSelectedId(str(a.id))}>{tr("الجدول")}</Button></td>
                    </tr>
                  ))}
                  {!assets.length && <tr><td colSpan={10} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا أصول مسجلة بعد")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="schedule">
          <Card><CardHeader><CardTitle>{tr("جدول إهلاك الأصل")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-md space-y-1"><Label>{tr("الأصل")}</Label>
                <select className="h-10 w-full rounded-md border bg-background px-2" value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}>
                  <option value="">{tr("اختر الأصل…")}</option>
                  {assets.map((a) => <option key={str(a.id)} value={str(a.id)}>
                    {str(a.asset_code)} — {str(a.name)}</option>)}
                </select></div>
              {selected ? (
                <div className="max-h-[480px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b">
                      {[tr("الشهر"), tr("قسط الإهلاك"), tr("مجمع الإهلاك"), tr("القيمة الدفترية")].map((h) => (
                        <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                    </tr></thead>
                    <tbody>
                      {schedule.map((r) => (
                        <tr key={r.period} className="border-b">
                          <td className="px-2 py-1.5">{r.year}/{String(r.month).padStart(2, "0")}</td>
                          <td className="px-2 py-1.5">{fmt(r.amount)}</td>
                          <td className="px-2 py-1.5">{fmt(r.accumulated)}</td>
                          <td className="px-2 py-1.5">{fmt(r.bookValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-muted-foreground">{tr("اختر أصلاً لعرض جدول إهلاكه الشهري كاملاً")}</p>}
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="run">
          <Card><CardHeader><CardTitle>{tr("ترحيل إهلاك شهر")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {tr("يُرحَّل قيد إهلاك لكل أصل نشط مستحق في الشهر ولم يُهلَك فيه بعد، فلا يتكرر الترحيل.")}
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {numField("السنة", depYear, setDepYear, "1")}
                {numField("الشهر", depMonth, setDepMonth, "1")}
                {accountSelect("حساب مصروف الإهلاك", expenseAcc, setExpenseAcc, "depreciation_expense")}
                {accountSelect("حساب مجمع الإهلاك", accumAcc, setAccumAcc, "accumulated_depreciation")}
              </div>
              <Button onClick={() => void runDepreciation()} disabled={saving}>
                {tr("ترحيل إهلاك الشهر")}</Button>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b">
                    {[tr("الأصل"), tr("الفترة"), tr("القسط"), tr("المجمع بعد"), tr("الدفترية بعد")].map((h) => (
                      <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                  </tr></thead>
                  <tbody>
                    {depEntries.slice(-50).reverse().map((d) => (
                      <tr key={str(d.id)} className="border-b">
                        <td className="px-2 py-1.5">{str(assets.find((a) => str(a.id) === str(d.asset_id))?.name) || str(d.asset_id)}</td>
                        <td className="px-2 py-1.5">{num(d.period_year)}/{num(d.period_month)}</td>
                        <td className="px-2 py-1.5">{fmt(num(d.amount))}</td>
                        <td className="px-2 py-1.5">{fmt(num(d.accumulated_after))}</td>
                        <td className="px-2 py-1.5">{fmt(num(d.book_value_after))}</td>
                      </tr>
                    ))}
                    {!depEntries.length && <tr><td colSpan={5} className="px-2 py-6 text-center text-muted-foreground">
                      {tr("لا قيود إهلاك مرحلة بعد")}</td></tr>}
                  </tbody>
                </table>
              </div>
            </CardContent></Card>
        </TabsContent>

        <TabsContent value="disposal" className="space-y-4">
          <Card><CardHeader><CardTitle>{tr("استبعاد أصل بيعاً أو إتلافاً")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1"><Label>{tr("الأصل")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={dispAssetId}
                    onChange={(e) => setDispAssetId(e.target.value)}>
                    <option value="">{tr("اختر الأصل…")}</option>
                    {assets.filter((a) => ["active", "fully_depreciated"].includes(str(a.status)))
                      .map((a) => <option key={str(a.id)} value={str(a.id)}>
                        {str(a.asset_code)} — {str(a.name)}</option>)}
                  </select></div>
                <div className="space-y-1"><Label>{tr("نوع الاستبعاد")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2" value={dispType}
                    onChange={(e) => setDispType(e.target.value as "sale" | "scrap")}>
                    <option value="sale">{tr("بيع")}</option>
                    <option value="scrap">{tr("إتلاف")}</option>
                  </select></div>
                <div className="space-y-1"><Label>{tr("تاريخ الاستبعاد")}</Label>
                  <Input type="date" value={dispDate} onChange={(e) => setDispDate(e.target.value)} /></div>
                {dispType === "sale" && numField("متحصلات البيع", proceeds, setProceeds)}
                {dispType === "sale" && textField("المشتري", buyer, setBuyer)}
                {textField("السبب أو ملاحظات", reason, setReason)}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {accountSelect("حساب النقدية أو البنك", cashAcc, setCashAcc, "cash")}
                {accountSelect("حساب ربح الاستبعاد", gainAcc, setGainAcc, "gain_disposal")}
                {accountSelect("حساب خسارة الاستبعاد", lossAcc, setLossAcc, "loss_disposal")}
              </div>
              {dispPreview && (
                <Alert>
                  <AlertTitle>{tr("أثر الاستبعاد قبل الترحيل")}</AlertTitle>
                  <AlertDescription>
                    {tr("القيمة الدفترية {0}، والمتحصلات {1}، والنتيجة {2}",
                      fmt(dispPreview.bookValue), fmt(dispPreview.proceeds),
                      dispPreview.gainLoss >= 0
                        ? tr("ربح {0}", fmt(dispPreview.gainLoss))
                        : tr("خسارة {0}", fmt(-dispPreview.gainLoss)))}
                  </AlertDescription>
                </Alert>
              )}
              <Button onClick={() => void disposeAsset()} disabled={saving}>
                {tr("ترحيل قيد الاستبعاد")}</Button>
            </CardContent></Card>

          <Card><CardHeader><CardTitle>{tr("سجل الاستبعادات")}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  {[tr("الأصل"), tr("النوع"), tr("التاريخ"), tr("المتحصلات"),
                    tr("الدفترية"), tr("ربح / خسارة")].map((h) => (
                    <th key={h} className="px-2 py-2 text-start font-semibold">{h}</th>))}
                </tr></thead>
                <tbody>
                  {disposals.map((d) => (
                    <tr key={str(d.id)} className="border-b">
                      <td className="px-2 py-1.5">{str(assets.find((a) => str(a.id) === str(d.asset_id))?.name) || str(d.asset_id)}</td>
                      <td className="px-2 py-1.5">{tr(str(d.disposal_type) === "sale" ? "بيع" : "إتلاف")}</td>
                      <td className="px-2 py-1.5">{str(d.disposal_date)}</td>
                      <td className="px-2 py-1.5">{fmt(num(d.proceeds))}</td>
                      <td className="px-2 py-1.5">{fmt(num(d.book_value))}</td>
                      <td className="px-2 py-1.5">{fmt(num(d.gain_loss))}</td>
                    </tr>
                  ))}
                  {!disposals.length && <tr><td colSpan={6} className="px-2 py-6 text-center text-muted-foreground">
                    {tr("لا استبعادات مسجلة بعد")}</td></tr>}
                </tbody>
              </table>
            </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
