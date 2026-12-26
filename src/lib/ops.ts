import { supabase } from "@/integrations/supabase/client";
import { currentLocale } from "@/i18n";
import type { Account, JournalLineInput } from "@/components/accounting/ledger/calc";
import { lockedPeriodMessage, type AccountingPeriod } from "@/components/periods/calc";

/* أدوات مشتركة لوحدات التشغيل (مخزون/مشتريات): عميل مرن للجداول الجديدة
   غير المولَّدة في أنواع Supabase، وترحيل قيد، وبحث حساب افتراضي. */

export type Row = Record<string, unknown>;
export type DbError = { message: string } | null;
export type Loose = {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: Row[] | null; error: DbError }>
      & { order: (c: string, o: { ascending: boolean }) => Promise<{ data: Row[] | null; error: DbError }> };
    insert: (v: Row | Row[]) => { select: (c: string) => { single: () => Promise<{ data: Row | null; error: DbError }> } }
      & Promise<{ error: DbError }>;
    update: (v: Row) => { eq: (c: string, v: string) => Promise<{ error: DbError }>
      & { select: (c: string) => Promise<{ data: Row[] | null; error: DbError }> } };
  };
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
};
export const db = supabase as unknown as Loose;
export const num = (v: unknown) => Number(v) || 0;
export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const fmt = (n: number) => n.toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
export const isMissingTable = (e: DbError) =>
  !!e && /does not exist|not find the table|schema cache|42P01|PGRST205/i.test(e.message || "");

/** حساب قابل للترحيل: برقمه أولاً ثم بكلمة في اسمه ضمن نوعه ثم أول نوعه. */
export function findAccount(accounts: Account[], numbers: string[], words: string[], types: string[]): string {
  const postable = accounts.filter((a) => a.is_postable && a.is_active);
  return postable.find((a) => numbers.includes(a.account_number))?.id
    ?? postable.find((a) => types.includes(a.account_type) && words.some((w) => a.name_ar.includes(w)))?.id
    ?? postable.find((a) => types.includes(a.account_type))?.id ?? "";
}

/**
 * حارس إقفال الفترات (مرحلة 6): رسالة منع إن وقع التاريخ في فترة مقفلة،
 * وnull إن كان مسموحاً أو جدول الفترات غير مطبق بعد (لا يكسر ما قبل الهجرة).
 */
export async function lockedPeriodError(date: string): Promise<string | null> {
  const res = await db.from("accounting_periods").select("*");
  if (res.error || !res.data) return null;
  return lockedPeriodMessage(date, res.data as unknown as AccountingPeriod[]);
}

/**
 * إدراج قيد مسودة ثم بنوده ثم ترحيله، مع تجاوز تعارض رقم القيد.
 * يمنع الترحيل بتاريخ داخل فترة مقفلة؛ allowLockedPeriod لقيد الإقفال
 * السنوي وحده لأنه جزء من عملية الإقفال نفسها.
 */
export async function insertJournal(
  description: string, date: string, ref: string, lines: JournalLineInput[],
  opts?: { allowLockedPeriod?: boolean },
): Promise<{ id: string | null; error: string | null }> {
  if (!lines.length) return { id: null, error: null };
  if (!opts?.allowLockedPeriod) {
    const locked = await lockedPeriodError(date);
    if (locked) return { id: null, error: locked };
  }
  const { data: auth } = await db.auth.getUser();
  const existing = await db.from("journal_entries_v2").select("entry_no").order("entry_no", { ascending: false });
  let nextNo = (existing.data ?? []).reduce((m, e) => Math.max(m, num(e.entry_no)), 0) + 1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await db.from("journal_entries_v2").insert({
      entry_no: nextNo, entry_date: date, description, document_ref: ref,
      status: "draft", created_by: auth.user?.id ?? null,
    }).select("id").single();
    if (!res.error && res.data) {
      const entryId = str(res.data.id);
      const le = await db.from("journal_lines").insert(lines.map((l) => ({ ...l, entry_id: entryId })));
      if (le.error) return { id: null, error: le.error.message };
      const pe = await db.from("journal_entries_v2")
        .update({ status: "posted", posted_by: auth.user?.id ?? null }).eq("id", entryId);
      if (pe.error) return { id: null, error: pe.error.message };
      return { id: entryId, error: null };
    }
    if (!res.error || !/duplicate|unique/i.test(res.error.message)) {
      return { id: null, error: res.error?.message ?? "journal" };
    }
    nextNo += 1;
  }
  return { id: null, error: "entry_no" };
}
