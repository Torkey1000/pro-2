import { t as tr, currentLocale } from '../../i18n';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FinancialSummary } from "@/components/dashboard/FinancialSummary";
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
      <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
        <TabsTrigger value="financial" className="flex items-center space-x-2 space-x-reverse">
          <BarChart4 className="h-4 w-4 me-2" />
          <span>{tr("الملخص المالي")}</span>
        </TabsTrigger>
        <TabsTrigger value="documents" className="flex items-center space-x-2 space-x-reverse">
          <FileText className="h-4 w-4 me-2" />
          <span>{tr("المستندات")}</span>
        </TabsTrigger>
        <TabsTrigger value="salaries" className="flex items-center space-x-2 space-x-reverse">
          <Wallet className="h-4 w-4 me-2" />
          <span>{tr("الرواتب")}</span>
        </TabsTrigger>
        <TabsTrigger value="performance" className="flex items-center space-x-2 space-x-reverse">
          <TrendingUp className="h-4 w-4 me-2" />
          <span>{tr("مؤشرات الأداء")}</span>
        </TabsTrigger>
        <TabsTrigger value="notifications" className="flex items-center space-x-2 space-x-reverse">
          <BellIcon className="h-4 w-4 me-2" />
          <span>{tr("الإشعارات")}</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="financial" className="space-y-4">
        <FinancialSummary data={financialData} />
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{tr("مصدر الأرقام")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              {' '}{tr("الإيرادات والمصروفات وصافي الربح محسوبة من القيود المرحَّلة في الدفاتر المزدوجة فقط.\n              عند غياب قيود مرحَّلة تظهر أصفار صادقة، ولا تُقرأ جداول مالية قديمة.")}{' '}</p>
          </CardContent>
        </Card>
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
            <CardTitle className="text-lg">{tr("مؤشرات الأداء")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              {' '}{tr("لا توجد مؤشرات أداء محسوبة من البيانات بعد. ستظهر هنا عند توفر بيانات مالية وتشغيلية كافية لحسابها.")}{' '}</p>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="notifications">
        <NotificationsList />
      </TabsContent>
    </Tabs>
  );
}
