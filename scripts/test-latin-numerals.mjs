#!/usr/bin/env node
/*
 * انحدار الأرقام اللاتينية 0123 بلا استثناء (تواريخ/عملات/نسب/عدادات/هواتف/سجلات).
 * يفشل عند:
 *  1) أي locale عربي مكتوب حرفياً بلا nu-latn (ar-SA، ar-EG، ... أو "ar" في موضع تنسيق/فرز).
 *  2) أي toLocaleString/DateString/TimeString أو Intl.* بلا وسيط locale صريح
 *     (الافتراضي يتبع متصفح المستخدم وقد ينتج أرقاماً مشرقية).
 *  3) أي رقم عربي مشرقي/فارسي حرفي في src (عرض أو قاموس)، عدا أسطر
 *     التطبيع في search/calc.ts التي تحوّله إلى لاتيني عند الإدخال/البحث.
 *  4) غياب ar-SA-u-nu-latn من currentLocale في i18n.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const src = join(root, "src");
const problems = [];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const EASTERN = /[٠-٩۰-۹]/;
// سطر تطبيع يحوّل المشرقي إلى لاتيني (بحث/إدخال)، لا يعرضه.
const isNormalizationLine = (rel, line) =>
  rel === "src/components/search/calc.ts" && /\.replace\(/.test(line);

for (const file of walk(src).filter((f) => /\.(tsx?|json|css|html)$/.test(f))) {
  const rel = relative(root, file);
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    // 1) locale عربي حرفي بمنطقة بلا nu-latn، في أي موضع.
    for (const m of line.matchAll(/["'`](ar(?:-[A-Za-z0-9]+)+)["'`]/g)) {
      if (!m[1].includes("nu-latn")) {
        problems.push(`${at} locale عربي بلا nu-latn: ${m[1]}`);
      }
    }
    // 1ب) "ar" وحده وسيطاً لتنسيق/فرز (لا مقارنات لغة الواجهة lang === "ar").
    if (/(?:toLocale\w*|localeCompare|Intl\.\w+)\(\s*["'`]ar["'`]/.test(line)) {
      problems.push(`${at} locale "ar" بلا nu-latn في موضع تنسيق`);
    }
    // 2) تنسيق بلا locale صريح.
    if (/\.toLocale(?:String|DateString|TimeString)\(\s*\)/.test(line)) {
      problems.push(`${at} toLocale* بلا locale صريح (مرّر currentLocale())`);
    }
    if (/new Intl\.\w+\(\s*\)/.test(line)) {
      problems.push(`${at} Intl بلا locale صريح (مرّر currentLocale())`);
    }
    // 3) أرقام مشرقية حرفية معروضة.
    if (EASTERN.test(line) && !isNormalizationLine(rel, line)) {
      problems.push(`${at} رقم عربي مشرقي حرفي؛ استخدم 0123`);
    }
  });
}

// 3ب) لا حقل number خام خارج مكوّن Input الموحد (يعرض أرقام نظام التشغيل).
for (const file of walk(src).filter((f) => /\.tsx$/.test(f))) {
  const rel = relative(root, file);
  if (rel === "src/components/ui/input.tsx") continue;
  const text = readFileSync(file, "utf8");
  if (/<input[^>]*type=["'](?:number|date|time|datetime-local|month)["']/.test(text)) {
    problems.push(`${rel}: حقل <input> خام رقمي/تاريخي يعرض أرقام نظام التشغيل؛ استخدم مكوّن Input`);
  }
}
const inputComp = readFileSync(join(src, "components/ui/input.tsx"), "utf8");
if (!/isNumeric \|\| isDate \|\| isTimeLike \? "text"/.test(inputComp) || !/toLatinDigits/.test(inputComp)) {
  problems.push("src/components/ui/input.tsx: الحقول الرقمية والتاريخية يجب أن تُرسم نصاً مطبّعاً لاتينياً لا منتقي نظام تشغيل");
}
if (!/maskDateTyping/.test(inputComp) || !/en-GB-u-nu-latn/.test(inputComp)) {
  problems.push("src/components/ui/input.tsx: حقل التاريخ بلا قناع ISO لاتيني");
}

// 4) مصدر الحقيقة نفسه.
const i18n = readFileSync(join(src, "i18n/index.tsx"), "utf8");
if (!i18n.includes('"ar-SA-u-nu-latn"')) {
  problems.push("src/i18n/index.tsx: currentLocale لا يعيد ar-SA-u-nu-latn");
}
if (!/export function toLatinDigits/.test(i18n)) {
  problems.push("src/i18n/index.tsx: toLatinDigits مفقودة لتطبيع القيم المعروضة");
}
// إثبات سلوكي: التنسيق العربي المعتمد ينتج 0123 فعلاً.
const sample = new Intl.NumberFormat("ar-SA-u-nu-latn").format(1234567.89);
if (!/^[0-9]/.test(sample) || EASTERN.test(sample)) {
  problems.push(`تنسيق ar-SA-u-nu-latn أنتج أرقاماً غير لاتينية: ${sample}`);
}

if (problems.length) {
  console.error("اختبار الأرقام اللاتينية فشل:\n" + problems.map((p) => `- ${p}`).join("\n"));
  process.exit(1);
}
console.log(`الأرقام اللاتينية سليمة: لا locale عربي بلا nu-latn ولا تنسيق بلا locale ولا أرقام مشرقية معروضة (مثال: ${sample}).`);
