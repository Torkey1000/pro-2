import { t as tr, currentLocale } from '../../i18n';

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import { FolderKanban, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ProjectList from "@/components/projects/ProjectList";
import ProjectForm from "@/components/projects/ProjectForm";
import PageHeader from "@/components/PageHeader";

export default function ProjectsPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("list");

  return (
    <>
      <div className="space-y-4">
        <PageHeader title={tr("المشاريع")} description={tr("متابعة المشاريع وحالتها وميزانياتها")} action={<Button onClick={() => setActiveTab("new")} className="gap-2">
            <Plus className="h-4 w-4" />
            {' '}{tr("مشروع جديد")}{' '}</Button>} />

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="list">{tr("قائمة المشاريع")}</TabsTrigger>
                      </TabsList>
          <TabsContent value="list">
            <ProjectList />
          </TabsContent>
          <TabsContent value="new">
            <ProjectForm onSuccess={() => setActiveTab("list")} />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
