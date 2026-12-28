/* حماية بيانات العميل (طلب تركي 2026-12-28): لا فقد، تصدير متى أراد،
   تنبيه انتهاء اشتراك وتجديد بلا دفع. منطق نقي قابل للاختبار.
   التصدير قراءة فقط ولا يحذف، ويقتصر على company_id الحالي؛ والفصل
   الخادمي يبقى RLS. لا ضمان مطلق: فقد الجهاز/الحساب أو حذف مدير
   القاعدة أو عطل المزوّد خارج سيطرة الواجهة — التصدير الدوري هو الحماية. */

export type Row = Record<string, unknown>;

/** جداول بيانات المستأجر ذات company_id (غياب جدول يُبلَّغ ولا يُختلق). */
export const TENANT_EXPORT_TABLES = [
  "users_companies", "company_agreements", "company_entitlements",
  "agreement_change_requests", "company_subscriptions", "subscription_invoices",
  "branches", "employees", "employee_documents", "leave_requests",
  "onboarding_tasks", "attendance_records", "attendance_monthly_summaries",
  "employee_salary_structures", "employee_component_assignments",
  "salary_components", "payroll_settings", "payroll_runs", "payroll_lines",
  "payroll_line_components", "end_of_service_calculations", "absence_cases",
  "clients", "crm_opportunities", "crm_quotes", "crm_quote_lines",
  "crm_activities", "projects", "project_tasks", "project_records",
  "partners", "internal_partners", "internal_partner_distributions", "internal_partner_payments",
  "internal_partner_share_changes", "establishment_conversions",
  "ownership_events", "ownership_event_lines", "share_classes",
  "chart_of_accounts", "journal_entries_v2", "journal_lines", "invoices", "invoice_lines",
  "invoice_payments", "bank_accounts", "bank_transactions",
  "accounting_periods", "period_closings", "fixed_assets",
  "depreciation_entries", "asset_disposals", "products", "warehouses",
  "stock_movements", "suppliers", "purchase_requests", "purchase_request_lines",
  "purchase_orders", "purchase_order_lines", "goods_receipts",
  "goods_receipt_lines", "documents", "company_documents", "company_partners",
  "notifications", "zakat_calculations", "business_goals",
  "subscription_renewal_requests", "data_export_log",
  "salon_day_sessions", "salon_bookings", "salon_commissions",
  "guided_operation_runs", "audit_log", "notification_outbox",
  "communication_settings", "permission_grants", "role_permissions",
  "investor_links", "wps_exports",
] as const;

/** التصدير للمالك/المدير فقط؛ العضو العادي والمستثمر لا يصدّران الكل. */
export const canExportTenantData = (role: string | null | undefined): boolean =>
  role === "owner" || role === "admin";

/** تصفية دفاعية: أي صف لشركة أخرى يُستبعد ولو أعاده الاستعلام خطأ. */
export function onlyTenantRows(rows: Row[], companyId: string): Row[] {
  return rows.filter((r) => String(r.company_id ?? "") === companyId);
}

const csvCell = (v: unknown): string => {
  let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  // حماية حقن الصيغ: نص يبدأ بـ = + - @ أو تاب/سطر يُسبق بفاصلة علوية
  // حتى لا تنفذه جداول البيانات صيغة. الأرقام الحقيقية لا تُمس.
  if (typeof v === "string" && /^[=+\-@\t\r|%]/.test(s.trimStart())) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function rowsToCsv(rows: Row[]): string {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))]
    .join("\r\n");
}

/** بصمة محتوى سريعة (FNV-1a 64) للتحقق من سلامة الملف، لا توقيع أمني. */
export function fingerprint(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

export interface ExportManifest {
  companyId: string; companyName: string; exportedAt: string;
  tables: { table: string; records: number }[];
  missingTables: string[]; totalRecords: number; fingerprint: string;
  /** false إن تعذرت قراءة أي جدول: التصدير ناقص ويُبلَّغ لا يُقدَّم كاملاً. */
  complete: boolean;
  note: string;
}

export function buildExport(
  companyId: string, companyName: string,
  data: Record<string, Row[]>, missingTables: string[], exportedAt: string,
): { json: string; manifest: ExportManifest; clean: Record<string, Row[]> } {
  const clean: Record<string, Row[]> = {};
  // بنود القيود القديمة قد تفتقد company_id؛ تُقبل فقط إن كان قيدها
  // نفسه ضمن قيود الشركة المصدّرة، فلا تتسرب بنود شركة أخرى.
  const entryIds = new Set((data.journal_entries_v2 ?? [])
    .filter((r) => String(r.company_id ?? "") === companyId)
    .map((r) => String(r.id)));
  for (const [t, rows] of Object.entries(data)) {
    clean[t] = t === "companies" ? rows.filter((r) => String(r.id) === companyId)
      : t === "journal_lines" ? rows.filter((r) =>
          String(r.company_id ?? "") === companyId || entryIds.has(String(r.entry_id)))
      : onlyTenantRows(rows, companyId);
  }
  const payload = JSON.stringify({ companyId, companyName, exportedAt, data: clean });
  const tables = Object.entries(clean)
    .map(([table, rows]) => ({ table, records: rows.length }))
    .sort((a, b) => a.table.localeCompare(b.table));
  return {
    json: payload, clean,
    manifest: {
      companyId, companyName, exportedAt, tables, missingTables,
      totalRecords: tables.reduce((n, t) => n + t.records, 0),
      fingerprint: fingerprint(payload),
      complete: missingTables.length === 0,
      note: "تصدير قراءة فقط لم يحذف شيئاً. المرفقات الملفية نفسها في التخزين؛ هنا بياناتها الوصفية فقط.",
    },
  };
}

/* تنبيهات انتهاء الاشتراك من effective_to: 90/60/30/7 وبعد الانتهاء. */
export const EXPIRY_ALERT_DAYS = [90, 60, 30, 7] as const;
export type ExpiryLevel = "none" | "notice" | "warning" | "urgent" | "critical" | "expired";

export interface ExpiryAlert {
  level: ExpiryLevel; daysLeft: number | null; effectiveTo: string | null;
  threshold: number | null;
}

const dayMs = 86_400_000;
export function expiryAlert(
  effectiveTo: string | null | undefined, today: string,
): ExpiryAlert {
  if (!effectiveTo) return { level: "none", daysLeft: null, effectiveTo: null, threshold: null };
  const to = effectiveTo.slice(0, 10);
  const daysLeft = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / dayMs);
  if (daysLeft < 0) return { level: "expired", daysLeft, effectiveTo: to, threshold: null };
  const threshold = EXPIRY_ALERT_DAYS.filter((d) => daysLeft <= d)
    .sort((a, b) => a - b)[0] ?? null;
  const level: ExpiryLevel = threshold === null ? "none"
    : threshold <= 7 ? "critical" : threshold <= 30 ? "urgent"
    : threshold <= 60 ? "warning" : "notice";
  return { level, daysLeft, effectiveTo: to, threshold };
}

/** أحدث اتفاقية نشطة/منتهية لها تاريخ انتهاء هي مرجع التنبيه. */
export function currentExpiryAlert(
  agreements: { effectiveTo: string | null; status: string; effectiveFrom: string }[],
  today: string,
): ExpiryAlert {
  const dated = agreements
    .filter((a) => a.effectiveTo && ["active", "expired", "suspended"].includes(a.status))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return expiryAlert(dated[0]?.effectiveTo ?? null, today);
}

/** طلب تجديد: يُنشأ معلقاً، لا دفع ولا تمديد حتى اعتماد صريح. */
export interface RenewalRequestInput {
  companyId: string; months: number; note?: string;
}
export function validateRenewal(input: RenewalRequestInput): string[] {
  const errors: string[] = [];
  if (!input.companyId) errors.push("company_required");
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 60) {
    errors.push("months_1_60");
  }
  return errors;
}
export const renewalPayload = (input: RenewalRequestInput, userId: string | null) => ({
  company_id: input.companyId,
  requested_months: input.months,
  note: input.note?.trim() || null,
  status: "submitted",
  requested_by: userId,
});

/** حذف ناعم قابل للاستعادة حيث يوجد deleted_at؛ غيره لا حذف من الواجهة. */
export const SOFT_DELETE_TABLES = new Set([
  "projects", "project_tasks", "project_records", "purchase_requests",
  "zakat_calculations", "company_documents", "employee_documents",
  "business_goals",
]);
export const deleteGuard = (table: string): "soft_restorable" | "blocked" =>
  SOFT_DELETE_TABLES.has(table) ? "soft_restorable" : "blocked";
