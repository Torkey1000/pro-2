/* طبقة عرض موحدة: تواريخ لاتينية، توقيت الرياض، ترجمة حالات، انتهاءات.
   دوال نقية قابلة للاختبار الآلي (scripts/test-display.mjs). */

/** أرقام عربية مشرقية/فارسية ← لاتينية 0-9 في أي قيمة. */
export function latinDigits(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** تحقق تقويمي حقيقي لتاريخ ISO (يرفض 2026-02-30). */
export function isValidISODate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/**
 * تطبيع إدخال تاريخ حر إلى ISO YYYY-MM-DD أو "" إن لم يكتمل/يصح.
 * يقبل: 2026-12-27، 2026/12/27، 27/12/2026، 27.12.2026، 20261227،
 * وأي أرقام مشرقية. لا يخمّن ترتيباً غامضاً: DD/MM/YYYY فقط حين السنة أخيرة.
 */
export function normalizeDateInput(raw: unknown): string {
  const s = latinDigits(raw).trim();
  if (!s) return "";
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) {
    const iso = `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
    return isValidISODate(iso) ? iso : "";
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) {
    const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isValidISODate(iso) ? iso : "";
  }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return isValidISODate(iso) ? iso : "";
  }
  return "";
}

/**
 * قناع أثناء الكتابة لحقل التاريخ النصي: أرقام لاتينية فقط وشرطات
 * تلقائية YYYY-MM-DD، دون منع لصق صيغ بديلة (تُطبَّع عند الاكتمال).
 */
export function maskDateTyping(raw: unknown): string {
  const s = latinDigits(raw);
  const normalized = normalizeDateInput(s);
  if (normalized && /[-/.]/.test(s) && !/^\d{4}-/.test(s)) return normalized;
  const digits = s.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

/** وقت بتوقيت Asia/Riyadh بأرقام لاتينية: 2026-12-27 04:48. */
export function formatRiyadhDateTime(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return latinDigits(value);
  const parts = new Intl.DateTimeFormat("en-GB-u-nu-latn", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/** ترجمة رموز الحالة الخام؛ المجهول يعود كما هو مطبّع الأرقام لا يختفي. */
export const STATUS_LABELS: Record<string, string> = {
  todo: "لم تُبدأ بعد", open: "مفتوحة", in_progress: "قيد التنفيذ",
  "in-progress": "قيد التنفيذ", done: "منجزة", completed: "مكتمل",
  closed: "مغلقة", pending: "معلقة", draft: "مسودة", approved: "معتمد",
  rejected: "مرفوض", cancelled: "ملغي", active: "نشط", planned: "مخطط له",
  on_hold: "متوقف مؤقتاً", notified: "مُشعَر", excused: "عذر مقبول",
  unexcused: "دون عذر", penalty_approved: "اعتماد الجزاء",
  awaiting_channel: "بانتظار القناة", in_app: "داخل النظام",
  email: "بريد إلكتروني", whatsapp: "واتساب", paid: "مدفوع",
  locked: "مقفل", submitted: "مقدم للاعتماد", overdue: "متأخر",
};
export function statusLabel(code: unknown): string {
  const c = String(code ?? "").trim();
  return STATUS_LABELS[c] ?? latinDigits(c);
}

/** نسبة معزولة الاتجاه نصياً: 60% لا (%)60 في سياق RTL. */
export function percentText(n: number, digits = 0): string {
  const v = Number.isFinite(n) ? n : 0;
  return `${v.toFixed(digits)}%`;
}

export type ExpiryBucket = "expired" | "d30" | "d60" | "d90" | "ok" | "none";
/** دلو تنبيه انتهاء 90/60/30 يوماً (SAP pattern بمحتوى محلي). */
export function expiryBucket(expiry: string | null | undefined, todayISO: string): { bucket: ExpiryBucket; daysLeft: number | null } {
  const iso = normalizeDateInput(String(expiry ?? "").slice(0, 10));
  if (!iso || !isValidISODate(todayISO)) return { bucket: "none", daysLeft: null };
  const ms = Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayISO}T00:00:00Z`);
  const daysLeft = Math.round(ms / 86400000);
  if (daysLeft < 0) return { bucket: "expired", daysLeft };
  if (daysLeft <= 30) return { bucket: "d30", daysLeft };
  if (daysLeft <= 60) return { bucket: "d60", daysLeft };
  if (daysLeft <= 90) return { bucket: "d90", daysLeft };
  return { bucket: "ok", daysLeft };
}
export const EXPIRY_BUCKET_LABEL: Record<ExpiryBucket, string> = {
  expired: "منتهية", d30: "خلال 30 يوماً", d60: "خلال 60 يوماً",
  d90: "خلال 90 يوماً", ok: "سارية", none: "بلا تاريخ انتهاء",
};
