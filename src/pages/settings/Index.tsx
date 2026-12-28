import { t as tr, currentLocale } from '../../i18n';

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarClock, Calculator, LineChart, ClipboardList, Landmark, ShieldCheck } from "lucide-react";
import { TaskScheduler } from "@/components/settings/TaskScheduler";
import { LoanCalculator } from "@/components/settings/LoanCalculator";
import { BusinessPlanner } from "@/components/settings/BusinessPlanner";
import { ActivityLog } from "@/components/settings/ActivityLog";
import PageHeader from "@/components/PageHeader";
import IntegrationsCenter from "@/components/settings/IntegrationsCenter";
import DataProtection from "@/components/settings/DataProtection";
import { CompanyInfoForm } from "@/components/company/CompanyInfoForm";
import { Building2 } from "lucide-react";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState("company-profile");

  return (
    <div className="space-y-4">
      <PageHeader title={tr("الأدوات والإعدادات")} description={tr("أدوات مساعدة وسجل أنشطة النظام")} />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="company-profile" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <Building2 className="h-4 w-4 me-2" />{tr("ملف المنشأة")}</TabsTrigger>
          <TabsTrigger value="task-scheduler" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <CalendarClock className="h-4 w-4 me-2" />
            {' '}{tr("جدولة المهام")}{' '}</TabsTrigger>
          <TabsTrigger value="loan-calculator" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <Calculator className="h-4 w-4 me-2" />
            {' '}{tr("حاسبة القروض")}{' '}</TabsTrigger>
          <TabsTrigger value="business-planner" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <LineChart className="h-4 w-4 me-2" />
            {' '}{tr("مخطط الأعمال")}{' '}</TabsTrigger>
          <TabsTrigger value="integrations" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <Landmark className="h-4 w-4 me-2" />
            {' '}{tr("التكاملات الحكومية")}{' '}</TabsTrigger>
          <TabsTrigger value="data-protection" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <ShieldCheck className="h-4 w-4 me-2" />
            {' '}{tr("بياناتي واشتراكي")}{' '}</TabsTrigger>
          <TabsTrigger value="activity-log" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground py-2">
            <ClipboardList className="h-4 w-4 me-2" />
            {' '}{tr("سجل الأنشطة")}{' '}</TabsTrigger>
        </TabsList>

        <Card>
          <CardHeader>
            <CardTitle>
              {activeTab === "company-profile" && tr("ملف المنشأة")}
              {activeTab === "task-scheduler" && tr("جدولة المهام")}
              {activeTab === "loan-calculator" && tr("حاسبة القروض")}
              {activeTab === "business-planner" && tr("مخطط الأعمال")}
              {activeTab === "activity-log" && tr("سجل الأنشطة")}
              {activeTab === "integrations" && tr("مركز التكاملات الحكومية")}
              {activeTab === "data-protection" && tr("بياناتي واشتراكي")}
            </CardTitle>
            <CardDescription>
              {activeTab === "company-profile" && tr("بيانات المنشأة والسجل والنشاط والعنوان")}
              {activeTab === "task-scheduler" && tr("جدولة وإدارة المهام الدورية والتذكيرات")}
              {activeTab === "loan-calculator" && tr("حساب أقساط القروض والتمويلات")}
              {activeTab === "business-planner" && tr("تخطيط الأعمال ووضع الأهداف")}
              {activeTab === "activity-log" && tr("متابعة أنشطة النظام والمستخدمين")}
              {activeTab === "integrations" && tr("حالة الربط ومساره الرسمي لكل جهة")}
              {activeTab === "data-protection" && tr("تصدير البيانات وتنبيه انتهاء الاشتراك وطلب التجديد")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TabsContent value="company-profile" className="mt-0"><CompanyInfoForm /></TabsContent>
            <TabsContent value="task-scheduler" className="mt-0">
              <TaskScheduler />
            </TabsContent>
            <TabsContent value="loan-calculator" className="mt-0">
              <LoanCalculator />
            </TabsContent>
            <TabsContent value="business-planner" className="mt-0">
              <BusinessPlanner />
            </TabsContent>
            <TabsContent value="integrations" className="mt-0">
              <IntegrationsCenter />
            </TabsContent>
            <TabsContent value="data-protection" className="mt-0">
              <DataProtection />
            </TabsContent>
            <TabsContent value="activity-log" className="mt-0">
              <ActivityLog />
            </TabsContent>
          </CardContent>
        </Card>
      </Tabs>
    </div>
  );
}
