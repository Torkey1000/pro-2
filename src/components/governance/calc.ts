/* منطق حوكمة نقي: صلاحيات، مراجع سعودية، أتمتة غياب، تكلفة موظف.
   المراجع تحققت 2026-12-27 من GOSI/HRSD/قوى/مدد الرسمية.
   النص النظامي ≠ لائحة المنشأة ≠ سياسة الشركة الداخلية. */
import { round2 } from "../finance/calc.ts";

export const VERIFIED_AT = "2026-12-27";

export type Role = "owner" | "admin" | "hr" | "accountant" | "project_manager" | "employee" | "viewer" | "member";
export const ROLE_LABEL: Record<Role, string> = {
  owner: "مالك", admin: "مدير نظام", hr: "موارد بشرية", accountant: "محاسب",
  project_manager: "مدير مشروع", employee: "موظف", viewer: "مستثمر/قراءة فقط", member: "عضو",
};
export const MODULES = ["المشاريع","المخزون","المشتريات","الموارد البشرية","الرواتب","الحضور",
  "المحاسبة","الزكاة والضرائب","المستندات","الشركاء","الحوكمة والصلاحيات"] as const;
export const ACTIONS = ["عرض","إضافة","تعديل","حذف ناعم","اعتماد","ترحيل","عكس/تصحيح","تصدير"] as const;

/** مصفوفة افتراضية: من يصلح ماذا. المالك كل شيء، المستثمر عرض فقط،
    المرحّل/المقدم لا يُحذف لأحد: عكس/تصحيح موثق فقط. */
export function defaultPermission(role: Role, module: string, action: string): boolean {
  if (role === "owner") return true;
  if (role === "viewer") return action === "عرض";
  if (role === "admin") return module !== "الشركاء" || action !== "حذف ناعم";
  if (role === "hr") return ["الموارد البشرية","الحضور"].includes(module)
    || (module === "الرواتب" && action === "عرض");
  if (role === "accountant") return ["المحاسبة","الزكاة والضرائب","المشتريات"].includes(module)
    || (module === "الرواتب" && ["عرض","تصدير"].includes(action));
  if (role === "project_manager") return ["المشاريع","المخزون"].includes(module)
    || (module === "المشتريات" && ["عرض","إضافة"].includes(action));
  if (role === "employee") return action === "عرض" && ["الحضور","المشاريع"].includes(module);
  return action === "عرض";
}

export interface PolicyRef {
  code: string; title: string; category: string; article: string;
  summary: string; source_name: string; source_url: string; verified_at: string;
}
const HRSD_LABOR = "https://www.hrsd.gov.sa/knowledge-centre/decisions-and-regulations/regulation-and-procedures/%D9%86%D8%B8%D8%A7%D9%85-%D8%A7%D9%84%D8%B9%D9%85%D9%84";
export const POLICY_REFERENCES: PolicyRef[] = [
  { code: "LABOR-84", title: "مكافأة نهاية الخدمة", category: "نظام العمل", article: "المادة 84",
    summary: "نصف شهر عن كل سنة من الخمس الأولى، وشهر عن كل سنة تالية، على الأجر الأخير، وأجزاء السنة تناسبياً.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-85", title: "مكافأة الاستقالة", category: "نظام العمل", article: "المادة 85",
    summary: "أقل من سنتين: لا مكافأة. 2-5 سنوات: الثلث. أكثر من 5 وأقل من 10: الثلثان. 10 فأكثر: كاملة.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-109", title: "الإجازة السنوية", category: "نظام العمل", article: "المواد 109-111",
    summary: "21 يوماً سنوياً، و30 يوماً بعد 5 سنوات متصلة، بأجر مقدم، ولا بدل نقدي أثناء الخدمة.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-117", title: "الإجازة المرضية", category: "نظام العمل", article: "المادة 117",
    summary: "30 يوماً بأجر كامل، ثم 60 بثلاثة أرباع الأجر، ثم 30 دون أجر، في السنة من أول إجازة مرضية.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-98", title: "ساعات العمل والراحة", category: "نظام العمل", article: "المواد 98-105",
    summary: "8 ساعات يومياً أو 48 أسبوعياً، ورمضان 6/36 للمسلمين، وراحة أسبوعية 24 ساعة بأجر كامل.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-107", title: "العمل الإضافي", category: "نظام العمل", article: "المادة 107",
    summary: "أجر الساعة + 50% من الأجر الأساسي، وساعات العطل والأعياد كلها إضافية.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-66", title: "الجزاءات وحدودها", category: "نظام العمل", article: "المواد 66-73",
    summary: "لا جزاء خارج النظام/اللائحة، لا أكثر من جزاء واحد للمخالفة، غرامة المخالفة بحد أقصى أجر 5 أيام، واقتطاع الغرامات بحد أقصى أجر 5 أيام شهرياً، وتحقيق وإخطار كتابي قبل الجزاء.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "LABOR-80-7", title: "الفصل بسبب الغياب", category: "نظام العمل", article: "المادة 80/7",
    summary: "أكثر من 30 يوماً متقطعة أو أكثر من 15 متصلة في السنة العقدية، بعد إنذار كتابي عند 20/10 أيام وإتاحة الاعتراض.",
    source_name: "وزارة الموارد البشرية — نظام العمل", source_url: HRSD_LABOR, verified_at: VERIFIED_AT },
  { code: "WORK-RULES-ABSENCE", title: "جدول جزاءات الغياب — النموذج الموحد", category: "لائحة تنظيم العمل", article: "مخالفات مواعيد العمل",
    summary: "غياب يوم دون عذر: 50% من الأجر اليومي أول مرة ثم يوم فيومان فثلاثة. الغياب المتصل 2-6 أيام: غرامة يومين إضافة إلى حسم أجر مدة الغياب. الجدول الفعلي هو لائحة المنشأة المعتمدة، والنموذج الموحد مرجع قابل للتهيئة.",
    source_name: "اللائحة التنفيذية لنظام العمل وملحقاتها", source_url: "https://www.hrsd.gov.sa/knowledge-centre/decisions-and-regulations/regulation-and-procedures/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%A9-%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%AF%D9%8A%D8%A9-%D9%84%D9%86%D8%B8%D8%A7%D9%85-%D8%A7%D9%84%D8%B9%D9%85%D9%84-%D9%88%D9%85%D9%84%D8%AD%D9%82%D8%A7%D8%AA%D9%87%D8%A7", verified_at: VERIFIED_AT },
  { code: "GOSI-RATES", title: "نسب التأمينات الاجتماعية", category: "التأمينات", article: "نظام التأمينات الجديد 2024",
    summary: "سعودي باشتراك سابق قبل 2024-07-03: صاحب عمل 11.75% وموظف 9.75%. سعودي جديد: 12.75%/10.75% في 2026 (معاشات 10% لكل طرف + ساند 0.75% + أخطار 2% صاحب عمل) وتتدرج حتى 11% في 2028. غير سعودي: أخطار مهنية 2% صاحب عمل فقط. سقف الأجر الخاضع 45000.",
    source_name: "المؤسسة العامة للتأمينات الاجتماعية GOSI", source_url: "https://www.gosi.gov.sa/ContactUs/Faq/ByUser/FAQ10", verified_at: VERIFIED_AT },
  { code: "WPS-MUDAD", title: "حماية الأجور — مدد", category: "حماية الأجور", article: "المواد 90-93",
    summary: "دفع بنكي موثق بالوقت والقيمة، ملف حماية الأجور خلال 30 يوماً، والحسم العام بحد أقصى نصف الأجر المستحق.",
    source_name: "منصة مدد", source_url: "https://mudad.com.sa/landing-page/compliance", verified_at: VERIFIED_AT },
  { code: "QIWA-POLICIES", title: "لائحة تنظيم العمل عبر قوى", category: "لائحة تنظيم العمل", article: "خدمة اللوائح",
    summary: "أقل من 50 عاملاً: اختيار النموذج الموحد إلكترونياً. غيرها: لائحة خاصة تراجع وتصدق ثم تعتمد، وتعلن للعمال.",
    source_name: "منصة قوى", source_url: "https://www.qiwa.sa/ar/service-overview/service-providers/law-offices/work-policies", verified_at: VERIFIED_AT },
];

/* ===== أتمتة الغياب =====
   حسم أجر يوم الغياب (لم يُعمل) بند، والغرامة التأديبية بند آخر وفق
   لائحة المنشأة؛ لا أكثر من جزاء واحد للمخالفة (مادة 70 تقريباً ضمن 66-73)،
   والغرامة بحد أقصى أجر 5 أيام. الاقتراح لا يُنفذ إلا باعتماد بشري. */
export interface AbsenceProposal {
  wageDeductionDays: number; fineDays: number; totalDays: number;
  referenceCode: string; note: string; requiresHumanApproval: true;
}
export function absenceProposal(consecutiveDays: number, occurrence: number): AbsenceProposal {
  const days = Math.max(1, Math.floor(consecutiveDays) || 1);
  const occ = Math.min(4, Math.max(1, Math.floor(occurrence) || 1));
  let fine = 0;
  if (days === 1) fine = [0.5, 1, 2, 3][occ - 1];
  else if (days <= 6) fine = [2, 3, 4, 0][occ - 1];
  else if (days <= 10) fine = [4, 5, 0, 0][occ - 1];
  else if (days <= 14) fine = [5, 0, 0, 0][occ - 1];
  fine = Math.min(fine, 5);
  return {
    wageDeductionDays: days, fineDays: fine, totalDays: round2(days + fine),
    referenceCode: "WORK-RULES-ABSENCE",
    note: days > 14
      ? "تجاوز 15 يوماً متصلة: مسار المادة 80/7 بإنذار كتابي وإتاحة اعتراض، لا غرامة تلقائية."
      : "حسم أجر مدة الغياب + غرامة وفق جدول لائحة المنشأة المعتمدة (النموذج الموحد مرجع). لا تنفيذ إلا بعد تحقيق واعتماد بشري.",
    requiresHumanApproval: true,
  };
}

export function absenceMessage(employeeName: string, date: string, lang: "ar" | "en" = "ar"): string {
  return lang === "ar"
    ? `السلام عليكم ${employeeName}، لم يُسجل حضورك اليوم ${date}. هل أنت بخير؟ نرجو إفادتنا بسبب الغياب وإرفاق ما يثبت العذر إن وجد، حتى لا يُحتسب غياباً دون عذر ويُتخذ الإجراء النظامي وفق لائحة تنظيم العمل. شكراً لك.`
    : `Hello ${employeeName}, your attendance was not recorded today ${date}. Are you well? Please tell us the reason for your absence and attach proof if available, so it is not recorded as unexcused absence subject to the work-rules procedure. Thank you.`;
}

/* ===== تكلفة موظف سعودية ===== */
export interface EmployeeCostInput {
  isSaudi: boolean; gosiNewSystem: boolean; // سعودي بلا اشتراك قبل 2024-07-03
  basic: number; housing: number; transport: number; otherAllowances: number;
  medicalAnnual: number; ticketAnnual: number; iqamaAnnual: number;
  laborFeesMonthly: number; transferFeeOnce: number; trainingAnnual: number;
  leaveDays: number; dailyHours: number; yearsOfService: number;
  wageCeiling: number;
}
export interface EmployeeCost {
  grossMonthly: number; gosiWage: number;
  employerRate: number; employeeRate: number;
  gosiEmployer: number; gosiEmployee: number;
  eosAccrualMonthly: number; leaveAccrualMonthly: number;
  monthlyExtras: number; totalMonthly: number; totalAnnual: number;
  dailyCost: number; hourlyCost: number; netToEmployee: number;
}
export function gosiRates(isSaudi: boolean, newSystem: boolean) {
  if (!isSaudi) return { employer: 2, employee: 0 };
  return newSystem ? { employer: 12.75, employee: 10.75 } : { employer: 11.75, employee: 9.75 };
}
export function endOfServiceAward(lastWage: number, years: number, reason: "end" | "resignation"): number {
  const y = Math.max(0, years);
  const full = lastWage * (0.5 * Math.min(y, 5) + 1 * Math.max(0, y - 5));
  if (reason === "end") return round2(full);
  if (y < 2) return 0;
  if (y <= 5) return round2(full / 3);
  if (y < 10) return round2(full * 2 / 3);
  return round2(full);
}
export function employeeCost(i: EmployeeCostInput): EmployeeCost {
  const gross = round2(i.basic + i.housing + i.transport + i.otherAllowances);
  const wage = gross <= 0 ? 0 : round2(Math.min(i.basic + i.housing, i.wageCeiling || 45000));
  const rates = gosiRates(i.isSaudi, i.gosiNewSystem);
  const gosiEmployer = round2(wage * rates.employer / 100);
  const gosiEmployee = round2(wage * rates.employee / 100);
  // استحقاق شهري تقريبي لمكافأة نهاية الخدمة على الأجر الإجمالي الحالي
  const eosRate = i.yearsOfService < 5 ? 0.5 / 12 : 1 / 12;
  const eosAccrualMonthly = round2(gross * eosRate);
  const leaveAccrualMonthly = round2(gross / 30 * (i.leaveDays || 21) / 12);
  const monthlyExtras = round2((i.medicalAnnual + i.ticketAnnual + i.iqamaAnnual + i.trainingAnnual) / 12
    + (i.isSaudi ? 0 : i.laborFeesMonthly) + i.transferFeeOnce / 12);
  const totalMonthly = round2(gross + gosiEmployer + eosAccrualMonthly + monthlyExtras);
  return {
    grossMonthly: gross, gosiWage: wage,
    employerRate: rates.employer, employeeRate: rates.employee,
    gosiEmployer, gosiEmployee, eosAccrualMonthly, leaveAccrualMonthly,
    monthlyExtras, totalMonthly, totalAnnual: round2(totalMonthly * 12),
    dailyCost: round2(totalMonthly / 30),
    hourlyCost: round2(totalMonthly / 30 / (i.dailyHours || 8)),
    netToEmployee: round2(gross - gosiEmployee),
  };
}
