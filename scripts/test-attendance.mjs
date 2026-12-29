// اختبار منطق الحضور: جدول وتأخير بعد السماحية وإضافي ووردية ليلية وعطلة،
// ملخص شهري وغياب، أثر مالي يغذي الرواتب، وحمولة QR.
import assert from "node:assert";
import {
  applyApprovedLeaveDays, attendanceImpact, buildQrPayload, DEFAULT_SCHEDULE, evaluateDay,
  monthlySummary, parseQrPayload, scheduledMinutes,
} from "../src/components/attendance/calc.ts";
import { computePayslip } from "../src/components/payroll/calc.ts";

// أحد–خميس 08:00–17:00 استراحة 60 سماحية 15: صافي 480 دقيقة
assert.equal(scheduledMinutes(DEFAULT_SCHEDULE), 480);
// 2026-12-27 أحد (يوم عمل): حضور 08:10 ضمن السماحية، انصراف 18:30 إضافي 90
let day = evaluateDay(DEFAULT_SCHEDULE, "2026-12-27", "08:10", "18:30");
assert.equal(day.status, "present");
assert.equal(day.lateMinutes, 0);
assert.equal(day.overtimeMinutes, 90);
assert.equal(day.workedMinutes, 18 * 60 + 30 - (8 * 60 + 10) - 60);
// تأخير 08:45 = 30 بعد السماحية، انصراف مبكر 16:00 = 60
day = evaluateDay(DEFAULT_SCHEDULE, "2026-12-27", "08:45", "16:00");
assert.equal(day.lateMinutes, 30);
assert.equal(day.earlyLeaveMinutes, 60);
assert.equal(day.overtimeMinutes, 0);
// بلا سجل يوم عمل = غياب، و2026-12-25 جمعة = عطلة أسبوعية
assert.equal(evaluateDay(DEFAULT_SCHEDULE, "2026-12-27", null, null).status, "absent");
assert.equal(evaluateDay(DEFAULT_SCHEDULE, "2026-12-25", null, null).status, "weekend");
// عمل يوم الجمعة كله إضافي
day = evaluateDay(DEFAULT_SCHEDULE, "2026-12-25", "09:00", "13:00");
assert.equal(day.overtimeMinutes, 180); // 4 ساعات ناقص استراحة
// إجازة معلنة لا غياب، وحضور بلا انصراف غير مكتمل
assert.equal(evaluateDay(DEFAULT_SCHEDULE, "2026-12-27", null, null, "leave").status, "leave");
assert.equal(evaluateDay(DEFAULT_SCHEDULE, "2026-12-27", "08:00", null).status, "incomplete");
// وردية ليلية 22:00–06:00 استراحة 30: حضور 22:20 تأخير 5 بعد سماحية 15، انصراف 06:30 إضافي 30
const night = { ...DEFAULT_SCHEDULE, startTime: "22:00", endTime: "06:00", breakMinutes: 30 };
assert.equal(scheduledMinutes(night), 450);
day = evaluateDay(night, "2026-12-27", "22:20", "06:30");
assert.equal(day.lateMinutes, 5);
assert.equal(day.overtimeMinutes, 30);

// ملخص ديسمبر 2026 حتى 2026-12-10: أيام عمل أحد–خميس
const records = [
  { employee_id: "e1", work_date: "2026-12-01", status: "present", worked_minutes: 480, late_minutes: 20, overtime_minutes: 60 },
  { employee_id: "e1", work_date: "2026-12-02", status: "leave", worked_minutes: 0, late_minutes: 0, overtime_minutes: 0 },
  { employee_id: "e1", work_date: "2026-12-03", status: "present", worked_minutes: 500, late_minutes: 0, overtime_minutes: 30 },
];
const summary = monthlySummary(records, DEFAULT_SCHEDULE, 2026, 12, "2026-12-10");
// 1-10 ديسمبر 2026: ثلاثاء،أربعاء،خميس،جمعة،سبت،أحد،اثنين،ثلاثاء،أربعاء،خميس = 8 أيام عمل
assert.equal(summary.workDays, 8);
assert.equal(summary.presentDays, 2);
assert.equal(summary.leaveDays, 1);
assert.equal(summary.absentDays, 5); // 8 - حاضر2 - إجازة1، وما بعد 10 لا يُحسب
assert.equal(summary.lateMinutes, 20);
assert.equal(summary.overtimeMinutes, 90);
assert.equal(summary.overtimeHours, 1.5);

// الإجازة المعتمدة تربط مباشرة بالملخص، وتستبدل الغياب لا الحضور الفعلي، ولا تُحسب بعطلة أو لموظف آخر.
const mergedLeaveDays = applyApprovedLeaveDays(records, [
  { employee_id: "e1", work_date: "2026-12-02" }, // سجل غياب يتحول لإجازة
  { employee_id: "e1", work_date: "2026-12-03" }, // حضور فعلي يبقى حاضرًا
  { employee_id: "e1", work_date: "2026-12-04" }, // الجمعة: عطلة أسبوعية
  { employee_id: "other", work_date: "2026-12-01" },
  { employee_id: "e1", work_date: "2026-12-08" }, // بلا سجل: يُنشأ له يوم إجازة
], "e1", DEFAULT_SCHEDULE);
assert.equal(mergedLeaveDays.find((r) => r.work_date === "2026-12-02")?.status, "leave");
assert.equal(mergedLeaveDays.find((r) => r.work_date === "2026-12-03")?.status, "present");
assert.equal(mergedLeaveDays.some((r) => r.work_date === "2026-12-04"), false);
assert.equal(mergedLeaveDays.some((r) => r.work_date === "2026-12-01" && r.employee_id === "other"), false);
assert.equal(mergedLeaveDays.find((r) => r.work_date === "2026-12-08")?.status, "leave");
const linkedLeaveSummary = monthlySummary(mergedLeaveDays, DEFAULT_SCHEDULE, 2026, 12, "2026-12-10");
assert.equal(linkedLeaveSummary.leaveDays, 2);
assert.equal(linkedLeaveSummary.presentDays, 2);

// أثر مالي: أجر ثابت 8000، يومي 266.667 ساعة 33.333
const impact = attendanceImpact(
  { absentDays: 2, lateMinutes: 60, overtimeMinutes: 120 }, 8000, 8, 1.5);
assert.equal(impact.overtimeAmount, 100);       // ساعتان × 33.333 × 1.5
assert.equal(impact.absenceDeduction, 533.33);  // يومان
assert.equal(impact.lateDeduction, 33.33);      // ساعة تأخير

// تغذية مسير الرواتب: الإضافي والخصومات من الحضور تدخل القسيمة كما هي
const slip = computePayslip({
  isSaudi: false, basic: 6000, housing: 1500, transport: 500,
  overtimeHours: 2, overtimeAmount: impact.overtimeAmount,
  absenceDays: 2, absenceDeduction: impact.absenceDeduction,
  lateMinutes: 60, lateDeduction: impact.lateDeduction,
});
assert.equal(slip.gross, 8100);
assert.equal(slip.deductionsTotal, 566.66);
assert.equal(slip.net, 7533.34);

// حمولة QR ذهاباً وإياباً ورفض الغريب
assert.deepEqual(parseQrPayload(buildQrPayload("emp-1", "abc123")),
  { employeeId: "emp-1", token: "abc123" });
assert.equal(parseQrPayload("https://example.com"), null);
assert.equal(parseQrPayload("PRO2-ATT|emp-1"), null);
assert.equal(parseQrPayload(""), null);

console.log("test-attendance: كل الاختبارات ناجحة");
