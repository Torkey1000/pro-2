import { t as tr, currentLocale, toLatinDigits } from "../../i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  compare, signedParts, sparkline, thresholdBreached,
  type LiveDirection, type LiveMode, type LiveTone, type Threshold,
} from "./calc";

/* رقم حي مميز بلا مهرجان ألوان: اللون دلالي فقط (أخضر ربح/أحمر خسارة/
   محايد صفر أو رصيد)، ومعه دائماً إشارة +/− وسهم ▲▼ وكلمة ربح/خسارة
   للموقّع حتى لا يعتمد المعنى على اللون وحده. كل رقم زر/رابط يصل
   لمصدره: href مباشر، أو لوحة مصدر تعرض المكونات والقيود المرتبطة
   ورابط الصفحة. حركة هادئة عند تغير القيمة وتحترم تقليل الحركة. */

export interface LiveSourceLine { label: string; value: string }
export interface LiveSource {
  title?: string;
  lines: LiveSourceLine[];
  href?: string;
  hrefLabel?: string;
}

export interface LiveKpiProps {
  label: string;
  value: number;
  mode?: LiveMode;
  direction?: LiveDirection;
  format?: "currency" | "number" | "percent";
  /** قيمة فترة سابقة حقيقية؛ غيابها يعرض «لا مقارنة بعد» بصدق. */
  previous?: number | null;
  previousLabel?: string;
  /** سلسلة قيم حقيقية للاتجاه المصغر (أشهر/مراحل/مسيرات). */
  series?: number[];
  seriesLabel?: string;
  /** سبب/تعريف نصي ظاهر تحت الرقم. */
  reason?: string;
  sub?: ReactNode;
  threshold?: Threshold;
  alertText?: string;
  source?: LiveSource;
  href?: string;
  onDrill?: () => void;
  variant?: "card" | "inline";
  className?: string;
}

const TONE_TEXT: Record<LiveTone, string> = {
  profit: "text-emerald-700 dark:text-emerald-400",
  loss: "text-red-700 dark:text-red-400",
  neutral: "text-foreground",
};
const TONE_STROKE: Record<LiveTone, string> = {
  profit: "stroke-emerald-600 dark:stroke-emerald-400",
  loss: "stroke-red-600 dark:stroke-red-400",
  neutral: "stroke-muted-foreground",
};
const TONE_ACCENT: Record<LiveTone, string> = {
  profit: "border-s-emerald-600/60 dark:border-s-emerald-400/60",
  loss: "border-s-red-600/60 dark:border-s-red-400/60",
  neutral: "border-s-border",
};

function fmtValue(n: number, format: LiveKpiProps["format"]): string {
  const opts: Intl.NumberFormatOptions = format === "currency"
    ? { maximumFractionDigits: 2 }
    : { maximumFractionDigits: format === "percent" ? 1 : 2 };
  return toLatinDigits(new Intl.NumberFormat(currentLocale(), opts).format(n));
}

export function LiveKpi(props: LiveKpiProps) {
  const {
    label, value, mode = "signed", direction = "higher-better", format = "currency",
    previous, previousLabel, series, seriesLabel, reason, sub,
    threshold, alertText, source, href, onDrill, variant = "card", className = "",
  } = props;
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const prevValue = useRef(value);

  /* نبضة هادئة واحدة عند تغير القيمة فعلاً، ولا حركة مع تقليل الحركة. */
  useEffect(() => {
    if (prevValue.current === value) return;
    const dir = value > prevValue.current ? "up" : "down";
    prevValue.current = value;
    if (typeof window !== "undefined"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setFlash(dir);
    const t = window.setTimeout(() => setFlash(null), 900);
    return () => window.clearTimeout(t);
  }, [value]);

  const parts = signedParts(value, mode);
  const cmp = compare(value, previous, direction);
  const breached = thresholdBreached(value, threshold) || !!alertText;
  const spark = sparkline(series);
  const unit = format === "currency" ? tr("ريال") : format === "percent" ? "%" : "";
  const word = parts.word === "profit" ? tr("ربح")
    : parts.word === "loss" ? tr("خسارة")
    : parts.word === "zero" ? tr("صفر — لا ربح ولا خسارة") : null;
  const prevLabel = previousLabel ?? tr("الفترة السابقة");

  /* الرقم معزول اتجاهياً LTR بأرقام جدولية لاتينية، والعملة/النسبة
     بمسافة ثابتة أصغر منه، ولا يلتف الرقم أبداً داخل الكلمات. */
  const valueText = (
    <span dir="ltr" className="inline-flex items-baseline gap-1.5 whitespace-nowrap tabular-nums" style={{ unicodeBidi: "isolate" }}>
      {parts.arrow && <span aria-hidden className="text-[0.72em]">{parts.arrow}</span>}
      <span>{parts.sign}{fmtValue(parts.magnitude, format)}</span>
      {unit && <span className="text-[0.55em] font-medium opacity-70">{unit}</span>}
    </span>
  );
  /* العنوان منفصل عن القيمة، والإنجليزي الثانوي أصغر وتحت العربي لا ملتصقاً به. */
  const labelParts = label.split(" — ");
  const labelMain = labelParts[0];
  const labelSub = labelParts.length > 1 && /[A-Za-z]/.test(labelParts.slice(1).join(" — "))
    ? labelParts.slice(1).join(" — ") : null;
  const labelBlock = (
    <span className="block w-full min-w-0">
      <span className="block break-words text-[12px] font-medium leading-snug text-muted-foreground">
        {labelSub ? labelMain : label}
      </span>
      {labelSub && (
        <span dir="ltr" className="block text-start text-[10px] leading-snug text-muted-foreground/70">{labelSub}</span>
      )}
    </span>
  );

  const deltaLine = cmp.hasPrevious ? (
    <span className={`inline-flex flex-wrap items-baseline gap-x-1 ${TONE_TEXT[cmp.deltaTone]}`}>
      <span dir="ltr" className="tabular-nums" style={{ unicodeBidi: "isolate" }}>
        {cmp.deltaArrow} {cmp.delta === 0 ? fmtValue(0, format)
          : cmp.pct != null ? `${cmp.deltaSign}${fmtValue(Math.abs(cmp.pct), "percent")}%`
          : `${cmp.deltaSign}${fmtValue(Math.abs(cmp.delta ?? 0), format)}${unit ? ` ${unit}` : ""}`}
      </span>
      <span className="text-muted-foreground">
        {cmp.delta === 0 ? tr("لا تغير عن {0}", prevLabel) : tr("مقابل {0}", prevLabel)}
        {cmp.previous != null && (
          <> (<span dir="ltr" className="whitespace-nowrap tabular-nums" style={{ unicodeBidi: "isolate" }}>{fmtValue(cmp.previous, format)}{unit ? ` ${unit}` : ""}</span>)</>
        )}
      </span>
    </span>
  ) : (
    <span className="text-muted-foreground">{tr("لا مقارنة بعد")}</span>
  );

  const sparkSvg = spark.points ? (
    <svg viewBox="0 0 96 28" className="h-7 w-24 shrink-0" role="img"
      aria-label={`${seriesLabel ?? tr("اتجاه القيم")}: ${(series ?? []).map((n) => fmtValue(n, format)).join(", ")}`}>
      {spark.zeroY != null && (
        <line x1="0" x2="96" y1={spark.zeroY} y2={spark.zeroY}
          className="stroke-border" strokeDasharray="3 3" strokeWidth="1" />
      )}
      <polyline points={spark.points} fill="none" strokeWidth="2"
        strokeLinejoin="round" strokeLinecap="round" className={TONE_STROKE[parts.tone]} />
      {spark.last && <circle cx={spark.last.x} cy={spark.last.y} r="2.5" className={`${TONE_STROKE[parts.tone]} fill-card`} strokeWidth="2" />}
    </svg>
  ) : null;

  const drillPanel = open && source ? (
    <div className="mt-2 min-w-[220px] max-w-[80vw] space-y-1.5 rounded-md border bg-muted/30 p-2.5 text-[12px]">
      <p className="font-semibold">{source.title ?? tr("المصدر والقيود المرتبطة")}</p>
      <ul className="space-y-0.5">
        {source.lines.map((l, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
            <span className="min-w-0 break-words leading-snug text-muted-foreground">{l.label}</span>
            <span dir="ltr" className="whitespace-nowrap font-semibold tabular-nums" style={{ unicodeBidi: "isolate" }}>
              {toLatinDigits(l.value)}
            </span>
          </li>
        ))}
      </ul>
      {(source.href || href) && (
        <Link to={(source.href ?? href) as string}
          className="inline-block pt-0.5 font-semibold text-primary hover:underline">
          {source.hrefLabel ?? tr("فتح المصدر")} ←
        </Link>
      )}
    </div>
  ) : null;

  const toggle = () => {
    setOpen((o) => !o);
    if (!open) onDrill?.();
  };

  if (variant === "inline") {
    return (
      <span className={`inline-block min-w-0 ${className}`}>
        <button type="button" onClick={toggle} aria-expanded={open}
          aria-label={`${label}: ${tr("عرض مصدر الرقم")}`}
          className={`inline-flex items-baseline gap-1 rounded px-1 py-0.5 font-semibold transition-colors duration-300 motion-reduce:transition-none hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${TONE_TEXT[parts.tone]} ${flash ? "bg-accent" : ""}`}>
          {valueText}
          {word && <span className="text-[11px] font-medium">{word}</span>}
          {breached && <span aria-hidden title={alertText ?? tr("تنبيه: تجاوز الرقم عتبته")}>⚠</span>}
        </button>
        <span className="block px-1 text-[11px] leading-snug">{deltaLine}</span>
        {drillPanel}
      </span>
    );
  }

  const body = (
    <>
      <span className="flex flex-col items-start gap-1.5">
        {labelBlock}
        {word && (
          <span className={`shrink-0 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold ${TONE_TEXT[parts.tone]}`}>
            {word}
          </span>
        )}
      </span>
      <span className={`mt-2 block min-w-0 text-[clamp(18px,4.5vw,22px)] font-bold leading-tight transition-colors duration-500 motion-reduce:transition-none ${TONE_TEXT[parts.tone]}`}>
        {valueText}
      </span>
      <span className="mt-1.5 block text-[11px] leading-snug">{deltaLine}</span>
      {spark.points && (
        <span className="mt-2 flex items-center justify-between gap-3">
          {seriesLabel
            ? <span className="min-w-0 break-words text-[11px] leading-snug text-muted-foreground">{seriesLabel}</span>
            : <span />}
          {sparkSvg}
        </span>
      )}
      {reason && <span className="mt-0.5 block break-words text-[11px] leading-snug text-muted-foreground">{reason}</span>}
      {sub && <span className="block break-words text-[11px] leading-snug text-muted-foreground">{sub}</span>}
      {breached && (
        <span className="mt-1 flex items-start gap-1 text-[11px] font-semibold leading-snug text-red-700 dark:text-red-400">
          <span aria-hidden>⚠</span>
          <span>{alertText ?? tr("تنبيه: تجاوز الرقم عتبته")}</span>
        </span>
      )}
    </>
  );

  const cardClass = `block w-full min-w-0 rounded-lg border border-s-4 bg-card p-4 text-start shadow-[0_1px_2px_hsl(var(--foreground)/0.04)] transition-[border-color,background-color] duration-500 motion-reduce:transition-none ${TONE_ACCENT[parts.tone]} ${flash === "up" ? "bg-emerald-50 dark:bg-emerald-950/30" : flash === "down" ? "bg-red-50 dark:bg-red-950/30" : ""} ${className}`;

  if (href && !source) {
    return (
      <Link to={href} aria-label={`${label}: ${tr("فتح المصدر")}`}
        className={`${cardClass} hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
        {body}
      </Link>
    );
  }
  return (
    <div className={cardClass}>
      <button type="button" onClick={toggle} aria-expanded={open}
        aria-label={`${label}: ${open ? tr("إخفاء مصدر الرقم") : tr("عرض مصدر الرقم")}`}
        className="block w-full rounded text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {body}
      </button>
      {drillPanel}
    </div>
  );
}
