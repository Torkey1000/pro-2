import { t as tr, currentLocale } from '../../../i18n';

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { CapitalManagement } from "@/types/database";

interface CapitalUpdateData {
  amount: number;
  notes: string;
  transaction_type: string;
}

export function CapitalIncreaseDialog({ capitalData }: { capitalData: CapitalManagement }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [transactionType, setTransactionType] = useState<"increase" | "decrease">("increase");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const updateCapital = useMutation({
    mutationFn: async (data: CapitalUpdateData) => {
      // 1. إضافة سجل في جدول capital_history
      const { data: historyResult, error: historyError } = await supabase
        .from("capital_history")
        .insert([
          {
            company_id: await fetchCurrentCompanyId(),
            previous_capital: capitalData.total_capital,
            amount: data.amount,
            new_capital: 
              data.transaction_type === "increase" 
                ? capitalData.total_capital + data.amount 
                : capitalData.total_capital - data.amount,
            transaction_type: data.transaction_type,
            notes: data.notes,
            effective_date: new Date().toISOString().split("T")[0],
          },
        ])
        .select();

      if (historyError) throw historyError;

      // 2. تحديث السجل في جدول capital_management
      const newTotalCapital = 
        data.transaction_type === "increase" 
          ? capitalData.total_capital + data.amount 
          : capitalData.total_capital - data.amount;
          
      const newAvailableCapital = 
        data.transaction_type === "increase" 
          ? capitalData.available_capital + data.amount 
          : capitalData.available_capital - data.amount;

      const { data: updateResult, error: updateError } = await supabase
        .from("capital_management")
        .update({
          total_capital: newTotalCapital,
          available_capital: newAvailableCapital,
          last_updated: new Date().toISOString(),
        })
        .eq("fiscal_year", capitalData.fiscal_year)
        .select();

      if (updateError) throw updateError;

      return { historyResult, updateResult };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["capital_management"] });
      toast({
        title: transactionType === "increase" ? tr("تم زيادة رأس المال") : tr("تم تخفيض رأس المال"),
        description: tr("تم تحديث قيمة رأس المال بنجاح"),
      });
      setOpen(false);
      setAmount("");
      setNotes("");
    },
    onError: (error) => {
      console.error("Error updating capital:", error);
      toast({
        title: tr("خطأ في تحديث رأس المال"),
        description: tr("حدث خطأ أثناء محاولة تحديث رأس المال"),
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || Number(amount) <= 0) {
      toast({
        title: tr("خطأ في الإدخال"),
        description: tr("يرجى إدخال قيمة صحيحة أكبر من صفر"),
        variant: "destructive",
      });
      return;
    }

    updateCapital.mutate({
      amount: Number(amount),
      notes,
      transaction_type: transactionType,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full flex items-center justify-center gap-2">
          <Plus className="h-4 w-4" />
          <span>{tr("تحديث رأس المال")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{tr("تحديث رأس المال")}</DialogTitle>
          <DialogDescription>
            {' '}{tr("أدخل المبلغ المراد")}{' '}{transactionType === "increase" ? tr("إضافته إلى") : tr("خصمه من")} {' '}{tr("رأس المال.")}{' '}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex gap-4">
            <Button
              type="button"
              variant={transactionType === "increase" ? "default" : "outline"}
              className="flex-1"
              onClick={() => setTransactionType("increase")}
            >
              {' '}{tr("زيادة")}{' '}</Button>
            <Button
              type="button"
              variant={transactionType === "decrease" ? "default" : "outline"}
              className="flex-1"
              onClick={() => setTransactionType("decrease")}
            >
              {' '}{tr("تخفيض")}{' '}</Button>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">{tr("المبلغ")}</Label>
            <Input
              id="amount"
              type="number"
              placeholder={tr("أدخل المبلغ")}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">{tr("ملاحظات")}</Label>
            <Textarea
              id="notes"
              placeholder={tr("أدخل ملاحظات حول سبب التحديث")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={updateCapital.isPending}
          >
            {updateCapital.isPending
              ? tr("جاري التحديث...")
              : transactionType === "increase"
              ? tr("زيادة رأس المال")
              : tr("تخفيض رأس المال")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
