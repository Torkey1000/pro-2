import { currentLang } from "@/i18n";
import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { ar, enGB } from "date-fns/locale";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export default function ProjectForm({ onSuccess }: { onSuccess: () => void }) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [projectData, setProjectData] = useState({
    title: "",
    description: "",
    start_date: format(new Date(), "yyyy-MM-dd"),
    end_date: format(new Date(new Date().setMonth(new Date().getMonth() + 1)), "yyyy-MM-dd"),
    budget: 0,
    status: "planned",
    priority: "medium",
    progress: 0
  });

  const handleChange = (field: string, value: string | number) => {
    setProjectData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleDateSelect = (field: string, date: Date | undefined) => {
    if (date) {
      setProjectData(prev => ({
        ...prev,
        [field]: format(date, "yyyy-MM-dd")
      }));
    }
  };

  const handleSubmit = async () => {
    if (!projectData.title) {
      toast({
        variant: "destructive",
        title: tr("خطأ في البيانات"),
        description: tr("يرجى إدخال عنوان المشروع")
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error(tr("سجل الدخول أولاً"));
      // created_by عمود UUID؛ القيمة النصية "system" كانت تُرفض من قاعدة البيانات.
      const projectToSave = {
        title: projectData.title,
        description: projectData.description,
        start_date: projectData.start_date,
        end_date: projectData.end_date,
        budget: parseFloat(projectData.budget.toString()),
        status: projectData.status,
        priority: projectData.priority,
        progress: parseInt(projectData.progress.toString()),
        created_by: auth.user.id
      };
      
      const { error } = await supabase
        .from("projects")
        .insert({ ...projectToSave, company_id: await fetchCurrentCompanyId() } as never);

      if (error) {
        throw error;
      }

      toast({
        title: tr("تم إنشاء المشروع بنجاح"),
        description: tr("تم إضافة مشروع {0} بنجاح", projectData.title)
      });

      // إعادة تعيين النموذج
      setProjectData({
        title: "",
        description: "",
        start_date: format(new Date(), "yyyy-MM-dd"),
        end_date: format(new Date(new Date().setMonth(new Date().getMonth() + 1)), "yyyy-MM-dd"),
        budget: 0,
        status: "planned",
        priority: "medium",
        progress: 0
      });

      // استدعاء دالة النجاح
      if (onSuccess) {
        onSuccess();
      }
    } catch (error) {
      console.error("Error creating project:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ في إنشاء المشروع"),
        description: error instanceof Error ? error.message : tr("حدث خطأ أثناء محاولة إنشاء المشروع")
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="title">{tr("عنوان المشروع")}{' '}<span className="text-red-500">*</span></Label>
          <Input
            id="title"
            value={projectData.title}
            onChange={(e) => handleChange("title", e.target.value)}
            placeholder={tr("أدخل عنوان المشروع")}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="description">{tr("وصف المشروع")}</Label>
          <Textarea
            id="description"
            value={projectData.description}
            onChange={(e) => handleChange("description", e.target.value)}
            placeholder={tr("أدخل وصفاً مختصراً للمشروع")}
            rows={3}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{tr("تاريخ البدء")}{' '}<span className="text-red-500">*</span></Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full justify-between text-start"
                >
                  {projectData.start_date ? (
                    format(new Date(projectData.start_date), "yyyy/MM/dd", { locale: currentLang() === "ar" ? ar : enGB })
                  ) : (
                    <span>{tr("اختر تاريخاً")}</span>
                  )}
                  <CalendarIcon className="h-4 w-4 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  locale={currentLang() === "ar" ? ar : enGB}
                  selected={projectData.start_date ? new Date(projectData.start_date) : undefined}
                  onSelect={(date) => handleDateSelect("start_date", date)}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="space-y-2">
            <Label>{tr("تاريخ الانتهاء")}{' '}<span className="text-red-500">*</span></Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full justify-between text-start"
                >
                  {projectData.end_date ? (
                    format(new Date(projectData.end_date), "yyyy/MM/dd", { locale: currentLang() === "ar" ? ar : enGB })
                  ) : (
                    <span>{tr("اختر تاريخاً")}</span>
                  )}
                  <CalendarIcon className="h-4 w-4 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  locale={currentLang() === "ar" ? ar : enGB}
                  selected={projectData.end_date ? new Date(projectData.end_date) : undefined}
                  onSelect={(date) => handleDateSelect("end_date", date)}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="budget">{tr("الميزانية (ريال)")}</Label>
            <Input
              id="budget"
              type="number"
              value={projectData.budget}
              onChange={(e) => handleChange("budget", parseFloat(e.target.value))}
              placeholder="0"
              dir="ltr"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="progress">{tr("نسبة الإنجاز (%)")}</Label>
            <Input
              id="progress"
              type="number"
              min="0"
              max="100"
              value={projectData.progress}
              onChange={(e) => handleChange("progress", parseInt(e.target.value))}
              placeholder="0"
              dir="ltr"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{tr("الحالة")}</Label>
            <Select
              value={projectData.status}
              onValueChange={(value) => handleChange("status", value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={tr("اختر حالة المشروع")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="planned">{tr("مخطط")}</SelectItem>
                <SelectItem value="in-progress">{tr("قيد التنفيذ")}</SelectItem>
                <SelectItem value="on-hold">{tr("معلق")}</SelectItem>
                <SelectItem value="completed">{tr("مكتمل")}</SelectItem>
                <SelectItem value="cancelled">{tr("ملغي")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>{tr("الأولوية")}</Label>
            <Select
              value={projectData.priority}
              onValueChange={(value) => handleChange("priority", value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={tr("اختر أولوية المشروع")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">{tr("منخفضة")}</SelectItem>
                <SelectItem value="medium">{tr("متوسطة")}</SelectItem>
                <SelectItem value="high">{tr("عالية")}</SelectItem>
                <SelectItem value="urgent">{tr("عاجلة")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button 
          onClick={handleSubmit} 
          className="w-full mt-4"
          disabled={isSubmitting}
        >
          {isSubmitting ? tr("جاري الحفظ...") : tr("إضافة المشروع")}
        </Button>
      </CardContent>
    </Card>
  );
}
