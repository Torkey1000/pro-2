import * as React from "react"

import { cn } from "@/lib/utils"
import { toLatinDigits } from "@/i18n"

/**
 * حقل إدخال موحد. الحقول الرقمية لا تستخدم type=number الأصلي أبداً:
 * المتصفح/نظام التشغيل يعرض أرقامه هو (عربية مشرقية عند بعض المستخدمين)
 * خاصة مع أسهم الزيادة/النقصان. بدلاً منه نص dir=ltr بأرقام لاتينية 0-9،
 * تُطبَّع أي أرقام عربية/فارسية تُكتب أو تُلصق فوراً، وأسهم لوحة المفاتيح
 * تزيد/تنقص بخطوة step.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onChange, value, defaultValue, step, min, max, ...props }, ref) => {
    const isNumeric = type === "number";
    const isDateLike = type === "date" || type === "time" || type === "datetime-local" || type === "month";
    const stepNum = Number(step) || 1;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (isNumeric) {
        let v = toLatinDigits(e.target.value).replace(/,/g, ".").replace(/[^\d.-]/g, "");
        const parts = v.split(".");
        if (parts.length > 2) v = parts[0] + "." + parts.slice(1).join("");
        if (v !== e.target.value) e.target.value = v;
      }
      onChange?.(e);
    };

    const bump = (dir: 1 | -1, el: HTMLInputElement) => {
      const cur = parseFloat(toLatinDigits(el.value)) || 0;
      let next = Math.round((cur + dir * stepNum) * 10000) / 10000;
      if (min !== undefined && next < Number(min)) next = Number(min);
      if (max !== undefined && next > Number(max)) next = Number(max);
      el.value = String(next);
      onChange?.({
        target: el, currentTarget: el,
      } as React.ChangeEvent<HTMLInputElement>);
    };

    return (
      <input
        type={isNumeric ? "text" : type}
        inputMode={isNumeric ? "decimal" : props.inputMode}
        pattern={isNumeric ? "[0-9]*[.]?[0-9]*" : props.pattern}
        lang={isNumeric || isDateLike ? "en-GB-u-nu-latn" : props.lang}
        dir={isNumeric || isDateLike ? "ltr" : props.dir}
        step={isDateLike ? step : undefined}
        min={isDateLike ? min : undefined}
        max={isDateLike ? max : undefined}
        value={value === undefined ? undefined : isNumeric ? toLatinDigits(value) : value}
        defaultValue={defaultValue === undefined ? undefined : isNumeric ? toLatinDigits(defaultValue) : defaultValue}
        onChange={handleChange}
        onKeyDown={(e) => {
          if (isNumeric && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            bump(e.key === "ArrowUp" ? 1 : -1, e.currentTarget);
          }
          props.onKeyDown?.(e);
        }}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-base ring-offset-background file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 md:text-[13px]",
          (isNumeric || isDateLike) && "tabular-nums text-left",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
)
Input.displayName = "Input"

export { Input }
