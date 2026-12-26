#!/usr/bin/env node
/* فحص واجهة بسيط: يمنع عودة هيكل مكرر داخل الصفحات وأزراراً وهمية بلا فعل ظاهر. */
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

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

for (const file of walk(src).filter((f) => f.endsWith(".tsx"))) {
  const rel = relative(root, file);
  const text = readFileSync(file, "utf8");

  // 1) AppLayout في الجذر فقط (App.tsx)، لا داخل أي صفحة.
  if (rel.startsWith("src/pages/") && /\bAppLayout\b/.test(text)) {
    problems.push(`${rel}: AppLayout مكرر داخل صفحة؛ الهيكل واحد في App.tsx`);
  }

  if (rel.startsWith("src/components/ui/")) continue;

  // 2) Button بلا onClick/type/asChild، وليس داخل Trigger asChild ولا حاملاً لمدخل ملف.
  for (const match of text.matchAll(/<Button\b([\s\S]*?)(?:\/>|>)/g)) {
    const attrs = match[1];
    if (/\b(onClick|type|asChild)\b/.test(attrs)) continue;
    const before = text.slice(Math.max(0, match.index - 160), match.index);
    if (/Trigger\s+asChild>\s*$/.test(before)) continue;
    const after = text.slice(match.index, match.index + 500);
    if (/<input[^>]*type="file"/.test(after.split("</Button>")[0])) continue;
    problems.push(`${rel}:${lineOf(text, match.index)} Button بلا onClick ظاهر`);
  }

  // 3) عناصر قائمة منسدلة بلا فعل.
  for (const match of text.matchAll(/<DropdownMenuItem\b([\s\S]*?)(?:\/>|>)/g)) {
    if (!/\b(onClick|asChild)\b/.test(match[1])) {
      problems.push(`${rel}:${lineOf(text, match.index)} DropdownMenuItem بلا onClick ظاهر`);
    }
  }
}

if (problems.length) {
  console.error("فحص الواجهة فشل:\n" + problems.map((p) => `- ${p}`).join("\n"));
  process.exit(1);
}
console.log("فحص الواجهة ناجح: لا AppLayout مكرراً ولا أزرار وهمية ظاهرة.");
