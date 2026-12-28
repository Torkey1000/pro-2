/* منطق المستندات والتجديد النقي: توحيد مستندات الشركة والموظف والشريك
   من مصادرها الحقيقية المختلفة، تصنيف النوع السعودي، ودليل تجديد عملي
   لكل نوع معروف (خطوات ومسؤول مقترح ومهلة بدء وروابط رسمية معروفة فقط).
   النوع غير المعروف يحصل على إرشاد عام صادق بلا روابط مخترعة.
   كل نص عربي هنا مفتاح قاموس يُترجم في الواجهة عبر tr(). */

export type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const dayOf = (v: unknown) => {
  const s = str(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
};

export type OwnerKind = "company" | "employee" | "partner";
export type DocumentKind =
  | "commercial_registration" | "municipality_license" | "gosi" | "qiwa"
  | "zakat" | "tax" | "iqama" | "passport" | "identity" | "contract"
  | "medical_insurance" | "chamber" | "saudization" | "bank_certificate"
  | "driving_license" | "unknown";

export interface Attachment {
  kind: "url" | "storage";
  value: string; // رابط http أو مسار داخل حاوية
  bucket: string; // للحاوية فقط
  fileName: string;
}

export interface UnifiedDocument {
  id: string; // فريد عبر المصادر: ownerKind:sourceId
  sourceId: string; // معرف الصف الأصلي (أو معرف المالك لمستند JSON)
  ownerKind: OwnerKind;
  ownerId: string;
  ownerName: string;
  title: string;
  rawType: string;
  kind: DocumentKind;
  number: string;
  issuer: string; // جهة الإصدار المسجلة في البيانات إن وجدت، وإلا فارغة
  issueDate: string;
  expiryDate: string;
  attachment: Attachment | null;
  notes: string;
  reminderDays: number[];
  createdAt: string;
  size: number | null;
}

export type DocumentStatus = "active" | "soon" | "expires_today" | "expired" | "no_expiry";

export function daysBetween(from: string, to: string): number | null {
  if (!dayOf(from) || !dayOf(to)) return null;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function documentStatus(expiryDate: string, today: string): { status: DocumentStatus; daysLeft: number | null } {
  const daysLeft = daysBetween(today, expiryDate);
  if (daysLeft === null) return { status: "no_expiry", daysLeft: null };
  if (daysLeft < 0) return { status: "expired", daysLeft };
  if (daysLeft === 0) return { status: "expires_today", daysLeft };
  if (daysLeft <= 30) return { status: "soon", daysLeft };
  return { status: "active", daysLeft };
}

/* ===== تصنيف نوع المستند من الرمز أو العنوان العربي/الإنجليزي ===== */
const CODE_KIND: Record<string, DocumentKind> = {
  commercial_registration: "commercial_registration", commercial: "commercial_registration",
  cr: "commercial_registration",
  municipality_license: "municipality_license", municipal_license: "municipality_license",
  balady: "municipality_license", baladi: "municipality_license",
  gosi_certificate: "gosi", gosi: "gosi", social_insurance: "gosi",
  qiwa: "qiwa", qiwa_certificate: "qiwa", work_permit: "qiwa", labor_license: "qiwa",
  zakat_certificate: "zakat", zakat: "zakat",
  tax_certificate: "tax", vat_certificate: "tax", vat: "tax", tax: "tax",
  iqama: "iqama", residence_permit: "iqama",
  passport: "passport",
  identity: "identity", national_id: "identity", id_card: "identity",
  contract: "contract", employment_contract: "contract",
  medical_insurance: "medical_insurance", health_insurance: "medical_insurance",
  chamber_of_commerce: "chamber", chamber: "chamber",
  saudization_certificate: "saudization", saudization: "saudization", nitaqat: "saudization",
  bank_certificate: "bank_certificate", bank: "bank_certificate",
  driving_license: "driving_license",
  license: "unknown", certificate: "unknown", other: "unknown",
};

const TEXT_PATTERNS: { kind: DocumentKind; words: string[] }[] = [
  { kind: "medical_insurance", words: ["تأمين طبي", "التأمين الطبي", "تأمين صحي", "medical insurance", "health insurance"] },
  { kind: "gosi", words: ["تأمينات اجتماعية", "التأمينات", "gosi", "social insurance"] },
  { kind: "municipality_license", words: ["رخصة بلدي", "رخصة البلدية", "رخصة نشاط تجاري", "municipal", "balady"] },
  { kind: "commercial_registration", words: ["سجل تجاري", "السجل التجاري", "commercial registration"] },
  { kind: "qiwa", words: ["قوى", "رخصة عمل", "رخص العمل", "qiwa", "work permit"] },
  { kind: "zakat", words: ["زكاة", "zakat"] },
  { kind: "tax", words: ["ضريبة القيمة المضافة", "شهادة ضريبية", "الرقم الضريبي", "vat", "tax certificate"] },
  { kind: "iqama", words: ["إقامة", "اقامة", "iqama", "residence permit"] },
  { kind: "passport", words: ["جواز سفر", "جواز", "passport"] },
  { kind: "driving_license", words: ["رخصة قيادة", "driving license", "driving licence"] },
  { kind: "identity", words: ["هوية وطنية", "بطاقة هوية", "هوية", "national id", "identity card"] },
  { kind: "chamber", words: ["غرفة تجارية", "الغرفة التجارية", "chamber of commerce"] },
  { kind: "saudization", words: ["سعودة", "نطاقات", "saudization", "nitaqat"] },
  { kind: "bank_certificate", words: ["شهادة بنكية", "خطاب بنكي", "bank certificate"] },
  { kind: "contract", words: ["عقد عمل", "عقد تأسيس", "عقد", "contract"] },
];

export function classifyDocument(rawType: string, title = ""): DocumentKind {
  const code = str(rawType).trim().toLowerCase();
  if (CODE_KIND[code] && CODE_KIND[code] !== "unknown") return CODE_KIND[code];
  const haystack = `${rawType} ${title}`.toLowerCase();
  for (const p of TEXT_PATTERNS) {
    if (p.words.some((w) => haystack.includes(w.toLowerCase()))) return p.kind;
  }
  return "unknown";
}

/* ===== أدلة التجديد: خطوات عملية وروابط رسمية معروفة فقط ===== */
export interface RenewalGuide {
  kind: DocumentKind;
  typeLabel: string; // مفتاح قاموس
  authority: string; // الجهة المعتادة لهذا النوع (مفتاح قاموس)
  responsible: string; // مسؤول مقترح (مفتاح قاموس)
  leadDays: number; // مهلة بدء مقترحة قبل الانتهاء (داخلية، ليست نصاً نظامياً)
  steps: string[]; // مفاتيح قاموس
  links: { label: string; url: string }[]; // label مفتاح قاموس
  known: boolean;
}

const ADMIN = "مسؤول الشؤون الإدارية";
const HR = "مسؤول الموارد البشرية";
const OWNER = "المالك أو المدير العام";
const ACCOUNTANT = "المحاسب أو المستشار الضريبي";

export const RENEWAL_GUIDES: Record<DocumentKind, RenewalGuide> = {
  commercial_registration: {
    kind: "commercial_registration", typeLabel: "السجل التجاري",
    authority: "وزارة التجارة — المركز السعودي للأعمال", responsible: ADMIN, leadDays: 30, known: true,
    steps: [
      "تحقق من بيانات السجل (النشاط والعنوان والشركاء) وحدّث ما تغيّر قبل التجديد",
      "ادخل منصة المركز السعودي للأعمال بحساب المنشأة واختر تجديد السجل التجاري",
      "راجع مدة التجديد والرسوم المعروضة في المنصة ثم ادفع إلكترونياً",
      "نزّل نسخة السجل المحدثة وأرشفها هنا وحدّث تاريخ الانتهاء",
      "أرسل النسخة المحدثة للبنك والغرفة التجارية والجهات التي تطلبها",
    ],
    links: [
      { label: "المركز السعودي للأعمال", url: "https://business.sa.gov.sa" },
      { label: "وزارة التجارة", url: "https://mc.gov.sa" },
    ],
  },
  municipality_license: {
    kind: "municipality_license", typeLabel: "رخصة البلدية",
    authority: "وزارة البلديات والإسكان — منصة بلدي", responsible: ADMIN, leadDays: 30, known: true,
    steps: [
      "تأكد أن عقد الإيجار موثق وساري في منصة إيجار وأن بيانات المحل مطابقة",
      "ادخل منصة بلدي واختر الرخص التجارية ثم تجديد رخصة نشاط تجاري",
      "استكمل أي متطلبات تظهر في الطلب (مثل الدفاع المدني إن طُلب للنشاط)",
      "ادفع الرسوم المعروضة في المنصة وانتظر إصدار الرخصة",
      "نزّل الرخصة المحدثة وأرشفها هنا وحدّث تاريخ الانتهاء",
    ],
    links: [{ label: "منصة بلدي", url: "https://balady.gov.sa" }],
  },
  gosi: {
    kind: "gosi", typeLabel: "شهادة التأمينات الاجتماعية",
    authority: "المؤسسة العامة للتأمينات الاجتماعية", responsible: HR, leadDays: 14, known: true,
    steps: [
      "ادخل حساب المنشأة في التأمينات الاجتماعية وتحقق من عدم وجود مستحقات متأخرة",
      "حدّث بيانات المشتركين والأجور إن تغيّرت قبل طلب الشهادة",
      "اطلب إصدار شهادة التأمينات الاجتماعية من الخدمات الإلكترونية",
      "نزّل الشهادة وأرشفها هنا وحدّث تاريخ انتهائها كما هو مدون فيها",
    ],
    links: [{ label: "التأمينات الاجتماعية", url: "https://www.gosi.gov.sa" }],
  },
  qiwa: {
    kind: "qiwa", typeLabel: "قوى — رخصة عمل وتوثيق عقود",
    authority: "وزارة الموارد البشرية والتنمية الاجتماعية — منصة قوى", responsible: HR, leadDays: 30, known: true,
    steps: [
      "ادخل منصة قوى بحساب المنشأة وراجع ملف المنشأة وحالة النطاقات",
      "تحقق من سريان إقامات العمالة وتوثيق عقودهم قبل تجديد رخص العمل",
      "اختر إصدار أو تجديد رخص العمل للعمالة المطلوبة وراجع المقابل المالي المعروض",
      "ادفع عبر القنوات المعروضة في المنصة وتابع حالة الطلب حتى الاعتماد",
      "أرشف ما يصدر من مستندات هنا وحدّث تواريخ الانتهاء",
    ],
    links: [
      { label: "منصة قوى", url: "https://www.qiwa.sa" },
      { label: "وزارة الموارد البشرية والتنمية الاجتماعية", url: "https://www.hrsd.gov.sa" },
    ],
  },
  zakat: {
    kind: "zakat", typeLabel: "شهادة الزكاة",
    authority: "هيئة الزكاة والضريبة والجمارك", responsible: ACCOUNTANT, leadDays: 30, known: true,
    steps: [
      "جهّز القوائم المالية وبيانات الوعاء الزكوي للسنة المالية المنتهية",
      "ادخل بوابة هيئة الزكاة والضريبة والجمارك وقدّم الإقرار الزكوي",
      "ادفع المستحق الظاهر في البوابة واحتفظ بإشعار السداد",
      "اطلب إصدار شهادة الزكاة بعد قبول الإقرار والسداد",
      "نزّل الشهادة وأرشفها هنا وحدّث تاريخ انتهائها",
    ],
    links: [{ label: "هيئة الزكاة والضريبة والجمارك", url: "https://zatca.gov.sa" }],
  },
  tax: {
    kind: "tax", typeLabel: "شهادة ضريبة القيمة المضافة",
    authority: "هيئة الزكاة والضريبة والجمارك", responsible: ACCOUNTANT, leadDays: 30, known: true,
    steps: [
      "تحقق من تسجيل المنشأة في ضريبة القيمة المضافة ومن صحة بياناتها في البوابة",
      "قدّم الإقرارات الضريبية المستحقة وادفع أي مبالغ ظاهرة قبل طلب الشهادة",
      "ادخل بوابة هيئة الزكاة والضريبة والجمارك واطلب شهادة التسجيل الضريبي",
      "نزّل الشهادة وأرشفها هنا وحدّث بياناتها وتاريخ انتهائها إن وجد",
    ],
    links: [{ label: "هيئة الزكاة والضريبة والجمارك", url: "https://zatca.gov.sa" }],
  },
  iqama: {
    kind: "iqama", typeLabel: "إقامة",
    authority: "المديرية العامة للجوازات — مقيم وأبشر أعمال", responsible: HR, leadDays: 30, known: true,
    steps: [
      "تأكد من سريان التأمين الطبي ورخصة العمل للموظف قبل بدء التجديد",
      "ادخل منصة مقيم أو أبشر أعمال واختر تجديد الإقامة للموظف",
      "راجع الرسوم والمقابل المالي والغرامات إن ظهرت ثم ادفع إلكترونياً",
      "تابع حالة الطلب حتى صدور الإقامة المجددة وتحقق من تاريخ الانتهاء الجديد",
      "حدّث نسخة الإقامة في ملف الموظف وهنا",
    ],
    links: [
      { label: "منصة مقيم", url: "https://muqeem.sa" },
      { label: "أبشر", url: "https://www.absher.sa" },
    ],
  },
  passport: {
    kind: "passport", typeLabel: "جواز سفر",
    authority: "الجوازات عبر أبشر للسعودي، وسفارة بلد الموظف لغير السعودي", responsible: HR, leadDays: 90, known: true,
    steps: [
      "حدد جنسية صاحب الجواز: السعودي يجدد عبر أبشر، وغير السعودي عبر سفارة أو قنصلية بلده",
      "جهّز الصورة والبيانات المطلوبة في قناة التجديد الرسمية لجنسيته",
      "قدّم طلب التجديد وادفع الرسوم المعروضة وتابع موعد الاستلام",
      "بعد صدور الجواز الجديد حدّث بياناته لدى الجوازات وربطه بالإقامة إن كان مقيماً",
      "أرشف نسخة الجواز الجديد وحدّث تاريخ الانتهاء هنا",
    ],
    links: [{ label: "أبشر", url: "https://www.absher.sa" }],
  },
  identity: {
    kind: "identity", typeLabel: "هوية وطنية",
    authority: "وكالة وزارة الداخلية للأحوال المدنية — عبر أبشر", responsible: OWNER, leadDays: 30, known: true,
    steps: [
      "ادخل حساب صاحب الهوية في أبشر واختر خدمات الأحوال المدنية ثم تجديد الهوية الوطنية",
      "تحقق من العنوان الوطني والصورة والبيانات المعروضة وحدّث ما تغيّر",
      "ادفع الرسوم إن ظهرت واختر طريقة استلام البطاقة الجديدة",
      "بعد الاستلام أرشف نسخة الهوية وحدّث تاريخ الانتهاء هنا",
    ],
    links: [{ label: "أبشر", url: "https://www.absher.sa" }],
  },
  contract: {
    kind: "contract", typeLabel: "عقد",
    authority: "طرفا العقد، ويوثق عقد العمل في منصة قوى", responsible: OWNER, leadDays: 45, known: true,
    steps: [
      "راجع بنود العقد الحالية: المدة وشرط التجديد أو الإنهاء ومهلة الإشعار",
      "اتفق مع الطرف الآخر على التجديد أو التعديل قبل انتهاء مهلة الإشعار",
      "وقّع النسخة المجددة من الطرفين ووثّق عقد العمل في منصة قوى إن كان عقد عمل",
      "أرشف النسخة الموقعة هنا وحدّث تاريخي البدء والانتهاء",
    ],
    links: [{ label: "منصة قوى", url: "https://www.qiwa.sa" }],
  },
  medical_insurance: {
    kind: "medical_insurance", typeLabel: "تأمين طبي",
    authority: "شركة التأمين المتعاقد معها، بإشراف مجلس الضمان الصحي", responsible: HR, leadDays: 30, known: true,
    steps: [
      "اطلب عرض تجديد من شركة التأمين الحالية وقارنه ببدائل إن رغبت",
      "راجع قائمة المؤمن عليهم (الموظفون وتابعوهم) وحدّث من التحق أو غادر",
      "اعتمد الوثيقة وادفع القسط وتأكد من تفعيل التغطية دون انقطاع",
      "استلم وثيقة التأمين وبطاقات الأعضاء وأرشف الوثيقة هنا وحدّث تاريخ انتهائها",
    ],
    links: [{ label: "مجلس الضمان الصحي", url: "https://www.chi.gov.sa" }],
  },
  chamber: {
    kind: "chamber", typeLabel: "شهادة الغرفة التجارية",
    authority: "الغرفة التجارية المسجلة فيها المنشأة", responsible: ADMIN, leadDays: 30, known: true,
    steps: [
      "تأكد من سريان السجل التجاري قبل تجديد عضوية الغرفة",
      "ادخل بوابة الغرفة التجارية لمنطقتك واختر تجديد العضوية",
      "راجع بيانات المنشأة والرسوم المعروضة ثم ادفع إلكترونياً",
      "نزّل شهادة العضوية المحدثة وأرشفها هنا وحدّث تاريخ انتهائها",
    ],
    links: [{ label: "اتحاد الغرف السعودية", url: "https://fsc.org.sa" }],
  },
  saudization: {
    kind: "saudization", typeLabel: "شهادة السعودة ونطاقات",
    authority: "وزارة الموارد البشرية والتنمية الاجتماعية — منصة قوى", responsible: HR, leadDays: 14, known: true,
    steps: [
      "ادخل منصة قوى وراجع نسبة التوطين ونطاق المنشأة الحالي",
      "تحقق من تسجيل جميع الموظفين السعوديين في التأمينات الاجتماعية",
      "اطلب إصدار شهادة السعودة من خدمات المنشأة في قوى",
      "نزّل الشهادة وأرشفها هنا وحدّث تاريخ انتهائها كما هو مدون فيها",
    ],
    links: [{ label: "منصة قوى", url: "https://www.qiwa.sa" }],
  },
  bank_certificate: {
    kind: "bank_certificate", typeLabel: "شهادة بنكية",
    authority: "البنك الذي تتعامل معه المنشأة", responsible: ACCOUNTANT, leadDays: 14, known: true,
    steps: [
      "حدد الجهة التي تطلب الشهادة والبيانات المطلوب إثباتها فيها",
      "اطلب الشهادة من فرع البنك أو قنواته الإلكترونية للشركات",
      "راجع بيانات الشهادة قبل استلامها (الاسم ورقم الحساب والغرض)",
      "أرشف الشهادة هنا وحدّث تاريخ إصدارها وانتهائها إن وجد",
    ],
    links: [],
  },
  driving_license: {
    kind: "driving_license", typeLabel: "رخصة قيادة",
    authority: "الإدارة العامة للمرور — عبر أبشر", responsible: OWNER, leadDays: 30, known: true,
    steps: [
      "ادخل حساب صاحب الرخصة في أبشر واختر خدمات المرور ثم تجديد رخصة القيادة",
      "تأكد من سريان الفحص الطبي وسداد المخالفات إن ظهرت",
      "ادفع الرسوم المعروضة واختر طريقة استلام الرخصة الجديدة",
      "أرشف نسخة الرخصة وحدّث تاريخ الانتهاء هنا",
    ],
    links: [{ label: "أبشر", url: "https://www.absher.sa" }],
  },
  unknown: {
    kind: "unknown", typeLabel: "مستند غير مصنف",
    authority: "غير معروفة من بيانات المستند", responsible: ADMIN, leadDays: 30, known: false,
    steps: [
      "هذا النوع غير معروف للنظام، فلا توجد خطوات رسمية مؤكدة له هنا",
      "اقرأ جهة الإصدار من المستند نفسه وتواصل معها أو ادخل بوابتها الرسمية المعروفة لديك",
      "جهّز نسخة المستند الحالي وأي مستندات داعمة تطلبها الجهة",
      "بعد التجديد أرشف النسخة الجديدة وحدّث النوع والجهة والتواريخ هنا حتى يصنف بدقة",
    ],
    links: [],
  },
};

export const renewalGuide = (kind: DocumentKind): RenewalGuide => RENEWAL_GUIDES[kind];

/** تاريخ بدء التجديد المقترح: الانتهاء ناقص مهلة الدليل. */
export function renewalStartBy(doc: Pick<UnifiedDocument, "expiryDate" | "kind">): string {
  if (!dayOf(doc.expiryDate)) return "";
  return addDays(doc.expiryDate, -renewalGuide(doc.kind).leadDays);
}

/* ===== توحيد المصادر الثلاثة ===== */
function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
}
const asRecord = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const fileNameOf = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** رابط تخزين Supabase (عام/موقّع قديم) يتحول لمسار خاص يُفتح برابط
 * موقّع قصير فقط؛ الرابط الخارجي الحقيقي يبقى رابطاً كما هو. */
export function parseStorageUrl(raw: string): { bucket: string; path: string } | null {
  const m = raw.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+?)(?:\?.*)?$/);
  if (!m) return null;
  try { return { bucket: decodeURIComponent(m[1]), path: decodeURIComponent(m[2]) }; }
  catch { return { bucket: m[1], path: m[2] }; }
}

/** مسار تخزين خاص يبدأ بشركة المالك حتى تفرضه سياسات التخزين. */
export const companyStoragePath = (companyId: string, folder: string, fileName: string) =>
  `${companyId}/${folder}/${fileName}`;

function attachmentFrom(value: unknown, defaultBucket: string): Attachment | null {
  const raw = str(value).trim();
  if (!raw) return null;
  const stored = parseStorageUrl(raw);
  if (stored) return { kind: "storage", value: stored.path, bucket: stored.bucket, fileName: fileNameOf(stored.path) };
  if (/^https?:\/\//i.test(raw)) return { kind: "url", value: raw, bucket: "", fileName: fileNameOf(raw.split("?")[0]) };
  // مسار تخزين: قد يبدأ باسم الحاوية (documents/partners/...)
  const knownBuckets = ["documents", "employee-files", "employee-photos"];
  const first = raw.split("/")[0];
  if (knownBuckets.includes(first)) {
    return { kind: "storage", value: raw.slice(first.length + 1), bucket: first, fileName: fileNameOf(raw) };
  }
  return { kind: "storage", value: raw, bucket: defaultBucket, fileName: fileNameOf(raw) };
}

export function fromCompanyDocument(row: Row, ownerName = ""): UnifiedDocument {
  const meta = asRecord(parseJson(row.metadata));
  const rawType = str(row.type);
  const title = str(row.title) || rawType;
  const reminder = Array.isArray(row.reminder_days)
    ? row.reminder_days.map((n) => Number(n)).filter((n) => Number.isFinite(n)) : [];
  return {
    id: `company:${str(row.id)}`, sourceId: str(row.id), ownerKind: "company",
    ownerId: str(row.company_id), ownerName,
    title, rawType, kind: classifyDocument(rawType, title),
    number: str(row.number),
    issuer: str(meta.issuer ?? meta.issuing_authority ?? meta.authority ?? row.issuer),
    issueDate: dayOf(row.issue_date), expiryDate: dayOf(row.expiry_date),
    attachment: attachmentFrom(row.document_url, "documents"),
    notes: str(meta.notes ?? row.notes),
    reminderDays: reminder, createdAt: str(row.created_at), size: null,
  };
}

export function fromEmployeeDocument(row: Row, ownerName = ""): UnifiedDocument {
  const rawType = str(row.doc_type ?? row.type);
  const title = str(row.title) || rawType;
  const meta = asRecord(parseJson(row.metadata));
  return {
    id: `employee:${str(row.id)}`, sourceId: str(row.id), ownerKind: "employee",
    ownerId: str(row.employee_id), ownerName,
    title, rawType, kind: classifyDocument(rawType, title),
    number: str(row.number ?? meta.number),
    issuer: str(row.issuer ?? meta.issuer ?? meta.issuing_authority),
    issueDate: dayOf(row.issued_date ?? row.issue_date), expiryDate: dayOf(row.expiry_date),
    attachment: attachmentFrom(row.storage_path ?? row.document_url ?? row.url, "documents"),
    notes: str(row.notes ?? meta.notes),
    reminderDays: [], createdAt: str(row.created_at), size: null,
  };
}

/** مستندات الموظف القديمة JSON داخل صف الموظف (name/url/type) مع انتهاء إن سجل. */
export function fromEmployeeJsonDocuments(employee: Row): UnifiedDocument[] {
  const docs = parseJson(employee.documents);
  if (!Array.isArray(docs)) return [];
  const expiryRaw = parseJson(employee.documents_expiry);
  const expiryByKey = new Map<string, string>();
  if (Array.isArray(expiryRaw)) {
    for (const item of expiryRaw) {
      const r = asRecord(item);
      const key = str(r.name ?? r.title ?? r.type);
      if (key) expiryByKey.set(key, dayOf(r.expiry_date ?? r.expiry));
    }
  } else if (expiryRaw && typeof expiryRaw === "object") {
    for (const [k, v] of Object.entries(expiryRaw as Row)) expiryByKey.set(k, dayOf(v));
  }
  return docs.map((item, i) => {
    const r = asRecord(item);
    const title = str(r.name ?? r.title ?? r.filename) || `document-${i + 1}`;
    const rawType = str(r.doc_type ?? r.kind ?? "");
    return {
      id: `employee-json:${str(employee.id)}:${i}`, sourceId: str(employee.id),
      ownerKind: "employee" as const, ownerId: str(employee.id), ownerName: str(employee.name),
      title, rawType, kind: classifyDocument(rawType, title),
      number: str(r.number), issuer: str(r.issuer ?? r.issuing_authority),
      issueDate: dayOf(r.issue_date ?? r.issued_date ?? r.uploaded_at),
      expiryDate: dayOf(r.expiry_date) || expiryByKey.get(title) || expiryByKey.get(rawType) || "",
      attachment: attachmentFrom(r.url ?? r.storage_path, "employee-files"),
      notes: str(r.notes), reminderDays: [], createdAt: str(r.uploaded_at),
      size: Number(r.size) > 0 ? Number(r.size) : null,
    };
  });
}

export function fromPartnerDocuments(partner: Row): UnifiedDocument[] {
  const docs = parseJson(partner.documents);
  if (!Array.isArray(docs)) return [];
  return docs.map((item, i) => {
    const r = asRecord(item);
    const rawType = str(r.type ?? r.doc_type);
    const title = str(r.title ?? r.filename ?? r.name) || rawType || `document-${i + 1}`;
    return {
      id: `partner:${str(partner.id)}:${i}`, sourceId: str(partner.id),
      ownerKind: "partner" as const, ownerId: str(partner.id), ownerName: str(partner.name),
      title, rawType, kind: classifyDocument(rawType, title),
      number: str(r.number), issuer: str(r.issuer ?? r.issuing_authority),
      issueDate: dayOf(r.issue_date ?? r.issued_date ?? r.uploaded_at),
      expiryDate: dayOf(r.expiry_date ?? r.expiry),
      attachment: attachmentFrom(r.url ?? r.storage_path, "documents"),
      notes: str(r.notes), reminderDays: [], createdAt: str(r.uploaded_at),
      size: Number(r.size) > 0 ? Number(r.size) : null,
    };
  });
}

/** دمج وإزالة تكرار المرفق نفسه (JSON قديم مقابل جدول) وترتيب بالأقرب انتهاء. */
export function mergeDocuments(docs: UnifiedDocument[]): UnifiedDocument[] {
  const seen = new Set<string>();
  const out: UnifiedDocument[] = [];
  for (const d of docs) {
    const key = d.attachment
      ? `${d.ownerKind}:${d.ownerId}:${d.attachment.bucket}:${d.attachment.value}`
      : d.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out.sort((a, b) => {
    if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return a.title.localeCompare(b.title, "ar-SA-u-nu-latn");
  });
}

/* ===== مهمة التجديد والتنبيه ===== */
export const renewalMarker = (doc: UnifiedDocument) =>
  `[renewal:${doc.id}:${doc.expiryDate || "no-expiry"}]`;

export function renewalPriority(daysLeft: number | null): "high" | "medium" | "low" {
  if (daysLeft === null) return "low";
  if (daysLeft <= 7) return "high";
  if (daysLeft <= 30) return "medium";
  return "low";
}

/** صف مهمة في project_tasks (جدول المهام العام القائم) بخطوات التجديد. */
export function buildRenewalTask(doc: UnifiedDocument, today: string, createdBy: string): Row {
  const guide = renewalGuide(doc.kind);
  const { daysLeft } = documentStatus(doc.expiryDate, today);
  const startBy = renewalStartBy(doc);
  const due = startBy && startBy > today ? startBy : today;
  const lines = [
    `مستند: ${doc.title}${doc.ownerName ? ` — ${doc.ownerName}` : ""}`,
    doc.expiryDate ? `تاريخ الانتهاء: ${doc.expiryDate}` : "تاريخ الانتهاء غير مسجل في البيانات",
    startBy ? `بدء التجديد المقترح: ${startBy} (قبل ${guide.leadDays} يوماً من الانتهاء)` : "",
    `المسؤول المقترح: ${guide.responsible}`,
    `الجهة: ${doc.issuer || guide.authority}`,
    "خطوات التجديد:",
    ...guide.steps.map((s, i) => `${i + 1}. ${s}`),
    ...guide.links.map((l) => `${l.label}: ${l.url}`),
    renewalMarker(doc),
  ].filter(Boolean);
  return {
    title: `تجديد مستند: ${doc.title}${doc.ownerName ? ` (${doc.ownerName})` : ""}`,
    description: lines.join("\n"),
    due_date: due,
    priority: renewalPriority(daysLeft),
    status: "pending",
    project_id: null,
    assignee_id: null,
    created_by: createdBy,
  };
}

/** صف تنبيه في notifications القائم، مرجعه المستند نفسه لمنع التكرار. */
export function buildRenewalNotification(doc: UnifiedDocument, today: string): Row {
  const guide = renewalGuide(doc.kind);
  const { daysLeft } = documentStatus(doc.expiryDate, today);
  const startBy = renewalStartBy(doc);
  return {
    title: `تجديد مستند: ${doc.title}`,
    description: doc.expiryDate
      ? `ينتهي في ${doc.expiryDate}${daysLeft !== null ? ` (المتبقي ${daysLeft} يوماً)` : ""}. ابدأ التجديد ${startBy ? `قبل ${startBy}` : "الآن"} — المسؤول المقترح: ${guide.responsible}.`
      : `تاريخ الانتهاء غير مسجل؛ راجع المستند وحدّث بياناته ثم جدّده — المسؤول المقترح: ${guide.responsible}.`,
    type: "document_renewal",
    priority: renewalPriority(daysLeft),
    status: "unread",
    due_date: startBy && startBy > today ? startBy : today,
    reference_type: `${doc.ownerKind}_document`,
    reference_id: doc.sourceId || doc.ownerId,
    metadata: {
      document_key: doc.id, expiry_date: doc.expiryDate, start_by: startBy,
      responsible: guide.responsible, guide_kind: doc.kind, marker: renewalMarker(doc),
    },
  };
}

/** هل سبق إنشاء مهمة/تنبيه لهذا المستند وتاريخ انتهائه نفسه؟ */
export function renewalAlreadyCreated(
  doc: UnifiedDocument, tasks: Row[] | null, notifications: Row[] | null,
): { task: boolean; notification: boolean } {
  const marker = renewalMarker(doc);
  const task = (tasks ?? []).some((t) => str(t.description).includes(marker)
    && !["completed", "cancelled", "done"].includes(str(t.status)));
  const notification = (notifications ?? []).some((n) => {
    const meta = asRecord(parseJson(n.metadata));
    return str(meta.marker) === marker || str(meta.document_key) === doc.id
      && str(meta.expiry_date) === doc.expiryDate;
  });
  return { task, notification };
}

/** كل مفاتيح القاموس التي يستعملها هذا الملف (لاختبار اكتمال الترجمة). */
export function documentDictKeys(): string[] {
  const keys = new Set<string>();
  for (const g of Object.values(RENEWAL_GUIDES)) {
    keys.add(g.typeLabel); keys.add(g.authority); keys.add(g.responsible);
    g.steps.forEach((s) => keys.add(s));
    g.links.forEach((l) => keys.add(l.label));
  }
  return [...keys];
}
