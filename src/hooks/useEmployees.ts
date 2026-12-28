import { t as tr, currentLocale } from '../i18n';

import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import type { Database } from "@/integrations/supabase/types";
import { subscriptionLimitError } from "@/lib/subscriptionGuard";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";

type EmployeeRow = Database["public"]["Tables"]["employees"]["Row"];
type EmployeeInsert = Database["public"]["Tables"]["employees"]["Insert"];
type EmployeeUpdate = Database["public"]["Tables"]["employees"]["Update"];

export const useEmployees = () => {
  const [searchTerm, setSearchTerm] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // نفس مفتاح ["employees"] الذي يبطله نموذج الإضافة وبطاقة العدد،
  // فلا يبقى الجدول فارغاً بينما العدد 1 (كان جلباً محلياً لمرة واحدة).
  const { data, isLoading } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*");
      if (error) throw error;
      return (data ?? []) as EmployeeRow[];
    },
  });
  const employees = useMemo(() => data ?? [], [data]);
  const filteredEmployees = useMemo(() => {
    if (!searchTerm) return employees;
    const q = searchTerm.toLowerCase();
    return employees.filter(emp =>
      emp.name?.toLowerCase().includes(q) || emp.email?.toLowerCase().includes(q) ||
      emp.position?.toLowerCase().includes(q) || emp.department?.toLowerCase().includes(q) ||
      emp.identity_number?.toLowerCase().includes(q) || emp.nationality?.toLowerCase().includes(q));
  }, [employees, searchTerm]);
  const fetchEmployees = async () => { await queryClient.invalidateQueries({ queryKey: ["employees"] }); };

  const addEmployee = async (employeeData: EmployeeInsert) => {
    // حد خطة الاشتراك (مرحلة 12) يطبق في الواجهة قبل الإدراج.
    const limitError = await subscriptionLimitError("employees");
    if (limitError) {
      toast({ title: tr("حد الاشتراك"), description: tr(limitError), variant: "destructive" });
      return null;
    }
    try {
      const { data, error } = await supabase
        .from("employees")
        .insert([{ ...employeeData, company_id: await fetchCurrentCompanyId() }] as never)
        .select();
      
      if (error) throw error;
      
      toast({
        title: tr("تمت الإضافة بنجاح"),
        description: tr("تمت إضافة الموظف بنجاح"),
      });
      
      await fetchEmployees();
      return data;
    } catch (error) {
      console.error("Error adding employee:", error);
      toast({
        title: tr("خطأ في إضافة الموظف"),
        description: tr("حدث خطأ أثناء محاولة إضافة الموظف."),
        variant: "destructive",
      });
      return null;
    }
  };

  const updateEmployee = async (id: string, employeeData: EmployeeInsert) => {
    try {
      const { data, error } = await supabase
        .from("employees")
        .update(employeeData)
        .eq("id", id)
        .select();
      
      if (error) throw error;
      
      toast({
        title: tr("تم التحديث بنجاح"),
        description: tr("تم تحديث بيانات الموظف بنجاح"),
      });
      
      await fetchEmployees();
      return data;
    } catch (error) {
      console.error("Error updating employee:", error);
      toast({
        title: tr("خطأ في تحديث بيانات الموظف"),
        description: tr("حدث خطأ أثناء محاولة تحديث بيانات الموظف."),
        variant: "destructive",
      });
      return null;
    }
  };

  const deleteEmployee = async (id: string) => {
    try {
      const { error } = await supabase
        .from("employees")
        .delete()
        .eq("id", id);
      
      if (error) throw error;
      
      toast({
        title: tr("تم الحذف بنجاح"),
        description: tr("تم حذف الموظف بنجاح"),
      });
      
      await fetchEmployees();
      return true;
    } catch (error) {
      console.error("Error deleting employee:", error);
      toast({
        title: tr("خطأ في حذف الموظف"),
        description: tr("حدث خطأ أثناء محاولة حذف الموظف."),
        variant: "destructive",
      });
      return false;
    }
  };

  return {
    employees,
    filteredEmployees,
    isLoading,
    searchTerm,
    setSearchTerm,
    fetchEmployees,
    addEmployee,
    updateEmployee,
    deleteEmployee
  };
};
