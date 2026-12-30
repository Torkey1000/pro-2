import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const table = readFileSync("src/components/hr/EmployeeTable.tsx", "utf8");
const list = readFileSync("src/components/hr/EmployeeList.tsx", "utf8");

assert.match(table, /onClick=\{\(\) => onEdit\?\.\(employee\)\}/,
  "the primary edit button must hand the selected employee to its edit handler");
assert.doesNotMatch(table, /\/hr\/employees\/edit\//,
  "the broken edit route must not be used by the table");
assert.match(list, /Dialog open=\{Boolean\(editingEmployee\)\}/,
  "selecting an employee for edit must open the edit dialog");
assert.match(list, /<EmployeeForm[\s\S]*?employee=\{editingEmployee\}/,
  "the dialog must render EmployeeForm with the selected employee");
assert.match(list, /onEdit=\{setEditingEmployee\}/,
  "the table edit callback must set the selected employee");

console.log("employee-edit-route: edit button opens the selected employee dialog; stale 404 route absent");
