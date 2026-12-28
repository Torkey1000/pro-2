-- مسار البيع والفاتورة السعودية 2026-12-28: نوع مستند، تاريخ توريد/وقت إصدار،
-- مرجع إشعار دائن/مدين وسببه، UUID. لا حذف ولا تعديل بيانات قائمة.
alter table public.invoices
  add column if not exists document_type text not null default 'simplified'
    check (document_type in ('simplified','standard','credit_note','debit_note')),
  add column if not exists supply_date date,
  add column if not exists issue_time time,
  add column if not exists original_invoice_id uuid references public.invoices(id) on delete restrict,
  add column if not exists note_reason text,
  add column if not exists original_number text,
  add column if not exists document_uuid uuid not null default gen_random_uuid();
create unique index if not exists invoices_document_uuid_uidx on public.invoices (document_uuid);
-- الترقيم المتسلسل لكل منشأة ونوع: القيد القائم unique(company_id,kind,number) يمنع التكرار،
-- والواجهة تولّد الرقم التالي من أكبر لاحقة لا من عدد الصفوف.
