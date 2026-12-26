import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExternalLink, Landmark } from "lucide-react";
import { Bi, t as tr, useLanguage } from "@/i18n";

interface Integration {
  nameAr: string; nameEn: string; url?: string;
  purposeAr: string; purposeEn: string;
  pathAr: string; pathEn: string;
  needsAr: string; needsEn: string;
  manualAr: string; manualEn: string;
}

const ITEMS: Integration[] = [
  { nameAr: "هيئة الزكاة والضريبة والجمارك — فاتورة", nameEn: "ZATCA — Fatoora e-invoicing", url: "https://fatoora.zatca.gov.sa/",
    purposeAr: "ربط الفوترة الإلكترونية (المرحلة الثانية): إصدار فواتير مختومة تشفيرياً وإرسالها للهيئة للمصادقة أو الإبلاغ.",
    purposeEn: "Phase-2 e-invoicing: cryptographically stamped invoices submitted to ZATCA for clearance or reporting.",
    pathAr: "المسار الرسمي: بوابة فاتورة بحساب الهيئة (إيراد)، توليد رمز OTP لوحدة الحل، ثم إتمام التأهيل واختبارات الامتثال للحصول على CSID إنتاجي. الأهلية على دفعات تعلنها الهيئة للمسجلين في ضريبة القيمة المضافة.",
    pathEn: "Official path: Fatoora portal with ZATCA (ERAD) credentials, generate an OTP for the solution unit, complete onboarding and compliance checks to obtain a production CSID. Eligibility rolls out in waves for VAT-registered taxpayers.",
    needsAr: "يلزم للتفعيل: وحدة فوترة متوافقة في النظام، بيانات المنشأة والرقم الضريبي، واعتماد المالك لتوليد OTP وربط الوحدة. لا مفاتيح تُحفظ هنا قبل ذلك.",
    needsEn: "To activate: a compliant invoicing unit in this system, establishment and VAT details, and owner approval to generate the OTP and onboard the unit. No keys are stored here before then.",
    manualAr: "البديل اليدوي الموثق: إصدار الفاتورة من النظام وحفظ نسختها ومستندها، ومتابعة الإقرارات في بوابة الهيئة حتى يتم الربط.",
    manualEn: "Documented manual alternative: issue and archive invoices in this system and handle returns on the ZATCA portal until integration is live." },
  { nameAr: "منصة قوى", nameEn: "Qiwa", url: "https://www.qiwa.sa/",
    purposeAr: "عقود العمل وتوثيقها، رخص العمل، نقل الخدمات، نطاق التوطين وشهاداته.",
    purposeEn: "Employment contracts and attestation, work permits, service transfers, Saudization band and certificates.",
    pathAr: "المسار الرسمي: حساب منشأة في قوى عبر النفاذ الوطني، وتنفيذ الخدمات داخل المنصة. أي ربط آلي يكون عبر قنوات التكامل الرسمية للوزارة عند إتاحتها للمنشأة.",
    pathEn: "Official path: an establishment account on Qiwa via Nafath, with services performed inside the platform. Any automated link uses the ministry's official integration channels when made available to the establishment.",
    needsAr: "يلزم للتفعيل: حساب منشأة مفعّل وصلاحية مفوض، وبيانات موظفين مطابقة لملفات النظام.",
    needsEn: "To activate: an active establishment account with an authorized delegate, and employee data matching system records.",
    manualAr: "البديل اليدوي الموثق: تصدير بيانات الموظفين والعقود من النظام وإدخالها في قوى، وحفظ أرقام العقود والرخص في ملف الموظف ومستنداته.",
    manualEn: "Documented manual alternative: export employee and contract data from this system, enter it in Qiwa, and store contract/permit numbers in employee files and documents." },
  { nameAr: "منصة مدد — حماية الأجور", nameEn: "Mudad — Wage Protection", url: "https://mudad.com.sa/",
    purposeAr: "رفع ملفات الأجور الشهرية وإثبات صرف الرواتب ضمن نظام حماية الأجور.",
    purposeEn: "Monthly wage-file submission and proof of salary payment under the Wage Protection System.",
    pathAr: "المسار الرسمي: حساب منشأة في مدد ورفع ملف الأجور بصيغته المعتمدة عبر المنصة أو البنك.",
    pathEn: "Official path: an establishment account on Mudad and submission of the wage file in its approved format via the platform or bank.",
    needsAr: "يلزم للتفعيل: مسير رواتب معتمد في النظام، آيبانات الموظفين، وحساب منشأة في مدد.",
    needsEn: "To activate: an approved payroll run in this system, employee IBANs, and a Mudad establishment account.",
    manualAr: "البديل اليدوي الموثق: توليد ملف أجور من مسير الرواتب ورفعه يدوياً في مدد، وحفظ رقم الرفع ونتيجته في مستندات الفترة.",
    manualEn: "Documented manual alternative: generate the wage file from payroll, upload it manually in Mudad, and archive the submission reference and result with the period documents." },
  { nameAr: "التأمينات الاجتماعية GOSI", nameEn: "GOSI Social Insurance", url: "https://www.gosi.gov.sa/",
    purposeAr: "تسجيل المنشأة والمشتركين، الاشتراكات الشهرية، الأخطار المهنية وساند، وشهادات التأمينات.",
    purposeEn: "Establishment and subscriber registration, monthly contributions, occupational hazards and SANED, and insurance certificates.",
    pathAr: "المسار الرسمي: حساب صاحب عمل في التأمينات عبر النفاذ الوطني، وإدارة المشتركين والاشتراكات داخل البوابة.",
    pathEn: "Official path: an employer account with GOSI via Nafath, managing subscribers and contributions inside the portal.",
    needsAr: "يلزم للتفعيل: رقم منشأة التأمينات، أجور خاضعة محدثة من الرواتب، وصلاحية مفوض.",
    needsEn: "To activate: the GOSI establishment number, up-to-date contributory wages from payroll, and an authorized delegate.",
    manualAr: "البديل اليدوي الموثق: تصدير كشف المشتركين والأجور من النظام ومطابقته في بوابة التأمينات شهرياً وحفظ الفاتورة والسداد.",
    manualEn: "Documented manual alternative: export subscribers and wages from this system, reconcile monthly on the GOSI portal, and archive invoices and payments." },
  { nameAr: "النفاذ الوطني / يقين", nameEn: "Nafath / Yaqeen identity verification", url: "https://www.iam.gov.sa/",
    purposeAr: "التحقق من الهوية والدخول الموحد، وخدمات التحقق من بيانات الأفراد والمنشآت عبر يقين.",
    purposeEn: "Identity verification and single sign-on, plus Yaqeen data-verification services for individuals and establishments.",
    pathAr: "المسار الرسمي: الدخول للمنصات الحكومية بالنفاذ الوطني؛ وخدمات يقين تعاقدية عبر مزود الخدمة المعتمد (علم) باتفاقية وصلاحيات محددة الغرض.",
    pathEn: "Official path: government-platform sign-in via Nafath; Yaqeen services are contractual through the authorized provider (Elm) under an agreement with purpose-limited permissions.",
    needsAr: "يلزم للتفعيل: اتفاقية خدمة يقين واعتماد حالة استخدام وموافقات الخصوصية قبل أي تحقق آلي.",
    needsEn: "To activate: a Yaqeen service agreement, an approved use case, and privacy consents before any automated verification.",
    manualAr: "البديل اليدوي الموثق: التحقق من الهوية والمستندات عند التعاقد وحفظ نسخها في ملف الموظف/الشريك دون استعلام آلي.",
    manualEn: "Documented manual alternative: verify identity and documents at contracting and archive copies in employee/partner files without automated queries." },
  { nameAr: "بلدي — الرخص البلدية", nameEn: "Balady — municipal licences", url: "https://balady.gov.sa/",
    purposeAr: "الرخص التجارية والمهنية للمنشأة ولوحاتها وتجديدها ومتابعة انتهائها.",
    purposeEn: "Commercial and professional municipal licences, signage, renewals and expiry tracking.",
    pathAr: "المسار الرسمي: حساب منشأة في بلدي عبر النفاذ الوطني وإصدار/تجديد الرخص داخل المنصة.",
    pathEn: "Official path: an establishment account on Balady via Nafath, issuing and renewing licences inside the platform.",
    needsAr: "يلزم للتفعيل: سجل تجاري وعقد موقع ورخصة قائمة لربط تواريخ الانتهاء بتنبيهات المستندات.",
    needsEn: "To activate: commercial registration, premises contract, and the current licence so expiry dates feed document alerts.",
    manualAr: "البديل اليدوي الموثق: تسجيل الرخصة وتاريخ انتهائها في مستندات النظام لتصل التنبيهات، والتجديد يدوياً في بلدي.",
    manualEn: "Documented manual alternative: record the licence and expiry in system documents for alerts, and renew manually on Balady." },
  { nameAr: "السجل التجاري — المركز السعودي للأعمال", nameEn: "Commercial Registration — Saudi Business Center", url: "https://business.sa/",
    purposeAr: "إصدار وتعديل وتجديد السجل التجاري وعقد التأسيس والاسم التجاري.",
    purposeEn: "Issuing, amending and renewing the commercial registration, articles of association and trade name.",
    pathAr: "المسار الرسمي: المركز السعودي للأعمال ووزارة التجارة عبر النفاذ الوطني، وتعديلات عقد التأسيس توثق هناك وتنعكس على سجل الحصص.",
    pathEn: "Official path: Saudi Business Center and Ministry of Commerce via Nafath; articles amendments are executed there and reflected in the ownership ledger.",
    needsAr: "يلزم للتفعيل: بيانات السجل وعقد التأسيس الحاليين ومطابقتهما مع بيانات الشركة والشركاء في النظام.",
    needsEn: "To activate: current CR and articles data reconciled with company and partner records in this system.",
    manualAr: "البديل اليدوي الموثق: حفظ السجل وعقد التأسيس في مستندات النظام وتسجيل أي تعديل كحدث ملكية موثق بعد إتمامه رسمياً.",
    manualEn: "Documented manual alternative: archive the CR and articles in system documents and record any amendment as a documented ownership event after official completion." },
  { nameAr: "منصة اعتماد — المشتريات الحكومية", nameEn: "Etimad — government procurement", url: "https://etimad.sa/",
    purposeAr: "تسجيل الموردين والمنافسات الحكومية والعقود والمطالبات المالية.",
    purposeEn: "Supplier registration, government tenders, contracts and financial claims.",
    pathAr: "المسار الرسمي: تسجيل منشأة كمورد في اعتماد عبر النفاذ الوطني واستكمال ملف المورد وشهاداته.",
    pathEn: "Official path: register the establishment as a supplier on Etimad via Nafath and complete the supplier profile and certificates.",
    needsAr: "يلزم للتفعيل: سجل تجاري وشهادات زكاة وتأمينات وسعودة سارية من مستندات النظام.",
    needsEn: "To activate: commercial registration and valid zakat, GOSI and Saudization certificates from system documents.",
    manualAr: "البديل اليدوي الموثق: متابعة المنافسات وتقديم العروض في اعتماد يدوياً، وإنشاء المشروع والعقد في النظام عند الترسية.",
    manualEn: "Documented manual alternative: track tenders and submit bids manually on Etimad, creating the project and contract here upon award." },
];

export default function IntegrationsCenter() {
  const { lang } = useLanguage();
  const pick = (ar: string, en: string) => (lang === "ar" ? ar : en);
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border bg-accent/40 p-4">
        <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <p className="text-sm leading-relaxed">
          {pick("هذه الجهات غير مربوطة آلياً بعد، ولا يدّعي النظام أي اتصال بها. الروابط للمعلومات والوصول للبوابة الرسمية فقط، والتفعيل يتم بالمسار الرسمي لكل جهة وباعتماد المالك.",
                "These authorities are not yet connected, and this system claims no link to them. Links are for information and reaching the official portal only; activation follows each authority's official path with owner approval.")}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {ITEMS.map((it) => (
          <Card key={it.nameEn}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base"><Bi ar={it.nameAr} /></CardTitle>
                <Badge variant="outline" className="text-amber-700 border-amber-600">{tr("غير مربوط")}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed">
              <p>{pick(it.purposeAr, it.purposeEn)}</p>
              <p><strong>{tr("مسار الربط والأهلية")}:</strong> {pick(it.pathAr, it.pathEn)}</p>
              <p><strong>{tr("ما يلزم للتفعيل")}:</strong> {pick(it.needsAr, it.needsEn)}</p>
              <p className="text-muted-foreground"><strong>{tr("البديل اليدوي")}:</strong> {pick(it.manualAr, it.manualEn)}</p>
              {it.url && (
                <Button asChild variant="outline" size="sm">
                  <a href={it.url} target="_blank" rel="noreferrer">
                    <ExternalLink className="me-2 h-4 w-4" />{tr("البوابة الرسمية — معلومات فقط")}
                  </a>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
