/* استيراد موظفين Excel: تحويل صفوف الورقة لصفوف employees صالحة.
   منطق نقي: ترويسات عربية/إنجليزية، تحقق، ومنع تكرار بالهوية
   داخل الملف وضد الموجود. لا حفظ هنا؛ الحفظ في EmployeeImport. */

export type ImportRow = Record<string, unknown>;

const HEADER_MAP: Record<string, string> = {
  name: "name", "الاسم": "name", "اسم الموظف": "name", "الاسم الكامل": "name",
  identity_number: "identity_number", "رقم الهوية": "identity_number",
  "الهوية": "identity_number", "رقم الإقامة": "identity_number",
  nationality: "nationality", "الجنسية": "nationality",
  position: "position", "المسمى الوظيفي": "position", "الوظيفة": "position",
  department: "department", "القسم": "department",
  base_salary: "base_salary", "الراتب الأساسي": "base_salary", "الأساسي": "base_salary",
  housing_allowance: "housing_allowance", "بدل السكن": "housing_allowance",
  transportation_allowance: "transportation_allowance", "بدل النقل": "transportation_allowance",
  other_allowances: "other_allowances_amount", "بدلات أخرى": "other_allowances_amount",
  phone: "phone", "الجوال": "phone", "رقم الجوال": "phone",
  email: "email", "البريد الإلكتروني": "email", "البريد": "email",
  joining_date: "joining_date", "تاريخ المباشرة": "joining_date", "تاريخ التعيين": "joining_date",
  birth_date: "birth_date", "تاريخ الميلاد": "birth_date",
  gosi_new_system: "gosi_new_system", "نظام التأمينات الجديد": "gosi_new_system",
  "مشترك جديد": "gosi_new_system",
  iban: "iban", "الآيبان": "iban",
  bank_name: "bank_name", "البنك": "bank_name",
};

const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const txt = (v: unknown) => String(v ?? "").trim();

/** تاريخ Excel: كائن Date، أو رقم تسلسلي، أو نص ISO أو DD/MM/YYYY
 *  بأرقام عربية/لاتينية. غير الصالح null صريح لا تاريخ مخترع. */
function dateText(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && Number.isFinite(v) && v >= 1 && v < 80000) {
    const day = Math.floor(v);
    // Excel serial 60 is its fictitious 1900-02-29; reject it rather than
    // silently mapping it to a different real date.
    if (day === 60) return null;
    const epoch = day < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
    const d = new Date(epoch + day * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = txt(v).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660));
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return validISO(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return validISO(+m[3], +m[2], +m[1]);
  return null;
}
function validISO(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
const truthy = (v: unknown) =>
  v === true || ["yes", "true", "1", "نعم", "جديد"].includes(txt(v).toLowerCase());

export interface EmployeeImportResult {
  rows: ImportRow[];
  errors: string[];
  skippedDuplicates: number;
}

export function mapEmployeeImport(
  sheetRows: Record<string, unknown>[],
  existingIdentityNumbers: string[],
  today = new Date().toISOString().slice(0, 10),
): EmployeeImportResult {
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  const seen = new Set(existingIdentityNumbers.map((x) => txt(x)).filter(Boolean));
  let skippedDuplicates = 0;
  if (sheetRows.length > 5000) return { rows, errors: ["الملف يتجاوز حد 5000 صف"], skippedDuplicates };
  sheetRows.forEach((raw, i) => {
    const r: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      const field = HEADER_MAP[txt(k)] ?? HEADER_MAP[txt(k).toLowerCase()];
      if (field) r[field] = v;
    }
    const line = i + 2; // صف الترويسة هو الأول
    const name = txt(r.name);
    if (!name) { errors.push(`صف ${line}: الاسم مفقود`); return; }
    const identity = txt(r.identity_number).replace(/\s/g, "");
    if (identity && !/^\d{10}$/.test(identity)) {
      errors.push(`صف ${line} (${name}): رقم الهوية/الإقامة يجب أن يكون 10 أرقام`);
      return;
    }
    if (identity && seen.has(identity)) { skippedDuplicates += 1; return; }
    const email = txt(r.email);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push(`صف ${line} (${name}): بريد غير صحيح`);
      return;
    }
    const joining = dateText(r.joining_date);
    const birth = dateText(r.birth_date);
    if (!identity) { errors.push(`صف ${line} (${name}): رقم الهوية/الإقامة مطلوب`); return; }
    if (!joining) { errors.push(`صف ${line} (${name}): تاريخ مباشرة صحيح مطلوب`); return; }
    if (!birth) { errors.push(`صف ${line} (${name}): تاريخ ميلاد صحيح مطلوب`); return; }
    if (birth > today) { errors.push(`صف ${line} (${name}): تاريخ الميلاد لا يمكن أن يكون في المستقبل`); return; }
    const basic = num(r.base_salary);
    const housing = num(r.housing_allowance);
    const transport = num(r.transportation_allowance);
    const other = num(r.other_allowances_amount);
    // Reserve the identity only after every row validation has succeeded.
    seen.add(identity);
    rows.push({
      name,
      identity_number: identity,
      nationality: txt(r.nationality) || "سعودي",
      position: txt(r.position),
      department: txt(r.department),
      base_salary: basic,
      housing_allowance: housing,
      transportation_allowance: transport,
      other_allowances: other > 0 ? [{ name: "بدلات أخرى", amount: other }] : [],
      other_allowances_amount: other,
      salary: Math.round((basic + housing + transport + other) * 100) / 100,
      phone: txt(r.phone),
      email,
      joining_date: joining,
      birth_date: birth,
      gosi_new_system: truthy(r.gosi_new_system),
      iban: txt(r.iban).replace(/\s/g, "") || null,
      bank_name: txt(r.bank_name) || null,
      contract_type: "full-time",
    });
  });
  return { rows, errors, skippedDuplicates };
}
