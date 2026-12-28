import { DateText } from "@/i18n";
import { t as tr, currentLocale } from '../../i18n';

import React, { useCallback, useEffect, useState } from "react";
import { db, str, type Row } from "@/lib/ops";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertCircle, CalendarClock, CheckCircle2, Clock, Plus, Trash } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";

type TaskPriority = "high" | "medium" | "low";
type TaskStatus = "pending" | "completed" | "overdue";
type TaskRepeat = "never" | "daily" | "weekly" | "monthly" | "yearly";

interface Task {
  id: string;
  title: string;
  description: string;
  dueDate: Date;
  priority: TaskPriority;
  status: TaskStatus;
  repeat: TaskRepeat;
}

const MARKER = "[scheduler]";
const rowToTask = (r: Row): Task => {
  const desc = str(r.description);
  const repeat = (desc.match(/\[repeat:(daily|weekly|monthly|yearly)\]/)?.[1] ?? "never") as TaskRepeat;
  return {
    id: str(r.id), title: str(r.title),
    description: desc.replace(MARKER, "").replace(/\[repeat:[^\]]+\]/, "").trim(),
    dueDate: new Date(`${str(r.due_date).slice(0, 10) || new Date().toISOString().slice(0, 10)}T00:00:00`),
    priority: (["high", "medium", "low"].includes(str(r.priority)) ? str(r.priority) : "medium") as TaskPriority,
    status: str(r.status) === "completed" ? "completed" : "pending",
    repeat,
  };
};

/* مجدول حقيقي: المهام في project_tasks بشركة حالية، لا ذاكرة صفحة.
 * التكرار يُسجل في الوصف فقط؛ لا إنشاء تلقائي لنسخ لاحقة بعد. */
export function TaskScheduler() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loadError, setLoadError] = useState("");

  const [newTask, setNewTask] = useState<Omit<Task, "id" | "status">>({
    title: "",
    description: "",
    dueDate: new Date(),
    priority: "medium",
    repeat: "never"
  });

  const load = useCallback(async () => {
    const res = await db.from("project_tasks").select("*");
    if (res.error) { setLoadError(res.error.message); return; }
    setLoadError("");
    setTasks((res.data ?? [])
      .filter((r) => !r.deleted_at && str(r.description).includes(MARKER))
      .map(rowToTask)
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const addTask = async () => {
    if (!newTask.title) {
      toast({
        title: tr("خطأ"),
        description: tr("يرجى إدخال عنوان المهمة"),
        variant: "destructive"
      });
      return;
    }

    const companyId = await fetchCurrentCompanyId();
    const { data: auth } = await db.auth.getUser();
    if (!companyId || !auth.user) {
      toast({ title: tr("خطأ"), description: tr("لا شركة حالية أو جلسة؛ لم تُحفظ المهمة"), variant: "destructive" });
      return;
    }
    const res = await db.from("project_tasks").insert({
      company_id: companyId, project_id: null, title: newTask.title.trim(),
      description: `${newTask.description} ${MARKER}${newTask.repeat !== "never" ? ` [repeat:${newTask.repeat}]` : ""}`.trim(),
      due_date: newTask.dueDate.toISOString().slice(0, 10),
      priority: newTask.priority, status: "pending", created_by: auth.user.id,
    }).select("id").single();
    if (res.error || !res.data) {
      toast({ title: tr("خطأ"), description: res.error?.message ?? tr("لم تُحفظ المهمة"), variant: "destructive" });
      return;
    }
    await load();

    // Reset form
    setNewTask({
      title: "",
      description: "",
      dueDate: new Date(),
      priority: "medium",
      repeat: "never"
    });

    toast({
      title: tr("حُفظت المهمة"),
      description: newTask.repeat !== "never"
        ? tr("حُفظت في مهام الشركة؛ التكرار مسجل في الوصف ولا ينشئ نسخاً تلقائياً بعد")
        : tr("حُفظت في مهام الشركة وتبقى بعد تحديث الصفحة")
    });
  };

  const completeTask = async (id: string) => {
    const res = await db.from("project_tasks")
      .update({ status: "completed" }).eq("id", id).select("id");
    if (res.error || !res.data?.length) {
      toast({ title: tr("خطأ"), description: res.error?.message ?? tr("لم يتأثر أي سجل"), variant: "destructive" });
      return;
    }
    await load();
    toast({ title: tr("تمت المهمة"), description: tr("حُفظ إكمال المهمة في مهام الشركة") });
  };

  const deleteTask = async (id: string) => {
    // حذف ناعم قابل للاستعادة
    const res = await db.from("project_tasks")
      .update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id");
    if (res.error || !res.data?.length) {
      toast({ title: tr("خطأ"), description: res.error?.message ?? tr("لم يتأثر أي سجل"), variant: "destructive" });
      return;
    }
    await load();
    toast({ title: tr("حُذفت حذفاً ناعماً"), description: tr("المهمة مخفية وقابلة للاستعادة") });
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat(currentLocale(), {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).format(date);
  };

  const getPriorityBadge = (priority: TaskPriority) => {
    switch (priority) {
      case "high":
        return <Badge className="bg-red-500 hover:bg-red-600">{tr("عالية")}</Badge>;
      case "medium":
        return <Badge className="bg-amber-500 hover:bg-amber-600">{tr("متوسطة")}</Badge>;
      case "low":
        return <Badge className="bg-green-500 hover:bg-green-600">{tr("منخفضة")}</Badge>;
      default:
        return null;
    }
  };

  const getStatusIcon = (status: TaskStatus) => {
    switch (status) {
      case "completed":
        return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      case "overdue":
        return <AlertCircle className="h-5 w-5 text-red-500" />;
      case "pending":
        return <Clock className="h-5 w-5 text-amber-500" />;
      default:
        return null;
    }
  };

  const getRepeatLabel = (repeat: TaskRepeat) => {
    switch (repeat) {
      case "never": return tr("لا تكرار");
      case "daily": return tr("يومي");
      case "weekly": return tr("أسبوعي");
      case "monthly": return tr("شهري");
      case "yearly": return tr("سنوي");
      default: return "";
    }
  };

  return (
    <div className="space-y-4">
      {loadError && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {tr("تعذر تحميل المهام المحفوظة")}: <span dir="ltr">{loadError}</span>
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center">
              <Plus className="h-5 w-5 ms-2" />
              {' '}{tr("إضافة مهمة جديدة")}{' '}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="title">{tr("عنوان المهمة")}</Label>
                <Input
                  id="title"
                  value={newTask.title}
                  onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                  placeholder={tr("أدخل عنوان المهمة")}
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="description">{tr("وصف المهمة")}</Label>
                <Textarea
                  id="description"
                  value={newTask.description}
                  onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                  placeholder={tr("أدخل وصف المهمة")}
                  rows={3}
                />
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="dueDate">{tr("تاريخ الاستحقاق")}</Label>
                  <Input
                    id="dueDate"
                    type="date"
                    value={newTask.dueDate.toISOString().split('T')[0]}
                    onChange={(e) => {
                      const date = new Date(e.target.value);
                      if (!isNaN(date.getTime())) {
                        setNewTask({ ...newTask, dueDate: date });
                      }
                    }}
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="priority">{tr("الأولوية")}</Label>
                  <select
                    id="priority"
                    value={newTask.priority}
                    onChange={(e) => setNewTask({ ...newTask, priority: e.target.value as TaskPriority })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="high">{tr("عالية")}</option>
                    <option value="medium">{tr("متوسطة")}</option>
                    <option value="low">{tr("منخفضة")}</option>
                  </select>
                </div>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="repeat">{tr("التكرار")}</Label>
                <select
                  id="repeat"
                  value={newTask.repeat}
                  onChange={(e) => setNewTask({ ...newTask, repeat: e.target.value as TaskRepeat })}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="never">{tr("لا تكرار")}</option>
                  <option value="daily">{tr("يومي")}</option>
                  <option value="weekly">{tr("أسبوعي")}</option>
                  <option value="monthly">{tr("شهري")}</option>
                  <option value="yearly">{tr("سنوي")}</option>
                </select>
              </div>
            </div>
          </CardContent>
          <CardFooter>
            <Button onClick={() => void addTask()} className="w-full">
              <Plus className="h-4 w-4 me-2" />
              {' '}{tr("إضافة المهمة")}{' '}</Button>
          </CardFooter>
        </Card>
        
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-medium">{tr("المهام القادمة")}</h3>
            <Badge variant="outline" className="flex items-center">
              <CalendarClock className="h-3 w-3 ms-1" />
              {tasks.filter(task => task.status === "pending").length} {' '}{tr("مهام معلقة")}{' '}</Badge>
          </div>
          
          {tasks.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-8">
                <CalendarClock className="h-10 w-10 text-muted-foreground mb-4" />
                <p className="text-muted-foreground">{tr("لا توجد مهام مجدولة")}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4 max-h-96 overflow-y-auto ps-1">
              {tasks.map((task) => (
                <Card key={task.id} className={`${task.status === "completed" ? "opacity-70" : ""}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex-shrink-0 pt-1">
                        {getStatusIcon(task.status)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start">
                          <div>
                            <h4 className={`font-medium mb-1 ${task.status === "completed" ? "line-through" : ""}`}>
                              {task.title}
                            </h4>
                            <p className="text-sm text-muted-foreground mb-2">
                              {task.description}
                            </p>
                            <div className="flex flex-wrap gap-2 text-xs">
                              <Badge variant="outline" className="flex items-center">
                                <CalendarClock className="h-3 w-3 ms-1" />
                                <DateText value={task.dueDate} />
                              </Badge>
                              {task.repeat !== "never" && (
                                <Badge variant="outline" className="flex items-center">
                                  {getRepeatLabel(task.repeat)}
                                </Badge>
                              )}
                              {getPriorityBadge(task.priority)}
                            </div>
                          </div>
                          <div className="flex gap-2">
                            {task.status !== "completed" && (
                              <Button 
                                size="icon" 
                                variant="ghost" 
                                onClick={() => void completeTask(task.id)}
                                className="h-7 w-7"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </Button>
                            )}
                            <Button 
                              size="icon" 
                              variant="ghost" 
                              onClick={() => void deleteTask(task.id)}
                              className="h-7 w-7 text-destructive"
                            >
                              <Trash className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
