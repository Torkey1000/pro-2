import { Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatNumber } from "../../i18n";

export interface StartState {
  profile: boolean; accounts: number; partners: number; partnersSkipped?: boolean; employees: number;
  products: number; banks: number; firstOp: number; salon: boolean;
}

/** معالج بداية المشترك الجديد: خطوات مرقمة بحالة إنجاز من البيانات الفعلية،
    يظهر في اللوحة حتى تكتمل كل الخطوات ثم يختفي وحده. */
export default function StartHere({ st }: { st: StartState }) {
  const steps = [
    { done: st.profile, ar: "أكمل ملف المنشأة", en: "Establishment profile", hint: "الشكل القانوني والنشاط والسجل والمدينة", route: "/settings" },
    { done: st.accounts > 0, ar: "شجرة الحسابات جاهزة", en: "Chart of accounts", hint: "تُزرع تلقائياً لكل منشأة؛ راجعها وعدّلها", route: "/accounting" },
    { done: st.partners > 0 || Boolean(st.partnersSkipped), ar: "سجّل الشركاء إن وجدوا", en: "Partners", hint: "مسجلون أو اتفاقيون بنسبهم ومبالغهم", route: "/partners" },
    { done: st.employees > 0, ar: "أضف الموظفين", en: "Employees", hint: "بياناتهم وتاريخ المباشرة والراتب", route: "/hr" },
    { done: st.products > 0, ar: st.salon ? "أضف الخدمات والأسعار" : "أضف المنتجات أو الخدمات والأسعار", en: "Services & prices", hint: "ما تبيعه بسعر كل بند", route: "/inventory?tab=products" },
    { done: st.banks > 0, ar: "أضف الخزنة أو الحساب البنكي", en: "Cash & bank", hint: "ورصيد الافتتاح إن وجد", route: "/financial?tab=banks" },
    { done: st.firstOp > 0, ar: "نفّذ أول عملية", en: "First operation", hint: st.salon ? "عميل وخدمة ودفع من عمليات الصالون" : "أول فاتورة أو قيد", route: st.salon ? "/salon" : "/financial" },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  if (doneCount === steps.length) return null;
  const next = steps.findIndex((x) => !x.done);
  return (
    <Card className="border-primary/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-[15px]">
          ابدأ هنا
          <span className="block text-[11px] font-normal text-muted-foreground">
            Start here — {formatNumber(doneCount)}/{formatNumber(steps.length)}
          </span>
        </CardTitle>
        <Progress value={(doneCount / steps.length) * 100} className="h-2" />
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((x, i) => (
          <Link key={x.ar} to={x.route}
            className={`flex gap-2.5 rounded-lg border p-3 transition-colors hover:border-primary/60 ${i === next ? "border-primary bg-primary/5" : ""} ${x.done ? "opacity-70" : ""}`}>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${x.done ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
              {x.done ? <CheckCircle2 className="h-4 w-4" /> : formatNumber(i + 1)}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold leading-snug">
                {x.ar}{i === next && <Badge className="ms-2">التالي</Badge>}
              </span>
              <span className="block text-[10px] text-muted-foreground">{x.en}</span>
              <span className="block text-[11px] leading-snug text-muted-foreground">{x.done ? "تم" : x.hint}</span>
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
