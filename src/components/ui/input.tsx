import * as React from "react"
import { Calendar as CalendarIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { toLatinDigits } from "@/i18n"
import { isValidISODate, maskDateTyping, normalizeDateInput } from "@/lib/display"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const baseClass =
  "flex h-9 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-base ring-offset-background file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 md:text-[13px]"

/**
 * حقل إدخال موحد. لا type=number ولا type=date أصلي أبداً: منتقي
 * المتصفح/نظام التشغيل يعرض أرقامه هو (عربية مشرقية عند بعض
 * المستخدمين) متجاهلاً lang. الرقمي نص dir=ltr مطبّع، والتاريخ
 * نص ISO مقنّع YYYY-MM-DD بأرقام لاتينية + تقويم داخلي، وتُطبَّع
 * الصيغ البديلة والمشرقية عند الكتابة/اللصق. القيمة للمنادي ISO.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onChange, value, defaultValue, step, min, max, ...props }, ref) => {
    const isNumeric = type === "number";
    const isDate = type === "date";
    const isTimeLike = type === "time" || type === "datetime-local" || type === "month";
    const stepNum = Number(step) || 1;
    const [calOpen, setCalOpen] = React.useState(false);
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const setRefs = (el: HTMLInputElement | null) => {
      innerRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref && typeof ref === "object") (ref as React.MutableRefObject<HTMLInputElement | null>).current = el;
    };

    const emit = (v: string) => {
      const el = innerRef.current;
      if (el) {
        el.value = v;
        onChange?.({ target: el, currentTarget: el } as React.ChangeEvent<HTMLInputElement>);
      } else {
        onChange?.({ target: { value: v }, currentTarget: { value: v } } as React.ChangeEvent<HTMLInputElement>);
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (isNumeric) {
        let v = toLatinDigits(e.target.value).replace(/,/g, ".").replace(/[^\d.-]/g, "");
        const parts = v.split(".");
        if (parts.length > 2) v = parts[0] + "." + parts.slice(1).join("");
        if (v !== e.target.value) e.target.value = v;
      } else if (isDate) {
        const v = maskDateTyping(e.target.value);
        if (v !== e.target.value) e.target.value = v;
      } else if (isTimeLike) {
        const v = toLatinDigits(e.target.value).replace(/[^\d: -]/g, "");
        if (v !== e.target.value) e.target.value = v;
      }
      onChange?.(e);
    };

    const bump = (dir: 1 | -1) => {
      const cur = parseFloat(toLatinDigits(innerRef.current?.value ?? "")) || 0;
      let next = Math.round((cur + dir * stepNum) * 10000) / 10000;
      if (min !== undefined && next < Number(min)) next = Number(min);
      if (max !== undefined && next > Number(max)) next = Number(max);
      emit(String(next));
    };

    const shiftDay = (dir: 1 | -1) => {
      const iso = normalizeDateInput(innerRef.current?.value ?? "") || new Date().toISOString().slice(0, 10);
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + dir);
      emit(d.toISOString().slice(0, 10));
    };

    const shown = value === undefined ? undefined
      : isNumeric || isDate || isTimeLike ? toLatinDigits(value).slice(0, isDate ? 10 : undefined)
      : value;
    const selected = isDate && typeof shown === "string" && isValidISODate(shown)
      ? new Date(`${shown}T00:00:00`) : undefined;

    const field = (
      <input
        type={isNumeric || isDate || isTimeLike ? "text" : type}
        inputMode={isNumeric ? "decimal" : isDate || isTimeLike ? "numeric" : props.inputMode}
        pattern={isNumeric ? "[0-9]*[.]?[0-9]*" : isDate ? "\\d{4}-\\d{2}-\\d{2}" : props.pattern}
        lang={isNumeric || isDate || isTimeLike ? "en-GB-u-nu-latn" : props.lang}
        dir={isNumeric || isDate || isTimeLike ? "ltr" : props.dir}
        placeholder={isDate ? "YYYY-MM-DD" : props.placeholder}
        autoComplete={isDate ? "off" : props.autoComplete}
        value={shown}
        defaultValue={defaultValue === undefined ? undefined
          : isNumeric || isDate ? toLatinDigits(defaultValue) : defaultValue}
        onChange={handleChange}
        onBlur={(e) => {
          if (isDate && e.target.value) {
            const iso = normalizeDateInput(e.target.value);
            if (iso && iso !== e.target.value) emit(iso);
          }
          props.onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (isNumeric && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            bump(e.key === "ArrowUp" ? 1 : -1);
          } else if (isDate && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            shiftDay(e.key === "ArrowUp" ? 1 : -1);
          }
          props.onKeyDown?.(e);
        }}
        className={cn(baseClass, (isNumeric || isDate || isTimeLike) && "tabular-nums text-left",
          isDate && "pe-9", className)}
        ref={setRefs}
        {...props}
      />
    );

    if (!isDate) return field;

    return (
      <span className="relative block w-full" dir="ltr">
        {field}
        <Popover open={calOpen} onOpenChange={setCalOpen}>
          <PopoverTrigger asChild>
            <button type="button" tabIndex={-1} disabled={props.disabled}
              aria-label="YYYY-MM-DD" title="YYYY-MM-DD"
              className="absolute end-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50">
              <CalendarIcon className="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="end">
            <div dir="ltr" lang="en-GB-u-nu-latn" className="tabular-nums">
              <Calendar mode="single" selected={selected} initialFocus
                defaultMonth={selected}
                onSelect={(d) => {
                  if (!d) return;
                  emit(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
                  setCalOpen(false);
                }} />
            </div>
          </PopoverContent>
        </Popover>
      </span>
    );
  }
)
Input.displayName = "Input"

export { Input }
