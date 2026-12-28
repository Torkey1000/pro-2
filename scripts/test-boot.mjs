// اختبار إقلاع: لا manualChunks (سبب الصفحة البيضاء)، وErrorBoundary موجود،
// وحزمة الدخول في dist لا تستورد رسوم/تصدير استيراداً ثابتاً إن وُجد dist.
import fs from 'fs';
let fail=0; const ok=(c,m)=>{console.log((c?'✓ ':'✗ ')+m); if(!c)fail++;};
const vite=fs.readFileSync('vite.config.ts','utf8');
ok(!/manualChunks\s*\(/.test(vite),'لا manualChunks يدوي');
ok(fs.existsSync('src/components/ErrorBoundary.tsx'),'ErrorBoundary موجود');
ok(fs.readFileSync('src/main.tsx','utf8').includes('ErrorBoundary'),'ErrorBoundary يغلف التطبيق');
if(fs.existsSync('dist/index.html')){
  const html=fs.readFileSync('dist/index.html','utf8');
  const entry=html.match(/src="\/assets\/([^"]+)"/)?.[1];
  ok(!!entry,'حزمة دخول في dist');
  const code=fs.readFileSync('dist/assets/'+entry,'utf8');
  const staticImports=[...code.matchAll(/from"\.\/([^"]+)"/g)].map(m=>m[1]);
  ok(!staticImports.some(f=>/charts|export|xlsx|jspdf|recharts/i.test(f)),'الدخول لا يستورد رسوم/تصدير ثابتاً: '+staticImports.join(','));
}
process.exit(fail?1:0);
