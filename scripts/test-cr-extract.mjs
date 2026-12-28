import assert from "node:assert";
import { parseCrText } from "../src/lib/crExtract.ts";
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const sample = `
المملكة العربية السعودية - وزارة التجارة
سجل تجاري
الاسم التجاري: مؤسسة النور للمواد الغذائية
رقم السجل التجاري: 1010123456
نوع المنشأة: مؤسسة فردية
النشاط: سوبر ماركت وبيع المواد الغذائية
المدينة: الرياض
تاريخ انتهاء السجل: 2027-05-01
`;
const d = parseCrText(sample);
ok(d.companyName?.includes("النور"), "name");
ok(d.crNumber === "1010123456", "cr number");
ok(d.legalForm === "sole_establishment", "legal form sole");
ok(d.activity?.includes("سوبر ماركت"), "activity");
ok(d.city === "الرياض", "city");
ok(d.expiryDate === "2027-05-01", "expiry");

const llc = parseCrText("اسم الشركة: شركة عين المتكاملة المحدودة\nرقم السجل: ٧٠٣٠١٢٣٤٥٦\nالشكل القانوني: شركة ذات مسؤولية محدودة\nالنشاط التجاري: أنظمة الشبكات\nالمدينة: جدة\nانتهاء السجل: 01/12/2028");
ok(llc.legalForm === "llc", "llc + arabic digits");
ok(llc.crNumber === "7030123456", "arabic digits normalized");
ok(llc.expiryDate === "2028-12-01", "dmy expiry");

const empty = parseCrText("نص لا علاقة له");
ok(Object.values(empty).every((v) => v === null), "no false extraction");
console.log(`cr-extract: ${n}/${n} ok`);
