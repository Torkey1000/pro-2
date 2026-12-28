import assert from "node:assert";
import {
  buildExport, canExportTenantData, currentExpiryAlert, deleteGuard,
  expiryAlert, fingerprint, onlyTenantRows, renewalPayload, rowsToCsv,
  validateRenewal,
} from "../src/lib/dataProtection.ts";

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// صلاحية التصدير
ok(canExportTenantData("owner") && canExportTenantData("admin"), "owner/admin");
ok(!canExportTenantData("member") && !canExportTenantData("employee"), "member no");
// عزل: صف شركة أخرى يُستبعد ولو وصل
const rows = [{ company_id: "a", x: 1 }, { company_id: "b", x: 2 }, { x: 3 }];
assert.equal(onlyTenantRows(rows, "a").length, 1); n++;
const built = buildExport("a", "عين", {
  companies: [{ id: "a" }, { id: "b" }], employees: rows,
}, ["missing_t"], "2026-12-28T00:00:00Z");
ok(!built.json.includes('"company_id":"b"') && !built.json.includes('"id":"b"'), "no leak");
assert.equal(built.manifest.totalRecords, 2); n++;
assert.deepEqual(built.manifest.missingTables, ["missing_t"]); n++;
assert.equal(built.manifest.fingerprint, fingerprint(built.json)); n++;
ok(fingerprint("x") !== fingerprint("y"), "fingerprint differs");
// CSV آمن للفواصل والاقتباس
ok(rowsToCsv([{ a: 'x,"y"', b: 1 }]).includes('"x,""y"""'), "csv escape");
// حماية حقن الصيغ: نص صيغي يُسبق بفاصلة، والرقم السالب الحقيقي لا يُمس
ok(rowsToCsv([{ a: "=SUM(A1:A2)" }]).includes("'=SUM"), "formula guard =");
ok(rowsToCsv([{ a: "@cmd" }]).includes("'@cmd"), "formula guard @");
ok(rowsToCsv([{ a: " +1+1" }]).includes("' +1"), "formula guard +");
ok(rowsToCsv([{ a: -5 }]).includes("\r\n-5"), "negative number untouched");
// journal_lines تدخل، وبند قديم بلا company_id يُقبل بقيد شركته فقط
const withLines = buildExport("a", "عين", {
  journal_entries_v2: [{ id: "e1", company_id: "a" }, { id: "e2", company_id: "b" }],
  journal_lines: [
    { id: "l1", entry_id: "e1", company_id: null },
    { id: "l2", entry_id: "e2", company_id: null },
    { id: "l3", entry_id: "e9", company_id: "a" },
  ],
}, [], "2026-12-28T00:00:00Z");
assert.deepEqual(withLines.clean.journal_lines.map((r) => r.id), ["l1", "l3"]); n++;
ok(withLines.manifest.complete === true, "complete when nothing missing");
ok(built.manifest.complete === false, "incomplete flagged when tables missing");
assert.equal(rowsToCsv([]), ""); n++;
// تنبيهات 90/60/30/7 وبعد الانتهاء
assert.equal(expiryAlert("2027-03-28", "2026-12-28").level, "notice"); n++; // 90
assert.equal(expiryAlert("2027-02-26", "2026-12-28").level, "warning"); n++; // 60
assert.equal(expiryAlert("2027-01-27", "2026-12-28").level, "urgent"); n++; // 30
assert.equal(expiryAlert("2027-01-04", "2026-12-28").level, "critical"); n++; // 7
assert.equal(expiryAlert("2026-12-27", "2026-12-28").level, "expired"); n++;
assert.equal(expiryAlert("2028-12-28", "2026-12-28").level, "none"); n++; // 24 شهراً
assert.equal(expiryAlert(null, "2026-12-28").level, "none"); n++;
assert.equal(currentExpiryAlert([
  { effectiveTo: "2027-01-04", status: "active", effectiveFrom: "2026-01-01" },
  { effectiveTo: "2028-12-28", status: "active", effectiveFrom: "2026-12-28" },
], "2026-12-28").level, "none"); n++; // الأحدث مرجع
// تجديد معلق بلا تمديد
assert.deepEqual(validateRenewal({ companyId: "a", months: 24 }), []); n++;
ok(validateRenewal({ companyId: "", months: 0 }).length === 2, "renewal invalid");
assert.equal(renewalPayload({ companyId: "a", months: 24 }, "u").status, "submitted"); n++;
// حذف ناعم/منع
assert.equal(deleteGuard("projects"), "soft_restorable"); n++;
assert.equal(deleteGuard("invoices"), "blocked"); n++;
console.log(`data-protection: ${n}/${n} ok`);
