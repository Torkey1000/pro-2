import { t as tr, currentLocale } from '../i18n';

import { useState, useEffect, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';

interface UseAutoSaveProps<T> {
  formType: string;
  initialData?: T | null;
  debounceMs?: number;
}

const useAutoSave = <T extends object>({ 
  formType, 
  initialData, 
  debounceMs = 2000 
}: UseAutoSaveProps<T>) => {
  const [formData, setFormData] = useState<T>(initialData as T || {} as T);
  const [isLoading, setIsLoading] = useState(false);
  const [lastSaved, setLastSaved] = useState<string>('');
  const { toast } = useToast();

  const saveData = useCallback(async (): Promise<boolean> => {
    try {
      setIsLoading(true);
      
      // user_id عمود UUID مرتبط بالمستخدم؛ القيمة الوهمية القديمة كانت تُرفض دائماً.
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (!userId) return false;
      
      const { error } = await supabase
        .from('auto_saves')
        .upsert(
          {
            user_id: userId,
            form_type: formType,
            form_data: formData as unknown as Json,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id, form_type' }
        );
      
      if (error) throw error;
      
      // تحديث طابع الوقت للحفظ الأخير
      const now = new Date();
      setLastSaved(now.toLocaleTimeString(currentLocale()));
      
      return true;
    } catch (error) {
      console.error(tr("خطأ في حفظ بيانات النموذج:"), error);
      toast({
        title: tr("خطأ في حفظ البيانات"),
        description: tr("حدث خطأ أثناء محاولة حفظ البيانات تلقائيًا."),
        variant: 'destructive',
      });
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [formData, formType, toast]);

  useEffect(() => {
    // تأكد من وجود بيانات قبل محاولة الحفظ
    if (Object.keys(formData).length === 0) return;
    
    const timer = setTimeout(() => {
      saveData();
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [formData, debounceMs, saveData]);

  return {
    formData,
    setFormData,
    isLoading,
    saveData,
    lastSaved,
  };
};

export default useAutoSave;
