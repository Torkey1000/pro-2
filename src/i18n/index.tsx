import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import dict from "./dict.json";

export type Lang = "ar" | "en";
const KEY = "pro2-lang";
const translations = dict as Record<string, string>;
const AR = /[\u0600-\u06FF]/;

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch { /* ignore */ }
  return "ar";
}

let current: Lang = typeof window === "undefined" ? "ar" : initialLang();

export function currentLang(): Lang { return current; }
export function currentLocale(): string { return current === "ar" ? "ar-SA-u-nu-latn" : "en-GB"; }

/** أرقام لاتينية 0123 دائماً: يحوّل الأرقام العربية المشرقية/الفارسية في أي قيمة معروضة (هاتف/سجل/تاريخ مخزّن). */
export function toLatinDigits(value: unknown): string {
  return String(value ?? "").replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** تسمية قصيرة تستحق ثنائية عربي/إنجليزي في وضع العربية (عناوين وأزرار وتبويبات ورؤوس جداول). */
function isShortLabel(source: string, translation: string): boolean {
  if (source.length > 42 || translation.length > 48) return false;
  if (/[\n.!؟?؛]/.test(source)) return false;
  if (/^(أدخل|ابحث|مثال|اختر|حدد)/.test(source.trim())) return false;
  return source.trim().split(/\s+/).length <= 6;
}

/** ترجمة نص واجهة: المفتاح هو النص المصدر. وضع العربية ثنائي التسمية للقصير، والإنجليزية كاملة. {0} للمتغيرات. */
export function t(source: string, ...vars: unknown[]): string {
  let text = source;
  const isArabic = AR.test(source);
  let translation = translations[source];
  if (!translation && current === "en" && isArabic) {
    // رسائل تحقق سبق تعويض أرقامها: طابق نمط {0} في القاموس
    for (const [key, value] of Object.entries(translations)) {
      if (!key.includes("{")) continue;
      const pattern = new RegExp("^" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\d+\\\}/g, "(.+?)") + "$");
      const m = source.match(pattern);
      if (m) { translation = value.replace(/\{(\d+)\}/g, (_, i) => m[Number(i) + 1] ?? ""); break; }
    }
  }
  if (current === "en" && isArabic) {
    text = translation ?? source;
  } else if (current === "ar" && !isArabic) {
    text = translation ?? source;
  } else if (current === "ar" && isArabic && translation && translation !== source && isShortLabel(source, translation)
      && vars.length === 0 && !source.includes("{") && !/\d/.test(source)) {
    // لا ثنائية لقيم/متغيرات: وإلا ظهرت القيمة مرتين (36 حساب — 36 accounts).
    text = `${source} — ${translation}`;
  }
  vars.forEach((v, i) => { text = text.split(`{${i}}`).join(toLatinDigits(v)); });
  return text;
}

/** تسمية ثنائية مرتبة: العربية أساسية والإنجليزية ثانوية أصغر بجانبها في وضع العربية. */
export function Bi({ ar, className = "" }: { ar: string; className?: string }) {
  const { lang } = useLanguage();
  if (lang === "en") return <span className={className}>{translations[ar] ?? ar}</span>;
  const en = translations[ar];
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0 ${className}`}>
      <span>{ar}</span>
      {en && en !== ar && isShortLabel(ar, en) && !/\d/.test(ar) && (
        <span dir="ltr" className="text-[0.72em] font-normal opacity-60">{en}</span>
      )}
    </span>
  );
}

/** تسمية ثنائية مكدّسة: العربية سطراً والإنجليزية أصغر تحتها، بلا تداخل اتجاهات على الجوال. */
export function BiStack({ ar, center = false, className = "" }: { ar: string; center?: boolean; className?: string }) {
  const { lang } = useLanguage();
  if (lang === "en") return <span className={className}>{translations[ar] ?? ar}</span>;
  const en = translations[ar];
  return (
    <span className={`flex flex-col gap-0.5 leading-snug ${center ? "items-center text-center" : "items-start text-start"} ${className}`}>
      <span>{ar}</span>
      {en && en !== ar && (
        <span dir="ltr" className="text-[0.72em] font-normal opacity-60">{en}</span>
      )}
    </span>
  );
}

export function formatNumber(value: number, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(currentLocale(), opts).format(value);
}
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat(currentLocale(), { style: "currency", currency: "SAR", maximumFractionDigits: 2 }).format(value);
}
/** تاريخ ISO ثابت 2026-12-26 بأرقام لاتينية، بلا انقلاب بصري في RTL. */
export function formatDate(value: string | Date): string {
  if (typeof value === "string") {
    const iso = toLatinDigits(value).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  }
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return toLatinDigits(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** عرض تاريخ معزول الاتجاه: dir=ltr + unicode-bidi:isolate حتى لا ينعكس في RTL. */
export function DateText({ value, className = "" }: { value: string | Date; className?: string }) {
  return (
    <span dir="ltr" style={{ unicodeBidi: "isolate" }} className={`inline-block tabular-nums ${className}`}>
      {formatDate(value)}
    </span>
  );
}

interface Ctx { lang: Lang; setLang: (l: Lang) => void; toggle: () => void; }
const LanguageContext = createContext<Ctx>({ lang: "ar", setLang: () => {}, toggle: () => {} });
export const useLanguage = () => useContext(LanguageContext);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  current = lang;
  useEffect(() => {
    current = lang;
    document.documentElement.lang = lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB";
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = t("عين المتكاملة — نظام إدارة الشركة");
    try { localStorage.setItem(KEY, lang); } catch { /* ignore */ }
  }, [lang]);
  const setLang = (l: Lang) => { current = l; setLangState(l); };
  return (
    <LanguageContext.Provider value={{ lang, setLang, toggle: () => setLang(lang === "ar" ? "en" : "ar") }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, toggle } = useLanguage();
  return (
    <button type="button" onClick={toggle} aria-label={lang === "ar" ? "Switch to English only" : "التبديل إلى عربي / English"} title={lang === "ar" ? "English only" : "عربي / English"}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[13px] font-semibold transition-colors hover:bg-accent ${className}`}>
      <span aria-hidden>🌐</span>{lang === "ar" ? "عربي / English" : "English"}
    </button>
  );
}
