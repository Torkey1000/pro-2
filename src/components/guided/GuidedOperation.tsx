import { useMemo, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Lightbulb, ListChecks, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/i18n";
import { latinDigits } from "@/lib/display";
import {
  operationProgress, validateStep,
  type BiText, type GuidedOperation as Op, type Values,
} from "./calc";

/* معالج عملية موجهة عام: خطوات مرقمة، لماذا، المطلوب، مثال، منع خطأ،
   قائمة تحقق، ملخص تأكيد، نتيجة وما بعدها. من أكمل كل خطوة ومتى يُمرر
   للمنادي ليسجله في التدقيق. */

export type StepCompletion = { step: string; at: string };
export type GuidedResult = { values: Values; completions: StepCompletion[] };

const L = (t: BiText, lang: string) => (lang === "en" ? t.en : t.ar);

export default function GuidedOperation({ op, summaryLines, onExecute, executing, mode = "simulation" }: {
  op: Op;
  summaryLines: (values: Values) => BiText[];
  onExecute: (result: GuidedResult) => Promise<BiText[]>;
  executing?: boolean;
  /** real لعملية حقيقية تحفظ وترحّل: لا شارة محاكاة ولا تأكيد محاكاة. */
  mode?: "simulation" | "real";
}) {
  const { lang } = useLanguage();
  const ar = lang !== "en";
  const [stepIdx, setStepIdx] = useState(0);
  const [values, setValues] = useState<Values>({});
  const [completions, setCompletions] = useState<StepCompletion[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [phase, setPhase] = useState<"steps" | "confirm" | "done">("steps");
  const [outcome, setOutcome] = useState<BiText[]>([]);
  const step = op.steps[stepIdx];
  const progress = useMemo(
    () => operationProgress(op, completions.map((c) => c.step)), [op, completions]);

  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: latinDigits(v) }));

  function next() {
    const errs = validateStep(step, values);
    setErrors(errs);
    if (errs.length) return;
    setCompletions((c) => [...c.filter((x) => x.step !== step.key),
      { step: step.key, at: new Date().toISOString() }]);
    if (stepIdx + 1 < op.steps.length) setStepIdx(stepIdx + 1);
    else setPhase("confirm");
  }

  async function execute() {
    const lines = await onExecute({ values, completions });
    setOutcome(lines);
    setPhase("done");
  }

  function restart() {
    setStepIdx(0); setValues({}); setCompletions([]); setErrors([]);
    setPhase("steps"); setOutcome([]);
  }

  const fieldError = (key: string) => errors.some((e) => e.endsWith(`:${key}`));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {mode === "simulation"
          ? <Badge variant="secondary">{ar ? "محاكاة موسومة" : "Labelled simulation"}</Badge>
          : <Badge>{ar ? "عملية حقيقية" : "Real operation"}</Badge>}
        <span className="text-sm text-muted-foreground" dir="ltr">
          {progress.done}/{progress.total} · {progress.percent}%
        </span>
        <div className="h-2 min-w-32 flex-1 overflow-hidden rounded bg-muted" aria-hidden>
          <div className="h-full bg-primary transition-all" style={{ width: `${progress.percent}%` }} />
        </div>
      </div>

      <ol className="flex flex-wrap gap-1.5" aria-label={ar ? "خطوات العملية" : "Operation steps"}>
        {op.steps.map((s, i) => {
          const done = completions.some((c) => c.step === s.key);
          const current = phase === "steps" && i === stepIdx;
          return (
            <li key={s.key} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] ${
              current ? "border-primary bg-primary/10 font-semibold" : done ? "border-emerald-500/50 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
              <span dir="ltr" className="tabular-nums">{i + 1}</span>
              {done && <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>{L(s.title, lang)}</span>
            </li>
          );
        })}
        <li className={`rounded-full border px-2.5 py-1 text-[13px] ${phase !== "steps" ? "border-primary bg-primary/10 font-semibold" : "text-muted-foreground"}`}>
          {ar ? "التأكيد والنتيجة" : "Confirm and result"}
        </li>
      </ol>

      {phase === "steps" && step && (
        <div className="space-y-4 rounded-lg border p-4">
          <h3 className="text-base font-bold">
            <span dir="ltr" className="tabular-nums">{stepIdx + 1}. </span>{L(step.title, lang)}
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md bg-muted/60 p-3 text-sm">
              <p className="mb-1 font-semibold">{ar ? "لماذا هذه الخطوة؟" : "Why this step?"}</p>
              <p className="text-muted-foreground">{L(step.why, lang)}</p>
            </div>
            <div className="rounded-md bg-muted/60 p-3 text-sm">
              <p className="mb-1 font-semibold">{ar ? "المطلوب بالضبط" : "Exactly what is required"}</p>
              <p className="text-muted-foreground">{L(step.required, lang)}</p>
            </div>
            <div className="rounded-md bg-amber-500/10 p-3 text-sm">
              <p className="mb-1 flex items-center gap-1 font-semibold">
                <Lightbulb className="h-4 w-4" />{ar ? "مثال عملي" : "Worked example"}
              </p>
              <p className="text-muted-foreground">{L(step.example, lang)}</p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {step.fields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label htmlFor={`${op.key}-${f.key}`}>{L(f.label, lang)}{f.required ? " *" : ""}</Label>
                {f.kind === "select" ? (
                  <select id={`${op.key}-${f.key}`} value={values[f.key] ?? ""}
                    onChange={(e) => set(f.key, e.target.value)}
                    className={`h-10 w-full rounded-md border bg-background px-3 text-sm ${fieldError(f.key) ? "border-destructive" : ""}`}>
                    <option value="">{ar ? "اختر…" : "Select…"}</option>
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{L(o.label, lang)}</option>)}
                  </select>
                ) : (
                  <Input id={`${op.key}-${f.key}`}
                    type={f.kind === "time" ? "time" : "text"}
                    dir={f.kind === "number" || f.kind === "time" ? "ltr" : undefined}
                    lang="en-GB-u-nu-latn"
                    inputMode={f.kind === "number" ? "decimal" : undefined}
                    className={fieldError(f.key) ? "border-destructive" : ""}
                    value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
                )}
                {fieldError(f.key) && (
                  <p className="text-[13px] text-destructive">
                    {ar ? "هذا الحقل مطلوب وصحيح قبل المتابعة — لا تخمين." : "This field is required and must be valid before continuing — no guessing."}
                  </p>
                )}
              </div>
            ))}
          </div>

          <fieldset className="space-y-2 rounded-md border border-dashed p-3">
            <legend className="flex items-center gap-1 px-1 text-sm font-semibold">
              <ListChecks className="h-4 w-4" />{ar ? "قائمة التحقق — لا متابعة قبل إكمالها" : "Checklist — no continuing until complete"}
            </legend>
            {step.checks.map((c, i) => {
              const key = `${step.key}_check_${i}`;
              const bad = errors.includes(`checklist:${step.key}:${i}`);
              return (
                <label key={key} className={`flex cursor-pointer items-start gap-2 text-sm ${bad ? "text-destructive" : ""}`}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0"
                    checked={values[key] === "yes"}
                    onChange={(e) => set(key, e.target.checked ? "yes" : "")} />
                  <span>{L(c, lang)}</span>
                </label>
              );
            })}
          </fieldset>

          {errors.length > 0 && (
            <p className="flex items-center gap-1.5 text-sm font-medium text-destructive" role="alert">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {ar ? "أكمل الحقول وقائمة التحقق أعلاه؛ النظام يمنع الحفظ الناقص حتى لا يكون للموظف عذر ولا للعميل حق ضائع."
                : "Complete the fields and checklist above; the system blocks incomplete saves so neither employee nor client is left exposed."}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={next}>
              {stepIdx + 1 < op.steps.length
                ? (ar ? "أكملت هذه الخطوة — التالية" : "Step done — next")
                : (ar ? "أكملت — راجع ملخص التأكيد" : "Done — review confirmation summary")}
              {ar ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </Button>
            {stepIdx > 0 && (
              <Button type="button" variant="outline" onClick={() => { setErrors([]); setStepIdx(stepIdx - 1); }}>
                {ar ? "رجوع لخطوة سابقة" : "Back to previous step"}
              </Button>
            )}
          </div>
        </div>
      )}

      {phase === "confirm" && (
        <div className="space-y-4 rounded-lg border p-4">
          <h3 className="text-base font-bold">{ar ? "ملخص التأكيد قبل التنفيذ" : "Confirmation summary before execution"}</h3>
          <ul className="space-y-1.5 text-sm">
            {summaryLines(values).map((line, i) => (
              <li key={i} className="rounded-md bg-muted/60 px-3 py-2">{L(line, lang)}</li>
            ))}
          </ul>
          <div className="text-sm">
            <p className="mb-1 font-semibold">{ar ? "سجل إكمال الخطوات" : "Step completion record"}</p>
            <ul className="space-y-1 text-muted-foreground">
              {completions.map((c) => (
                <li key={c.step}>
                  {L(op.steps.find((s) => s.key === c.step)?.title ?? { ar: c.step, en: c.step }, lang)}
                  {" — "}<span dir="ltr" className="tabular-nums">{c.at.slice(0, 16).replace("T", " ")}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={executing} onClick={() => void execute()}>
              {executing ? (ar ? "جارٍ التنفيذ…" : "Executing…")
                : mode === "real"
                  ? (ar ? "أؤكد التنفيذ الحقيقي والحفظ والترحيل" : "Confirm real execution, save and posting")
                  : (ar ? "أؤكد التنفيذ كمحاكاة موسومة" : "Confirm execution as labelled simulation")}
            </Button>
            <Button type="button" variant="outline" onClick={() => { setPhase("steps"); setStepIdx(0); }}>
              {ar ? "مراجعة الخطوات" : "Review steps"}
            </Button>
          </div>
        </div>
      )}

      {phase === "done" && (
        <div className="space-y-4 rounded-lg border border-emerald-500/50 p-4">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            {ar ? "النتيجة" : "Result"}
          </h3>
          <ul className="space-y-1.5 text-sm">
            {outcome.map((line, i) => <li key={i} className="rounded-md bg-muted/60 px-3 py-2">{L(line, lang)}</li>)}
          </ul>
          <div className="text-sm">
            <p className="mb-1 font-semibold">{ar ? "وما بعدها" : "What happens next"}</p>
            <ul className="list-inside list-disc space-y-1 text-muted-foreground">
              {op.after.map((a, i) => <li key={i}>{L(a, lang)}</li>)}
            </ul>
          </div>
          <Button type="button" variant="outline" onClick={restart}>
            {ar ? "تنفيذ العملية مرة أخرى" : "Run the operation again"}
          </Button>
        </div>
      )}
    </div>
  );
}
