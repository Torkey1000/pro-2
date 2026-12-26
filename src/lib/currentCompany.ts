import { supabase } from "@/integrations/supabase/client";

/**
 * صف الشركة الحالية من companies فقط، محدداً بربط المستخدم
 * (users_companies ثم user_roles) لا بـ limit(1) غير المرتب الذي قد
 * يلتقط صفاً تجريبياً قديماً إن وُجد أكثر من صف.
 * الاحتياطي لا يفترض عمود updated_at: إن فشل الترتيب به جُلبت الصفوف
 * ورُتبت محلياً، فلا يضيع company_id (إلزامي في bank_accounts) لاختلاف البنية.
 */
export async function fetchCurrentCompany(): Promise<Record<string, unknown> | null> {
  const loose = supabase as unknown as {
    auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
    from: (t: string) => {
      select: (c: string) => {
        eq: (c: string, v: string) => { limit: (n: number) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: unknown }> } };
        order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: unknown }> } };
      } & Promise<{ data: Record<string, unknown>[] | null; error: unknown }>;
    };
  };
  const { data: auth } = await loose.auth.getUser();
  const userId = auth.user?.id;
  if (userId) {
    for (const table of ["users_companies", "user_roles"]) {
      const link = await loose.from(table).select("company_id").eq("user_id", userId).limit(1).maybeSingle();
      const companyId = link.data?.company_id;
      if (typeof companyId === "string" && companyId) {
        const row = await loose.from("companies").select("*").eq("id", companyId).limit(1).maybeSingle();
        if (row.data) return row.data;
      }
    }
  }
  // بلا ربط: أحدث صف محدّث، لا أول صف عشوائي.
  const ordered = await loose.from("companies").select("*").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (ordered.data) return ordered.data;
  const all = await loose.from("companies").select("*");
  const rows = all.data ?? [];
  if (!rows.length) return null;
  const stamp = (r: Record<string, unknown>) => String(r.updated_at ?? r.created_at ?? "");
  return [...rows].sort((a, b) => stamp(b).localeCompare(stamp(a)))[0];
}
