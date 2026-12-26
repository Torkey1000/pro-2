import { t as tr, currentLocale } from '../../i18n';

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CompanyInfoForm } from "@/components/company/CompanyInfoForm";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building, FileText, Settings } from "lucide-react";
import DocumentsList from "@/components/documents/DocumentsList";
import PageHeader from "@/components/PageHeader";

export default function CompanyPage() {
  return (
    <>
      <div className="space-y-4">
        <PageHeader title={tr("بيانات الشركة")} description={tr("إدارة معلومات وبيانات الشركة الأساسية")} />

        <Tabs defaultValue="info" className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="info">
              <Building className="h-4 w-4 ms-2" />
              {' '}{tr("معلومات الشركة")}{' '}</TabsTrigger>
            <TabsTrigger value="documents">
              <FileText className="h-4 w-4 ms-2" />
              {' '}{tr("المستندات والتراخيص")}{' '}</TabsTrigger>
          </TabsList>

          <TabsContent value="info">
            <CompanyInfoForm />
          </TabsContent>

          <TabsContent value="documents">
            <DocumentsList />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
