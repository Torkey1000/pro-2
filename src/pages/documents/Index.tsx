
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
      <div className="space-y-6">
        <PageHeader title="المستندات والتراخيص" description="إدارة مستندات الشركة وتراخيصها وتواريخ انتهائها" action={<Button onClick={() => setActiveTab("add")}>
            <Plus className="mr-2 h-4 w-4" /> إضافة مستند
          </Button>} />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-1">
            <TabsTrigger value="list" className="flex-1">
              <FileText className="h-4 w-4 mr-2" />
              قائمة المستندات
            </TabsTrigger>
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
