/* حسابات مشاريع نقية: تقدم من المهام، ربحية، تأخير وتجاوز تكلفة. */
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
  return {
    value, planned, actual, invoiced, collected,
    profit: round2(value - actual),
    marginPct: value ? round2((value - actual) / value * 100) : 0,
    costVariance: round2(planned - actual),
    costOverrun: planned > 0 && actual > planned,
    receivable: round2(invoiced - collected),
    overdue,
  };
}
export function tasksProgress(tasks: { progress?: number; status?: string }[]): number {
  if (!tasks.length) return 0;
  return Math.round(tasks.reduce((s, t) => s + (t.status === "done" ? 100 : Number(t.progress) || 0), 0) / tasks.length);
}
