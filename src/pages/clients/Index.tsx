import { t as tr, currentLocale } from '../../i18n';

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { UserSquare2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ClientList from "@/components/clients/ClientList";
import ClientForm from "@/components/clients/ClientForm";
import PageHeader from "@/components/PageHeader";

export default function ClientsPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("list");

  return (
    <>
      <div className="space-y-6">
        <PageHeader title={tr("العملاء")} description={tr("قائمة العملاء وبيانات التواصل والفوترة")} action={<Button onClick={() => setActiveTab("new")} className="gap-2">
            <Plus className="h-4 w-4" />
            {' '}{tr("عميل جديد")}{' '}</Button>} />

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="list">{tr("قائمة العملاء")}</TabsTrigger>
                      </TabsList>
          <TabsContent value="list">
            <ClientList />
          </TabsContent>
          <TabsContent value="new">
            <ClientForm onSuccess={() => setActiveTab("list")} />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
