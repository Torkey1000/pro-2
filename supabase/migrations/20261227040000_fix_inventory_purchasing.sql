-- إصلاح تفعيل المخزون/المشتريات بعد إثبات حي 2026-12-27 02:03-02:09
-- (دفاعي، قابل لإعادة التشغيل، بلا حذف جداول أو أعمدة أو صفوف).
--
-- الفشل الحي الذي يعالجه:
--   1) إنشاء صنف: null value in column "name" of relation "products" —
--      عمود قديم name NOT NULL من مخطط أقدم لا تعبئه الواجهة (تكتب
--      name_ar). الواجهة الآن تكتب name = name_ar دائماً، وهنا: مزامنة
--      الصفوف القائمة، إسقاط NOT NULL عن name، ومشغّل مزامنة يحرس أي
--      كاتب آخر. الاسم العربي هو المرجع.
--   2) أمر شراء PO-2026-0001 بقي مسودة: إرسال للاعتماد فشل
--      purchase_orders_status_check — القيد القائم من المخطط القديم لا
--      يقبل قيم الواجهة (pending_approval إلخ)، وهجرة التفعيل
--      20261227020000 لم تستبدله لأنها تضيف القيد إن غاب فقط. هنا:
--      تطبيع القيم القديمة المعروفة، إسقاط القيد القديم، وإعادة إنشائه
--      بالقيم الموحدة السبع التي تستعملها الواجهة حرفياً
--      (PO_STATUSES في src/components/purchasing/calc.ts). إن وُجدت قيم
--      حالة مجهولة في صفوف قائمة لا تُحذف ولا تُبدَّل: يُوسَّع القيد
--      ليشملها مع القيم الموحدة حتى لا تفشل الهجرة ولا تضيع بيانات.
--   3) ملخص مخزون سابق (3 منتجات/2500) اختفى وصار 0 بعد إنشاء مستودع:
--      صفوف قديمة بـ company_id فارغ لا تراها سياسة العضوية الصارمة
--      (is_company_member ترفض الفارغ)، وهجرة التفعيل نسبتها فقط إن
--      وُجدت شركة واحدة في companies كلها. هنا: نسبة من الجداول
--      المرتبطة أولاً (حركة من منتجها/مستودعها، بند من رأسه)، ثم إن
--      وُجدت شركة واحدة فقط لها أعضاء نشطون تُنسب لها بقية الصفوف
--      اليتيمة في جداول المخزون/المشتريات — هي غير مرئية لأحد أصلاً
--      تحت السياسة الصارمة، فالنسبة لا تكشف بيانات لغير صاحبها في
--      واقع المستأجر الواحد، وإن تعددت الشركات العضوة تُترك فارغة.
--   4) ربط تحويل طلب الشراء المعتمد بأمره: عمود purchase_request_id
--      على purchase_orders (converted_po_id موجود على الطلب من هجرة
--      الحوكمة) وفهرس فريد جزئي يمنع أمرين لطلب واحد في القاعدة.
--   5) عمود قديم movement_type على stock_movements: إن كان NOT NULL
--      فحركة الواجهة (تكتب kind) ستفشل كما فشل الصنف؛ يُزامَن من kind
--      بمشغّل ويُسقط عنه NOT NULL دفاعياً قبل إثبات الحركات حياً.

-- ===== 1) products.name: مزامنة + إسقاط NOT NULL + مشغّل =====
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'products'
               and column_name = 'name') then
    -- المرجع name_ar؛ يُنشأ إن غاب حتى لا تفشل المزامنة، وإن غاب
    -- محتواه عُبئ من name القديم أولاً.
    execute 'alter table public.products add column if not exists name_ar text';
    execute 'update public.products set name_ar = name
             where name_ar is null and name is not null';
    execute 'update public.products set name = name_ar
             where name_ar is not null and name is distinct from name_ar';
    execute 'alter table public.products alter column name drop not null';
    execute $fn$
      create or replace function public.products_sync_name()
      returns trigger language plpgsql as $body$
      begin
        if new.name_ar is null and new.name is not null then
          new.name_ar := new.name;
        end if;
        if new.name_ar is not null then
          new.name := new.name_ar;
        end if;
        return new;
      end $body$
    $fn$;
    execute 'drop trigger if exists products_sync_name on public.products';
    execute 'create trigger products_sync_name
             before insert or update on public.products
             for each row execute function public.products_sync_name()';
  end if;
end $$;

-- ===== 5) stock_movements.movement_type القديم: مزامنة من kind =====
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'stock_movements'
               and column_name = 'movement_type') then
    execute 'alter table public.stock_movements add column if not exists kind text';
    -- ::text في المقارنة والإسناد: movement_type أو kind قد يكون enum
    -- لا يحتوي كل القيم، والمقارنة الحرفية المباشرة تفشل 22P02.
    execute 'update public.stock_movements set kind = movement_type::text
             where kind is null
               and movement_type::text in (''in'',''out'',''transfer_out'',''transfer_in'',''adjustment'')';
    execute 'update public.stock_movements set movement_type = kind::text
             where kind is not null and movement_type::text is distinct from kind::text';
    execute 'alter table public.stock_movements alter column movement_type drop not null';
    execute $fn$
      create or replace function public.stock_movements_sync_type()
      returns trigger language plpgsql as $body$
      begin
        if new.kind is null and new.movement_type is not null then
          new.kind := new.movement_type::text;
        end if;
        if new.kind is not null then
          new.movement_type := new.kind::text;
        end if;
        return new;
      end $body$
    $fn$;
    execute 'drop trigger if exists stock_movements_sync_type on public.stock_movements';
    execute 'create trigger stock_movements_sync_type
             before insert or update on public.stock_movements
             for each row execute function public.stock_movements_sync_type()';
  end if;
end $$;

-- ===== 4) ربط أمر الشراء بطلب الشراء المحوَّل منه =====
do $$
begin
  if to_regclass('public.purchase_orders') is null then
    raise notice 'purchase_orders missing: purchase_request_id skipped';
  elsif exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'purchase_requests') then
    alter table public.purchase_orders
      add column if not exists purchase_request_id uuid
        references public.purchase_requests(id) on delete restrict;
  else
    alter table public.purchase_orders
      add column if not exists purchase_request_id uuid;
  end if;
end $$;

-- تعبئة الربط العكسي من converted_po_id القائم على الطلبات إن وُجد.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'purchase_requests'
               and column_name = 'converted_po_id') then
    execute 'update public.purchase_orders po
             set purchase_request_id = pr.id
             from public.purchase_requests pr
             where pr.converted_po_id = po.id
               and po.purchase_request_id is null';
  end if;
end $$;

-- منع تحويل مكرر في القاعدة: أمر واحد كحد أقصى لكل طلب (إن تعارضت
-- بيانات قائمة يُترك بملاحظة ولا تُفشل الهجرة).
do $$
begin
  create unique index if not exists purchase_orders_request_uidx
    on public.purchase_orders (purchase_request_id)
    where purchase_request_id is not null;
exception when others then
  raise notice 'purchase_orders_request_uidx skipped: %', sqlerrm;
end $$;

-- ===== 2) توحيد حالة أمر الشراء بين الواجهة والقيد =====
-- واعية بالنوع: status الحي نصي بقيد check، لكن إن كان enum في بيئة
-- أخرى فالمقارنة الحرفية بقيم لا يحتويها تفشل 22P02؛ عندها تُضاف
-- القيم الموحدة إلى الـenum ويُطبَّع بـ status::text ولا قيد check.
do $$
declare
  extra text;
  col_type text;
  col_udt text;
  col_udt_schema text;
  v text;
begin
  if to_regclass('public.purchase_orders') is null then
    raise notice 'purchase_orders missing: status unification skipped';
    return;
  end if;
  select data_type, udt_name, udt_schema
    into col_type, col_udt, col_udt_schema
    from information_schema.columns
   where table_schema = 'public' and table_name = 'purchase_orders'
     and column_name = 'status';
  if not found then
    raise notice 'purchase_orders.status missing: status unification skipped';
    return;
  end if;
  if col_type = 'USER-DEFINED' then
    foreach v in array array['draft','pending_approval','approved',
      'rejected','partially_received','received','cancelled']
    loop
      if not exists (select 1 from pg_enum e
                     join pg_type ty on ty.oid = e.enumtypid
                     join pg_namespace n on n.oid = ty.typnamespace
                     where n.nspname = col_udt_schema
                       and ty.typname = col_udt
                       and e.enumlabel = v) then
        begin
          execute format('alter type %I.%I add value %L',
                         col_udt_schema, col_udt, v);
        exception when others then
          raise notice 'purchase_orders status enum value % skipped: %', v, sqlerrm;
        end;
      end if;
    end loop;
    -- قيم قديمة ليست في الـenum لا يمكن أن توجد في صفوفه أصلاً،
    -- فالتطبيع هنا يغطي ما هو موجود فعلاً فقط وبأمان ::text.
    execute format(
      'update public.purchase_orders set status = (case status::text '
      || 'when ''pending'' then ''pending_approval'' '
      || 'when ''submitted'' then ''pending_approval'' '
      || 'when ''sent'' then ''pending_approval'' '
      || 'when ''awaiting_approval'' then ''pending_approval'' '
      || 'when ''partial'' then ''partially_received'' '
      || 'when ''partially'' then ''partially_received'' '
      || 'when ''completed'' then ''received'' '
      || 'when ''closed'' then ''received'' '
      || 'when ''fulfilled'' then ''received'' '
      || 'when ''canceled'' then ''cancelled'' '
      || 'when ''void'' then ''cancelled'' '
      || 'else status::text end)::%I.%I '
      || 'where status::text in (''pending'',''submitted'',''sent'','
      || '''awaiting_approval'',''partial'',''partially'',''completed'','
      || '''closed'',''fulfilled'',''canceled'',''void'')',
      col_udt_schema, col_udt);
    raise notice 'purchase_orders.status is enum %.%: values ensured, no check constraint',
      col_udt_schema, col_udt;
    return;
  end if;
  -- تطبيع القيم القديمة المعروفة إلى القيم الموحدة السبع.
  update public.purchase_orders set status = case status::text
      when 'pending' then 'pending_approval'
      when 'submitted' then 'pending_approval'
      when 'sent' then 'pending_approval'
      when 'awaiting_approval' then 'pending_approval'
      when 'partial' then 'partially_received'
      when 'partially' then 'partially_received'
      when 'completed' then 'received'
      when 'closed' then 'received'
      when 'fulfilled' then 'received'
      when 'canceled' then 'cancelled'
      when 'void' then 'cancelled'
      else status::text
    end
  where status::text in ('pending','submitted','sent','awaiting_approval',
    'partial','partially','completed','closed','fulfilled','canceled','void');
  -- إسقاط قيد الحالة القديم (أياً كانت قيمه) وإعادة إنشائه موحداً؛ إن
  -- بقيت قيم مجهولة في صفوف قائمة يُوسَّع القيد ليشملها بدل حذفها.
  alter table public.purchase_orders
    drop constraint if exists purchase_orders_status_check;
  select string_agg(quote_literal(status::text), ',') into extra
  from (select distinct status::text as status from public.purchase_orders
        where status is not null
          and status::text not in ('draft','pending_approval','approved','rejected',
            'partially_received','received','cancelled')) s;
  if extra is null then
    alter table public.purchase_orders add constraint purchase_orders_status_check
      check (status::text in ('draft','pending_approval','approved','rejected',
        'partially_received','received','cancelled'));
  else
    raise notice 'purchase_orders: قيم حالة قديمة مجهولة أُبقيت في القيد: %', extra;
    execute 'alter table public.purchase_orders add constraint purchase_orders_status_check '
      || 'check (status::text in (''draft'',''pending_approval'',''approved'',''rejected'','
      || '''partially_received'',''received'',''cancelled'',' || extra || '))';
  end if;
end $$;

-- ===== 3) نسبة company_id للصفوف اليتيمة (سبب اختفاء الملخص) =====
-- أولاً من الجداول المرتبطة، بلا أي تخمين.
do $$
begin
  if to_regclass('public.stock_movements') is not null
     and to_regclass('public.products') is not null then
    execute 'update public.stock_movements m set company_id = p.company_id
             from public.products p
             where m.product_id = p.id and m.company_id is null
               and p.company_id is not null';
  end if;
  if to_regclass('public.stock_movements') is not null
     and to_regclass('public.warehouses') is not null then
    execute 'update public.stock_movements m set company_id = w.company_id
             from public.warehouses w
             where m.warehouse_id = w.id and m.company_id is null
               and w.company_id is not null';
  end if;
  if to_regclass('public.purchase_order_lines') is not null
     and to_regclass('public.purchase_orders') is not null then
    execute 'update public.purchase_order_lines l set company_id = po.company_id
             from public.purchase_orders po
             where l.purchase_order_id = po.id and l.company_id is null
               and po.company_id is not null';
  end if;
  if to_regclass('public.goods_receipts') is not null
     and to_regclass('public.purchase_orders') is not null then
    execute 'update public.goods_receipts g set company_id = po.company_id
             from public.purchase_orders po
             where g.purchase_order_id = po.id and g.company_id is null
               and po.company_id is not null';
  end if;
  if to_regclass('public.goods_receipt_lines') is not null
     and to_regclass('public.goods_receipts') is not null then
    execute 'update public.goods_receipt_lines l set company_id = g.company_id
             from public.goods_receipts g
             where l.goods_receipt_id = g.id and l.company_id is null
               and g.company_id is not null';
  end if;
end $$;
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'purchase_requests') then
    execute 'update public.purchase_orders po set company_id = pr.company_id
             from public.purchase_requests pr
             where po.purchase_request_id = pr.id
               and po.company_id is null and pr.company_id is not null';
  end if;
end $$;

-- ثم: إن وُجدت شركة واحدة فقط لها أعضاء نشطون، تُنسب لها بقية اليتامى
-- في جداول المخزون/المشتريات (غير مرئيين لأحد تحت RLS الصارمة أصلاً).
-- إن تعددت الشركات العضوة لا يُنسب شيء تخميناً.
do $$
declare
  member_companies integer;
  single_company uuid;
  t text;
begin
  if to_regclass('public.users_companies') is null then
    raise notice 'company_id backfill skipped: users_companies missing';
    return;
  end if;
  select count(distinct company_id) into member_companies
  from public.users_companies where status::text = 'active';
  if member_companies = 1 then
    select distinct company_id into single_company
    from public.users_companies where status::text = 'active';
    foreach t in array array['warehouses','products','stock_movements','suppliers',
      'purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines']
    loop
      if to_regclass('public.' || t) is not null
         and exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = t
                       and column_name = 'company_id') then
        execute format('update public.%I set company_id = $1 where company_id is null', t)
          using single_company;
      else
        raise notice 'company_id backfill: % missing or without company_id, skipped', t;
      end if;
    end loop;
  else
    raise notice 'company_id backfill skipped: % شركات عضوة نشطة', member_companies;
  end if;
end $$;
