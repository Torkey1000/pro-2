import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_EMPLOYEE_FORM_VALUES,
  buildEmployeePayload,
  employeeFormValues,
} from "../src/components/hr/employeeFormModel.ts";

const values = {
  ...DEFAULT_EMPLOYEE_FORM_VALUES,
  name: "موظف اختبار",
  identity_number: "1234567890",
  birth_date: "1990-02-01",
  nationality: "سعودي",
  contract_type: "full-time",
  joining_date: "2025-01-01",
  base_salary: "10000",
  ticket_annual: "600",
};
const cost = { gosiWage: 10000, gosiEmployee: 0, gosiEmployer: 0 };

const createPayload = buildEmployeePayload(values, "company-test", "user-test", cost, "create");
assert.equal(createPayload.cost_breakdown.ticket_annual, 600,
  "the entered 600 SAR annual ticket allowance must be written to cost_breakdown");

const reloadedValues = employeeFormValues(createPayload);
assert.equal(reloadedValues.ticket_annual, "600",
  "the saved 600 SAR annual ticket allowance must repopulate the form");

const updatePayload = buildEmployeePayload(
  { ...reloadedValues, ...values },
  "company-test",
  "user-test",
  cost,
  "update",
  createPayload,
);
assert.equal(updatePayload.cost_breakdown.ticket_annual, 600,
  "editing must preserve and write the annual ticket allowance");

const form = readFileSync("src/components/hr/EmployeeForm.tsx", "utf8");
assert.match(form, /field\("تذاكر سنوية", "ticket_annual", "number"\)/,
  "the annual ticket field must remain part of the form");
assert.match(form, /buildEmployeePayload\(/,
  "create and edit submissions must use the tested payload builder");

console.log("employee-ticket-annual: 600 SAR persists through create, edit, and form reload");
