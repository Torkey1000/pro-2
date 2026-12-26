import { t as tr, currentLocale } from '../../../i18n';

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users2, Calculator, Sparkles } from "lucide-react";
import { EmployeeCostCalculator } from "@/components/hr/EmployeeCalculator";
import EmployeeList from "@/components/hr/EmployeeList";
import HRAutomation from "@/components/hr/automation/HRAutomation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

interface HRTabsContentProps {
  activeTab: string;
  setActiveTab: (value: string) => void;
}

export function HRTabsContent({
  activeTab,
  setActiveTab
}: HRTabsContentProps) {
  const queryClient = new QueryClient();

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
      <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
        <TabsTrigger value="list" className="flex-1">
          <Users2 className="h-4 w-4 ms-2" />
          {' '}{tr("قائمة الموظفين")}{' '}</TabsTrigger>
        <TabsTrigger value="calculator" className="flex-1">
          <Calculator className="h-4 w-4 ms-2" />
          {' '}{tr("حاسبة التكاليف")}{' '}</TabsTrigger>
        <TabsTrigger value="automation" className="flex-1">
          <Sparkles className="h-4 w-4 ms-2" />
          {' '}{tr("الأتمتة والإجازات")}{' '}</TabsTrigger>
      </TabsList>
      <TabsContent value="list" className="space-y-4">
        <QueryClientProvider client={queryClient}>
          <EmployeeList />
        </QueryClientProvider>
      </TabsContent>
      <TabsContent value="calculator">
        <EmployeeCostCalculator />
      </TabsContent>
      <TabsContent value="automation">
        <HRAutomation />
      </TabsContent>
    </Tabs>
  );
}
