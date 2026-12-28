-- مرحلة 3 (دراسة 2026-12-28): محاسبة ذرية وحسابات افتراضية بالمعنى.
-- بعد مرحلتي 1 و2 حصراً. آمنة: لا حذف بيانات ولا صفوف؛ أعمدة وفهارس
-- وربط أدوار لا لبس فيه ودوال RPC فقط. لا تُطبق تلقائياً؛ التطبيق
-- قرار منفصل بموافقة وبنسخة احتياطية، والواجهة تعمل قبلها بمسار
-- قديم معلن وبلا رجوع صامت لحساب خاطئ.
--
-- الفكرة: chart_of_accounts.account_role يربط الدور المحاسبي
-- (نقدية/ذمم/مخزون/ضريبة مدخلات…) بحساب كل منشأة مهما اختلف رقمه،
-- فشجرة عين الحية والشجرة المزروعة لدايموند ليفل تعملان بالخريطة
-- نفسها. وكل عملية (قيد/إصدار فاتورة/دفعة/استلام/حركة مخزون) تتم
-- في معاملة واحدة بمفتاح منع تكرار: إعادة النداء تعيد النتيجة نفسها.

-- ===== عمود الدور =====
alter table public.chart_of_accounts
  add column if not exists account_role text;
alter table public.chart_of_accounts
  drop constraint if exists chart_of_accounts_account_role_check;
alter table public.chart_of_accounts
  add constraint chart_of_accounts_account_role_check check (
    account_role is null or account_role in (
      'cash','bank','card_clearing','receivables','inventory','vat_input',
      'prepaid','fixed_assets','accumulated_depreciation','payables','grni',
      'vat_payable','salaries_payable','gosi_payable','deductions_payable',
      'eos_payable','zakat_payable','capital','retained_earnings',
      'owner_drawings','service_revenue','sales_revenue','other_income',
      'gain_disposal','cogs','purchase_expense','salaries_expense',
      'gosi_expense','depreciation_expense','inventory_adjustment',
      'loss_disposal','other_expense'));

-- ربط الشجرة المزروعة بأسمائها الصريحة (لا بالأرقام).
update public.chart_of_accounts a set account_role = m.role
from (values
  ('Cash','cash'), ('Bank','bank'), ('Card Clearing','card_clearing'),
  ('Receivables','receivables'), ('Inventory','inventory'),
  ('VAT Input','vat_input'), ('Prepaid','prepaid'),
  ('Equipment','fixed_assets'),
  ('Accumulated Depreciation','accumulated_depreciation'),
  ('Payables','payables'), ('Salaries Payable','salaries_payable'),
  ('VAT Payable','vat_payable'), ('GOSI Payable','gosi_payable'),
  ('Zakat Payable','zakat_payable'), ('End of Service','eos_payable'),
  ('Capital','capital'), ('Retained Earnings','retained_earnings'),
  ('Owner Drawings','owner_drawings'),
  ('Service Revenue','service_revenue'), ('Sales Revenue','sales_revenue'),
  ('Other Income','other_income'), ('Cost of Sales','cogs'),
  ('Salaries','salaries_expense'), ('GOSI Expense','gosi_expense'),
  ('Depreciation','depreciation_expense'), ('Other Expenses','other_expense'),
  ('GRNI','grni'), ('Deductions Payable','deductions_payable'),
  ('Purchase Expense','purchase_expense'),
  ('Inventory Adjustment','inventory_adjustment'),
  ('Gain on Disposal','gain_disposal'), ('Loss on Disposal','loss_disposal')
) as m(account_name, role)
where a.account_role is null and a.account_name = m.account_name
  and a.is_postable and a.is_active
  and not exists (select 1 from public.chart_of_accounts x
                  where x.account_role = m.role
                    and x.company_id is not distinct from a.company_id);

-- ربط عام بالاسم فقط حين يكون المرشح وحيداً في منشأته ولا حامل للدور؛
-- الالتباس يبقى بلا ربط فيوقف الترحيل حتى الربط اليدوي من الخريطة.
do $$
declare r record;
begin
  for r in select * from (values
    ('cash','asset','النقدية|الخزنة|الصندوق','بنك|شبكة'),
    ('bank','asset','البنك|حساب بنكي','شبكة|مستحقة'),
    ('card_clearing','asset','شبكة الدفع|شبكة',''),
    ('receivables','asset','ذمم مدينة|العملاء|مدينون','مورد|دائنة'),
    ('inventory','asset','مخزون','تسوية|جرد'),
    ('vat_input','asset','ضريبة مدخلات|المدخلات','مستحقة|مخرجات'),
    ('prepaid','asset','مدفوعة مقدم',''),
    ('fixed_assets','asset','معدات|أصول ثابتة|أثاث|اثاث|سيارات','مجمع|إهلاك'),
    ('accumulated_depreciation','asset','مجمع الإهلاك|مجمع إهلاك|إهلاك متراكم',''),
    ('payables','liability','موردون|ذمم دائنة|دائنون','رواتب|ضريبة|تأمينات|بضاعة مستلمة|خصومات|نهاية الخدمة|زكاة'),
    ('grni','liability','بضاعة مستلمة|غير مفوترة',''),
    ('vat_payable','liability','ضريبة القيمة المضافة المستحقة|ضريبة مستحقة','مدخلات'),
    ('salaries_payable','liability','رواتب مستحقة|مستحقات موظفين','تأمينات|خصومات'),
    ('gosi_payable','liability','تأمينات اجتماعية مستحقة|تأمينات مستحقة','مصروف'),
    ('deductions_payable','liability','خصومات|استقطاعات',''),
    ('eos_payable','liability','نهاية الخدمة',''),
    ('zakat_payable','liability','زكاة مستحقة',''),
    ('capital','equity','رأس المال','مسحوبات'),
    ('retained_earnings','equity','أرباح محتجزة|أرباح مبقاة',''),
    ('owner_drawings','equity','مسحوبات',''),
    ('service_revenue','revenue','إيرادات الخدمات|إيراد خدمات','مبيعات|أخرى|استبعاد'),
    ('sales_revenue','revenue','إيرادات المبيعات|مبيعات','خدمات|تكلفة'),
    ('other_income','revenue','إيرادات أخرى','استبعاد'),
    ('gain_disposal','revenue','أرباح استبعاد|أرباح بيع أصول',''),
    ('cogs','expense','تكلفة البضاعة المباعة|تكلفة المبيعات|تكلفة بضاعة','رواتب|أجور'),
    ('purchase_expense','expense','مصروف مشتريات|مصروفات مشتريات|مشتريات','تكلفة|رواتب'),
    ('salaries_expense','expense','رواتب وأجور|الرواتب والأجور|رواتب|أجور','مستحقة|تأمينات'),
    ('gosi_expense','expense','مصروف التأمينات|تأمينات اجتماعية','مستحقة'),
    ('depreciation_expense','expense','مصروف الإهلاك|إهلاك','مجمع'),
    ('inventory_adjustment','expense','تسوية جرد|تسوية مخزون|فروقات جرد',''),
    ('loss_disposal','expense','خسائر استبعاد|خسائر بيع أصول',''),
    ('other_expense','expense','مصروفات أخرى','استبعاد')
  ) as t(role, account_type, pattern, exclude) loop
    update public.chart_of_accounts a set account_role = r.role
    where a.account_role is null and a.is_postable and a.is_active
      and a.account_type = r.account_type
      and coalesce(a.name_ar,'') ~ r.pattern
      and (r.exclude = '' or coalesce(a.name_ar,'') !~ r.exclude)
      and not exists (select 1 from public.chart_of_accounts x
                      where x.account_role = r.role
                        and x.company_id is not distinct from a.company_id)
      and (select count(*) from public.chart_of_accounts c
           where c.company_id is not distinct from a.company_id
             and c.is_postable and c.is_active
             and c.account_type = r.account_type
             and coalesce(c.name_ar,'') ~ r.pattern
             and (r.exclude = '' or coalesce(c.name_ar,'') !~ r.exclude)) = 1;
  end loop;
end $$;

-- دور واحد لحساب واحد في المنشأة الواحدة، مفروض في القاعدة.
create unique index if not exists chart_of_accounts_company_role_uidx
  on public.chart_of_accounts (company_id, account_role)
  where account_role is not null and company_id is not null;
create unique index if not exists chart_of_accounts_legacy_role_uidx
  on public.chart_of_accounts (account_role)
  where account_role is not null and company_id is null;

-- حسابات أدوار ناقصة في الشجرة المزروعة وحدها (بصمتها: شبكة + ضريبة
-- مستحقة بأسمائها المزروعة)؛ شجرة مخصصة لا تُمس ولا تُضاف لها حسابات.
insert into public.chart_of_accounts
  (company_id, account_number, account_name, name_ar, account_type,
   is_postable, is_active, account_role)
select c.id, v.account_number, v.account_name, v.name_ar, v.account_type,
       true, true, v.role
from public.companies c
cross join (values
  ('2170','GRNI','بضاعة مستلمة غير مفوترة','liability','grni'),
  ('2180','Deductions Payable','خصومات واستقطاعات مستحقة','liability','deductions_payable'),
  ('5150','Purchase Expense','مصروفات مشتريات','expense','purchase_expense'),
  ('5190','Inventory Adjustment','تسوية الجرد','expense','inventory_adjustment'),
  ('4350','Gain on Disposal','أرباح استبعاد أصول','revenue','gain_disposal'),
  ('5950','Loss on Disposal','خسائر استبعاد أصول','expense','loss_disposal')
) as v(account_number, account_name, name_ar, account_type, role)
where exists (select 1 from public.chart_of_accounts s
              where s.company_id = c.id and s.account_name = 'Card Clearing')
  and exists (select 1 from public.chart_of_accounts s
              where s.company_id = c.id and s.account_name = 'VAT Payable')
  and not exists (select 1 from public.chart_of_accounts x
                  where x.company_id = c.id
                    and (x.account_role = v.role
                         or x.account_number = v.account_number));
update public.chart_of_accounts a set parent_account_id = p.id
from public.chart_of_accounts p
where a.parent_account_id is null and a.account_role in
    ('grni','deductions_payable','purchase_expense','inventory_adjustment',
     'gain_disposal','loss_disposal')
  and p.company_id = a.company_id
  and p.account_number = case
    when a.account_number like '21%' then '2100'
    when a.account_number like '4%' then '4000'
    when a.account_number like '5%' then '5000' end;

-- زرع منشأة جديدة يشمل الأدوار والحسابات الناقصة من البداية.
create or replace function public.seed_chart_of_accounts(p_company uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if exists (select 1 from public.chart_of_accounts where company_id = p_company) then
    return 0;
  end if;
  insert into public.chart_of_accounts
    (company_id, account_number, account_name, name_ar, account_type,
     is_postable, is_active, account_role)
  values
    (p_company,'1000','Assets','الأصول','asset',false,true,null),
    (p_company,'1100','Current Assets','الأصول المتداولة','asset',false,true,null),
    (p_company,'1110','Cash','النقدية بالخزنة','asset',true,true,'cash'),
    (p_company,'1120','Bank','البنك','asset',true,true,'bank'),
    (p_company,'1130','Card Clearing','شبكة الدفع المستحقة','asset',true,true,'card_clearing'),
    (p_company,'1140','Receivables','العملاء والذمم المدينة','asset',true,true,'receivables'),
    (p_company,'1150','Inventory','المخزون','asset',true,true,'inventory'),
    (p_company,'1160','VAT Input','ضريبة القيمة المضافة المدخلات','asset',true,true,'vat_input'),
    (p_company,'1170','Prepaid','مصروفات مدفوعة مقدماً','asset',true,true,'prepaid'),
    (p_company,'1200','Fixed Assets','الأصول الثابتة','asset',false,true,null),
    (p_company,'1210','Equipment','المعدات والتجهيزات','asset',true,true,'fixed_assets'),
    (p_company,'1220','Accumulated Depreciation','مجمع الإهلاك','asset',true,true,'accumulated_depreciation'),
    (p_company,'2000','Liabilities','الخصوم','liability',false,true,null),
    (p_company,'2100','Current Liabilities','الخصوم المتداولة','liability',false,true,null),
    (p_company,'2110','Payables','الموردون والذمم الدائنة','liability',true,true,'payables'),
    (p_company,'2120','Salaries Payable','رواتب مستحقة','liability',true,true,'salaries_payable'),
    (p_company,'2130','VAT Payable','ضريبة القيمة المضافة المستحقة','liability',true,true,'vat_payable'),
    (p_company,'2140','GOSI Payable','تأمينات اجتماعية مستحقة','liability',true,true,'gosi_payable'),
    (p_company,'2150','Zakat Payable','زكاة مستحقة','liability',true,true,'zakat_payable'),
    (p_company,'2160','End of Service','مخصص مكافأة نهاية الخدمة','liability',true,true,'eos_payable'),
    (p_company,'2170','GRNI','بضاعة مستلمة غير مفوترة','liability',true,true,'grni'),
    (p_company,'2180','Deductions Payable','خصومات واستقطاعات مستحقة','liability',true,true,'deductions_payable'),
    (p_company,'3000','Equity','حقوق الملكية','equity',false,true,null),
    (p_company,'3100','Capital','رأس المال','equity',true,true,'capital'),
    (p_company,'3200','Retained Earnings','الأرباح المحتجزة','equity',true,true,'retained_earnings'),
    (p_company,'3300','Owner Drawings','مسحوبات المالك','equity',true,true,'owner_drawings'),
    (p_company,'4000','Revenue','الإيرادات','revenue',false,true,null),
    (p_company,'4100','Service Revenue','إيرادات الخدمات','revenue',true,true,'service_revenue'),
    (p_company,'4200','Sales Revenue','إيرادات المبيعات','revenue',true,true,'sales_revenue'),
    (p_company,'4300','Other Income','إيرادات أخرى','revenue',true,true,'other_income'),
    (p_company,'4350','Gain on Disposal','أرباح استبعاد أصول','revenue',true,true,'gain_disposal'),
    (p_company,'5000','Expenses','المصروفات','expense',false,true,null),
    (p_company,'5100','Cost of Sales','تكلفة المبيعات','expense',true,true,'cogs'),
    (p_company,'5150','Purchase Expense','مصروفات مشتريات','expense',true,true,'purchase_expense'),
    (p_company,'5190','Inventory Adjustment','تسوية الجرد','expense',true,true,'inventory_adjustment'),
    (p_company,'5200','Salaries','الرواتب والأجور','expense',true,true,'salaries_expense'),
    (p_company,'5210','Commissions','العمولات','expense',true,true,null),
    (p_company,'5220','GOSI Expense','مصروف التأمينات الاجتماعية','expense',true,true,'gosi_expense'),
    (p_company,'5300','Rent','الإيجار','expense',true,true,null),
    (p_company,'5400','Utilities','المرافق والاتصالات','expense',true,true,null),
    (p_company,'5500','Consumables','مستهلكات التشغيل','expense',true,true,null),
    (p_company,'5600','Marketing','التسويق','expense',true,true,null),
    (p_company,'5700','Depreciation','مصروف الإهلاك','expense',true,true,'depreciation_expense'),
    (p_company,'5800','Government Fees','رسوم حكومية','expense',true,true,null),
    (p_company,'5900','Other Expenses','مصروفات أخرى','expense',true,true,'other_expense'),
    (p_company,'5950','Loss on Disposal','خسائر استبعاد أصول','expense',true,true,'loss_disposal');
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

-- ===== مفاتيح منع التكرار =====
alter table public.journal_entries_v2
  add column if not exists idempotency_key text;
alter table public.invoice_payments
  add column if not exists idempotency_key text;
alter table public.goods_receipts
  add column if not exists idempotency_key text;
alter table public.stock_movements
  add column if not exists idempotency_key text;
create unique index if not exists journal_entries_v2_company_key_uidx
  on public.journal_entries_v2 (company_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists invoice_payments_company_key_uidx
  on public.invoice_payments (company_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists goods_receipts_company_key_uidx
  on public.goods_receipts (company_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists stock_movements_company_key_idx
  on public.stock_movements (company_id, idempotency_key)
  where idempotency_key is not null;
-- حركة بنك واحدة لكل دفعة، إن لم توجد مكررات قديمة تمنع الفهرس.
do $$
begin
  if not exists (select 1 from public.bank_transactions
                 where invoice_payment_id is not null
                 group by invoice_payment_id having count(*) > 1) then
    execute 'create unique index if not exists '
      || 'bank_transactions_payment_uidx on public.bank_transactions '
      || '(invoice_payment_id) where invoice_payment_id is not null';
  end if;
end $$;

-- ===== حراس ومساعدات داخلية =====
create or replace function public.assert_company_writer(
  p_company_id uuid, p_roles text[])
returns void language plpgsql stable security definer
set search_path = public as $$
begin
  if p_company_id is null then
    raise exception 'شركة العملية غير محددة';
  end if;
  if auth.uid() is null or public.is_platform_owner() then return; end if;
  if not public.has_company_role(p_company_id, p_roles) then
    raise exception 'دورك في هذه المنشأة لا يسمح بهذه العملية المحاسبية';
  end if;
end $$;
revoke all on function public.assert_company_writer(uuid, text[])
  from public, anon, authenticated;

-- قيد ذري داخلي: مفتاح موجود مرحلاً يعاد كما هو، ومسودة بالمفتاح
-- نفسه تُستكمل وتُرحل، فلا قيدان لعملية واحدة أبداً.
create or replace function public.post_journal_internal(
  p_company_id uuid, p_key text, p_date date, p_description text,
  p_ref text, p_lines jsonb, p_reversal_of uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_status text; v_no bigint;
  v_debit numeric; v_credit numeric; v_count int;
begin
  if p_key is null or length(trim(p_key)) < 3 then
    raise exception 'مفتاح منع التكرار مطلوب لترحيل القيد';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 2 then
    raise exception 'القيد يحتاج بندين على الأقل';
  end if;
  select coalesce(sum((l->>'debit')::numeric),0),
         coalesce(sum((l->>'credit')::numeric),0), count(*)
    into v_debit, v_credit, v_count
  from jsonb_array_elements(p_lines) l;
  if v_debit <> v_credit or v_debit = 0 then
    raise exception 'قيد غير متوازن: مدين % ودائن %', v_debit, v_credit;
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l
             left join public.chart_of_accounts a
               on a.id = (l->>'account_id')::uuid
             where a.id is null or not a.is_postable or not a.is_active
                or (a.company_id is not null
                    and a.company_id is distinct from p_company_id)) then
    raise exception 'بند قيد بحساب غير موجود أو غير قابل للترحيل أو من شركة أخرى';
  end if;
  perform pg_advisory_xact_lock(
    hashtext('journal:' || p_company_id::text || ':' || p_key));
  select id, status into v_id, v_status from public.journal_entries_v2
  where company_id = p_company_id and idempotency_key = p_key
  order by created_at limit 1;
  if v_id is not null and v_status in ('posted','reversed') then
    return v_id;
  end if;
  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('journal_entry_no'));
    select coalesce(max(entry_no),0) + 1 into v_no
    from public.journal_entries_v2;
    insert into public.journal_entries_v2
      (company_id, entry_no, entry_date, description, document_ref,
       status, reversal_of, idempotency_key, created_by)
    values (p_company_id, v_no, p_date, p_description, p_ref,
            'draft', p_reversal_of, p_key, auth.uid())
    returning id into v_id;
  end if;
  if not exists (select 1 from public.journal_lines where entry_id = v_id) then
    insert into public.journal_lines
      (entry_id, company_id, account_id, debit, credit,
       cost_center, project_id, line_description)
    select v_id, p_company_id, (l->>'account_id')::uuid,
           coalesce((l->>'debit')::numeric,0),
           coalesce((l->>'credit')::numeric,0),
           nullif(l->>'cost_center',''),
           nullif(l->>'project_id','')::uuid,
           nullif(l->>'line_description','')
    from jsonb_array_elements(p_lines) l;
  end if;
  update public.journal_entries_v2
     set status = 'posted', posted_by = auth.uid()
   where id = v_id and status = 'draft';
  return v_id;
end $$;
revoke all on function public.post_journal_internal(
  uuid, text, date, text, text, jsonb, uuid) from public, anon, authenticated;

-- إدراج حركات مخزون بمفتاح: موجودة بالمفتاح تعاد بلا إضافة ثانية.
create or replace function public.insert_stock_movements_internal(
  p_company_id uuid, p_key text, p_movements jsonb,
  p_source_id uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if p_movements is null or jsonb_typeof(p_movements) <> 'array'
     or jsonb_array_length(p_movements) = 0 then
    return 0;
  end if;
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_company_id::text || ':' || p_key));
  if exists (select 1 from public.stock_movements
             where company_id = p_company_id
               and idempotency_key like p_key || ':%') then
    return 0;
  end if;
  if exists (select 1 from jsonb_array_elements(p_movements) m
             left join public.products pr
               on pr.id = (m->>'product_id')::uuid
             left join public.warehouses w
               on w.id = (m->>'warehouse_id')::uuid
             where pr.id is null or w.id is null
                or (pr.company_id is not null
                    and pr.company_id is distinct from p_company_id)
                or (w.company_id is not null
                    and w.company_id is distinct from p_company_id)) then
    raise exception 'حركة مخزون بمنتج أو مستودع من شركة أخرى أو غير موجود';
  end if;
  insert into public.stock_movements
    (company_id, product_id, warehouse_id, kind, quantity, unit_cost,
     movement_date, source_type, source_id, transfer_group_id, reference,
     notes, idempotency_key, created_by)
  select p_company_id, (m->>'product_id')::uuid,
         (m->>'warehouse_id')::uuid, m->>'kind',
         (m->>'quantity')::numeric,
         coalesce((m->>'unit_cost')::numeric,0),
         coalesce(nullif(m->>'movement_date','')::date, current_date),
         coalesce(nullif(m->>'source_type',''),'manual'),
         coalesce(p_source_id, nullif(m->>'source_id','')::uuid),
         nullif(m->>'transfer_group_id','')::uuid,
         nullif(m->>'reference',''), nullif(m->>'notes',''),
         p_key || ':' || (ord - 1)::text, auth.uid()
  from jsonb_array_elements(p_movements) with ordinality as t(m, ord);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.insert_stock_movements_internal(
  uuid, text, jsonb, uuid) from public, anon, authenticated;

-- ===== RPC عامة =====
create or replace function public.post_journal_atomic(
  p_company_id uuid, p_idempotency_key text, p_entry_date date,
  p_description text, p_document_ref text, p_lines jsonb,
  p_reversal_of uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_company_writer(p_company_id,
    array['owner','admin','accountant','hr','project_manager']);
  return public.post_journal_internal(p_company_id, p_idempotency_key,
    p_entry_date, p_description, p_document_ref, p_lines, p_reversal_of);
end $$;

-- إصدار فاتورة ذري: قيد + حركات مخزون + قيد تكلفة + حالة، مرة واحدة.
create or replace function public.issue_invoice_atomic(
  p_invoice_id uuid, p_idempotency_key text,
  p_journal_description text, p_journal_date date, p_journal_lines jsonb,
  p_stock_movements jsonb default '[]'::jsonb,
  p_stock_journal_description text default null,
  p_stock_journal_lines jsonb default '[]'::jsonb,
  p_zatca_qr text default null, p_issue_time text default null,
  p_match_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_journal uuid; v_stock_journal uuid; v_moved int := 0;
begin
  select * into v_inv from public.invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  perform public.assert_company_writer(v_inv.company_id,
    array['owner','admin','accountant']);
  if v_inv.status <> 'draft' then
    if v_inv.journal_entry_id is not null then
      return jsonb_build_object('invoice_id', v_inv.id,
        'journal_entry_id', v_inv.journal_entry_id, 'already', true);
    end if;
    raise exception 'الفاتورة ليست مسودة ولا قيد مرتبطاً بها؛ راجعها قبل الإصدار';
  end if;
  v_journal := public.post_journal_internal(v_inv.company_id,
    p_idempotency_key, p_journal_date, p_journal_description,
    v_inv.number, p_journal_lines);
  if p_stock_movements is not null
     and jsonb_array_length(coalesce(p_stock_movements,'[]'::jsonb)) > 0
     and not exists (select 1 from public.stock_movements
                     where source_id = v_inv.id) then
    v_moved := public.insert_stock_movements_internal(v_inv.company_id,
      p_idempotency_key || ':stock', p_stock_movements, v_inv.id);
  end if;
  if p_stock_journal_lines is not null
     and jsonb_array_length(coalesce(p_stock_journal_lines,'[]'::jsonb)) > 0 then
    v_stock_journal := public.post_journal_internal(v_inv.company_id,
      p_idempotency_key || ':stock-journal', p_journal_date,
      coalesce(p_stock_journal_description, p_journal_description),
      v_inv.number, p_stock_journal_lines);
  end if;
  update public.invoices set
    status = 'issued', journal_entry_id = v_journal,
    stock_journal_entry_id = coalesce(v_stock_journal, stock_journal_entry_id),
    stock_posted_at = case when v_moved > 0 or v_stock_journal is not null
                           then now() else stock_posted_at end,
    zatca_qr = coalesce(p_zatca_qr, zatca_qr),
    issue_time = coalesce(nullif(p_issue_time,'')::time, issue_time),
    match_status = coalesce(p_match_status, match_status),
    matched_at = case when p_match_status = 'matched' then now()
                      else matched_at end,
    updated_at = now()
  where id = v_inv.id;
  return jsonb_build_object('invoice_id', v_inv.id,
    'journal_entry_id', v_journal,
    'stock_journal_entry_id', v_stock_journal, 'already', false);
end $$;

-- دفعة فاتورة ذرية: تحقق متبقٍ تحت قفل + قيد + دفعة + حركة بنك + حالة.
create or replace function public.record_invoice_payment_atomic(
  p_invoice_id uuid, p_idempotency_key text, p_amount numeric,
  p_payment_date date, p_bank_account_id uuid,
  p_journal_description text, p_journal_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices%rowtype;
  v_existing uuid; v_journal uuid; v_payment uuid;
  v_paid numeric; v_status text; v_bank_company uuid;
  v_cols text; v_vals text;
begin
  select * into v_inv from public.invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  perform public.assert_company_writer(v_inv.company_id,
    array['owner','admin','accountant','member']);
  select id into v_existing from public.invoice_payments
  where company_id = v_inv.company_id
    and idempotency_key = p_idempotency_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('payment_id', v_existing, 'already', true);
  end if;
  if v_inv.status in ('draft','cancelled') then
    raise exception 'لا دفعة على فاتورة مسودة أو ملغاة';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ الدفعة يجب أن يكون أكبر من صفر';
  end if;
  select coalesce(sum(amount),0) into v_paid
  from public.invoice_payments where invoice_id = v_inv.id;
  if round(v_paid + p_amount, 2) > round(v_inv.total, 2) then
    raise exception 'الدفعة تتجاوز المبلغ المتبقي على الفاتورة';
  end if;
  if p_bank_account_id is not null then
    select company_id into v_bank_company from public.bank_accounts
    where id = p_bank_account_id;
    if v_bank_company is null and not exists (
      select 1 from public.bank_accounts where id = p_bank_account_id) then
      raise exception 'الحساب البنكي غير موجود';
    end if;
    if v_bank_company is not null
       and v_bank_company is distinct from v_inv.company_id then
      raise exception 'الحساب البنكي من شركة أخرى';
    end if;
  end if;
  v_journal := public.post_journal_internal(v_inv.company_id,
    p_idempotency_key, p_payment_date, p_journal_description,
    v_inv.number, p_journal_lines);
  insert into public.invoice_payments
    (company_id, invoice_id, bank_account_id, amount, payment_date,
     journal_entry_id, idempotency_key, created_by)
  values (v_inv.company_id, v_inv.id, p_bank_account_id, p_amount,
          p_payment_date, v_journal, p_idempotency_key, auth.uid())
  returning id into v_payment;
  if p_bank_account_id is not null then
    -- أعمدة حركة البنك تختلف بين البنية الحية والمهاجرة: تُكتب
    -- الموجودة فقط، في معاملة الدفعة نفسها لا بعدها.
    select string_agg(quote_ident(column_name), ','),
           string_agg(case column_name
             when 'company_id' then quote_literal(v_inv.company_id::text) || '::uuid'
             when 'bank_account_id' then quote_literal(p_bank_account_id::text) || '::uuid'
             when 'txn_date' then quote_literal(p_payment_date::text) || '::date'
             when 'transaction_date' then quote_literal(p_payment_date::text) || '::date'
             when 'description' then quote_literal(p_journal_description)
             when 'amount' then quote_literal(
               (case when v_inv.kind = 'sales' then p_amount else -p_amount end)::text) || '::numeric'
             when 'invoice_payment_id' then quote_literal(v_payment::text) || '::uuid'
             when 'reconciled' then 'true'
             when 'reconciled_at' then 'now()'
           end, ',')
      into v_cols, v_vals
    from information_schema.columns
    where table_schema = 'public' and table_name = 'bank_transactions'
      and column_name in ('company_id','bank_account_id','txn_date',
        'transaction_date','description','amount','invoice_payment_id',
        'reconciled','reconciled_at');
    execute format('insert into public.bank_transactions (%s) values (%s)',
                   v_cols, v_vals);
  end if;
  v_status := case
    when round(v_paid + p_amount,2) >= round(v_inv.total,2) then 'paid'
    when v_inv.due_date is not null and v_inv.due_date < current_date
      then 'overdue'
    else 'partially_paid' end;
  update public.invoices set status = v_status, updated_at = now()
  where id = v_inv.id;
  return jsonb_build_object('payment_id', v_payment,
    'journal_entry_id', v_journal, 'status', v_status, 'already', false);
end $$;

-- استلام بضاعة ذري: تحقق كميات تحت قفل الأمر + استلام + مخزون + قيد.
create or replace function public.post_goods_receipt_atomic(
  p_purchase_order_id uuid, p_idempotency_key text, p_number text,
  p_receipt_date date, p_lines jsonb,
  p_stock_movements jsonb default '[]'::jsonb,
  p_journal_description text default null,
  p_journal_lines jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_po public.purchase_orders%rowtype;
  v_existing uuid; v_receipt uuid; v_journal uuid;
  v_number text := p_number; v_suffix int := 1; v_status text;
begin
  select * into v_po from public.purchase_orders
  where id = p_purchase_order_id for update;
  if not found then raise exception 'أمر الشراء غير موجود'; end if;
  perform public.assert_company_writer(v_po.company_id,
    array['owner','admin','accountant']);
  select id into v_existing from public.goods_receipts
  where company_id = v_po.company_id
    and idempotency_key = p_idempotency_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('receipt_id', v_existing, 'already', true);
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'الاستلام يحتاج بنداً واحداً على الأقل';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    left join public.purchase_order_lines pol
      on pol.id = (l->>'purchase_order_line_id')::uuid
    where pol.id is null or pol.purchase_order_id <> v_po.id
       or (l->>'quantity_received')::numeric <= 0
       or (select coalesce(sum(grl.quantity_received),0)
           from public.goods_receipt_lines grl
           where grl.purchase_order_line_id = pol.id)
          + (l->>'quantity_received')::numeric > pol.quantity) then
    raise exception 'كمية استلام تتجاوز المتبقي من أمر الشراء أو بند من أمر آخر';
  end if;
  while exists (select 1 from public.goods_receipts
                where company_id = v_po.company_id and number = v_number) loop
    v_suffix := v_suffix + 1;
    v_number := p_number || '-' || v_suffix::text;
  end loop;
  insert into public.goods_receipts
    (company_id, number, purchase_order_id, warehouse_id, receipt_date,
     idempotency_key, created_by)
  values (v_po.company_id, v_number, v_po.id, v_po.warehouse_id,
          p_receipt_date, p_idempotency_key, auth.uid())
  returning id into v_receipt;
  insert into public.goods_receipt_lines
    (company_id, goods_receipt_id, purchase_order_line_id, product_id,
     quantity_received, unit_cost)
  select v_po.company_id, v_receipt,
         (l->>'purchase_order_line_id')::uuid,
         nullif(l->>'product_id','')::uuid,
         (l->>'quantity_received')::numeric,
         coalesce((l->>'unit_cost')::numeric,0)
  from jsonb_array_elements(p_lines) l;
  perform public.insert_stock_movements_internal(v_po.company_id,
    p_idempotency_key || ':stock', coalesce(p_stock_movements,'[]'::jsonb),
    v_receipt);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    v_journal := public.post_journal_internal(v_po.company_id,
      p_idempotency_key || ':journal', p_receipt_date,
      coalesce(p_journal_description, 'استلام بضاعة ' || v_number),
      v_number, p_journal_lines);
    update public.goods_receipts set journal_entry_id = v_journal
    where id = v_receipt;
  end if;
  select case
    when bool_and(coalesce(r.received,0) >= pol.quantity) then 'received'
    when bool_or(coalesce(r.received,0) > 0) then 'partially_received'
    else 'approved' end
    into v_status
  from public.purchase_order_lines pol
  left join (select purchase_order_line_id, sum(quantity_received) received
             from public.goods_receipt_lines group by 1) r
    on r.purchase_order_line_id = pol.id
  where pol.purchase_order_id = v_po.id;
  update public.purchase_orders
     set status = coalesce(v_status, status), updated_at = now()
   where id = v_po.id;
  return jsonb_build_object('receipt_id', v_receipt, 'number', v_number,
    'journal_entry_id', v_journal, 'status', v_status, 'already', false);
end $$;

-- حركة مخزون يدوية ذرية: رصيد المستودع يعاد التحقق منه خادمياً.
create or replace function public.record_stock_movements_atomic(
  p_company_id uuid, p_idempotency_key text, p_movements jsonb,
  p_journal_description text default null, p_journal_date date default null,
  p_journal_lines jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_journal uuid; v_moved int;
begin
  perform public.assert_company_writer(p_company_id,
    array['owner','admin','accountant','project_manager','member']);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    perform public.assert_company_writer(p_company_id,
      array['owner','admin','accountant','hr','project_manager']);
  end if;
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_company_id::text || ':' || p_idempotency_key));
  if exists (select 1 from public.stock_movements
             where company_id = p_company_id
               and idempotency_key like p_idempotency_key || ':%') then
    return jsonb_build_object('already', true);
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_movements) m
    where (m->>'kind' in ('out','transfer_out')
           or (m->>'kind' = 'adjustment'
               and (m->>'quantity')::numeric < 0))
      and abs((m->>'quantity')::numeric) > coalesce((
        select sum(case
          when sm.kind in ('in','transfer_in') then abs(sm.quantity)
          when sm.kind in ('out','transfer_out') then -abs(sm.quantity)
          else sm.quantity end)
        from public.stock_movements sm
        where sm.company_id = p_company_id
          and sm.product_id = (m->>'product_id')::uuid
          and sm.warehouse_id = (m->>'warehouse_id')::uuid), 0)) then
    raise exception 'الكمية تتجاوز رصيد المستودع المتاح';
  end if;
  v_moved := public.insert_stock_movements_internal(p_company_id,
    p_idempotency_key, p_movements);
  if p_journal_lines is not null
     and jsonb_array_length(coalesce(p_journal_lines,'[]'::jsonb)) > 0 then
    v_journal := public.post_journal_internal(p_company_id,
      p_idempotency_key || ':journal',
      coalesce(p_journal_date, current_date),
      coalesce(p_journal_description, 'تسوية جرد'), 'ADJ', p_journal_lines);
  end if;
  return jsonb_build_object('moved', v_moved,
    'journal_entry_id', v_journal, 'already', false);
end $$;

revoke all on function public.post_journal_atomic(
  uuid, text, date, text, text, jsonb, uuid) from public, anon;
revoke all on function public.issue_invoice_atomic(
  uuid, text, text, date, jsonb, jsonb, text, jsonb, text, text, text)
  from public, anon;
revoke all on function public.record_invoice_payment_atomic(
  uuid, text, numeric, date, uuid, text, jsonb) from public, anon;
revoke all on function public.post_goods_receipt_atomic(
  uuid, text, text, date, jsonb, jsonb, text, jsonb) from public, anon;
revoke all on function public.record_stock_movements_atomic(
  uuid, text, jsonb, text, date, jsonb) from public, anon;
grant execute on function public.post_journal_atomic(
  uuid, text, date, text, text, jsonb, uuid) to authenticated;
grant execute on function public.issue_invoice_atomic(
  uuid, text, text, date, jsonb, jsonb, text, jsonb, text, text, text)
  to authenticated;
grant execute on function public.record_invoice_payment_atomic(
  uuid, text, numeric, date, uuid, text, jsonb) to authenticated;
grant execute on function public.post_goods_receipt_atomic(
  uuid, text, text, date, jsonb, jsonb, text, jsonb) to authenticated;
grant execute on function public.record_stock_movements_atomic(
  uuid, text, jsonb, text, date, jsonb) to authenticated;

-- تحقق قراءة بعد التطبيق اليدوي:
-- select company_id, account_role, count(*) from public.chart_of_accounts
--  where account_role is not null group by 1,2 order by 1,2;
-- select proname from pg_proc where proname like '%_atomic';
