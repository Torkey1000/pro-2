/* منطق البحث الشامل النقي — مرحلة 8: تطبيع عربي، مطابقة وترتيب نتائج
   عبر عشرة أنواع سجلات، وعزل شركة. لا يعتمد على الواجهة أو القاعدة
   حتى يُختبر مستقلاً. الاستعلام نفسه بقائمة أعمدة بيضاء في الواجهة؛
   لا يُبنى أي استعلام من نص المستخدم (لا SQL حر ولا مرشحات نصية). */

export type SearchKind =
  | "client" | "project" | "partner" | "employee" | "invoice"
  | "product" | "supplier" | "asset" | "opportunity" | "document";

export interface SearchSource {
  kind: SearchKind;
  table: string;
  route: string;
  /** مفتاح تسمية عربي يُترجم في الواجهة عبر القاموس. */
  labelKey: string;
  /** أعمدة تُجلب فقط (تقليل بيانات: لا رواتب ولا أرقام هوية مثلاً). */
  columns: string;
  titleFields: string[];
  subtitleFields: string[];
  searchFields: string[];
  /** الجدول يحمل company_id فيُستبعد ما يخص شركة أخرى صراحة. */
  companyScoped: boolean;
}

export const SEARCH_SOURCES: SearchSource[] = [
  { kind: "client", table: "clients", route: "/clients", labelKey: "العملاء",
    columns: "id,name,email,phone,cr_number,vat_number,contact_person,type",
    titleFields: ["name"], subtitleFields: ["contact_person", "phone", "email"],
    searchFields: ["name", "email", "phone", "cr_number", "vat_number", "contact_person"],
    companyScoped: false },
  { kind: "project", table: "projects", route: "/projects", labelKey: "المشاريع",
    columns: "id,title,status,description,budget",
    titleFields: ["title"], subtitleFields: ["status"],
    searchFields: ["title", "description", "status"], companyScoped: false },
  { kind: "partner", table: "company_partners", route: "/partners", labelKey: "الشركاء والحصص",
    columns: "*", // id أُضيف بهجرة سجل الحصص؛ النجمة تتجنب كسر ما قبلها
    titleFields: ["name"], subtitleFields: ["partner_type"],
    searchFields: ["name", "partner_type"], companyScoped: false },
  { kind: "employee", table: "employees", route: "/hr", labelKey: "الموارد البشرية",
    columns: "id,name,position,department,email,phone,employment_number",
    titleFields: ["name"], subtitleFields: ["position", "department"],
    searchFields: ["name", "position", "department", "email", "phone", "employment_number"],
    companyScoped: false },
  { kind: "invoice", table: "invoices", route: "/financial", labelKey: "الفواتير",
    columns: "id,company_id,kind,number,partner_name,status,total,due_date,issue_date",
    titleFields: ["number"], subtitleFields: ["partner_name", "status"],
    searchFields: ["number", "partner_name", "status", "kind"], companyScoped: true },
  { kind: "product", table: "products", route: "/inventory", labelKey: "المخزون",
    columns: "id,company_id,sku,name_ar,name_en,category,sale_price,is_active",
    titleFields: ["name_ar", "name_en"], subtitleFields: ["sku", "category"],
    searchFields: ["name_ar", "name_en", "sku", "category"], companyScoped: true },
  { kind: "supplier", table: "suppliers", route: "/purchasing", labelKey: "الموردون",
    columns: "id,company_id,code,name,email,phone,vat_number,cr_number,is_active",
    titleFields: ["name"], subtitleFields: ["code", "phone", "email"],
    searchFields: ["name", "code", "email", "phone", "vat_number", "cr_number"],
    companyScoped: true },
  { kind: "asset", table: "fixed_assets", route: "/assets", labelKey: "الأصول الثابتة والإهلاك",
    columns: "id,company_id,asset_code,name,category,location,status,cost",
    titleFields: ["name"], subtitleFields: ["asset_code", "category", "location"],
    searchFields: ["name", "asset_code", "category", "location", "status"],
    companyScoped: true },
  { kind: "opportunity", table: "crm_opportunities", route: "/crm", labelKey: "علاقات العملاء CRM",
    columns: "id,company_id,title,client_name,stage,value,probability,expected_close_date",
    titleFields: ["title"], subtitleFields: ["client_name", "stage"],
    searchFields: ["title", "client_name", "stage"], companyScoped: true },
  { kind: "document", table: "company_documents", route: "/documents", labelKey: "المستندات والتراخيص",
    columns: "id,title,type,number,status,expiry_date",
    titleFields: ["title"], subtitleFields: ["type", "number", "status"],
    searchFields: ["title", "type", "number", "status"], companyScoped: false },
];

/** أقصى سجلات تُجلب لكل نوع عند فتح البحث؛ يُعلن في الواجهة. */
export const SEARCH_LIMIT_PER_SOURCE = 500;
export const SEARCH_MAX_RESULTS = 60;
export const SEARCH_MIN_CHARS = 2;

/** تطبيع للمطابقة: تشكيل وتطويل، همزات، ة/ه، ى/ي، أرقام عربية، حالة أحرف. */
export function normalizeSearchText(value: unknown): string {
  return String(value ?? "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export const searchTokens = (query: string): string[] =>
  normalizeSearchText(query).split(" ").filter(Boolean);

/**
 * درجة مطابقة صف: كل كلمة بحث يجب أن تظهر في حقل ما (AND)،
 * والعنوان أثقل من بقية الحقول، وبداية الكلمة أثقل من وسطها.
 * صفر يعني لا مطابقة.
 */
export function scoreRow(
  row: Record<string, unknown>, source: SearchSource, tokens: string[],
): number {
  if (!tokens.length) return 0;
  const title = source.titleFields.map((f) => normalizeSearchText(row[f])).join(" ");
  const rest = source.searchFields
    .filter((f) => !source.titleFields.includes(f))
    .map((f) => normalizeSearchText(row[f])).join(" ");
  let score = 0;
  for (const token of tokens) {
    if (title === token) score += 100;
    else if (title.split(" ").some((w) => w.startsWith(token))) score += 60;
    else if (title.includes(token)) score += 40;
    else if (rest.split(" ").some((w) => w.startsWith(token))) score += 25;
    else if (rest.includes(token)) score += 10;
    else return 0;
  }
  return score;
}

/**
 * عزل الشركة: صف يحمل company_id مختلفاً عن الشركة الحالية يُستبعد.
 * صف بلا company_id (بيانات قديمة قبل العمود) يبقى ظاهراً كما في بقية
 * الشاشات، والجداول القديمة بلا العمود أصلاً لا تُعزل هنا — حدّ معلن،
 * والعزل الحقيقي بسياسات RLS لا بالواجهة.
 */
export function belongsToCompany(
  row: Record<string, unknown>, source: SearchSource, companyId: string | null,
): boolean {
  if (!source.companyScoped || !companyId) return true;
  const owner = row.company_id;
  return owner === null || owner === undefined || owner === "" || String(owner) === companyId;
}

export interface SearchHit {
  kind: SearchKind;
  labelKey: string;
  route: string;
  id: string;
  title: string;
  subtitle: string;
  score: number;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function toHit(
  row: Record<string, unknown>, source: SearchSource, score: number,
): SearchHit {
  const title = source.titleFields.map((f) => text(row[f])).find(Boolean) || "—";
  const subtitle = source.subtitleFields.map((f) => text(row[f])).filter(Boolean).join(" · ");
  return {
    kind: source.kind, labelKey: source.labelKey, route: source.route,
    id: text(row.id) || title, title, subtitle, score,
  };
}

/** بحث وترتيب عبر كل المصادر، مع سقف نتائج وتجميع حسب النوع بترتيب المصادر. */
export function searchAll(
  query: string,
  data: Partial<Record<SearchKind, Record<string, unknown>[]>>,
  companyId: string | null,
  maxResults = SEARCH_MAX_RESULTS,
): SearchHit[] {
  const tokens = searchTokens(query);
  if (normalizeSearchText(query).length < SEARCH_MIN_CHARS || !tokens.length) return [];
  const hits: SearchHit[] = [];
  for (const source of SEARCH_SOURCES) {
    for (const row of data[source.kind] ?? []) {
      if (!belongsToCompany(row, source, companyId)) continue;
      const score = scoreRow(row, source, tokens);
      if (score > 0) hits.push(toHit(row, source, score));
    }
  }
  return hits
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "ar-SA-u-nu-latn"))
    .slice(0, maxResults);
}

export function groupHits(hits: SearchHit[]): { kind: SearchKind; labelKey: string; hits: SearchHit[] }[] {
  const groups: { kind: SearchKind; labelKey: string; hits: SearchHit[] }[] = [];
  for (const source of SEARCH_SOURCES) {
    const own = hits.filter((h) => h.kind === source.kind);
    if (own.length) groups.push({ kind: source.kind, labelKey: source.labelKey, hits: own });
  }
  return groups;
}

/** رابط النتيجة: القسم المختص مع معرّف السجل ونصه للتمييز لاحقاً. */
export function hitRoute(hit: SearchHit): string {
  const params = new URLSearchParams({ focus: hit.id, q: hit.title });
  return `${hit.route}?${params.toString()}`;
}

/** تنقل لوحة المفاتيح بين النتائج مع التفاف عند الطرفين. */
export function moveSelection(current: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  if (current < 0) return delta >= 0 ? 0 : count - 1;
  return ((current + delta) % count + count) % count;
}
