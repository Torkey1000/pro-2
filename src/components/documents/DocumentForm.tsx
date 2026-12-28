import { t as tr, currentLocale } from '../../i18n';

import { useState, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { FilePlus, Save, Upload, X, FileText } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Json } from "@/integrations/supabase/types";

interface DocumentFormProps {
  onSuccess?: () => void;
}

interface DocumentFormData {
  title: string;
  type: string;
  number: string;
  issue_date: string;
  expiry_date: string;
  reminder_days: number[];
  document_url?: string;
  status: "active" | "expired" | "soon-expire";
  metadata?: Record<string, unknown>;
  notes?: string;
}

export default function DocumentForm({ onSuccess }: DocumentFormProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [formData, setFormData] = useState<DocumentFormData>({
    title: "",
    type: "commercial_registration",
    number: "",
    issue_date: format(new Date(), "yyyy-MM-dd"),
    expiry_date: format(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), "yyyy-MM-dd"),
    reminder_days: [30, 14, 7],
    status: "active",
    notes: ""
  });

  const documentTypes = [
    { id: "commercial_registration", label: tr("السجل التجاري") },
    { id: "tax_certificate", label: tr("شهادة ضريبة القيمة المضافة") },
    { id: "chamber_of_commerce", label: tr("شهادة الغرفة التجارية") },
    { id: "municipality_license", label: tr("رخصة البلدية") },
    { id: "zakat_certificate", label: tr("شهادة الزكاة") },
    { id: "gosi_certificate", label: tr("شهادة التأمينات الاجتماعية") },
    { id: "saudization_certificate", label: tr("شهادة السعودة") },
    { id: "bank_certificate", label: tr("شهادة بنكية") },
    { id: "qiwa", label: tr("قوى — رخصة عمل وتوثيق عقود") },
    { id: "medical_insurance", label: tr("تأمين طبي") },
    { id: "contract", label: tr("عقد") },
    { id: "other", label: tr("أخرى") }
  ];

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleDateChange = (name: string, date: Date | undefined) => {
    if (date) {
      setFormData((prev) => ({
        ...prev,
        [name]: format(date, "yyyy-MM-dd")
      }));
    }
  };
  
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setUploadedFile(e.target.files[0]);
    }
  };
  
  const removeUploadedFile = () => {
    setUploadedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const uploadFile = async (file: File): Promise<string | null> => {
    try {
      setUploading(true);
      
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("لا شركة حالية محددة؛ لا يُرفع مستند بلا شركة"));
      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
      // مسار خاص يبدأ بالشركة؛ يُحفظ المسار لا رابط عام، والفتح برابط موقّع
      const filePath = `${companyId}/documents/${fileName}`;
      
      const { data, error } = await supabase.storage
        .from('documents')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });
        
      if (error) {
        throw error;
      }
      return filePath; // مسار خاص لا رابط عام؛ الفتح برابط موقّع قصير
    } catch (error) {
      console.error('Error uploading file:', error);
      toast({
        variant: "destructive",
        title: tr("خطأ في رفع الملف"),
        description: tr("حدث خطأ أثناء رفع الملف، يرجى المحاولة مرة أخرى.")
      });
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      // تحقق من صحة البيانات المدخلة
      if (!formData.title || !formData.type || !formData.issue_date || !formData.expiry_date) {
        toast({
          variant: "destructive",
          title: tr("خطأ في البيانات"),
          description: tr("يرجى ملء جميع الحقول المطلوبة")
        });
        return;
      }

      let document_url = formData.document_url;
      
      // رفع الملف إذا كان موجوداً
      if (uploadedFile) {
        document_url = await uploadFile(uploadedFile);
        if (!document_url) {
          setIsSubmitting(false);
          return;
        }
      }

      // تحويل البيانات إلى الصيغة المناسبة للتخزين
      const documentToSave = {
        company_id: await fetchCurrentCompanyId(),
        title: formData.title,
        type: formData.type,
        number: formData.number,
        issue_date: formData.issue_date,
        expiry_date: formData.expiry_date,
        reminder_days: formData.reminder_days,
        document_url: document_url,
        status: "active", // الحالة الافتراضية للمستندات الجديدة
        metadata: {
          notes: formData.notes
        } as Json
      };

      if (!documentToSave.company_id) throw new Error(tr("لا شركة حالية محددة؛ لا يُحفظ مستند بلا شركة"));
      const { data: inserted, error } = await supabase.from("company_documents")
        .insert(documentToSave as never).select("id");
      if (error || !inserted?.length) {
        // لا نجاح كاذب ولا ملف يتيم: احذف المرفوع إن فشل الحفظ
        if (uploadedFile && document_url) {
          await supabase.storage.from('documents').remove([document_url]);
        }
        throw error ?? new Error(tr("لم يتأثر أي سجل؛ لم يُحفظ المستند"));
      }

      toast({
        title: tr("تم إضافة المستند بنجاح"),
        description: tr("تم حفظ المستند في قاعدة البيانات")
      });

      // إعادة تعيين النموذج
      setFormData({
        title: "",
        type: "commercial_registration",
        number: "",
        issue_date: format(new Date(), "yyyy-MM-dd"),
        expiry_date: format(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), "yyyy-MM-dd"),
        reminder_days: [30, 14, 7],
        status: "active",
        notes: ""
      });
      
      setUploadedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      // استدعاء دالة النجاح إذا تم توفيرها
      if (onSuccess) {
        onSuccess();
      }
    } catch (error) {
      console.error("Error saving document:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ"),
        description: tr("حدث خطأ أثناء حفظ المستند")
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center mb-6">
          <FilePlus className="h-5 w-5 ms-2" />
          <h2 className="text-lg font-semibold">{tr("إضافة مستند جديد")}</h2>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4">
            <div>
              <Label htmlFor="title">{tr("عنوان المستند")}</Label>
              <Input
                id="title"
                name="title"
                value={formData.title}
                onChange={handleInputChange}
                placeholder={tr("أدخل عنوان المستند")}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="type">{tr("نوع المستند")}</Label>
              <Select
                value={formData.type}
                onValueChange={(value) => handleSelectChange("type", value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr("اختر نوع المستند")} />
                </SelectTrigger>
                <SelectContent>
                  {documentTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="number">{tr("رقم المستند")}</Label>
              <Input
                id="number"
                name="number"
                value={formData.number}
                onChange={handleInputChange}
                placeholder={tr("أدخل رقم المستند")}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="issue_date">{tr("تاريخ الإصدار")}</Label>
              <DatePicker
                selected={formData.issue_date ? parseISO(formData.issue_date) : undefined}
                onSelect={(date) => handleDateChange("issue_date", date)}
                className="w-full"
                placeholder={tr("اختر تاريخ الإصدار")}
              />
            </div>
            <div>
              <Label htmlFor="expiry_date">{tr("تاريخ الانتهاء")}</Label>
              <DatePicker
                selected={formData.expiry_date ? parseISO(formData.expiry_date) : undefined}
                onSelect={(date) => handleDateChange("expiry_date", date)}
                className="w-full"
                placeholder={tr("اختر تاريخ الانتهاء")}
              />
            </div>
          </div>
          
          <div>
            <Label htmlFor="document_file">{tr("ملف المستند")}</Label>
            <div className="mt-1">
              {uploadedFile ? (
                <div className="flex items-center p-2 border rounded-md bg-muted/20">
                  <FileText className="h-5 w-5 ms-2 text-primary" />
                  <span className="text-sm flex-1">{uploadedFile.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={removeUploadedFile}
                    className="h-8 w-8 p-0"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-center">
                  <Input
                    ref={fileInputRef}
                    id="document_file"
                    type="file"
                    onChange={handleFileChange}
                    className="flex-1"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    className="ms-2"
                  >
                    <Upload className="h-4 w-4 me-2" />
                    {' '}{tr("اختيار ملف")}{' '}</Button>
                </div>
              )}
              <p className="text-xs text-muted-foreground mt-1">
                {' '}{tr("يمكن رفع الملفات بصيغة PDF, Word, Excel, JPG, PNG")}{' '}</p>
            </div>
          </div>
          
          <div>
            <Label htmlFor="notes">{tr("ملاحظات")}</Label>
            <Textarea
              id="notes"
              name="notes"
              value={formData.notes || ""}
              onChange={handleInputChange}
              placeholder={tr("أضف ملاحظات إضافية حول المستند")}
              rows={3}
            />
          </div>

          <Alert className="bg-blue-50 text-blue-800 border-blue-200">
            <AlertDescription>
              {' '}{tr("سيتم إشعارك عند اقتراب موعد انتهاء المستند بـ")}{' '}{formData.reminder_days.join(", ")} {' '}{tr("يوم.")}{' '}</AlertDescription>
          </Alert>
        </div>
      </div>

      <div className="flex justify-end pt-4">
        <Button 
          type="submit" 
          disabled={isSubmitting || uploading} 
          className="gap-2"
        >
          <Save className="h-4 w-4" />
          {isSubmitting || uploading ? tr("جارٍ الحفظ...") : tr("حفظ المستند")}
        </Button>
      </div>
    </form>
  );
}
