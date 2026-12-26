import { t as tr, currentLocale } from '../i18n';
import { supabase } from "@/integrations/supabase/client";

// إعادة تصدير العميل الموحد للحفاظ على الاستيرادات القديمة.
export { supabase };

type DatabaseErrorLike = {
  message?: string;
  details?: string;
};

// إضافة وظائف مساعدة للتعامل مع قاعدة البيانات
export const handleDatabaseError = (error: DatabaseErrorLike) => {
  console.error('Database Error:', error);
  let errorMessage = tr("حدث خطأ في قاعدة البيانات");

  if (error.message) {
    errorMessage = error.message;
  } else if (error.details) {
    errorMessage = error.details;
  }

  return errorMessage;
};

// التحقق من صحة البيانات قبل الإرسال
export const validateData = (data: Record<string, unknown>, requiredFields: string[]) => {
  const errors: string[] = [];

  for (const field of requiredFields) {
    const value = data[field];
    if (!value || String(value).trim() === '') {
      errors.push(tr("الحقل {0} مطلوب", field));
    }
  }

  return errors;
};

// إنشاء دالة لإضافة خصائص للملف المرفق
export const addAttachmentMetadata = <T extends object>(
  journalEntry: T,
  attachmentUrl?: string,
) => {
  if (attachmentUrl) {
    return {
      ...journalEntry,
      attachment_url: attachmentUrl,
    };
  }
  return journalEntry;
};
