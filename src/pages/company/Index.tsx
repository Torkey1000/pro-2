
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
      <div className="space-y-6">
        <PageHeader title="بيانات الشركة" description="إدارة معلومات وبيانات الشركة الأساسية" />

        <Tabs defaultValue="info" className="space-y-6">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="info">
              <Building className="h-4 w-4 mr-2" />
              معلومات الشركة
            </TabsTrigger>
            <TabsTrigger value="documents">
              <FileText className="h-4 w-4 mr-2" />
              المستندات والتراخيص
            </TabsTrigger>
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
