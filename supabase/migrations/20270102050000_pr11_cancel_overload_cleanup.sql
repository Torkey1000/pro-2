-- إزالة overload الإلغاء القديم المعيب cancel_invoice_atomic(uuid,uuid)
-- الباقي على staging بجانب الصحيح cancel_invoice_atomic(uuid,text).
-- مكدّسة فوق 20270102040000، قابلة لإعادة التشغيل، ولا حذف بيانات.
-- staging فقط حتى قرار تركي؛ لا إنتاج.

do $$
declare
  v_old oid := to_regprocedure('public.cancel_invoice_atomic(uuid,uuid)');
  v_new oid := to_regprocedure('public.cancel_invoice_atomic(uuid,text)');
  v_deps text;
  v_count int;
begin
  -- لا نحذف القديم إلا والصحيح مثبت فعلاً في pg_proc ويعيد jsonb.
  if v_new is null then
    raise exception 'cancel_invoice_atomic(uuid,text) غير موجودة؛ طبّق 20270102040000 أولاً، لم يُحذف شيء';
  end if;
  if (select pg_get_function_result(v_new)) <> 'jsonb' then
    raise exception 'cancel_invoice_atomic(uuid,text) لا تعيد jsonb؛ توقف دون حذف';
  end if;

  if v_old is not null then
    -- فحص اعتماديات صريح قبل الحذف: أي كائن يعتمد على التوقيع القديم
    -- (عرض/قاعدة/مشغل/قيمة افتراضية...) يوقف الهجرة برسالة، بلا حذف
    -- متسلسل وبلا مساس بالكائنات المعتمدة.
    select string_agg(
             pg_describe_object(d.classid, d.objid, d.objsubid)
             || ' [' || d.deptype::text || ']', '; ' order by 1)
      into v_deps
    from pg_depend d
    where d.refclassid = 'pg_proc'::regclass
      and d.refobjid = v_old
      and not (d.classid = 'pg_proc'::regclass and d.objid = v_old)
      and d.deptype <> 'e';
    if v_deps is not null then
      raise exception 'اعتماديات على cancel_invoice_atomic(uuid,uuid) تمنع حذفه: %', v_deps;
    end if;
    execute 'drop function public.cancel_invoice_atomic(uuid,uuid)';
  end if;

  -- إثبات نهائي: توقيع إلغاء واحد فقط وهو الصحيح.
  select count(*) into v_count
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cancel_invoice_atomic';
  if v_count <> 1
     or to_regprocedure('public.cancel_invoice_atomic(uuid,text)') is null
     or to_regprocedure('public.cancel_invoice_atomic(uuid,uuid)') is not null then
    raise exception 'توقيع cancel_invoice_atomic غير موحّد بعد التنظيف (العدد %)', v_count;
  end if;
end $$;

revoke all on function public.cancel_invoice_atomic(uuid,text) from public, anon;
grant execute on function public.cancel_invoice_atomic(uuid,text) to authenticated;

-- حالة الحراس تشهد على التنظيف بعدد تواقيع الإلغاء الفعلي.
create or replace function public.invoice_guard_status()
returns jsonb language sql stable security definer set search_path = public as $$
  with sig as (
    select
      to_regprocedure('public.create_invoice_atomic(jsonb,jsonb)') as create_oid,
      to_regprocedure('public.issue_invoice_atomic(uuid,text,text,date,jsonb,jsonb,text,jsonb,text,text,text)') as issue_oid,
      to_regprocedure('public.cancel_invoice_atomic(uuid,text)') as cancel_oid,
      to_regprocedure('public.assert_company_writer(uuid,text[])') as writer_oid,
      (select count(*)::int from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'cancel_invoice_atomic')
        as cancel_count
  )
  select jsonb_build_object(
    'migration', '20270102050000_pr11_cancel_overload_cleanup',
    'rpc_signatures', jsonb_build_object(
      'create_invoice_atomic', case when create_oid is null then null
        else 'create_invoice_atomic(' || pg_get_function_identity_arguments(create_oid) || ')' end,
      'issue_invoice_atomic', case when issue_oid is null then null
        else 'issue_invoice_atomic(' || pg_get_function_identity_arguments(issue_oid) || ')' end,
      'cancel_invoice_atomic', case when cancel_oid is null then null
        else 'cancel_invoice_atomic(' || pg_get_function_identity_arguments(cancel_oid) || ')' end,
      'assert_company_writer', case when writer_oid is null then null
        else 'assert_company_writer(' || pg_get_function_identity_arguments(writer_oid) || ')' end),
    'rpc_present', jsonb_build_object(
      'create_invoice_atomic', create_oid is not null,
      'issue_invoice_atomic', issue_oid is not null,
      'cancel_invoice_atomic', cancel_oid is not null,
      'assert_company_writer', writer_oid is not null),
    'cancel_signature_count', cancel_count,
    'triggers', coalesce((select jsonb_agg(t.tgname order by t.tgname)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal
        and c.relname in ('invoices','invoice_lines')), '[]'::jsonb))
  from sig;
$$;
revoke all on function public.invoice_guard_status() from public, anon;
grant execute on function public.invoice_guard_status() to authenticated;

notify pgrst, 'reload schema';
