import { readFileSync } from "node:fs";
const page = readFileSync("src/pages/auth/TrialSignup.tsx", "utf8");
const i18n = readFileSync("src/i18n/index.tsx", "utf8");
const dict = JSON.parse(readFileSync("src/i18n/dict.json", "utf8"));
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? "✓" : "✗"} ${name}`); };

ok("قائمة نوع منشأة أصلية واحدة", (page.match(/<select/g)||[]).length===1 && page.includes('id="legal-form"'));
ok("أنواع نظام الشركات بلا صالون", page.includes("LEGAL_FORMS") && !page.includes("صالون"));
ok("عناوين مكدّسة BiStack في كل الحقول والزر", (page.match(/BiStack/g) || []).length >= 8);
ok("BiStack عربي سطر وإنجليزي أصغر تحته dir=ltr", i18n.includes("export function BiStack") && i18n.includes('flex flex-col') && i18n.includes('dir="ltr" className="text-[0.72em]'));
const desc = Object.keys(dict).find((k) => k.includes("الحدود: {1} مستخدمين و{2} موظفين"));
ok("وصف الحدود جملة واحدة بمتغيرات لا شظايا ثنائية", !!desc && dict[desc].includes("{1} users and {2} employees"));
ok("لا شظايا حدود قديمة في الصفحة", !page.includes('tr("الحدود:")') && !page.includes('tr("مستخدمين و")'));
const order = ['id="co"', 'id="legal-form"', 'id="activity"', 'id="email"', 'id="pw"'].map((x) => page.indexOf(x));
ok("ترتيب الحقول: اسم ثم نوع ثم نشاط ثم بريد ثم كلمة مرور", order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])));
console.log(`\n${pass}/${pass + fail} ناجح`);
process.exit(fail ? 1 : 0);
