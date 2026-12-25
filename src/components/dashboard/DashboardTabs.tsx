import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FinancialSummary } from "@/components/dashboard/FinancialSummary";
import { FinancialChart } from "@/components/dashboard/FinancialChart";
import { CashFlowChart } from "@/components/dashboard/CashFlowChart";
import { NotificationsList } from "@/components/dashboard/NotificationsList";
import { SalarySummary } from "@/components/dashboard/SalarySummary";
import { DocumentExpiryNotifications } from "@/components/dashboard/DocumentExpiryNotifications";
import {
  BarChart4,
  FileText,
  Wallet,
  BellIcon,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SalarySummary as SalarySummaryType, FinancialSummaryType } from "@/types/database";

interface DashboardTabsProps {
  financialData: FinancialSummaryType;
  salarySummary: SalarySummaryType;
}

export function DashboardTabs({ financialData, salarySummary }: DashboardTabsProps) {
  return (
    <Tabs defaultValue="financial" className="w-full">
      <TabsList className="mb-4">
        <TabsTrigger value="financial" className="flex items-center space-x-2 space-x-reverse">
          <BarChart4 className="h-4 w-4 ml-2" />
          <span>الملخص المالي</span>
        </TabsTrigger>
        <TabsTrigger value="documents" className="flex items-center space-x-2 space-x-reverse">
          <FileText className="h-4 w-4 ml-2" />
          <span>المستندات</span>
        </TabsTrigger>
        <TabsTrigger value="salaries" className="flex items-center space-x-2 space-x-reverse">
          <Wallet className="h-4 w-4 ml-2" />
          <span>الرواتب</span>
        </TabsTrigger>
        <TabsTrigger value="performance" className="flex items-center space-x-2 space-x-reverse">
          <TrendingUp className="h-4 w-4 ml-2" />
          <span>مؤشرات الأداء</span>
        </TabsTrigger>
        <TabsTrigger value="notifications" className="flex items-center space-x-2 space-x-reverse">
          <BellIcon className="h-4 w-4 ml-2" />
          <span>الإشعارات</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="financial" className="space-y-4">
        <FinancialSummary data={financialData} />
        <div className="grid gap-4 md:grid-cols-2">
          <FinancialChart />
          <CashFlowChart />
        </div>
      </TabsContent>

      <TabsContent value="documents">
        <DocumentExpiryNotifications />
      </TabsContent>

      <TabsContent value="salaries">
        <SalarySummary data={salarySummary} />
      </TabsContent>

      <TabsContent value="performance" className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">مؤشرات الأداء</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              لا توجد مؤشرات أداء محسوبة من البيانات بعد. ستظهر هنا عند توفر بيانات مالية وتشغيلية كافية لحسابها.
            </p>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="notifications">
        <NotificationsList />
      </TabsContent>
    </Tabs>
  );
}
