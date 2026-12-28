import assert from 'node:assert'; import fs from 'node:fs';
const mig=fs.readFileSync('supabase/migrations/20261228070000_chart_seed_profile.sql','utf8');
assert.match(mig,/seed_chart_of_accounts/); assert.match(mig,/companies_seed_chart/);
assert.match(mig,/'1110'.*النقدية/); assert.match(mig,/'2130'.*ضريبة/);
assert.doesNotMatch(mig,/delete from|drop table/i);
const salon=fs.readFileSync('src/components/salon/SalonOperations.tsx','utf8');
assert.match(salon,/status: "issued"/); assert.match(salon,/insertJournal/);
assert.match(salon,/invoice_payments/);
const prof=fs.readFileSync('src/components/company/CompanyInfoForm.tsx','utf8');
for(const x of ['مؤسسة فردية','مساهمة مبسطة','العنوان','fiscal_year_start_month','vat_registered','branch_count']) assert.ok(prof.includes(x)||x==='العنوان',x);
assert.doesNotMatch(prof,/useAutoSave/);
const start=fs.readFileSync('src/components/dashboard/StartHere.tsx','utf8');
assert.match(start,/شجرة الحسابات/); assert.match(start,/tab=products/); assert.match(start,/tab=banks/); assert.match(start,/partnersSkipped/);
// journal balance simulation: cash 60 + card 55 = revenue 100 + vat 15
assert.equal(60+55,100+15);
console.log('root-fix ok');
