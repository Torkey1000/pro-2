-- حماية البيانات والتجديد 2026-12-28 (طلب تركي): تصدير العميل متى أراد،
-- تنبيه انتهاء الاشتراك، وطلب تجديد معلق بلا دفع ولا تمديد حتى اعتماد.
-- لا إنشاء حسابات/بيانات حقيقية ولا حذف. التطبيق بموافقة تركي.

create table if not exists public.subscription_renewal_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  requested_months integer not null check (requested_months between 1 and 60),
  note text,
  status text not null default 'submitted'
    check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.data_export_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  exported_by uuid,
  format text not null check (format in ('json', 'csv')),
  total_records integer not null default 0 check (total_records >= 0),
  fingerprint text,
  created_at timestamptz not null default now()
);

alter table public.subscription_renewal_requests enable row level security;
alter table public.data_export_log enable row level security;

-- عضوية صريحة نشطة في نفس الشركة فقط؛ لا company_id فارغ ولا شركة أخرى.
-- التصدير/التجديد للمالك أو المدير، والقراءة للأعضاء، بلا حذف إطلاقاً.
do $$
declare t text;
begin
  foreach t in array array['subscription_renewal_requests', 'data_export_log'] loop
    execute format('drop policy if exists %I on public.%I', t || '_member_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active''))', t || '_member_select', t, t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ('
      || 'exists (select 1 from public.users_companies uc '
      || 'where uc.user_id = auth.uid() and uc.company_id = %I.company_id '
      || 'and uc.status = ''active'' and uc.role in (''owner'', ''admin'')))',
      t || '_owner_insert', t, t);
    -- لا سياسة update/delete: الطلب لا يُعدَّل ولا يُحذف من العميل،
    -- والاعتماد/الرفض بيد إدارة القاعدة حتى تُبنى شاشة اعتماد بصلاحية.
  end loop;
end $$;

create index if not exists subscription_renewal_requests_company_idx
  on public.subscription_renewal_requests (company_id, created_at desc);
create index if not exists data_export_log_company_idx
  on public.data_export_log (company_id, created_at desc);
