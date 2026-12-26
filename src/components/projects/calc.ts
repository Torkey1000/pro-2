/* حسابات مشاريع نقية: تقدم من المهام، ربحية بتعريفات صريحة، تأخير وتجاوز تكلفة.
   الربح لا يُعرض رقماً واحداً مضللاً:
   - ربح عقد متوقع = قيمة العقد − التكلفة المخططة (أو الفعلية إن لم تُخطط تكلفة).
   - ربح مفوتر = المفوتر − التكلفة الفعلية (ما تحقق فوترةً حتى الآن).
   - ربح محصّل = المحصّل − التكلفة الفعلية (ما دخل نقداً حتى الآن).
   - ربح عقد على التكلفة الفعلية = قيمة العقد − التكلفة الفعلية، ولا يتحقق
     إلا باكتمال الفوترة والتحصيل، فلا يُسمى ربحاً محققاً قبل ذلك. */
import { round2 } from "../finance/calc.ts";
export interface ProjectLike {
  contract_value?: number; budget?: number; planned_budget?: number;
  actual_cost?: number; invoiced_amount?: number; collected_amount?: number;
  end_date?: string; progress?: number; status?: string;
}
export function projectKpis(p: ProjectLike, today = new Date().toISOString().slice(0, 10)) {
  const value = Number(p.contract_value) || Number(p.budget) || 0;
  const planned = Number(p.planned_budget) || Number(p.budget) || 0;
  const actual = Number(p.actual_cost) || 0;
  const invoiced = Number(p.invoiced_amount) || 0;
  const collected = Number(p.collected_amount) || 0;
  const overdue = !!p.end_date && p.end_date < today && p.status !== "completed";
  const expectedCost = planned > 0 ? planned : actual;
  const expectedContractProfit = round2(value - expectedCost);
  const contractProfitOnActual = round2(value - actual);
  const invoicedProfit = round2(invoiced - actual);
  const collectedProfit = round2(collected - actual);
  const pct = (n: number, d: number) => (d ? round2(n / d * 100) : 0);
  return {
    value, planned, actual, invoiced, collected,
    expectedCost, expectedContractProfit,
    expectedMarginPct: pct(expectedContractProfit, value),
    contractProfitOnActual,
    invoicedProfit, invoicedMarginPct: pct(invoicedProfit, invoiced),
    collectedProfit, collectedMarginPct: pct(collectedProfit, collected),
    /* توافق خلفي فقط: profit = قيمة العقد − التكلفة الفعلية، وليس ربحاً محققاً.
       الواجهات تعرض التعريفات الصريحة أعلاه لا هذا الحقل. */
    profit: contractProfitOnActual,
    marginPct: pct(contractProfitOnActual, value),
    costVariance: round2(planned - actual),
    costOverrun: planned > 0 && actual > planned,
    receivable: round2(invoiced - collected),
    uninvoiced: round2(value - invoiced),
    overdue,
  };
}
export function tasksProgress(tasks: { progress?: number; status?: string }[]): number {
  if (!tasks.length) return 0;
  return Math.round(tasks.reduce((s, t) => s + (t.status === "done" ? 100 : Number(t.progress) || 0), 0) / tasks.length);
}
