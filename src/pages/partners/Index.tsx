import { t as tr, currentLocale } from '../../i18n';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Users2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PartnersList } from "@/components/partners/PartnersList";
import PartnerForm from "@/components/partners/PartnerForm";
import CapitalInfo from "@/components/partners/capital/CapitalInfo";
import OwnershipLedger from "@/components/partners/ownership/OwnershipLedger";
import InternalPartners from "@/components/partners/InternalPartners";
import PageHeader from "@/components/PageHeader";
import { db } from "@/lib/ops";
import { fetchCurrentCompany } from "@/lib/currentCompany";

export default function PartnersPage() {
  const { toast } = useToast();
  const { id: editId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(
    editId ? "edit" : location.pathname.endsWith("/add") ? "new" : "list");
  useEffect(() => {
    setActiveTab(editId ? "edit" : location.pathname.endsWith("/add") ? "new" : "list");
  }, [editId, location.pathname]);

  return (
    <>
      <div className="space-y-4">
        <PageHeader title={tr("الشركاء والحصص")} description={tr("سجل الحصص والأحداث وبيانات الشركاء")} action={<Button onClick={() => setActiveTab("new")} className="gap-2">
            <Plus className="h-4 w-4" />
            {' '}{tr("شريك جديد")}{' '}</Button>} />

        <Button variant="outline" onClick={async () => { const c = await fetchCurrentCompany(); if (!c) return; const skipped = { ...((c.onboarding_skipped as Record<string, unknown>) ?? {}), partners: true }; const r = await db.from("companies").update({ onboarding_skipped: skipped }).eq("id", String(c.id)); toast({ title: r.error ? r.error.message : tr("سُجل: لا يوجد شركاء — اكتملت خطوة الشركاء"), variant: r.error ? "destructive" : undefined }); }}>{tr("لا يوجد شركاء — تخطَّ الخطوة")}</Button>
        <CapitalInfo />

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="list">{tr("قائمة الشركاء")}</TabsTrigger>
                        <TabsTrigger value="ledger">{tr("سجل الحصص")}</TabsTrigger>
            <TabsTrigger value="internal">{tr("شركاء داخليون / اتفاقيون")}</TabsTrigger>
          </TabsList>

          <TabsContent value="list">
            <PartnersList />
          </TabsContent>

          <TabsContent value="ledger">
            <OwnershipLedger />
          </TabsContent>

          <TabsContent value="internal">
            <InternalPartners />
          </TabsContent>

          <TabsContent value="new">
            <PartnerForm onSuccess={() => navigate("/partners")} />
          </TabsContent>

          <TabsContent value="edit">
            {editId ? <PartnerForm partnerId={editId} onSuccess={() => navigate("/partners")} /> : null}
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
