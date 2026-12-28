import { DateText } from "@/i18n";
import { t as tr, currentLocale } from '../../../i18n';
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { lockedPeriodFor, type AccountingPeriod } from "@/components/periods/calc";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { insertJournal } from "@/lib/ops";
import {
  ACCOUNT_ROLES, ROLE_KEYS, newIdempotencyKey, resolveRole, selectorOptions,
  sourceKey, type AccountRole,
} from "@/lib/accountRoles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  entryTotals,
  isBalanced,
  reversalLines,
  trialBalance,
  validateEntry,
  type Account,
  type JournalEntry,
  type JournalLine,
  type JournalLineInput,
} from "./calc";

const TYPE_LABEL: Record<string, string> = {
  asset: tr("أصول"), liability: tr("خصوم"), equity: tr("حقوق ملكية"), revenue: tr("إيرادات"), expense: tr("مصروفات"),
};
const STATUS_LABEL: Record<string, string> = {
  draft: tr("مسودة"), posted: tr("مرحَّل"), reversed: tr("معكوس"),
};

/* الجداول الجديدة ليست في أنواع Supabase المولدة بعد، فنستخدم عميلاً غير مقيد بالأنواع. */
type LooseClient = {
  from: (table: string) => {
    select: (cols: string) => {
      order: (col: string, opts: { ascending: boolean }) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
    insert: (values: Record<string, unknown> | Record<string, unknown>[]) => {
      select: (cols: string) => {
        single: () => Promise<{ data: { id: string } | null; error: { message: string } | null }>;
      };
    } & Promise<{ error: { message: string } | null }>;
    update: (values: Record<string, unknown>) => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
const db = supabase as unknown as LooseClient;
const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });

interface DraftLine extends JournalLineInput { key: number }
let lineKey = 0;
const emptyLine = (): DraftLine => ({ key: ++lineKey, account_id: "", debit: 0, credit: 0, cost_center: "" });

export default function Ledger() {
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [lines, setLines] = useState<JournalLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [periods, setPeriods] = useState<AccountingPeriod[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [entryKey, setEntryKey] = useState("");
  const [roleSaving, setRoleSaving] = useState("");

  const today = new Date().toISOString().slice(0, 10);
  const [entryDate, setEntryDate] = useState(today);
  const [description, setDescription] = useState("");
  const [documentRef, setDocumentRef] = useState("");
  const [draftLines, setDraftLines] = useState<DraftLine[]>([emptyLine(), emptyLine()]);

  const load = useCallback(async () => {
    setLoading(true);
    const per = await db.from("accounting_periods").select("*").order("start_date", { ascending: true });
    if (!per.error) setPeriods((per.data as AccountingPeriod[]) ?? []);
    const [acc, ent, lin] = await Promise.all([
      db.from("chart_of_accounts").select("*").order("account_number", { ascending: true }),
      db.from("journal_entries_v2").select("*").order("entry_no", { ascending: false }),
      db.from("journal_lines").select("*").order("created_at", { ascending: true }),
    ]);
    const firstError = acc.error || ent.error || lin.error;
    if (firstError) {
      const msg = firstError.message || "";
      const missing = /does not exist|not find the table|schema cache|42P01|PGRST205/i.test(msg);
      setTablesMissing(missing);
      setLoadError(missing ? null : msg);
    } else {
      setTablesMissing(false);
      setLoadError(null);
      setAccounts((acc.data as Account[]) ?? []);
      setEntries((ent.data as JournalEntry[]) ?? []);
      setLines((lin.data as JournalLine[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const postable = useMemo(
    () => accounts.filter((a) => a.is_postable && a.is_active),
    [accounts],
  );
  const totals = entryTotals(draftLines);
  const balanced = isBalanced(draftLines);
  const tb = useMemo(() => trialBalance(accounts, entries, lines), [accounts, entries, lines]);
  const linesOf = useCallback(
    (entryId: string) => lines.filter((l) => l.entry_id === entryId),
    [lines],
  );
  const accountName = useCallback(
    (id: string) => {
      const a = accounts.find((x) => x.id === id);
      return a ? `${a.account_number} — ${a.name_ar}` : id;
    },
    [accounts],
  );

  const setLine = (key: number, patch: Partial<DraftLine>) =>
    setDraftLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // رقم قيد جديد صريح: التسلسل في القاعدة غير متزامن مع الصفوف بعد المسح
  // فكان العكسي يصطدم بـ duplicate entry_no. نبدأ من أعلى رقم موجود +1
  // ونعيد المحاولة برقم أعلى عند أي تعارض.
  async function insertEntry(values: Record<string, unknown>) {
    const companyId = await fetchCurrentCompanyId();
    values = { ...values, company_id: companyId };
    let nextNo = entries.reduce((m, e) => Math.max(m, Number(e.entry_no) || 0), 0) + 1;
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await db.from("journal_entries_v2")
        .insert({ ...values, entry_no: nextNo }).select("id").single();
      if (!res.error) return res;
      if (!/duplicate|unique/i.test(res.error.message)) return res;
      nextNo += 1;
    }
    return db.from("journal_entries_v2").insert({ ...values, entry_no: nextNo }).select("id").single();
  }

  /* خريطة الحسابات الافتراضية بالمعنى لهذه المنشأة: ربط صريح يلغي
     ربط الحامل السابق، وغياب عمود الهجرة خطأ معلن لا حفظ وهمي. */
  async function saveRole(role: AccountRole, accountId: string) {
    setRoleSaving(role);
    const previous = accounts.find((a) => a.account_role === role && a.id !== accountId);
    if (previous) {
      const cleared = await db.from("chart_of_accounts")
        .update({ account_role: null }).eq("id", previous.id);
      if (cleared.error) {
        setRoleSaving("");
        toast({ title: tr("تعذر حفظ الربط؛ هل طُبقت هجرة مرحلة 3؟"), description: cleared.error.message, variant: "destructive" });
        return;
      }
    }
    if (accountId) {
      const res = await db.from("chart_of_accounts")
        .update({ account_role: role }).eq("id", accountId);
      if (res.error) {
        setRoleSaving("");
        toast({ title: tr("تعذر حفظ الربط؛ هل طُبقت هجرة مرحلة 3؟"), description: res.error.message, variant: "destructive" });
        await load();
        return;
      }
    }
    setRoleSaving("");
    toast({ title: tr("حُفظ ربط «{0}»", ACCOUNT_ROLES[role].label) });
    await load();
  }

  async function createEntry(post: boolean) {
    const clean: JournalLineInput[] = draftLines.map((l) => ({
      account_id: l.account_id,
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
      cost_center: l.cost_center || null,
    }));
    const errors = validateEntry(clean, accounts);
    if (!description.trim()) errors.unshift(tr("اكتب وصف القيد"));
    if (errors.length) {
      toast({ title: tr("لا يمكن حفظ القيد"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    // حارس إقفال الفترات (مرحلة 6): الترحيل ممنوع بتاريخ داخل فترة مقفلة، والمسودة تحذير فقط.
    const lockedNew = lockedPeriodFor(entryDate, periods);
    if (post && lockedNew) {
      toast({ title: tr("الفترة مقفلة"), description: tr("الفترة «{0}» مقفلة؛ لا يُرحَّل قيد بتاريخ {1} فيها. احفظه مسودة أو غيّر التاريخ.", lockedNew.name, entryDate), variant: "destructive" });
      return;
    }
    if (!post && lockedNew) {
      toast({ title: tr("تنبيه: التاريخ داخل فترة مقفلة"), description: tr("سيُحفظ مسودة فقط ولن يمكن ترحيله ما دامت الفترة «{0}» مقفلة.", lockedNew.name) });
    }
    if (post) {
      const key = entryKey || newIdempotencyKey("manual-journal");
      setEntryKey(key);
      setSaving(true);
      const journal = await insertJournal(description.trim(), entryDate,
        documentRef.trim(), clean, { idempotencyKey: key });
      setSaving(false);
      if (!journal.id) {
        toast({ title: tr("فشل ترحيل القيد ذرياً؛ لم يُكتب شيء جزئي"), description: journal.error ?? undefined, variant: "destructive" });
        return;
      }
      toast({ title: tr("رُحِّل القيد"), description: tr("القيد المرحَّل مقفل، وتصحيحه بقيد عكسي فقط.") });
      setEntryKey(""); setDescription(""); setDocumentRef("");
      setDraftLines([emptyLine(), emptyLine()]);
      await load();
      return;
    }
    setSaving(true);
    const { data: userData } = await db.auth.getUser();
    const { data: entry, error } = await insertEntry({
        entry_date: entryDate,
        description: description.trim(),
        document_ref: documentRef.trim() || null,
        status: "draft",
        created_by: userData.user?.id ?? null,
      });
    if (error || !entry) {
      setSaving(false);
      toast({ title: tr("فشل إنشاء القيد"), description: error?.message, variant: "destructive" });
      return;
    }
    const lineCompanyId = await fetchCurrentCompanyId();
    const { error: linesError } = await db
      .from("journal_lines")
      .insert(clean.map((l) => ({ ...l, entry_id: entry.id, company_id: lineCompanyId })));
    if (linesError) {
      setSaving(false);
      toast({ title: tr("فشل حفظ بنود القيد"), description: linesError.message, variant: "destructive" });
      await load();
      return;
    }
    toast({ title: tr("حُفظ القيد مسودة") });
    setSaving(false);
    setDescription("");
    setDocumentRef("");
    setDraftLines([emptyLine(), emptyLine()]);
    await load();
  }

  async function postEntry(entry: JournalEntry) {
    const lockedPost = lockedPeriodFor(entry.entry_date, periods);
    if (lockedPost) {
      toast({ title: tr("الفترة مقفلة"), description: tr("الفترة «{0}» مقفلة؛ لا يُرحَّل قيد بتاريخ {1} فيها. احفظه مسودة أو غيّر التاريخ.", lockedPost.name, entry.entry_date), variant: "destructive" });
      return;
    }
    const errors = validateEntry(linesOf(entry.id), accounts);
    if (errors.length) {
      toast({ title: tr("لا يمكن الترحيل"), description: tr(errors[0]), variant: "destructive" });
      return;
    }
    const { data: userData } = await db.auth.getUser();
    const { error } = await db
      .from("journal_entries_v2")
      .update({ status: "posted", posted_by: userData.user?.id ?? null })
      .eq("id", entry.id);
    if (error) toast({ title: tr("فشل الترحيل"), description: error.message, variant: "destructive" });
    else toast({ title: tr("رُحِّل القيد رقم {0}", entry.entry_no) });
    await load();
  }

  async function reverseEntry(entry: JournalEntry) {
    const lockedRev = lockedPeriodFor(today, periods);
    if (lockedRev) {
      toast({ title: tr("الفترة مقفلة"), description: tr("الفترة «{0}» مقفلة؛ لا يُرحَّل قيد بتاريخ {1} فيها. احفظه مسودة أو غيّر التاريخ.", lockedRev.name, today), variant: "destructive" });
      return;
    }
    if (entry.status !== "posted") return;
    setSaving(true);
    const journal = await insertJournal(
      tr("قيد عكسي للقيد رقم {0}: {1}", entry.entry_no, entry.description),
      today, entry.document_ref ?? "", reversalLines(linesOf(entry.id)),
      { idempotencyKey: sourceKey("journal-reversal", entry.id), reversalOf: entry.id });
    if (!journal.id) {
      setSaving(false);
      toast({ title: tr("فشل إنشاء القيد العكسي"), description: journal.error ?? undefined, variant: "destructive" });
      await load();
      return;
    }
    const { error } = await db
      .from("journal_entries_v2")
      .update({ status: "reversed", reversed_by: journal.id })
      .eq("id", entry.id);
    setSaving(false);
    if (error) {
      toast({ title: tr("رُحِّل العكسي وتعذر وسم الأصلي معكوساً؛ راجع الدفاتر قبل أي إعادة"), description: error.message, variant: "destructive" });
    } else {
      toast({ title: tr("عُكس القيد"), description: tr("صُفِّر أثره المحاسبي وبقي موثقاً.") });
    }
    await load();
  }

  if (loading) return <p className="py-8 text-center text-muted-foreground">{tr("جارٍ التحميل…")}</p>;

  if (loadError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{tr("تعذر تحميل الدفاتر")}</AlertTitle>
        <AlertDescription>
          {' '}{tr("حدث خطأ أثناء جلب بيانات المحاسبة:")}{' '}{loadError}
          <Button variant="outline" size="sm" className="mt-3 block" onClick={() => void load()}>{tr("إعادة المحاولة")}</Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (tablesMissing) {
    return (
      <Alert>
        <AlertTitle>{tr("الدفاتر غير مفعّلة بعد")}</AlertTitle>
        <AlertDescription>
          {' '}{tr("جداول الأساس المحاسبي (شجرة الحسابات والقيود المزدوجة) لم تُطبَّق على قاعدة البيانات بعد.\n          بعد تطبيق الهجرة ستظهر هنا شجرة الحسابات والقيود وميزان المراجعة.")}{' '}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("حسابات الشجرة")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">{fmt(accounts.length)}</CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("قيود مرحَّلة")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">
            {fmt(entries.filter((e) => e.status === "posted").length)}
          </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-[13px] font-medium text-muted-foreground">{tr("ميزان المراجعة")}</CardTitle></CardHeader>
          <CardContent className="text-xl font-bold">
            {tb.balanced ? tr("متوازن") : tr("غير متوازن")}
            <span className="block text-sm font-normal text-muted-foreground">
              {' '}{tr("مدين")}{' '}{fmt(tb.totalDebit)} {' '}{tr("/ دائن")}{' '}{fmt(tb.totalCredit)}
            </span>
          </CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{tr("خريطة الحسابات الافتراضية بالمعنى")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {tr("كل منشأة تربط الدور المحاسبي بحسابها مهما اختلف رقمه. بلا ربط صريح لا يُختار حساب بصمت: مطابقة اسم وحيدة فقط، والالتباس يوقف الترحيل حتى الربط هنا.")}
          </p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ROLE_KEYS.map((role) => {
              const resolved = resolveRole(accounts, role);
              return (
                <div key={role} className="space-y-1">
                  <Label>{tr(ACCOUNT_ROLES[role].label)}{" "}
                    <Badge variant={resolved.source === "explicit" ? "default"
                      : resolved.source === "name" ? "secondary" : "destructive"}>
                      {resolved.source === "explicit" ? tr("مربوط")
                        : resolved.source === "name" ? tr("بالاسم")
                        : resolved.reason === "ambiguous" ? tr("ملتبس") : tr("غير مربوط")}
                    </Badge>
                  </Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2"
                    value={resolved.accountId} disabled={roleSaving === role}
                    onChange={(e) => void saveRole(role, e.target.value)}>
                    <option value="">{tr("اختر الحساب…")}</option>
                    {selectorOptions(accounts, role).map((a) => (
                      <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("قيد محاسبي جديد (مزدوج متوازن)")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label>{tr("تاريخ القيد")}</Label>
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{tr("الوصف")}</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)}
                placeholder={tr("مثال: إيراد مشروع شبكات — دفعة أولى")} />
            </div>
            <div className="space-y-2">
              <Label>{tr("مرجع المستند (اختياري)")}</Label>
              <Input value={documentRef} onChange={(e) => setDocumentRef(e.target.value)}
                placeholder={tr("رقم فاتورة / سند")} />
            </div>
          </div>

          {lockedPeriodFor(entryDate, periods) && (
            <Alert variant="destructive">
              <AlertTitle>{tr("تحذير: تاريخ القيد داخل فترة مقفلة")}</AlertTitle>
              <AlertDescription>{tr("الفترة «{0}» مقفلة؛ يمكن الحفظ مسودة فقط ولن يُرحَّل القيد ما دامت مقفلة.", lockedPeriodFor(entryDate, periods)?.name)}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-2">
            {draftLines.map((l) => (
              <div key={l.key} className="grid items-end gap-2 md:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                <div className="space-y-1">
                  <Label>{tr("الحساب")}</Label>
                  <select className="h-10 w-full rounded-md border bg-background px-2"
                    value={l.account_id} onChange={(e) => setLine(l.key, { account_id: e.target.value })}>
                    <option value="">{tr("اختر الحساب…")}</option>
                    {postable.map((a) => (
                      <option key={a.id} value={a.id}>{a.account_number} — {a.name_ar}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>{tr("مدين")}</Label>
                  <Input type="number" min="0" step="0.01" value={l.debit || ""}
                    onChange={(e) => setLine(l.key, { debit: Number(e.target.value) || 0 })} />
                </div>
                <div className="space-y-1">
                  <Label>{tr("دائن")}</Label>
                  <Input type="number" min="0" step="0.01" value={l.credit || ""}
                    onChange={(e) => setLine(l.key, { credit: Number(e.target.value) || 0 })} />
                </div>
                <div className="space-y-1">
                  <Label>{tr("مركز تكلفة / مشروع")}</Label>
                  <Input value={l.cost_center ?? ""}
                    onChange={(e) => setLine(l.key, { cost_center: e.target.value })}
                    placeholder={tr("اختياري")} />
                </div>
                <Button type="button" variant="ghost"
                  onClick={() => setDraftLines((p) => p.filter((x) => x.key !== l.key))}
                  disabled={draftLines.length <= 2}>{tr("حذف")}</Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline"
              onClick={() => setDraftLines((p) => [...p, emptyLine()])}>{tr("إضافة بند")}</Button>
            <span className={balanced ? "font-semibold text-green-600" : "font-semibold text-destructive"}>
              {' '}{tr("مدين")}{' '}{fmt(totals.debit)} {' '}{tr("/ دائن")}{' '}{fmt(totals.credit)}
              {balanced ? tr(" — متوازن") : tr(" — غير متوازن")}
            </span>
            <span className="flex-1" />
            <Button type="button" variant="secondary" disabled={saving || !balanced}
              onClick={() => void createEntry(false)}>{tr("حفظ مسودة")}</Button>
            <Button type="button" disabled={saving || !balanced}
              onClick={() => void createEntry(true)}>{tr("حفظ وترحيل")}</Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {' '}{tr("لا يُحفظ ولا يُرحَّل قيد غير متوازن. القيد المرحَّل مقفل عن التعديل والحذف، وتصحيحه بقيد عكسي موثق.")}{' '}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{tr("القيود")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {entries.length === 0 && <p className="text-muted-foreground">{tr("لا قيود بعد.")}</p>}
          {entries.map((entry) => {
            const entryLines = linesOf(entry.id);
            const t = entryTotals(entryLines);
            return (
              <div key={entry.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{tr("قيد رقم")}{' '}{entry.entry_no}</span>
                  <Badge variant={entry.status === "posted" ? "default" : "secondary"}>
                    {STATUS_LABEL[entry.status]}
                  </Badge>
                  <span className="text-sm text-muted-foreground"><DateText value={entry.entry_date} /></span>
                  {entry.document_ref && (
                    <span className="text-sm text-muted-foreground">{tr("مستند:")}{' '}{entry.document_ref}</span>
                  )}
                  <span className="flex-1" />
                  <span className="font-semibold">{fmt(t.debit)} {' '}{tr("ريال")}</span>
                  {entry.status === "draft" && entryLines.length > 0 && (
                    <Button size="sm" onClick={() => void postEntry(entry)}>{tr("ترحيل")}</Button>
                  )}
                  {entry.status === "draft" && entryLines.length === 0 && (
                    <Badge variant="outline">{tr("مسودة غير مكتملة بلا بنود")}</Badge>
                  )}
                  {entry.status === "posted" && (
                    <Button size="sm" variant="outline" onClick={() => void reverseEntry(entry)}>
                      {' '}{tr("قيد عكسي")}{' '}</Button>
                  )}
                </div>
                <p className="mt-1">{entry.description}</p>
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {entryLines.map((l) => (
                    <li key={l.id}>
                      {accountName(l.account_id)}
                      {l.cost_center ? ` (${l.cost_center})` : ""} —
                      {Number(l.debit) > 0 ? tr(" مدين {0}", fmt(Number(l.debit))) : tr(" دائن {0}", fmt(Number(l.credit)))}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{tr("ميزان المراجعة (من القيود المرحَّلة)")}</CardTitle></CardHeader>
          <CardContent>
            {tb.rows.length === 0 ? (
              <p className="text-muted-foreground">{tr("لا قيود مرحَّلة بعد.")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="border-b text-start">
                  <th className="py-2">{tr("الحساب")}</th><th>{tr("مدين")}</th><th>{tr("دائن")}</th><th>{tr("الرصيد")}</th>
                </tr></thead>
                <tbody>
                  {tb.rows.map((r) => (
                    <tr key={r.account.id} className="border-b">
                      <td className="py-2">{r.account.account_number} — {r.account.name_ar}</td>
                      <td>{fmt(r.debit)}</td><td>{fmt(r.credit)}</td><td>{fmt(r.balance)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="py-2">{tr("المجموع")}</td>
                    <td>{fmt(tb.totalDebit)}</td><td>{fmt(tb.totalCredit)}</td>
                    <td>{tb.balanced ? tr("متوازن") : tr("غير متوازن")}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{tr("شجرة الحسابات")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {accounts.map((a) => (
                <li key={a.id} className={a.is_postable ? "" : "font-bold"}>
                  <span dir="ltr">{a.account_number}</span> — {a.name_ar}
                  <span className="text-muted-foreground"> ({TYPE_LABEL[a.account_type]})</span>
                  {a.account_role && ACCOUNT_ROLES[a.account_role as AccountRole] && (
                    <Badge variant="outline" className="ms-2">{tr(ACCOUNT_ROLES[a.account_role as AccountRole].label)}</Badge>)}
                  {!a.is_active && <Badge variant="secondary" className="ms-2">{tr("غير نشط")}</Badge>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
