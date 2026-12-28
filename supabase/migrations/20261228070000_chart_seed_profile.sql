-- إصلاح جذري 2026-12-28: شجرة حسابات سعودية لكل منشأة + ملف منشأة كامل.
-- آمن: لا حذف ولا تعديل بيانات قائمة؛ الزرع فقط لمن لا حسابات له.

alter table public.companies
  add column if not exists name_en text,
  add column if not exists trade_name text,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists website text,
  add column if not exists fiscal_year_start_month int not null default 1
    check (fiscal_year_start_month between 1 and 12),
  add column if not exists currency text not null default 'SAR',
  add column if not exists registered_capital numeric(14,2),
  add column if not exists vat_registered boolean not null default false,
  add column if not exists vat_number text,
  add column if not exists activity_code text,
  add column if not exists district text,
  add column if not exists building_no text,
  add column if not exists additional_no text,
  add column if not exists unit_no text,
  add column if not exists postal_code text,
  add column if not exists region text,
  add column if not exists branch_count int not null default 1 check (branch_count >= 1),
  add column if not exists onboarding_skipped jsonb not null default '{}'::jsonb;

create or replace function public.seed_chart_of_accounts(p_company uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if exists (select 1 from public.chart_of_accounts where company_id = p_company) then
    return 0;
  end if;
  insert into public.chart_of_accounts
    (company_id, account_number, account_name, name_ar, account_type, is_postable, is_active)
  values
    (p_company,'1000','Assets','الأصول','asset',false,true),
    (p_company,'1100','Current Assets','الأصول المتداولة','asset',false,true),
    (p_company,'1110','Cash','النقدية بالخزنة','asset',true,true),
    (p_company,'1120','Bank','البنك','asset',true,true),
    (p_company,'1130','Card Clearing','شبكة الدفع المستحقة','asset',true,true),
    (p_company,'1140','Receivables','العملاء والذمم المدينة','asset',true,true),
    (p_company,'1150','Inventory','المخزون','asset',true,true),
    (p_company,'1160','VAT Input','ضريبة القيمة المضافة المدخلات','asset',true,true),
    (p_company,'1170','Prepaid','مصروفات مدفوعة مقدماً','asset',true,true),
    (p_company,'1200','Fixed Assets','الأصول الثابتة','asset',false,true),
    (p_company,'1210','Equipment','المعدات والتجهيزات','asset',true,true),
    (p_company,'1220','Accumulated Depreciation','مجمع الإهلاك','asset',true,true),
    (p_company,'2000','Liabilities','الخصوم','liability',false,true),
    (p_company,'2100','Current Liabilities','الخصوم المتداولة','liability',false,true),
    (p_company,'2110','Payables','الموردون والذمم الدائنة','liability',true,true),
    (p_company,'2120','Salaries Payable','رواتب مستحقة','liability',true,true),
    (p_company,'2130','VAT Payable','ضريبة القيمة المضافة المستحقة','liability',true,true),
    (p_company,'2140','GOSI Payable','تأمينات اجتماعية مستحقة','liability',true,true),
    (p_company,'2150','Zakat Payable','زكاة مستحقة','liability',true,true),
    (p_company,'2160','End of Service','مخصص مكافأة نهاية الخدمة','liability',true,true),
    (p_company,'3000','Equity','حقوق الملكية','equity',false,true),
    (p_company,'3100','Capital','رأس المال','equity',true,true),
    (p_company,'3200','Retained Earnings','الأرباح المحتجزة','equity',true,true),
    (p_company,'3300','Owner Drawings','مسحوبات المالك','equity',true,true),
    (p_company,'4000','Revenue','الإيرادات','revenue',false,true),
    (p_company,'4100','Service Revenue','إيرادات الخدمات','revenue',true,true),
    (p_company,'4200','Sales Revenue','إيرادات المبيعات','revenue',true,true),
    (p_company,'4300','Other Income','إيرادات أخرى','revenue',true,true),
    (p_company,'5000','Expenses','المصروفات','expense',false,true),
    (p_company,'5100','Cost of Sales','تكلفة المبيعات','expense',true,true),
    (p_company,'5200','Salaries','الرواتب والأجور','expense',true,true),
    (p_company,'5210','Commissions','العمولات','expense',true,true),
    (p_company,'5220','GOSI Expense','مصروف التأمينات الاجتماعية','expense',true,true),
    (p_company,'5300','Rent','الإيجار','expense',true,true),
    (p_company,'5400','Utilities','المرافق والاتصالات','expense',true,true),
    (p_company,'5500','Consumables','مستهلكات التشغيل','expense',true,true),
    (p_company,'5600','Marketing','التسويق','expense',true,true),
    (p_company,'5700','Depreciation','مصروف الإهلاك','expense',true,true),
    (p_company,'5800','Government Fees','رسوم حكومية','expense',true,true),
    (p_company,'5900','Other Expenses','مصروفات أخرى','expense',true,true);
  get diagnostics n = row_count;
  update public.chart_of_accounts c set parent_account_id = p.id
  from public.chart_of_accounts p
  where c.company_id = p_company and p.company_id = p_company
    and p.account_number = case
      when c.account_number in ('1100','1200') then '1000'
      when c.account_number like '11%' and c.account_number <> '1100' then '1100'
      when c.account_number like '12%' and c.account_number <> '1200' then '1200'
      when c.account_number = '2100' then '2000'
      when c.account_number like '21%' and c.account_number <> '2100' then '2100'
      when c.account_number like '3%' and c.account_number <> '3000' then '3000'
      when c.account_number like '4%' and c.account_number <> '4000' then '4000'
      when c.account_number like '5%' and c.account_number <> '5000' then '5000'
      else null end;
  return n;
end $$;
revoke all on function public.seed_chart_of_accounts(uuid) from public, anon, authenticated;

-- زرع لكل منشأة قائمة بلا حسابات (دايموند ليفل) دون مساس بمن له شجرة (عين).
select public.seed_chart_of_accounts(id) from public.companies;

-- كل منشأة جديدة تُزرع شجرتها تلقائياً عند الإنشاء.
create or replace function public.trg_seed_chart() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.seed_chart_of_accounts(new.id); return new; end $$;
drop trigger if exists companies_seed_chart on public.companies;
create trigger companies_seed_chart after insert on public.companies
  for each row execute function public.trg_seed_chart();

-- تحقق قراءة:
-- select c.name, count(a.id) from public.companies c
-- left join public.chart_of_accounts a on a.company_id=c.id group by c.name;
