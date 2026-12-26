import { t as tr, currentLocale } from '../../i18n';

import React, { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import DocumentsList from "@/components/documents/DocumentsList";
import DocumentForm from "@/components/documents/DocumentForm";
import { Button } from "@/components/ui/button";
import { FileText, Plus } from "lucide-react";
import PageHeader from "@/components/PageHeader";

export default function DocumentsPage() {
  const [activeTab, setActiveTab] = useState("list");

  return (
    <>
      <div className="space-y-4">
        <PageHeader title={tr("المستندات والتراخيص")} description={tr("إدارة مستندات الشركة وتراخيصها وتواريخ انتهائها")} action={<Button onClick={() => setActiveTab("add")}>
            <Plus className="ms-2 h-4 w-4" /> {' '}{tr("إضافة مستند")}{' '}</Button>} />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="list" className="flex-1">
              <FileText className="h-4 w-4 ms-2" />
              {' '}{tr("قائمة المستندات")}{' '}</TabsTrigger>
                      </TabsList>

          <TabsContent value="list">
            <DocumentsList />
          </TabsContent>

          <TabsContent value="add">
            <DocumentForm onSuccess={() => setActiveTab("list")} />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
