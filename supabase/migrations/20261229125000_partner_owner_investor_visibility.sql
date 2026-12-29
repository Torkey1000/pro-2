-- إصلاح تصنيف الحساب المزدوج: ربط المستثمر وحده لا يلغي صلاحية
-- عضوية الشركة النشطة. تظل كل سياسات الجداول محكومة بالدور وcompany_id.
-- الحساب المرتبط كمستثمر بلا عضوية نشطة يبقى investor-only كما كان.
create or replace function public.is_investor_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.investor_links
    where user_id = auth.uid()
  )
  and not exists (
    select 1
    from public.users_companies
    where user_id = auth.uid()
      and status = 'active'
  )
$$;

revoke all on function public.is_investor_user() from public, anon;
grant execute on function public.is_investor_user() to authenticated;
