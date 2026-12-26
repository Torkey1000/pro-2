-- مزامنة تسلسل أرقام القيود مع أعلى رقم موجود (سبب duplicate entry_no عند العكس بعد المسح).
-- ملف فقط — لم يُطبَّق على القاعدة من هذه المهمة.
select setval('public.journal_entry_v2_seq',
              greatest(coalesce((select max(entry_no) from public.journal_entries_v2), 0), 1),
              exists(select 1 from public.journal_entries_v2));
