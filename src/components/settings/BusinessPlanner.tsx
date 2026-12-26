import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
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

export function BusinessPlanner() {
  const [activeTab, setActiveTab] = useState("goals");
  const [goals, setGoals] = useState<BusinessGoal[]>([]);
  
  const [newGoal, setNewGoal] = useState<Omit<BusinessGoal, "id">>({
    title: "",
    description: "",
    targetAmount: 0,
    currentAmount: 0,
    deadline: new Date().toISOString().split('T')[0],
    category: "sales"
  });

  const handleAddGoal = () => {
    if (!newGoal.title) {
      toast({
        title: tr("خطأ"),
        description: tr("يرجى إدخال عنوان الهدف"),
        variant: "destructive"
      });
      return;
    }

    const goal: BusinessGoal = {
      ...newGoal,
      id: Date.now().toString()
    };

    setGoals([...goals, goal]);
    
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
      title: tr("تم إضافة الهدف"),
      description: tr("تم إضافة الهدف بنجاح إلى خطة العمل")
    });
  };

  const handleUpdateGoal = (id: string, currentAmount: number) => {
    const updatedGoals = goals.map(goal => 
      goal.id === id ? { ...goal, currentAmount } : goal
    );
    
    setGoals(updatedGoals);
    
    toast({
      title: tr("تم التحديث"),
      description: tr("تم تحديث التقدم في الهدف بنجاح")
    });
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
    <div className="space-y-6">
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
                        value={goal.currentAmount}
                        onChange={(e) => {
                          const value = parseFloat(e.target.value);
                          if (!isNaN(value)) {
                            handleUpdateGoal(goal.id, value);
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
                  onClick={handleAddGoal} 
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
                <h3 className="text-xl font-medium mt-4">{tr("التخطيط الاستراتيجي")}</h3>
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
