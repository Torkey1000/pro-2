import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tabs = readFileSync("src/pages/hr/components/HRTabsContent.tsx", "utf8");
const employeesHook = readFileSync("src/hooks/useEmployees.ts", "utf8");
const employeeDataHook = readFileSync("src/pages/hr/hooks/useEmployeeData.ts", "utf8");
const form = readFileSync("src/components/hr/EmployeeForm.tsx", "utf8");
const header = readFileSync("src/pages/hr/components/HRPageHeader.tsx", "utf8");
const app = readFileSync("src/App.tsx", "utf8");

assert.match(tabs, /<EmployeeList\s*\/>/, "the HR list tab must render the employee list");
assert.doesNotMatch(tabs, /QueryClientProvider|new QueryClient\s*\(/,
  "the list must not be placed in a separate or per-render query client");
assert.match(employeesHook, /queryKey:\s*\["employees"\]/,
  "the employee list must use the shared employees query key");
assert.match(employeeDataHook, /queryKey:\s*\["employees"\]/,
  "the HR summary must use the same employees query key");
assert.match(form, /invalidateQueries\(\{\s*queryKey:\s*\["employees"\]/,
  "successful employee writes must invalidate the shared employees query");
assert.match(header, /<EmployeeForm onSuccess=/,
  "the main create dialog must use the same employee form");
assert.match(app, /<QueryClientProvider client=\{queryClient\}>[\s\S]*?<\/QueryClientProvider>/,
  "the app must provide the common query client to HR components");

console.log("employee-query-refresh: create form, list, and summary share the employees query cache");
