// اختبار ملف الموظف 360: تجميع الأقسام من بيانات حقيقية الشكل، عزل موظف
// آخر، مصادر فاشلة تبقى null، وبلا مصدر تقييمات/مهارات لا بيانات مخترعة.
import assert from "node:assert";
import fs from "node:fs";
import { buildEmployee360, employee360DictKeys } from "../src/components/hr/employee360/calc.ts";

const today = "2026-12-26";
const employee = {
  id: "emp1", name: "أحمد", identity_number: "10", nationality: "سعودي",
  birth_date: "1996-12-26", position: "مهندس", department: "تقنية", branch: "جدة",
  contract_type: "full-time", joining_date: "2024-12-26", salary: 10000,
  base_salary: 7000, housing_allowance: 2000, transportation_allowance: 1000,
  other_allowances: [], employee_gosi_contribution: 975, company_gosi_contribution: 1175,
  medical_insurance_cost: 300, email: "a@test.sa", phone: "0500",
  created_at: "2024-12-26T00:00:00Z", documents: [],
};
const empty = {
  employeeDocuments: [], salaryStructures: [], payrollLines: [], payrollRuns: [],
  salaryRecords: [], eosCalculations: [], onboardingTasks: [], projectTasks: [],
  projects: [], attendanceRecords: [], attendanceSummaries: [], leaveRequests: [],
};

// فارغ: أقسام فارغة صادقة، هيكل من صف الموظف، لا تقييمات/مهارات مخترعة
{
  const m = buildEmployee360(employee, empty, today);
  assert.equal(m.age, 30);
  assert.equal(m.serviceYears, 2);
  assert.deepEqual(m.documents, []);
  assert.equal(m.salary.source, "employee");
  assert.equal(m.salary.total, 10000);
  assert.equal(m.salary.difference, 0);
  assert.deepEqual(m.payroll.lines, []);
  assert.equal(m.eos.estimate.wage, 10000);
  assert.ok(m.eos.estimate.fullPayable > 0);
  assert.ok(m.eos.estimate.resignationPayable < m.eos.estimate.fullPayable);
  assert.equal(m.evaluations, null);
  assert.deepEqual(m.skills, []);
  assert.equal(m.jobDescription, "");
  assert.equal(m.leaves.balance.used, 0);
  assert.ok(m.timeline.some((e) => e.kind === "joining"));
}

// مصادر فاشلة: أقسامها null وبقية الأقسام تعمل
{
  const m = buildEmployee360(employee, {
    ...empty, employeeDocuments: null, payrollLines: null, leaveRequests: null,
    onboardingTasks: null, projectTasks: null, projects: null,
    attendanceRecords: null, attendanceSummaries: null, eosCalculations: null,
  }, today);
  assert.equal(m.documents, null);
  assert.equal(m.contracts, null);
  assert.equal(m.payroll, null);
  assert.equal(m.leaves, null);
  assert.equal(m.tasks, null);
  assert.equal(m.projects, null);
  assert.equal(m.attendance, null);
  assert.equal(m.eos, null);
  assert.equal(m.salary.total, 10000);
}

const sources = {
  employeeDocuments: [
    { id: "d1", employee_id: "emp1", doc_type: "contract", title: "عقد عمل أحمد", issued_date: "2024-12-26", expiry_date: "2027-12-25", storage_path: "e/contract.pdf" },
    { id: "d2", employee_id: "emp1", doc_type: "identity", title: "هوية أحمد", issued_date: "2020-01-01", expiry_date: "2030-01-01" },
    { id: "d3", employee_id: "other", doc_type: "iqama", title: "إقامة غيره", expiry_date: "2027-01-01" },
  ],
  salaryStructures: [
    { id: "s0", employee_id: "emp1", effective_from: "2024-12-26", is_active: false, basic_salary: 6000, housing_allowance: 1000, transportation_allowance: 500, other_allowances: 0 },
    { id: "s1", employee_id: "emp1", effective_from: "2026-01-01", is_active: true, basic_salary: 8000, housing_allowance: 2000, transportation_allowance: 1000, other_allowances: 500, iban: "SA00", bank_name: "بنك", gosi_number: "G1" },
  ],
  payrollRuns: [
    { id: "r1", period_year: 2026, period_month: 11, status: "paid", paid_at: "2026-11-27" },
    { id: "r2", period_year: 2026, period_month: 12, status: "draft" },
  ],
  payrollLines: [
    { id: "l1", employee_id: "emp1", payroll_run_id: "r1", gross: 11500, deductions_total: 1000, gosi_employee: 1000, net: 10500 },
    { id: "l2", employee_id: "emp1", payroll_run_id: "r2", gross: 11500, deductions_total: 1000, gosi_employee: 1000, net: 10500 },
    { id: "l3", employee_id: "other", payroll_run_id: "r1", gross: 1, deductions_total: 0, gosi_employee: 0, net: 99999 },
  ],
  salaryRecords: [{ id: "sr1", employee_id: "emp1", payment_date: "2025-01-27", total_salary: 10000, status: "paid" }],
  eosCalculations: [{ id: "eos1", employee_id: "emp1", end_date: "2026-12-31", reason: "contract_end", payable: 10000, full_award: 10000, status: "draft" }],
  onboardingTasks: [
    { id: "t1", employee_id: "emp1", title: "تقييم نهاية فترة التجربة", responsible: "manager", due_date: "2025-03-20", status: "done" },
  ],
  projectTasks: [
    { id: "pt1", assignee_id: "emp1", project_id: "p2", title: "تنفيذ شبكة", due_date: "2027-01-10", status: "pending" },
    { id: "pt2", assignee_id: "other", project_id: "p1", title: "مهمة غيره", status: "pending" },
  ],
  projects: [
    { id: "p1", title: "مشروع يديره", status: "active", manager_id: "emp1", progress: 40, start_date: "2026-01-01" },
    { id: "p2", title: "مشروع مهامه", status: "active", manager_id: "other", team_members: [] },
    { id: "p3", title: "مشروع لا علاقة له", status: "active", manager_id: "other", team_members: [{ id: "x" }] },
  ],
  attendanceRecords: [
    { id: "a1", employee_id: "emp1", work_date: "2026-12-01", status: "present", check_in: "08:00", late_minutes: 10, overtime_minutes: 30 },
    { id: "a2", employee_id: "emp1", work_date: "2026-12-02", status: "absent", late_minutes: 0, overtime_minutes: 0 },
    { id: "a3", employee_id: "emp1", work_date: "2026-11-02", status: "present", late_minutes: 0, overtime_minutes: 0 },
  ],
  attendanceSummaries: [
    { id: "as1", employee_id: "emp1", period_year: 2026, period_month: 11, present_days: 20, absent_days: 1, leave_days: 1, late_minutes: 25 },
  ],
  leaveRequests: [
    { id: "lv1", employee_id: "emp1", leave_type: "annual", start_date: "2026-08-01", end_date: "2026-08-05", days: 5, status: "approved" },
    { id: "lv2", employee_id: "emp1", leave_type: "sick", start_date: "2026-09-01", end_date: "2026-09-02", days: 2, status: "pending" },
    { id: "lv3", employee_id: "other", leave_type: "annual", start_date: "2026-08-01", end_date: "2026-08-10", days: 10, status: "approved" },
  ],
};

const m = buildEmployee360(employee, sources, today);
assert.equal(m.documents.length, 2); // مستند الموظف الآخر مستبعد
assert.equal(m.contracts.length, 1);
assert.equal(m.salary.source, "structure");
assert.equal(m.salary.total, 11500);
assert.equal(m.salary.difference, 1500); // فرق صريح عن الراتب المسجل
assert.equal(m.payroll.lines.length, 2);
assert.equal(m.payroll.lines[0].period, "2026-12");
assert.equal(m.payroll.totalNetPaid, 10500); // المدفوع فقط، لا المسودة ولا غيره
assert.equal(m.eos.calculations.length, 1);
assert.equal(m.tasks.items.length, 2);
assert.deepEqual(m.projects.map((p) => p.id).sort(), ["p1", "p2"]);
assert.equal(m.projects.find((p) => p.id === "p1").role, "مدير المشروع");
assert.equal(m.projects.find((p) => p.id === "p2").openTasks, 1);
assert.equal(m.attendance.currentMonth.present, 1);
assert.equal(m.attendance.currentMonth.absent, 1);
assert.equal(m.attendance.currentMonth.lateMinutes, 10);
assert.equal(m.leaves.balance.used, 5);
assert.equal(m.leaves.pending, 1);
assert.deepEqual(m.leaves.approvedByType, [{ type: "annual", days: 5 }]);

// خط زمني موحد مرتب تنازلياً ويجمع الأنواع المطلوبة
const kinds = new Set(m.timeline.map((e) => e.kind));
for (const k of ["joining", "contract", "document", "document_expiry", "leave", "payroll", "task", "attendance", "eos", "salary"]) {
  assert.ok(kinds.has(k), `حدث مفقود في الخط الزمني: ${k}`);
}
for (let i = 1; i < m.timeline.length; i++) {
  assert.ok(m.timeline[i - 1].date >= m.timeline[i].date, "الخط الزمني غير مرتب تنازلياً");
}
assert.ok(m.timeline.some((e) => e.upcoming && e.kind === "document_expiry"));

// مفاتيح قاموس هذا الملف مترجمة
const dict = JSON.parse(fs.readFileSync("src/i18n/dict.json", "utf8"));
for (const key of employee360DictKeys()) assert.ok(dict[key]?.trim(), `مفتاح قاموس مفقود: ${key}`);

console.log("اختبار ملف الموظف 360 ناجح: أقسام من مصادرها وعزل وفشل صريح وخط زمني موحد.");
