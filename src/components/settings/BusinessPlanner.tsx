import { t as tr, currentLocale } from '../../i18n';

import { useCallback, useEffect, useState } from "react";
import { db, num, str, type Row } from "@/lib/ops";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { 
  LineChart, 
  BarChart, 
  Target, 
  CalendarRange, 
  Save
} from "lucide-react";
import { toast } from "@/hooks/use-toast";

interface BusinessGoal {
  id: string;
  title: string;
  description: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  category: "sales" | "profit" | "expansion" | "other";
}

const rowToGoal = (r: Row): BusinessGoal => ({
  id: str(r.id), title: str(r.title), description: str(r.description),
  targetAmount: num(r.target_amount), currentAmount: num(r.current_amount),
  deadline: str(r.deadline).slice(0, 10),
  category: (["sales", "profit", "expansion", "other"].includes(str(r.category))
    ? str(r.category) : "other") as BusinessGoal["category"],
});

/* مخطط حقيقي: الأهداف في business_goals بشركة حالية (هجرة مرحلة 5)؛
 * قبل تطبيقها يظهر خطأ صريح ولا نجاح في ذاكرة الصفحة. */
export function BusinessPlanner() {
  const [activeTab, setActiveTab] = useState("goals");
  const [goals, setGoals] = useState<BusinessGoal[]>([]);
  const [loadError, setLoadError] = useState("");
  
  const [newGoal, setNewGoal] = useState<Omit<BusinessGoal, "id">>({
    title: "",
    description: "",
    targetAmount: 0,
    currentAmount: 0,
    deadline: new Date().toISOString().split('T')[0],
    category: "sales"
  });

  const load = useCallback(async () => {
    const res = await db.from("business_goals").select("*");
    if (res.error) { setLoadError(res.error.message); return; }
    setLoadError("");
    setGoals((res.data ?? []).filter((r) => !r.deleted_at).map(rowToGoal));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const handleAddGoal = async () => {
    if (!newGoal.title) {
      toast({
        title: tr("خطأ"),
        description: tr("يرجى إدخال عنوان الهدف"),
        variant: "destructive"
      });
      return;
    }

    const companyId = await fetchCurrentCompanyId();
    const { data: auth } = await db.auth.getUser();
    if (!companyId || !auth.user) {
      toast({ title: tr("خطأ"), description: tr("لا شركة حالية أو جلسة؛ لم يُحفظ الهدف"), variant: "destructive" });
      return;
    }
    const res = await db.from("business_goals").insert({
      company_id: companyId, title: newGoal.title.trim(),
      description: newGoal.description || null,
      target_amount: newGoal.targetAmount, current_amount: newGoal.currentAmount,
      deadline: newGoal.deadline || null, category: newGoal.category,
      created_by: auth.user.id,
    }).select("id").single();
    if (res.error || !res.data) {
      toast({ title: tr("خطأ"), description: res.error?.message ?? tr("لم يُحفظ الهدف"), variant: "destructive" });
      return;
    }
    await load();

    // Reset the form
    setNewGoal({
      title: "",
      description: "",
      targetAmount: 0,
      currentAmount: 0,
      deadline: new Date().toISOString().split('T')[0],
      category: "sales"
    });

    toast({
      title: tr("حُفظ الهدف"),
      description: tr("حُفظ في خطة عمل الشركة ويبقى بعد تحديث الصفحة")
    });
  };

  const handleUpdateGoal = async (id: string, currentAmount: number) => {
    const res = await db.from("business_goals")
      .update({ current_amount: currentAmount, updated_at: new Date().toISOString() })
      .eq("id", id).select("id");
    if (res.error || !res.data?.length) {
      toast({ title: tr("خطأ"), description: res.error?.message ?? tr("لم يتأثر أي سجل"), variant: "destructive" });
      await load();
      return;
    }
    setGoals((g) => g.map((goal) => goal.id === id ? { ...goal, currentAmount } : goal));
    toast({ title: tr("حُفظ التقدم"), description: tr("حُفظ تقدم الهدف في خطة عمل الشركة") });
  };

  const getProgressPercentage = (current: number, target: number) => {
    return Math.min(Math.round((current / target) * 100), 100);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat(currentLocale(), {
      style: 'currency',
      currency: 'SAR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(amount);
  };

  const getCategoryLabel = (category: string) => {
    switch(category) {
      case "sales": return tr("المبيعات");
      case "profit": return tr("الأرباح");
      case "expansion": return tr("التوسع");
      case "other": return tr("أخرى");
      default: return "";
    }
  };

  return (
    <div className="space-y-4">
      {loadError && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {tr("تعذر تحميل أهداف خطة العمل المحفوظة؛ قد تكون هجرة مرحلة 5 غير مطبقة بعد")}: <span dir="ltr">{loadError}</span>
        </p>
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="goals" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <Target className="h-4 w-4 me-2" />
            {' '}{tr("الأهداف")}{' '}</TabsTrigger>
          <TabsTrigger value="add-goal" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <BarChart className="h-4 w-4 me-2" />
            {' '}{tr("إضافة هدف")}{' '}</TabsTrigger>
          <TabsTrigger value="planning" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <CalendarRange className="h-4 w-4 me-2" />
            {' '}{tr("التخطيط")}{' '}</TabsTrigger>
        </TabsList>

        <TabsContent value="goals" className="mt-0">
          {goals.length === 0 && (
            <p className="py-6 text-center text-muted-foreground">{tr("لا توجد أهداف بعد. أضف هدفاً من تبويب «إضافة هدف».")}</p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {goals.map((goal) => (
              <Card key={goal.id}>
                <CardContent className="pt-6">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="text-lg font-medium">{goal.title}</h3>
                      <p className="text-sm text-muted-foreground">{goal.description}</p>
                    </div>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary">
                      {getCategoryLabel(goal.category)}
                    </span>
                  </div>
                  
                  <div className="mt-4 space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>{tr("التقدم:")}{' '}{getProgressPercentage(goal.currentAmount, goal.targetAmount)}%</span>
                      <span>{tr("الموعد النهائي:")}{' '}{new Date(goal.deadline).toLocaleDateString(currentLocale())}</span>
                    </div>
                    
                    <div className="w-full bg-gray-200 rounded-full h-2.5">
                      <div 
                        className="bg-primary h-2.5 rounded-full" 
                        style={{ width: `${getProgressPercentage(goal.currentAmount, goal.targetAmount)}%` }}
                      ></div>
                    </div>
                    
                    <div className="flex justify-between text-sm">
                      <span>{formatCurrency(goal.currentAmount)}</span>
                      <span>{formatCurrency(goal.targetAmount)}</span>
                    </div>
                  </div>
                  
                  <div className="mt-4">
                    <div className="flex items-center space-x-2 rtl:space-x-reverse">
                      <Label htmlFor={`update-${goal.id}`} className="whitespace-nowrap">{tr("تحديث التقدم:")}</Label>
                      <Input
                        id={`update-${goal.id}`}
                        type="number"
                        defaultValue={goal.currentAmount}
                        key={`${goal.id}-${goal.currentAmount}`}
                        onBlur={(e) => {
                          const value = parseFloat(e.target.value);
                          if (!isNaN(value) && value !== goal.currentAmount) {
                            void handleUpdateGoal(goal.id, value);
                          }
                        }}
                        className="w-full"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="add-goal" className="mt-0">
          <Card>
            <CardContent className="pt-6">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="goal-title">{tr("عنوان الهدف")}</Label>
                  <Input
                    id="goal-title"
                    value={newGoal.title}
                    onChange={(e) => setNewGoal({ ...newGoal, title: e.target.value })}
                    placeholder={tr("مثال: زيادة المبيعات بنسبة 20%")}
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="goal-description">{tr("وصف الهدف")}</Label>
                  <Textarea
                    id="goal-description"
                    value={newGoal.description}
                    onChange={(e) => setNewGoal({ ...newGoal, description: e.target.value })}
                    placeholder={tr("اشرح هدفك بالتفصيل")}
                    rows={3}
                  />
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="goal-target">{tr("المبلغ المستهدف")}</Label>
                    <Input
                      id="goal-target"
                      type="number"
                      value={newGoal.targetAmount || ""}
                      onChange={(e) => setNewGoal({ ...newGoal, targetAmount: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="goal-current">{tr("المبلغ الحالي")}</Label>
                    <Input
                      id="goal-current"
                      type="number"
                      value={newGoal.currentAmount || ""}
                      onChange={(e) => setNewGoal({ ...newGoal, currentAmount: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="goal-category">{tr("الفئة")}</Label>
                    <select
                      id="goal-category"
                      value={newGoal.category}
                      onChange={(e) => setNewGoal({ ...newGoal, category: e.target.value as BusinessGoal["category"] })}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <option value="sales">{tr("المبيعات")}</option>
                      <option value="profit">{tr("الأرباح")}</option>
                      <option value="expansion">{tr("التوسع")}</option>
                      <option value="other">{tr("أخرى")}</option>
                    </select>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="goal-deadline">{tr("الموعد النهائي")}</Label>
                    <Input
                      id="goal-deadline"
                      type="date"
                      value={newGoal.deadline}
                      onChange={(e) => setNewGoal({ ...newGoal, deadline: e.target.value })}
                    />
                  </div>
                </div>
                
                <Button 
                  onClick={() => void handleAddGoal()} 
                  className="w-full"
                >
                  <Save className="me-2 h-4 w-4" />
                  {' '}{tr("إضافة الهدف")}{' '}</Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="planning" className="mt-0">
          <Card>
            <CardContent className="pt-6">
              <div className="text-center py-6">
                <LineChart className="h-16 w-16 mx-auto text-muted-foreground" />
                <h3 className="text-lg font-medium mt-4">{tr("التخطيط الاستراتيجي")}</h3>
                <p className="text-muted-foreground mt-2">
                  {' '}{tr("سيتم توفير أدوات التخطيط الاستراتيجي والتحليل في التحديثات القادمة")}{' '}</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
