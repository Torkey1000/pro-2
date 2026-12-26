// فحص تغطية الترجمة: كل tr("...") له مقابل في القاموس، وبلا قيم فارغة أو متغيرات مفقودة.
import fs from 'fs'; import path from 'path';
const dict = JSON.parse(fs.readFileSync('src/i18n/dict.json', 'utf8'));
const used = new Set();
function walk(d){ for(const e of fs.readdirSync(d,{withFileTypes:true})){ const p=path.join(d,e.name);
  if(e.isDirectory()) walk(p);
  else if(/\.tsx?$/.test(e.name) && !p.includes('src/i18n')){
    const s=fs.readFileSync(p,'utf8');
    for(const m of s.matchAll(/\btr\(("(?:[^"\\]|\\.)*")/g)) used.add(JSON.parse(m[1]));
    for(const m of s.matchAll(/<Bi ar="([^"]+)"/g)) used.add(m[1]);
  }}}
walk('src');
// عناوين الهيكل الخام
for(const k of ["نظرة عامة","المالية","الأعمال","الشركة","لوحة المعلومات","المحاسبة والدفاتر","التقارير المالية","الزكاة والضرائب","الشركاء والحصص","العملاء","المشاريع","الموارد البشرية","المستندات والتراخيص","الأدوات والإعدادات","المحاسبة","عين المتكاملة"]) used.add(k);
const missing=[...used].filter(k=>!(k in dict));
const empty=Object.entries(dict).filter(([,v])=>!String(v).trim()).map(([k])=>k);
const vars=Object.entries(dict).filter(([k,v])=>{
  const a=[...k.matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort().join(',');
  const b=[...String(v).matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort().join(',');
  return a!==b;}).map(([k])=>k);
console.log(`i18n: used=${used.size} dict=${Object.keys(dict).length} missing=${missing.length} empty=${empty.length} varMismatch=${vars.length}`);
if(missing.length) console.log('missing:',missing.slice(0,20));
if(empty.length) console.log('empty:',empty.slice(0,20));
if(vars.length) console.log('vars:',vars.slice(0,20));
process.exit(missing.length||empty.length||vars.length?1:0);
