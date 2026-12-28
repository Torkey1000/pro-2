import { supabase } from "@/integrations/supabase/client";
import { currentLocale } from "@/i18n";
import type { JournalLineInput } from "@/components/accounting/ledger/calc";
import { lockedPeriodMessage, type AccountingPeriod } from "@/components/periods/calc";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { newIdempotencyKey } from "@/lib/accountRoles";

/* أدوات مشتركة لوحدات التشغيل: عميل مرن، ترحيل قيد ذري عبر RPC
   بمفتاح منع تكرار، وحسابات افتراضية بالمعنى (accountRoles).
   الرجوع للمسار القديم فقط إن غابت دالة RPC (هجرة مرحلة 3 غير
   مطبقة بعد) ويُعلن في النتيجة؛ خطأ عمل من RPC لا يُبتلع أبداً. */

export type Row = Record<string, unknown>;
export type DbError = { message: string; code?: string } | null;
export type Loose = {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: Row[] | null; error: DbError }>
      & { order: (c: string, o: { ascending: boolean }) => Promise<{ data: Row[] | null; error: DbError }> };
    insert: (v: Row | Row[]) => { select: (c: string) => { single: () => Promise<{ data: Row | null; error: DbError }> } }
      & Promise<{ error: DbError }>;
    update: (v: Row) => { eq: (c: string, v: string) => Promise<{ error: DbError }>
      & { select: (c: string) => Promise<{ data: Row[] | null; error: DbError }> } };
  };
  rpc: (fn: string, args: Row) => Promise<{ data: unknown; error: DbError }>;
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
export const db = supabase as unknown as Loose;
export const num = (v: unknown) => Number(v) || 0;
export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
export const isMissingTable = (e: DbError) =>
  !!e && /does not exist|not find the table|schema cache|42P01|PGRST205/i.test(e.message || "");

/** دالة RPC غير موجودة بعد (هجرة غير مطبقة) لا خطأ عمل. */
export const isMissingRpc = (e: DbError) =>
  !!e && (e.code === "PGRST202" || e.code === "42883"
    || /could not find the function|function .* does not exist|schema cache/i.test(e.message || ""));

export interface AtomicResult<T = Row> {
  data: T | null;
  error: string | null;
  /** true إن غابت الهجرة فيجوز للمستدعي مساره القديم المعلن. */
  missingRpc: boolean;
}

/** نداء RPC ذري: خطأ العمل يعود صريحاً، وغياب الدالة وحده missingRpc. */
export async function callAtomic<T = Row>(fn: string, args: Row): Promise<AtomicResult<T>> {
  const res = await db.rpc(fn, args);
  if (!res.error) return { data: (res.data as T) ?? null, error: null, missingRpc: false };
  if (isMissingRpc(res.error)) return { data: null, error: null, missingRpc: true };
  return { data: null, error: res.error.message, missingRpc: false };
}

/**
 * حارس إقفال الفترات: رسالة منع إن وقع التاريخ في فترة مقفلة،
 * وnull إن كان مسموحاً أو جدول الفترات غير مطبق بعد.
 */
export async function lockedPeriodError(date: string): Promise<string | null> {
  const res = await db.from("accounting_periods").select("*");
  if (res.error || !res.data) return null;
  return lockedPeriodMessage(date, res.data as unknown as AccountingPeriod[]);
}

export interface JournalResult {
  id: string | null;
  error: string | null;
  /** true إن رُحِّل بالمسار القديم لغياب هجرة مرحلة 3 (معلن لا صامت). */
  legacy?: boolean;
}

/**
 * ترحيل قيد ذرياً بمفتاح منع تكرار: إعادة النداء بالمفتاح نفسه تعيد
 * القيد نفسه ولا تنشئ ثانياً. بلا مفتاح يُولد مفتاح محاولة واحدة.
 * allowLockedPeriod لقيد الإقفال السنوي وحده.
 */
export async function insertJournal(
  description: string, date: string, ref: string, lines: JournalLineInput[],
  opts?: { allowLockedPeriod?: boolean; idempotencyKey?: string; reversalOf?: string },
): Promise<JournalResult> {
  if (!lines.length) return { id: null, error: null };
  if (lines.some((l) => !l.account_id))
    return { id: null, error: "حساب افتراضي غير مربوط: اربطه من خريطة الحسابات قبل الترحيل" };
  if (!opts?.allowLockedPeriod) {
    const locked = await lockedPeriodError(date);
    if (locked) return { id: null, error: locked };
  }
  const companyId = await fetchCurrentCompanyId();
  if (!companyId) return { id: null, error: "no_current_company" };
  const key = opts?.idempotencyKey ?? newIdempotencyKey("journal");
  const rpc = await callAtomic<string>("post_journal_atomic", {
    p_company_id: companyId,
    p_idempotency_key: key,
    p_entry_date: date,
    p_description: description,
    p_document_ref: ref || null,
    p_reversal_of: opts?.reversalOf ?? null,
    p_lines: lines.map((l) => ({
      account_id: l.account_id, debit: l.debit, credit: l.credit,
      cost_center: l.cost_center ?? null, project_id: l.project_id ?? null,
      line_description: l.line_description ?? null,
    })),
  });
  if (!rpc.missingRpc)
    return rpc.error ? { id: null, error: rpc.error } : { id: str(rpc.data) || null, error: null };
  return insertJournalLegacy(description, date, ref, lines, companyId, opts?.reversalOf);
}

/** مسار ما قبل هجرة مرحلة 3 فقط: مسودة ثم بنود ثم ترحيل، مع تجاوز تعارض الرقم. */
async function insertJournalLegacy(
  description: string, date: string, ref: string, lines: JournalLineInput[],
  companyId: string, reversalOf?: string,
): Promise<JournalResult> {
  const { data: auth } = await db.auth.getUser();
  const existing = await db.from("journal_entries_v2").select("entry_no").order("entry_no", { ascending: false });
  let nextNo = (existing.data ?? []).reduce((m, e) => Math.max(m, num(e.entry_no)), 0) + 1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await db.from("journal_entries_v2").insert({
      company_id: companyId,
      entry_no: nextNo, entry_date: date, description, document_ref: ref,
      status: "draft", created_by: auth.user?.id ?? null,
      reversal_of: reversalOf ?? null,
    }).select("id").single();
    if (!res.error && res.data) {
      const entryId = str(res.data.id);
      const le = await db.from("journal_lines").insert(lines.map((l) => ({ ...l, entry_id: entryId, company_id: companyId })));
      if (le.error) return { id: null, error: le.error.message, legacy: true };
      const pe = await db.from("journal_entries_v2")
        .update({ status: "posted", posted_by: auth.user?.id ?? null }).eq("id", entryId);
      if (pe.error) return { id: null, error: pe.error.message, legacy: true };
      return { id: entryId, error: null, legacy: true };
    }
    if (!res.error || !/duplicate|unique/i.test(res.error.message)) {
      return { id: null, error: res.error?.message ?? "journal", legacy: true };
    }
    nextNo += 1;
  }
  return { id: null, error: "entry_no", legacy: true };
}
