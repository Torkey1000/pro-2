import { supabase } from "@/integrations/supabase/client";
import {
  activeMemberships, pickCurrentTenant, tenantStorageKey,
  type TenantMembership,
} from "@/lib/tenant";

/**
 * المستأجر الحالي من عضويات المستخدم الصريحة فقط
 * (users_companies النشطة). لا احتياطي limit(1) على companies:
 * مستخدم بلا عضوية لا يرى أي شركة، ومالك الصالون لا يرى عين
 * والعكس إلا بعضوية صريحة في الاثنين. الاختيار محفوظ لكل مستخدم
 * ويُتحقق منه ضد العضويات في كل جلب. نتيجة مخزنة 60 ثانية حتى لا
 * يتسلسل استعلام الشركة قبل كل قسم؛ التبديل يبطل التخزين فوراً.
 */

type Row = Record<string, unknown>;
const loose = supabase as unknown as {
  auth: { getSession: () => Promise<{ data: { session: { user: { id: string } } | null } }> };
  from: (t: string) => {
    select: (c: string) => {
      eq: (c: string, v: string) => Promise<{ data: Row[] | null; error: unknown }> & {
        eq: (c: string, v: string) => Promise<{ data: Row[] | null; error: unknown }>;
      };
      in: (c: string, v: string[]) => Promise<{ data: Row[] | null; error: unknown }>;
    };
  };
};

let cache: { userId: string; at: number; memberships: TenantMembership[] } | null = null;
const CACHE_MS = 60_000;

export function invalidateTenantCache(): void { cache = null; }

/** تبديل الشركة الحالية: يتحقق عند الجلب التالي ضد العضوية. */
export function setCurrentCompanyId(userId: string, companyId: string): void {
  try { localStorage.setItem(tenantStorageKey(userId), companyId); } catch { /* تخزين محظور */ }
  invalidateTenantCache();
  window.dispatchEvent(new CustomEvent("pro2:tenant-changed", { detail: companyId }));
}

export async function fetchMemberships(force = false): Promise<TenantMembership[]> {
  const { data: auth } = await loose.auth.getSession();
  const userId = auth.session?.user?.id;
  if (!userId) { cache = null; return []; }
  if (!force && cache?.userId === userId && Date.now() - cache.at < CACHE_MS) {
    return cache.memberships;
  }
  const links = await loose.from("users_companies")
    .select("company_id,role,status").eq("user_id", userId).eq("status", "active");
  const rows = links.error ? [] : (links.data ?? []);
  const ids = [...new Set(rows.map((r) => String(r.company_id ?? "")).filter(Boolean))];
  if (!ids.length) { cache = { userId, at: Date.now(), memberships: [] }; return []; }
  const companies = await loose.from("companies").select("*").in("id", ids);
  const byId = new Map((companies.data ?? []).map((c) => [String(c.id), c]));
  const memberships = activeMemberships(rows
    .filter((r) => byId.has(String(r.company_id)))
    .map((r) => ({
      companyId: String(r.company_id),
      role: String(r.role ?? "member"),
      status: String(r.status ?? "active"),
      company: byId.get(String(r.company_id)) as Row,
    })));
  cache = { userId, at: Date.now(), memberships };
  return memberships;
}

export async function fetchCurrentMembership(): Promise<TenantMembership | null> {
  const { data: auth } = await loose.auth.getSession();
  const userId = auth.session?.user?.id;
  if (!userId) return null;
  const memberships = await fetchMemberships();
  let stored: string | null = null;
  try { stored = localStorage.getItem(tenantStorageKey(userId)); } catch { stored = null; }
  return pickCurrentTenant(memberships, stored);
}

export async function fetchCurrentCompany(): Promise<Row | null> {
  return (await fetchCurrentMembership())?.company ?? null;
}

/** معرّف الشركة الحالية صراحة لكل كتابة (مرحلة 2): لا اعتماد على
 *  تعبئة القاعدة من عضوية قديمة عند تعدد الشركات. */
export async function fetchCurrentCompanyId(): Promise<string | null> {
  const m = await fetchCurrentMembership();
  return m ? m.companyId : null;
}

/** يضيف company_id الشركة الحالية لصف كتابة إن لم يحمله أصلاً. */
export async function withCurrentCompany<T extends Record<string, unknown>>(
  row: T,
): Promise<T & { company_id: string | null }> {
  if (row.company_id) return row as T & { company_id: string | null };
  return { ...row, company_id: await fetchCurrentCompanyId() };
}
