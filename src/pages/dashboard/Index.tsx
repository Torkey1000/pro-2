import { t as tr, currentLocale } from '../../i18n';
import { useQuery } from "@tanstack/react-query";
import CompanyInfoCard from "@/components/dashboard/CompanyInfoCard";
import { DashboardStats } from "@/components/dashboard/DashboardStats";
import { DashboardTabs } from "@/components/dashboard/DashboardTabs";
import { supabase } from "@/integrations/supabase/client";
import { Users, FileText, FolderKanban, UserSquare2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import {
  financialSummaryFromLedger,
  type Account,
  type JournalEntry,
  type JournalLine,
} from "@/components/accounting/ledger/calc";

/* جداول الدفاتر ليست في الأنواع المولدة بعد. */
type LooseClient = {
  from: (table: string) => {
    select: (cols: string) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
};
const db = supabase as unknown as LooseClient;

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
      title: tr("عدد الموظفين"),
      value: value(counts?.employees),
      change: tr("إجمالي مسجل"),
      changeType: "neutral",
      icon: <Users className="text-primary" />,
    },
    {
      title: tr("المشاريع"),
      value: value(counts?.projects),
      change: tr("إجمالي مسجل"),
      changeType: "neutral",
      icon: <FolderKanban className="text-primary" />,
    },
    {
      title: tr("العملاء"),
      value: value(counts?.clients),
      change: tr("إجمالي مسجل"),
      changeType: "neutral",
      icon: <UserSquare2 className="text-primary" />,
    },
    {
      title: tr("المستندات"),
      value: value(counts?.documents),
      change: tr("إجمالي مسجل"),
      changeType: "neutral",
      icon: <FileText className="text-primary" />,
    },
  ];

  // مصدر الحقيقة المالي الوحيد: الدفاتر المزدوجة. لا قيود مرحَّلة = أصفار صادقة.
  const { data: financialData } = useQuery({
    queryKey: ["dashboard_ledger_financials"],
    queryFn: async () => {
      const [accounts, entries, lines] = await Promise.all([
        db.from("chart_of_accounts").select("*"),
        db.from("journal_entries_v2").select("*"),
        db.from("journal_lines").select("*"),
      ]);
      if (accounts.error || entries.error || lines.error) {
        return { total_income: 0, total_expenses: 0, net_profit: 0, profit_margin: 0 };
      }
      return financialSummaryFromLedger(
        (accounts.data as Account[]) ?? [],
        (entries.data as JournalEntry[]) ?? [],
        (lines.data as JournalLine[]) ?? [],
      );
    },
  });

  // مكوّن الرواتب يجلب بياناته الحقيقية بنفسه؛ هذه قيمة ابتدائية صفرية فقط.
  const salarySummary = {
    total_salaries: 0,
    payment_date: new Date().toISOString(),
    days_remaining: 0,
    employees_count: 0,
    status: "upcoming" as const,
  };

  return (
    <div className="space-y-6">
      <PageHeader title={tr("لوحة المعلومات")} description={tr("نظرة شاملة على الشركة ومؤشراتها")} />
      <DashboardStats stats={stats} />

      <div className="grid gap-4 md:grid-cols-12">
        <div className="min-w-0 md:col-span-3">
          <CompanyInfoCard />
        </div>

        <div className="min-w-0 md:col-span-9">
          <DashboardTabs financialData={financialData ?? { total_income: 0, total_expenses: 0, net_profit: 0, profit_margin: 0 }} salarySummary={salarySummary} />
        </div>
      </div>
    </div>
  );
}
