import { useQuery } from "@tanstack/react-query";
import CompanyInfoCard from "@/components/dashboard/CompanyInfoCard";
import { DashboardStats } from "@/components/dashboard/DashboardStats";
import { DashboardTabs } from "@/components/dashboard/DashboardTabs";
import { supabase } from "@/integrations/supabase/client";
import { Users, FileText, FolderKanban, UserSquare2 } from "lucide-react";

/** عدّ حقيقي لصفوف جدول، دون جلب البيانات نفسها. */
async function countRows(table: "employees" | "projects" | "clients" | "company_documents") {
  const { count, error } = await supabase
    .from(table)
    .select("*", { count: "exact", head: true });
  if (error) return 0;
  return count ?? 0;
}

export default function DashboardPage() {
  const { data: counts, isLoading } = useQuery({
    queryKey: ["dashboard_counts"],
    queryFn: async () => {
      const [employees, projects, clients, documents] = await Promise.all([
        countRows("employees"),
        countRows("projects"),
        countRows("clients"),
        countRows("company_documents"),
      ]);
      return { employees, projects, clients, documents };
    },
  });

  const value = (n: number | undefined) => (isLoading ? "…" : String(n ?? 0));
  const stats = [
    {
      title: "عدد الموظفين",
      value: value(counts?.employees),
      change: "من قاعدة البيانات",
      changeType: "neutral",
      icon: <Users className="text-green-500" />,
    },
    {
      title: "المشاريع",
      value: value(counts?.projects),
      change: "من قاعدة البيانات",
      changeType: "neutral",
      icon: <FolderKanban className="text-blue-500" />,
    },
    {
      title: "العملاء",
      value: value(counts?.clients),
      change: "من قاعدة البيانات",
      changeType: "neutral",
      icon: <UserSquare2 className="text-purple-500" />,
    },
    {
      title: "المستندات",
      value: value(counts?.documents),
      change: "من قاعدة البيانات",
      changeType: "neutral",
      icon: <FileText className="text-amber-500" />,
    },
  ];

  // لا ملخص مالي محسوباً بعد من جدول financials (دلالة حقل type غير موثقة)،
  // فتُعرض أصفار صادقة بدل أرقام تجريبية.
  const financialData = {
    total_income: 0,
    total_expenses: 0,
    net_profit: 0,
    profit_margin: 0,
  };

  // مكوّن الرواتب يجلب بياناته الحقيقية بنفسه؛ هذه قيمة ابتدائية صفرية فقط.
  const salarySummary = {
    total_salaries: 0,
    payment_date: new Date().toISOString(),
    days_remaining: 0,
    employees_count: 0,
    status: "upcoming" as const,
  };

  return (
    <div className="space-y-6 p-4 sm:p-6 md:p-8">
      <DashboardStats stats={stats} />

      <div className="grid gap-4 md:grid-cols-12">
        <div className="md:col-span-3">
          <CompanyInfoCard />
        </div>

        <div className="md:col-span-9">
          <DashboardTabs financialData={financialData} salarySummary={salarySummary} />
        </div>
      </div>
    </div>
  );
}
