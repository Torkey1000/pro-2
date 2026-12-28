// مرحلة 5: مستندات خاصة بلا رابط عام، تصدير يشمل journal_lines،
// جدولة/مخطط محفوظان لا ذاكرة، وهجرة آمنة بلا حذف.
import assert from "node:assert";
import fs from "node:fs";

const read = (p) => fs.readFileSync(p, "utf8");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// لا رابط عام في أي مسار رفع
for (const f of [
  "src/components/documents/DocumentForm.tsx",
  "src/components/accounting/JournalEntryAttachment.tsx",
  "src/utils/fileUploadHelpers.ts", "src/utils/fileHelpers.ts",
]) ok(!read(f).includes("getPublicUrl"), `${f} no public url`);
// مسار بشركة وحذف ناعم ورابط موقّع قصير
ok(read("src/components/documents/DocumentForm.tsx").includes("${companyId}/documents/"), "company path");
ok(read("src/components/documents/DocumentsList.tsx").includes("deleted_at"), "soft delete");
ok(!read("src/components/documents/DocumentsList.tsx").includes(".delete()"), "no hard delete");
ok(read("src/components/documents/DocumentDetailDialog.tsx").includes("createSignedUrl(doc.attachment.value, 300)"), "signed 300s");
// تصدير كامل يبلغ نقصاً
const dp = read("src/lib/dataProtection.ts");
ok(dp.includes('"journal_lines"') && dp.includes('"company_documents"'), "export tables");
ok(dp.includes("complete: missingTables.length === 0"), "completeness flag");
const dpc = read("src/components/settings/DataProtection.tsx");
ok(dpc.includes("fetchJournalLines") && dpc.includes("التصدير ناقص"), "journal lines + shortage report");
ok(dpc.includes("built.clean"), "csv from cleaned rows");
// زكاة: دفع بقيد لا تعليم حالة فقط
const zakat = read("src/pages/zakat/Index.tsx");
ok(zakat.includes("insertJournal") && zakat.includes("zakat-payment"), "zakat payment journal");
ok(!zakat.includes("15%"), "no misleading income tax rate");
// جدولة/مخطط محفوظان
ok(read("src/components/settings/TaskScheduler.tsx").includes('from("project_tasks")'), "scheduler persisted");
ok(read("src/components/settings/BusinessPlanner.tsx").includes('from("business_goals")'), "planner persisted");
ok(!read("src/components/settings/TaskScheduler.tsx").includes("Date.now().toString()"), "no in-memory ids");
ok(!read("src/components/settings/BusinessPlanner.tsx").includes("Date.now().toString()"), "no in-memory goal ids");
// هجرة آمنة: لا حذف صفوف/جداول، حاويات خاصة، أهداف بشركة
const mig = read("supabase/migrations/20261228130000_documents_export_zakat_phase5.sql");
ok(!/delete from|drop table|truncate/i.test(mig), "migration deletes nothing");
ok(mig.includes("public = false") && mig.includes("is_company_member"), "private buckets");
ok(mig.includes("create table if not exists public.business_goals"), "business goals table");
ok(mig.includes("additions_amount") && mig.includes("hawl_start")
  && mig.includes("payment_journal_entry_id"), "zakat columns");

console.log(`phase5: ${n}/${n} ok`);
