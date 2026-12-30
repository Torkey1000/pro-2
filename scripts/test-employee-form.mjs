import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_EMPLOYEE_FORM_VALUES,
  OPTIONAL_EMPLOYEE_FORM_FIELDS,
  REQUIRED_EMPLOYEE_FORM_FIELDS,
  buildEmployeePayload,
  employeeFormValues,
  validateEmployeeForm,
} from "../src/components/hr/employeeFormModel.ts";

const values = {
  ...DEFAULT_EMPLOYEE_FORM_VALUES,
  name: "موظف تجريبي",
  identity_number: "1234567890",
  birth_date: "1990-02-01",
  nationality: "غير سعودي",
  iqama_number: "A123",
  iqama_expiry: "2027-02-01",
  passport_number: "P123",
  passport_expiry: "2028-02-01",
  email: "employee@example.test",
  phone: "+966500000000",
  position: "محلل",
  department: "المالية",
  manager_name: "مدير تجريبي",
  work_location: "الرياض",
  contract_type: "full-time",
  joining_date: "2025-01-15",
  contract_end_date: "2027-01-14",
  probation_end_date: "2025-04-15",
  base_salary: "10000",
  housing_allowance: "2000",
  transportation_allowance: "500",
  other_allowances: "250",
  bank_name: "بنك تجريبي",
  iban: "SA1234567890123456789012",
  gosi_new: "yes",
  medical_insurance_cost: "1800",
  visa_fees: "2400",
  labor_fees: "700",
  transfer_fees: "0",
  ticket_annual: "1600",
  emergency_name: "جهة طوارئ",
  emergency_phone: "+966511111111",
  preferred_channel: "email",
};

assert.deepEqual(validateEmployeeForm(values, "2026-12-30"), {});
assert.deepEqual(
  [...REQUIRED_EMPLOYEE_FORM_FIELDS],
  ["name", "identity_number", "birth_date", "nationality", "contract_type", "joining_date", "base_salary"],
);
for (const field of ["email", "phone", "position", "department", "ticket_annual", "preferred_channel", "gosi_new"]) {
  assert.ok(OPTIONAL_EMPLOYEE_FORM_FIELDS.includes(field), `${field} should be optional`);
}

const createPayload = buildEmployeePayload(values, "company-1", "user-1", {
  gosiWage: 12500,
  gosiEmployee: 0,
  gosiEmployer: 0,
}, "create");
assert.equal(createPayload.company_id, "company-1");
assert.equal(createPayload.created_by, "user-1");
assert.equal(createPayload.salary, 12750);
assert.equal(createPayload.employee_type, "expat");
assert.equal(createPayload.other_allowances_amount, 250);
assert.equal(createPayload.gosi_new_system, true);
assert.deepEqual(createPayload.cost_breakdown, {
  medical_insurance_annual: 1800,
  ticket_annual: 1600,
  visa_fees_annual: 2400,
  labor_fees_monthly: 700,
  transfer_fees_once: 0,
});

// Treat the saved row as a read-after-write/reload and assert all visible values return.
const reloaded = employeeFormValues({
  ...createPayload,
  id: "employee-1",
  created_at: "2026-12-30T00:00:00Z",
});
for (const key of [
  "name", "identity_number", "birth_date", "nationality", "iqama_number", "iqama_expiry",
  "passport_number", "passport_expiry", "email", "phone", "position", "department",
  "manager_name", "work_location", "contract_type", "joining_date", "contract_end_date",
  "probation_end_date", "base_salary", "housing_allowance", "transportation_allowance",
  "other_allowances", "bank_name", "iban", "gosi_new", "medical_insurance_cost", "visa_fees",
  "labor_fees", "transfer_fees", "ticket_annual", "emergency_name", "emergency_phone",
  "preferred_channel",
]) {
  assert.equal(reloaded[key], values[key], `field did not reload: ${key}`);
}

const updatePayload = buildEmployeePayload({ ...values, name: "اسم معدّل" }, "other-company", "other-user", {
  gosiWage: 12500,
  gosiEmployee: 0,
  gosiEmployer: 0,
}, "update");
assert.equal(updatePayload.name, "اسم معدّل");
assert.equal(updatePayload.company_id, undefined, "update must not move an employee between companies");
assert.equal(updatePayload.created_by, undefined, "update must not replace the creator");

const detailedExisting = {
  ...createPayload,
  other_allowances: [{ name: "بدل مخصص", amount: 250 }],
  other_allowances_amount: 250,
  cost_breakdown: { ...createPayload.cost_breakdown, legacy_cost_item: 99 },
};
const preservedUpdate = buildEmployeePayload(values, "company-1", "user-1", {
  gosiWage: 12500,
  gosiEmployee: 0,
  gosiEmployer: 0,
}, "update", detailedExisting);
assert.deepEqual(preservedUpdate.other_allowances, [{ name: "بدل مخصص", amount: 250 }]);
assert.equal(preservedUpdate.cost_breakdown.legacy_cost_item, 99);

const optionalEmpty = buildEmployeePayload({
  ...values,
  email: "   ",
  phone: "",
  position: " ",
  department: "",
}, "company-1", "user-1", { gosiWage: 0, gosiEmployee: 0, gosiEmployer: 0 }, "create");
for (const key of ["email", "phone", "position", "department"]) assert.equal(optionalEmpty[key], null);

const invalid = validateEmployeeForm({
  ...values,
  name: "",
  identity_number: "123",
  birth_date: "2026-02-30",
  joining_date: "",
  base_salary: "0",
  email: "not-an-email",
  iban: "bad",
  ticket_annual: "-1",
}, "2026-12-30");
for (const key of ["name", "identity_number", "birth_date", "joining_date", "base_salary", "email", "iban", "ticket_annual"]) {
  assert.ok(invalid[key], `expected validation error for ${key}`);
}

const form = readFileSync("src/components/hr/EmployeeForm.tsx", "utf8");
const list = readFileSync("src/components/hr/EmployeeList.tsx", "utf8");
const table = readFileSync("src/components/hr/EmployeeTable.tsx", "utf8");
assert.ok(form.includes('.eq("company_id", companyId)'), "update must be scoped to the active company");
assert.ok(form.includes("buildEmployeePayload"));
assert.ok(list.includes("<EmployeeForm"), "edit dialog should render the full employee form");
assert.ok(table.includes("onEdit?.(employee)"), "edit button should open the edit dialog");
assert.ok(!table.includes("/hr/employees/edit/"), "stale edit route must not be used");

console.log("employee-form: validation, create/update payload, full-field reload and company scope ok");
