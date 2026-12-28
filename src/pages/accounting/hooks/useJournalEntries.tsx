import { t as tr, currentLocale } from '../../../i18n';

import { useState, useEffect, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import type { JournalEntry } from "@/types/database";

export const useJournalEntries = () => {
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const { toast } = useToast();

  const fetchJournalEntries = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      const { data, error } = await supabase
        .from("journal_entries")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setJournalEntries(data || []);
    } catch (err) {
      console.error(tr("خطأ في جلب القيود:"), err);
      setError(err instanceof Error ? err : new Error(tr("حدث خطأ غير معروف")));
      toast({
        variant: "destructive",
        title: tr("خطأ"),
        description: tr("فشل في جلب البيانات. تحقق من الاتصال بالإنترنت"),
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  const handleDeleteEntry = async (id: string) => {
    try {
      const { error } = await supabase
        .from("journal_entries")
        .delete()
        .eq("id", id);

      if (error) throw error;

      toast({ title: tr("تم الحذف"), description: tr("تم حذف القيد بنجاح") });
      setJournalEntries(journalEntries.filter(entry => entry.id !== id));
    } catch (err) {
      console.error(tr("خطأ في الحذف:"), err);
      toast({
        variant: "destructive",
        title: tr("فشل في الحذف"),
        description: tr("حدث خطأ أثناء محاولة الحذف"),
      });
    }
  };

  const addJournalEntry = async (entry: Partial<JournalEntry>) => {
    try {
      // تأكد من وجود الحقول المطلوبة
      if (!entry.description || !entry.entry_date) {
        throw new Error(tr("الوصف والتاريخ مطلوبان"));
      }
      
      const entryToAdd = {
        company_id: await fetchCurrentCompanyId(),
        description: entry.description,
        entry_date: entry.entry_date,
        entry_name: entry.entry_name,
        amount: entry.amount,
        entry_type: entry.entry_type || 'income',
        financial_statement_section: entry.financial_statement_section,
        total_debit: entry.total_debit || 0,
        total_credit: entry.total_credit || 0,
      };
      
      const { data, error } = await supabase
        .from("journal_entries")
        .insert(entryToAdd as never)
        .select();

      if (error) throw error;
      
      if (data && data.length > 0) {
        setJournalEntries([data[0] as JournalEntry, ...journalEntries]);
        return data[0] as JournalEntry;
      }
      
      return null;
    } catch (err) {
      console.error(tr("خطأ في إضافة قيد:"), err);
      toast({
        variant: "destructive",
        title: tr("فشل في الإضافة"),
        description: tr("حدث خطأ أثناء محاولة إضافة قيد جديد"),
      });
      throw err;
    }
  };

  const updateJournalEntry = async (id: string, updates: Partial<JournalEntry>) => {
    try {
      // تأكد من أن التحديثات تحتوي على الحقول المطلوبة إذا كانت متضمنة
      if (updates.description === "") {
        throw new Error(tr("لا يمكن أن يكون الوصف فارغًا"));
      }
      
      if (updates.entry_date === "") {
        throw new Error(tr("التاريخ مطلوب"));
      }
      
      // إنشاء كائن التحديث مع فقط الحقول المتوفرة
      const updateData: Partial<JournalEntry> = {};
      
      if (updates.description !== undefined) updateData.description = updates.description;
      if (updates.entry_date !== undefined) updateData.entry_date = updates.entry_date;
      if (updates.entry_name !== undefined) updateData.entry_name = updates.entry_name;
      if (updates.amount !== undefined) updateData.amount = updates.amount;
      if (updates.entry_type !== undefined) updateData.entry_type = updates.entry_type;
      if (updates.financial_statement_section !== undefined) updateData.financial_statement_section = updates.financial_statement_section;
      if (updates.total_debit !== undefined) updateData.total_debit = updates.total_debit;
      if (updates.total_credit !== undefined) updateData.total_credit = updates.total_credit;
      
      const { data, error } = await supabase
        .from("journal_entries")
        .update(updateData)
        .eq("id", id)
        .select();

      if (error) throw error;
      
      if (data && data.length > 0) {
        setJournalEntries(
          journalEntries.map(entry => 
            entry.id === id ? { ...entry, ...data[0] } as JournalEntry : entry
          )
        );
        return data[0] as JournalEntry;
      }
      
      return null;
    } catch (err) {
      console.error(tr("خطأ في تحديث قيد:"), err);
      toast({
        variant: "destructive",
        title: tr("فشل في التحديث"),
        description: tr("حدث خطأ أثناء محاولة تحديث القيد"),
      });
      throw err;
    }
  };

  useEffect(() => {
    fetchJournalEntries();
  }, [fetchJournalEntries]);

  return {
    journalEntries,
    isLoading,
    error,
    fetchJournalEntries,
    handleDeleteEntry,
    addJournalEntry,
    updateJournalEntry,
  };
};
