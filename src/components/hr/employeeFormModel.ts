export type EmployeeFormValues = Record<string, string>;

export const REQUIRED_EMPLOYEE_FORM_FIELDS = [
  "name",
  "identity_number",
  "birth_date",
  "nationality",
  "contract_type",
  "joining_date",
  "base_salary",
] as const;

export const OPTIONAL_EMPLOYEE_FORM_FIELDS = [
  "iqama_number",
  "iqama_expiry",
  "passport_number",
  "passport_expiry",
  "email",
  "phone",
  "position",
  "department",
  "manager_name",
  "work_location",
  "contract_end_date",
  "probation_end_date",
  "housing_allowance",
  "transportation_allowance",
  "other_allowances",
  "iban",
  "bank_name",
  "medical_insurance_cost",
  "visa_fees",
  "labor_fees",
  "transfer_fees",
  "ticket_annual",
  "emergency_name",
  "emergency_phone",
  "preferred_channel",
  "gosi_new",
] as const;

export const DEFAULT_EMPLOYEE_FORM_VALUES: EmployeeFormValues = {
  contract_type: "full-time",
  nationality: "سعودي",
  preferred_channel: "in_app",
  gosi_new: "no",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function employeeFormValues(employee?: Record<string, unknown> | null): EmployeeFormValues {
  const costBreakdown = asRecord(employee?.cost_breakdown);
  const allowanceRows = Array.isArray(employee?.other_allowances) ? employee.other_allowances : [];
  const allowanceAmount = allowanceRows.reduce((sum, row) => sum + asNumber(asRecord(row).amount), 0);
  const rawNationality = asText(employee?.nationality).trim().toLowerCase();
  const isSaudi = ["سعودي", "saudi", "saudi arabian", "saudi arabia", "ksa"].includes(rawNationality)
    || (!rawNationality && employee?.employee_type !== "expat");
  const nationality = isSaudi ? "سعودي" : "غير سعودي";

  return {
    ...DEFAULT_EMPLOYEE_FORM_VALUES,
    name: asText(employee?.name),
    identity_number: asText(employee?.identity_number),
    birth_date: asText(employee?.birth_date).slice(0, 10),
    nationality,
    iqama_number: asText(employee?.iqama_number),
    iqama_expiry: asText(employee?.iqama_expiry).slice(0, 10),
    passport_number: asText(employee?.passport_number),
    passport_expiry: asText(employee?.passport_expiry).slice(0, 10),
    email: asText(employee?.email),
    phone: asText(employee?.phone),
    position: asText(employee?.position),
    department: asText(employee?.department),
    manager_name: asText(employee?.manager_name),
    work_location: asText(employee?.work_location),
    contract_type: asText(employee?.contract_type) || DEFAULT_EMPLOYEE_FORM_VALUES.contract_type,
    joining_date: asText(employee?.joining_date).slice(0, 10),
    contract_end_date: asText(employee?.contract_end_date).slice(0, 10),
    probation_end_date: asText(employee?.probation_end_date).slice(0, 10),
    base_salary: asText(employee?.base_salary),
    housing_allowance: asText(employee?.housing_allowance),
    transportation_allowance: asText(employee?.transportation_allowance),
    other_allowances: asText(employee?.other_allowances_amount ?? allowanceAmount),
    bank_name: asText(employee?.bank_name),
    iban: asText(employee?.iban),
    gosi_new: employee?.gosi_new_system === true ? "yes" : "no",
    medical_insurance_cost: asText(employee?.medical_insurance_cost),
    visa_fees: asText(employee?.visa_fees),
    labor_fees: asText(employee?.labor_fees),
    transfer_fees: asText(employee?.transfer_fees),
    ticket_annual: asText(costBreakdown.ticket_annual),
    emergency_name: asText(employee?.emergency_name),
    emergency_phone: asText(employee?.emergency_phone),
    preferred_channel: asText(employee?.preferred_channel) || DEFAULT_EMPLOYEE_FORM_VALUES.preferred_channel,
  };
}

export function validateEmployeeForm(
  values: EmployeeFormValues,
  today = new Date().toISOString().slice(0, 10),
): Record<string, string> {
  const errors: Record<string, string> = {};
  const date = (key: string) => (isValidIsoDate(values[key] ?? "") ? values[key] : "");
  const numeric = (key: string) => Number(values[key]) || 0;

  if (!values.name?.trim()) errors.name = "الاسم مطلوب";
  if (!/^\d{10}$/.test((values.identity_number ?? "").replace(/\s/g, ""))) {
    errors.identity_number = "رقم الهوية/الإقامة 10 أرقام لاتينية";
  }
  if (!values.nationality?.trim()) errors.nationality = "الجنسية مطلوبة";
  if (!values.contract_type?.trim()) errors.contract_type = "نوع العقد مطلوب";
  if (!date("birth_date")) errors.birth_date = "تاريخ ميلاد صحيح بصيغة YYYY-MM-DD مطلوب";
  else if (date("birth_date") >= today) errors.birth_date = "تاريخ الميلاد قبل اليوم";
  if (values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email.trim())) {
    errors.email = "بريد غير صحيح";
  }
  for (const key of [
    "base_salary", "housing_allowance", "transportation_allowance", "other_allowances",
    "medical_insurance_cost", "visa_fees", "labor_fees", "transfer_fees", "ticket_annual",
  ]) {
    const raw = values[key]?.trim() ?? "";
    if (raw && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) {
      errors[key] = "أدخل مبلغاً رقمياً صفراً أو أكثر";
    }
  }
  for (const key of ["iqama_expiry", "passport_expiry"]) {
    if (values[key] && !date(key)) errors[key] = "تاريخ صحيح بصيغة YYYY-MM-DD";
  }
  if (!date("joining_date")) errors.joining_date = "تاريخ مباشرة صحيح بصيغة YYYY-MM-DD مطلوب";
  if (values.contract_end_date && !date("contract_end_date")) {
    errors.contract_end_date = "تاريخ صحيح بصيغة YYYY-MM-DD";
  } else if (date("contract_end_date") && date("joining_date") && date("contract_end_date") < date("joining_date")) {
    errors.contract_end_date = "نهاية العقد بعد تاريخ المباشرة";
  }
  if (values.probation_end_date && !date("probation_end_date")) {
    errors.probation_end_date = "تاريخ صحيح بصيغة YYYY-MM-DD";
  } else if (date("probation_end_date") && date("joining_date") && date("probation_end_date") < date("joining_date")) {
    errors.probation_end_date = "نهاية التجربة بعد تاريخ المباشرة";
  }
  if (numeric("base_salary") <= 0) errors.base_salary = "الراتب الأساسي أكبر من صفر";
  if (values.iban && !/^SA\d{22}$/.test(values.iban.replace(/\s/g, "").toUpperCase())) {
    errors.iban = "آيبان سعودي يبدأ SA ثم 22 رقماً";
  }
  return errors;
}

export interface EmployeeFormGosiCost {
  gosiWage: number;
  gosiEmployee: number;
  gosiEmployer: number;
}

/** كل حقول النموذج الظاهرة تُكتب دفعة واحدة؛ الشركة والمنشئ يضافان عند الإنشاء فقط. */
export function buildEmployeePayload(
  values: EmployeeFormValues,
  companyId: string,
  userId: string,
  cost: EmployeeFormGosiCost,
  mode: "create" | "update",
  existing?: Record<string, unknown> | null,
): Record<string, unknown> {
  const number = (key: string) => Number(values[key]) || 0;
  const optional = (key: string) => values[key]?.trim() || null;
  const nationality = values.nationality?.trim() || "سعودي";
  const basicSalary = number("base_salary");
  const housing = number("housing_allowance");
  const transportation = number("transportation_allowance");
  const other = number("other_allowances");
  const existingAllowanceRows = Array.isArray(existing?.other_allowances) ? existing.other_allowances : null;
  const existingAllowanceSum = existingAllowanceRows?.reduce(
    (sum, row) => sum + asNumber(asRecord(row).amount), 0,
  ) ?? 0;
  const existingAllowanceTotal = asNumber(existing?.other_allowances_amount ?? existingAllowanceSum);
  const preserveAllowanceRows = mode === "update"
    && existingAllowanceRows !== null
    && existingAllowanceTotal === other;
  const existingCostBreakdown = mode === "update" ? asRecord(existing?.cost_breakdown) : {};

  const row: Record<string, unknown> = {
    name: values.name.trim(),
    identity_number: values.identity_number.replace(/\s/g, ""),
    birth_date: values.birth_date,
    nationality,
    employee_type: nationality === "سعودي" ? "saudi" : "expat",
    position: optional("position"),
    department: optional("department"),
    salary: basicSalary + housing + transportation + other,
    joining_date: values.joining_date,
    contract_type: values.contract_type,
    email: optional("email"),
    phone: optional("phone"),
    base_salary: basicSalary,
    housing_allowance: housing,
    transportation_allowance: transportation,
    other_allowances: preserveAllowanceRows
      ? existingAllowanceRows
      : other > 0 ? [{ name: "بدلات أخرى", amount: other }] : [],
    other_allowances_amount: other,
    gosi_subscription: cost.gosiWage,
    employee_gosi_contribution: cost.gosiEmployee,
    company_gosi_contribution: cost.gosiEmployer,
    medical_insurance_cost: number("medical_insurance_cost"),
    visa_fees: number("visa_fees"),
    transfer_fees: number("transfer_fees"),
    labor_fees: number("labor_fees"),
    iqama_number: optional("iqama_number"),
    iqama_expiry: optional("iqama_expiry"),
    passport_number: optional("passport_number"),
    passport_expiry: optional("passport_expiry"),
    manager_name: optional("manager_name"),
    work_location: optional("work_location"),
    contract_end_date: optional("contract_end_date"),
    probation_end_date: optional("probation_end_date"),
    iban: optional("iban")?.toUpperCase().replace(/\s/g, "") ?? null,
    bank_name: optional("bank_name"),
    emergency_name: optional("emergency_name"),
    emergency_phone: optional("emergency_phone"),
    preferred_channel: values.preferred_channel || "in_app",
    gosi_new_system: values.gosi_new === "yes",
    cost_breakdown: {
      ...existingCostBreakdown,
      medical_insurance_annual: number("medical_insurance_cost"),
      ticket_annual: number("ticket_annual"),
      visa_fees_annual: number("visa_fees"),
      labor_fees_monthly: number("labor_fees"),
      transfer_fees_once: number("transfer_fees"),
    },
  };

  return mode === "create" ? { ...row, company_id: companyId, created_by: userId } : row;
}
