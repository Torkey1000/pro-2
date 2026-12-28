/**
 * استخراج بيانات السجل التجاري محلياً في المتصفح فقط: الملف لا يغادر
 * جهاز العميل ولا يُرسل لخدمة خارجية. الاستخراج مساعد تعبئة للمراجعة
 * والتعديل قبل الإرسال، وليس إثباتاً رسمياً ولا دقة مضمونة؛ وإن تعذر
 * يبقى الإدخال اليدوي كاملاً.
 */
export interface CrData {
  companyName: string | null;
  crNumber: string | null;
  legalForm: string | null;
  activity: string | null;
  city: string | null;
  expiryDate: string | null;
}

const latinDigits = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
   .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

const clean = (s: string | undefined | null) => {
  const v = (s ?? "").replace(/\s+/g, " ").replace(/[:：\-–]+$/, "").trim();
  return v.length >= 2 ? v.slice(0, 120) : null;
};

function afterLabel(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const m = text.match(new RegExp(`${label}\\s*[:：]?\\s*([^\\n\\r|]{2,120})`));
    const v = clean(m?.[1]);
    if (v && !/^(الاسم|رقم|نوع|نشاط|مدينة|تاريخ)/.test(v)) return v;
  }
  return null;
}

const LEGAL_FORM_KEYWORDS: [RegExp, string][] = [
  [/مساهمة مبسطة/, "sjsc"],
  [/ذات مسؤولية محدودة|ذات مسئولية محدودة/, "llc"],
  [/توصية بسيطة/, "limited_partnership"],
  [/شركة تضامن|تضامن/, "general_partnership"],
  [/شركة مهنية|مهنية/, "professional"],
  [/شركة مساهمة|مساهمة/, "jsc"],
  [/مؤسسة فردية|مؤسسة/, "sole_establishment"],
];

/** تحليل نص سجل تجاري سعودي (مستخرج من PDF أو OCR أو ملصوق). */
export function parseCrText(raw: string): CrData {
  const text = latinDigits(raw ?? "");
  const flat = text.replace(/[ \t]+/g, " ");

  const crMatch =
    flat.match(/(?:رقم السجل التجاري|رقم السجل|سجل تجاري رقم|CR(?:\s*No\.?)?)\D{0,12}(\d{10})\b/i) ??
    flat.match(/\b(7\d{9})\b/);
  const crNumber = crMatch?.[1] ?? null;

  let legalForm: string | null = null;
  const typeLine = afterLabel(flat, ["نوع المنشأة", "الشكل القانوني", "نوع الشركة", "الكيان القانوني"]);
  for (const [re, v] of LEGAL_FORM_KEYWORDS) {
    if (re.test(typeLine ?? "") || re.test(flat)) { legalForm = v; break; }
  }

  const expiryRaw =
    flat.match(/(?:تاريخ انتهاء السجل|انتهاء السجل|تاريخ الانتهاء|صالحة حتى|ينتهي في)\D{0,16}(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/)?.[1] ?? null;
  let expiryDate: string | null = null;
  if (expiryRaw) {
    const parts = expiryRaw.split(/[-/]/).map(Number);
    const [y, m, d] = parts[0] > 31 ? parts : [parts[2], parts[1], parts[0]];
    if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      expiryDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return {
    companyName: afterLabel(flat, ["الاسم التجاري", "اسم المنشأة", "اسم الشركة", "اسم المؤسسة"]),
    crNumber,
    legalForm,
    activity: afterLabel(flat, ["النشاط التجاري", "نشاط المنشأة", "النشاط الرئيسي", "النشاط"]),
    city: afterLabel(flat, ["المدينة", "مدينة المقر", "المقر الرئيسي"]),
    expiryDate,
  };
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  for (const fmt of ["deflate", "deflate-raw"] as const) {
    try {
      const ds = new DecompressionStream(fmt);
      const out = await new Response(
        new Blob([bytes as BlobPart]).stream().pipeThrough(ds),
      ).arrayBuffer();
      return new Uint8Array(out);
    } catch { /* جرّب الصيغة التالية */ }
  }
  return null;
}

function pdfStrings(content: string): string {
  const out: string[] = [];
  const unescapePdf = (s: string) =>
    s.replace(/\\([nrtbf()\\])/g, (_m, c: string) =>
      ({ n: "\n", r: "\r", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" } as Record<string, string>)[c] ?? c);
  for (const m of content.matchAll(/\((?:\\.|[^()\\]){2,}\)\s*(?:Tj|TJ|'|")/g)) {
    out.push(unescapePdf(m[0].slice(1, m[0].lastIndexOf(")"))));
  }
  for (const m of content.matchAll(/\[((?:\((?:\\.|[^()\\])*\)|-?\d+(?:\.\d+)?|\s)+)\]\s*TJ/g)) {
    const parts = [...m[1].matchAll(/\((?:\\.|[^()\\])*\)/g)]
      .map((p) => unescapePdf(p[0].slice(1, -1)));
    if (parts.length) out.push(parts.join(""));
  }
  for (const m of content.matchAll(/<([0-9A-Fa-f]{8,})>\s*Tj/g)) {
    const hex = m[1];
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    try { out.push(new TextDecoder("utf-16be").decode(bytes)); } catch { /* تجاهل */ }
  }
  return out.join("\n");
}

/** نص PDF محلياً: فك ضغط التدفقات واستخراج سلاسل النص، بلا مكتبات خارجية. */
export async function extractPdfText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const raw = new TextDecoder("latin1").decode(buf);
  const texts: string[] = [pdfStrings(raw)];
  let idx = 0;
  while (true) {
    const start = raw.indexOf("stream", idx);
    if (start < 0) break;
    const dataStart = start + 6 + (raw[start + 6] === "\r" ? 2 : 1);
    const end = raw.indexOf("endstream", dataStart);
    if (end < 0) break;
    const inflated = await inflate(buf.slice(dataStart, end));
    if (inflated) texts.push(pdfStrings(new TextDecoder("latin1").decode(inflated)));
    idx = end + 9;
  }
  return texts.join("\n");
}

/** صورة: OCR المتصفح إن توفر (TextDetector)، وإلا تعذر صريح. */
export async function extractImageText(file: File): Promise<string | null> {
  const Detector = (window as unknown as {
    TextDetector?: new () => { detect: (b: ImageBitmap) => Promise<{ rawValue: string }[]> };
  }).TextDetector;
  if (!Detector) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const found = await new Detector().detect(bitmap);
    return found.map((f) => f.rawValue).join("\n") || null;
  } catch {
    return null;
  }
}

export async function extractCrFile(file: File): Promise<CrData | null> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const text = isPdf ? await extractPdfText(file) : await extractImageText(file);
  if (!text || text.trim().length < 10) return null;
  const data = parseCrText(text);
  return Object.values(data).some(Boolean) ? data : null;
}
