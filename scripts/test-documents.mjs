// اختبار المستندات والتجديد: تصنيف الأنواع السعودية، أدلة صادقة بروابط
// رسمية معروفة فقط، توحيد مصادر الشركة/الموظف/الشريك، ومهمة+تنبيه بلا تكرار.
import assert from "node:assert";
import fs from "node:fs";
import {
  RENEWAL_GUIDES, buildRenewalNotification, buildRenewalTask, classifyDocument,
  documentDictKeys, documentStatus, fromCompanyDocument, fromEmployeeDocument,
  fromEmployeeJsonDocuments, fromPartnerDocuments, mergeDocuments,
  companyStoragePath, parseStorageUrl, renewalAlreadyCreated, renewalGuide,
  renewalMarker, renewalStartBy,
} from "../src/components/documents/calc.ts";

const today = "2026-12-26";

// تصنيف بالرمز وبالعنوان العربي
assert.equal(classifyDocument("commercial_registration"), "commercial_registration");
assert.equal(classifyDocument("", "رخصة بلدي للمحل"), "municipality_license");
assert.equal(classifyDocument("gosi_certificate"), "gosi");
assert.equal(classifyDocument("", "شهادة التأمينات الاجتماعية"), "gosi");
assert.equal(classifyDocument("", "رخصة عمل — قوى"), "qiwa");
assert.equal(classifyDocument("zakat_certificate"), "zakat");
assert.equal(classifyDocument("", "شهادة ضريبة القيمة المضافة"), "tax");
assert.equal(classifyDocument("iqama"), "iqama");
assert.equal(classifyDocument("", "جواز سفر الموظف"), "passport");
assert.equal(classifyDocument("identity"), "identity");
assert.equal(classifyDocument("contract", "عقد عمل"), "contract");
assert.equal(classifyDocument("", "وثيقة التأمين الطبي للموظفين"), "medical_insurance");
assert.equal(classifyDocument("chamber_of_commerce"), "chamber");
assert.equal(classifyDocument("", "شهادة السعودة"), "saudization");
assert.equal(classifyDocument("", "مستند غريب لا يعرف"), "unknown");
assert.equal(classifyDocument("other", "ورقة داخلية"), "unknown");

// كل دليل معروف: خطوات ومسؤول ومهلة، والروابط من قائمة رسمية معروفة فقط
const ALLOWED = new Set([
  "business.sa.gov.sa", "mc.gov.sa", "balady.gov.sa", "www.gosi.gov.sa",
  "www.qiwa.sa", "www.hrsd.gov.sa", "zatca.gov.sa", "muqeem.sa",
  "www.absher.sa", "www.chi.gov.sa", "fsc.org.sa",
]);
for (const guide of Object.values(RENEWAL_GUIDES)) {
  assert.ok(guide.steps.length >= 3, guide.kind);
  assert.ok(guide.responsible && guide.authority && guide.leadDays > 0, guide.kind);
  for (const link of guide.links) {
    assert.ok(link.url.startsWith("https://"), link.url);
    assert.ok(ALLOWED.has(new URL(link.url).hostname), `رابط غير معروف: ${link.url}`);
  }
}
// المجهول: إرشاد عام صادق بلا روابط مخترعة
assert.equal(renewalGuide("unknown").known, false);
assert.deepEqual(renewalGuide("unknown").links, []);

// كل مفاتيح أدلة التجديد مترجمة في القاموس
const dict = JSON.parse(fs.readFileSync("src/i18n/dict.json", "utf8"));
for (const key of documentDictKeys()) assert.ok(dict[key]?.trim(), `مفتاح قاموس مفقود: ${key}`);

// الحالة والأيام ومهلة البدء
assert.deepEqual(documentStatus("2026-12-20", today), { status: "expired", daysLeft: -6 });
assert.deepEqual(documentStatus("2026-12-26", today), { status: "expires_today", daysLeft: 0 });
assert.deepEqual(documentStatus("2027-01-10", today), { status: "soon", daysLeft: 15 });
assert.deepEqual(documentStatus("2027-06-01", today), { status: "active", daysLeft: 157 });
assert.deepEqual(documentStatus("", today), { status: "no_expiry", daysLeft: null });
assert.equal(renewalStartBy({ expiryDate: "2027-01-25", kind: "commercial_registration" }), "2026-12-26");
assert.equal(renewalStartBy({ expiryDate: "", kind: "iqama" }), "");

// توحيد المصادر الثلاثة + JSON قديم
const company = fromCompanyDocument({
  id: "c1", title: "السجل التجاري الرئيسي", type: "commercial_registration", number: "1010",
  issue_date: "2026-01-01", expiry_date: "2027-01-01", document_url: "https://x.test/cr.pdf",
  reminder_days: [30, 7], metadata: { notes: "ملاحظة", issuer: "وزارة التجارة" },
}, "شركة عين");
assert.equal(company.ownerKind, "company");
assert.equal(company.issuer, "وزارة التجارة");
assert.equal(company.notes, "ملاحظة");
assert.equal(company.attachment.kind, "url");

const empDoc = fromEmployeeDocument({
  id: "e1", employee_id: "emp1", doc_type: "iqama", title: "إقامة أحمد",
  storage_path: "employees/emp1/iqama.pdf", issued_date: "2026-06-01", expiry_date: "2027-06-01",
}, "أحمد");
assert.equal(empDoc.kind, "iqama");
assert.equal(empDoc.attachment.bucket, "documents");
assert.equal(empDoc.attachment.fileName, "iqama.pdf");

const legacy = fromEmployeeJsonDocuments({
  id: "emp1", name: "أحمد",
  documents: [{ name: "عقد عمل أحمد.pdf", url: "https://x.test/contract.pdf", type: "application/pdf" }],
  documents_expiry: [{ name: "عقد عمل أحمد.pdf", expiry_date: "2027-12-01" }],
});
assert.equal(legacy.length, 1);
assert.equal(legacy[0].kind, "contract");
assert.equal(legacy[0].expiryDate, "2027-12-01");

const partner = fromPartnerDocuments({
  id: "p1", name: "شريك أ",
  documents: JSON.stringify([{ type: "identity", filename: "id.pdf", url: "documents/partners/p1/identity/id.pdf", size: 10, uploaded_at: "2026-01-02" }]),
});
assert.equal(partner[0].ownerKind, "partner");
assert.equal(partner[0].attachment.bucket, "documents");
assert.equal(partner[0].attachment.value, "partners/p1/identity/id.pdf");
assert.equal(partner[0].expiryDate, "");

// الدمج: إزالة تكرار المرفق نفسه وترتيب بالأقرب انتهاء، وبلا انتهاء أخيراً
const merged = mergeDocuments([partner[0], company, empDoc, { ...empDoc, id: "employee:dup" }]);
assert.equal(merged.length, 3);
assert.deepEqual(merged.map((d) => d.id), ["company:c1", "employee:e1", "partner:p1:0"]);

// مهمة التجديد والتنبيه: محتوى وموعد وأولوية ومرجع منع تكرار
const soonDoc = { ...company, expiryDate: "2027-01-05" }; // متبقي 10 أيام، بدء قبل 30 يوماً فات
const task = buildRenewalTask(soonDoc, today, "user1");
assert.equal(task.created_by, "user1");
assert.equal(task.due_date, today); // مهلة البدء فاتت فالاستحقاق اليوم
assert.equal(task.priority, "medium");
assert.ok(task.description.includes(renewalMarker(soonDoc)));
assert.ok(task.description.includes("business.sa.gov.sa"));
assert.ok(task.title.includes("تجديد مستند"));
const futureDoc = { ...company, expiryDate: "2027-03-01" };
assert.equal(buildRenewalTask(futureDoc, today, "user1").due_date, "2027-01-30");
assert.equal(buildRenewalTask({ ...company, expiryDate: "2026-12-01" }, today, "u").priority, "high");

const notif = buildRenewalNotification(soonDoc, today);
assert.equal(notif.type, "document_renewal");
assert.equal(notif.reference_id, "c1");
assert.equal(notif.metadata.marker, renewalMarker(soonDoc));
assert.equal(notif.due_date, today);

assert.deepEqual(
  renewalAlreadyCreated(soonDoc, [{ description: task.description, status: "pending" }], [{ metadata: notif.metadata }]),
  { task: true, notification: true },
);
assert.deepEqual(
  renewalAlreadyCreated(soonDoc, [{ description: task.description, status: "completed" }], []),
  { task: false, notification: false },
);
assert.deepEqual(renewalAlreadyCreated(soonDoc, null, null), { task: false, notification: false });

console.log("اختبار المستندات والتجديد ناجح: تصنيف وأدلة وروابط رسمية وتوحيد مصادر ومهمة وتنبيه بلا تكرار.");

// مستندات خاصة: رابط عام قديم يتحول لمسار يُفتح موقّعاً، والمسار يبدأ بالشركة
assert.deepEqual(
  parseStorageUrl("https://x.supabase.co/storage/v1/object/public/documents/co-1/documents/a.pdf"),
  { bucket: "documents", path: "co-1/documents/a.pdf" });
assert.equal(parseStorageUrl("https://example.com/a.pdf"), null);
const legacyDoc = fromCompanyDocument({ id: "d1", company_id: "co-1", title: "سجل",
  type: "commercial_registration",
  document_url: "https://x.supabase.co/storage/v1/object/public/documents/documents/old.pdf?x=1" });
assert.equal(legacyDoc.attachment.kind, "storage");
assert.equal(legacyDoc.attachment.value, "documents/old.pdf");
assert.equal(companyStoragePath("co-1", "documents", "a.pdf"), "co-1/documents/a.pdf");
const priv = fromCompanyDocument({ id: "d2", company_id: "co-1", title: "سجل",
  type: "commercial_registration", document_url: "co-1/documents/a.pdf" });
assert.equal(priv.attachment.kind, "storage");
assert.equal(priv.attachment.bucket, "documents");
