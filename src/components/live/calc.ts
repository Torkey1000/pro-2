/* منطق الأرقام الحية النقي: دلالة ربح/خسارة لا تعتمد على اللون وحده
   (إشارة +/− وسهم ▲▼ وكلمة ربح/خسارة)، مقارنة صادقة بفترة سابقة
   (غيابها = لا مقارنة، لا صفر مخترع)، عتبة تنبيه، ونقاط اتجاه مصغر.
   لا أرقام هنا من عندنا: كل قيمة تأتي من شاشة تعرض بيانات حقيقية. */

export type LiveTone = "profit" | "loss" | "neutral";
/** signed: ربح/خسارة بإشارة القيمة. inflow: داخل موجب. outflow: خارج يُعرض سالباً. neutral: رصيد/عدد بلا حكم ربح. */
export type LiveMode = "signed" | "inflow" | "outflow" | "neutral";
/** اتجاه التحسن لتقييم التغير: مصروف/ذمم أقل = أفضل. */
export type LiveDirection = "higher-better" | "lower-better";

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface SignedParts {
  tone: LiveTone;
  /** "+" أو "−" أو "" للصفر/المحايد بلا إشارة. */
  sign: "+" | "−" | "";
  /** سهم نصي مرافق للون (عمى الألوان): ▲ صعود/ربح، ▼ هبوط/خسارة، — صفر. */
  arrow: "▲" | "▼" | "—" | "";
  /** القيمة كما تُعرض مقداراً موجباً؛ الإشارة من sign. */
  magnitude: number;
  /** كلمة دلالية للموقّع فقط: profit/loss/zero، وإلا null. */
  word: "profit" | "loss" | "zero" | null;
}

export function signedParts(value: number, mode: LiveMode = "signed"): SignedParts {
  const v = round2(value);
  if (mode === "outflow") {
    // خصم/مصروف: يُعرض −مقداراً بسهم هبوط، وصفره محايد.
    return v === 0
      ? { tone: "neutral", sign: "", arrow: "—", magnitude: 0, word: null }
      : { tone: "loss", sign: "−", arrow: "▼", magnitude: Math.abs(v), word: null };
  }
  if (mode === "neutral") {
    // رصيد سالب خسارة دلالياً (نقد تحت الصفر)، والموجب محايد لا «ربح».
    return v < 0
      ? { tone: "loss", sign: "−", arrow: "▼", magnitude: Math.abs(v), word: null }
      : { tone: "neutral", sign: "", arrow: "", magnitude: v, word: null };
  }
  // signed / inflow
  if (v > 0) return { tone: "profit", sign: "+", arrow: "▲", magnitude: v, word: mode === "signed" ? "profit" : null };
  if (v < 0) return { tone: "loss", sign: "−", arrow: "▼", magnitude: Math.abs(v), word: mode === "signed" ? "loss" : null };
  return { tone: "neutral", sign: "", arrow: "—", magnitude: 0, word: mode === "signed" ? "zero" : null };
}

export interface Comparison {
  /** false = لا فترة سابقة حقيقية؛ الواجهة تعرض «لا مقارنة بعد». */
  hasPrevious: boolean;
  previous: number | null;
  delta: number | null;
  /** نسبة التغير؛ null إذا السابق صفر (لا نسبة لانهائية مخترعة). */
  pct: number | null;
  deltaTone: LiveTone;
  deltaArrow: "▲" | "▼" | "—" | "";
  deltaSign: "+" | "−" | "";
}

export function compare(
  value: number,
  previous: number | null | undefined,
  direction: LiveDirection = "higher-better",
): Comparison {
  if (previous == null || !Number.isFinite(previous)) {
    return { hasPrevious: false, previous: null, delta: null, pct: null, deltaTone: "neutral", deltaArrow: "", deltaSign: "" };
  }
  const delta = round2(value - previous);
  const pct = previous === 0 ? (delta === 0 ? 0 : null) : round2((delta / Math.abs(previous)) * 100);
  const improved = direction === "higher-better" ? delta > 0 : delta < 0;
  const worsened = direction === "higher-better" ? delta < 0 : delta > 0;
  return {
    hasPrevious: true,
    previous: round2(previous),
    delta,
    pct,
    deltaTone: improved ? "profit" : worsened ? "loss" : "neutral",
    deltaArrow: delta > 0 ? "▲" : delta < 0 ? "▼" : "—",
    deltaSign: delta > 0 ? "+" : delta < 0 ? "−" : "",
  };
}

export interface Threshold {
  value: number;
  /** below: التنبيه إذا نزلت القيمة تحت العتبة (ربح < 0). above: إذا تجاوزتها. */
  when: "below" | "above";
}

export function thresholdBreached(value: number, threshold?: Threshold | null): boolean {
  if (!threshold) return false;
  return threshold.when === "below" ? value < threshold.value : value > threshold.value;
}

export interface Sparkline {
  /** نقاط polyline في viewBox بعرض/ارتفاع معطيين، أو "" لأقل من نقطتين. */
  points: string;
  /** إحداثي خط الصفر إذا عبرت السلسلة الصفر، وإلا null. */
  zeroY: number | null;
  last: { x: number; y: number } | null;
  min: number;
  max: number;
}

export function sparkline(series: number[] | undefined, width = 96, height = 28, pad = 2): Sparkline {
  const vals = (series ?? []).filter((n) => Number.isFinite(n)).map(round2);
  if (vals.length < 2) {
    return { points: "", zeroY: null, last: null, min: vals[0] ?? 0, max: vals[0] ?? 0 };
  }
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min;
  const x = (i: number) => round2(pad + (i / (vals.length - 1)) * (width - pad * 2));
  // سلسلة ثابتة: خط أوسط صادق لا ميل مخترع.
  const y = (v: number) => span === 0
    ? round2(height / 2)
    : round2(pad + (1 - (v - min) / span) * (height - pad * 2));
  const pts = vals.map((v, i) => ({ x: x(i), y: y(v) }));
  return {
    points: pts.map((p) => `${p.x},${p.y}`).join(" "),
    zeroY: min < 0 && max > 0 ? y(0) : null,
    last: pts[pts.length - 1],
    min,
    max,
  };
}

/** آخر N شهراً (شاملاً شهر اليوم) بمفاتيح YYYY-MM، لبناء سلسلة من تواريخ حقيقية. */
export function lastMonths(today: string, count = 6): string[] {
  const base = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCMonth(d.getUTCMonth() - i);
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** مجموع شهري من صفوف مؤرخة حقيقية؛ شهر بلا صفوف = 0 ضمن السلسلة،
    لكن «فترة سابقة» تُعد غائبة إن لم يكن فيها أي صف (hasRows). */
export function monthlySums(
  rows: { date: string; amount: number }[],
  months: string[],
): { series: number[]; hasRows: boolean[] } {
  const idx = new Map(months.map((m, i) => [m, i]));
  const series = months.map(() => 0);
  const hasRows = months.map(() => false);
  for (const r of rows) {
    const i = idx.get(String(r.date).slice(0, 7));
    if (i == null) continue;
    series[i] = round2(series[i] + (Number(r.amount) || 0));
    hasRows[i] = true;
  }
  return { series, hasRows };
}
