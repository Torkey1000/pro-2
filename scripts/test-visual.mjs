#!/usr/bin/env node
/* انحدار عيوب بصرية من فحص حي: تواريخ RTL، اسم موظف/زر إغلاق، ازدواج قيم ثنائية، جداول عريضة. */
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const problems = [];
const i18n = read("src/i18n/index.tsx");
if (!/export function DateText[\s\S]*?dir="ltr"[\s\S]*?unicodeBidi: "isolate"/.test(i18n))
  problems.push("DateText بلا dir=ltr + unicode-bidi isolate");
if (!/return `\$\{d\.getFullYear\(\)\}-\$\{pad\(d\.getMonth\(\) \+ 1\)\}-\$\{pad\(d\.getDate\(\)\)\}`/.test(i18n))
  problems.push("formatDate لا يعيد ISO 2026-12-26");
if (!/vars\.length === 0 && !source\.includes\("\{"\) && !\/\\d\/\.test\(source\)/.test(i18n))
  problems.push("t() قد يزدوج قيمة متغير في الثنائية (36 36)");
const dialog = read("src/components/ui/dialog.tsx");
if (!dialog.includes("absolute end-4") || dialog.includes("absolute right-4"))
  problems.push("زر إغلاق الحوار ليس عند الطرف المنطقي end");
if (!dialog.includes("pe-10")) problems.push("عنوان الحوار بلا حشوة نهاية تحميه من زر الإغلاق");
const emp = read("src/components/hr/employee360/Employee360Dialog.tsx");
if (!emp.includes("min-w-0 pe-12") || !emp.includes('className="min-w-0 break-words"'))
  problems.push("اسم الموظف قد يُقص بتداخل زر الإغلاق");
const css = read("src/index.css");
for (const needle of ["overflow-x: auto", "inset-inline-end: 0", "white-space: normal", "td:last-child:has"])
  if (!css.includes(needle)) problems.push(`CSS الجداول ينقصه ${needle}`);
const table = read("src/components/ui/table.tsx");
if (table.includes("whitespace-nowrap px-3") || !table.includes("overflow-x-auto"))
  problems.push("ui/table عناوينه لا تلتف أو حاويته لا تمرر أفقياً");
if (problems.length) { console.error("اختبار العيوب البصرية فشل:\n" + problems.map(p=>`- ${p}`).join("\n")); process.exit(1); }
console.log("العيوب البصرية سليمة: تواريخ ISO معزولة، إغلاق منطقي، لا ازدواج قيم، جداول تلتف وإجراءاتها ثابتة.");
