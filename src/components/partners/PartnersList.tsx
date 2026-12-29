import { t as tr, currentLocale } from '../../i18n';

import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Partner } from "@/types/database";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { transformPartnerData } from "./utils";
import { PartnersCapitalInfo } from "./PartnersCapitalInfo";
import { PartnersTable } from "./PartnersTable";
import { DocumentUploadDialog } from "./DocumentUploadDialog";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";

export function PartnersList() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCapital, setTotalCapital] = useState(0);
  const [partnerToDelete, setPartnerToDelete] = useState<string | null>(null);
  const [showDocumentUpload, setShowDocumentUpload] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    fetchPartners();
  }, []);

  const fetchPartners = async () => {
    try {
      setLoading(true);
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) { setPartners([]); setTotalCapital(0); return; }
      const { data, error } = await (supabase as unknown as {
        from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) =>
          { order: (c: string, o: { ascending: boolean }) =>
            Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> } } };
      }).from('company_partners').select('*').eq('company_id', companyId)
        .order('name', { ascending: true });
      
      if (error) throw error;
      
      if (data) {
        // Transform the data properly
        const partnersData: Partner[] = data.map((item) => transformPartnerData(item as never));
        
        setPartners(partnersData);
        
        const total = partnersData.reduce((sum, partner) => sum + (partner.capital_amount || 0), 0);
        setTotalCapital(total);
      }
    } catch (error) {
      console.error("Error fetching partners:", error);
      toast({
        title: tr("خطأ في جلب بيانات الشركاء"),
        description: tr("حدث خطأ أثناء محاولة جلب بيانات الشركاء"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePartner = async () => {
    if (!partnerToDelete) return;
    
    try {
      type PartnerDeleteClient = {
        from: (table: string) => {
          delete: () => {
            eq: (column: string, value: string) => {
              eq: (column: string, value: string) => Promise<{
                error: { message: string } | null;
              }>;
            };
          };
        };
      };
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("تعذر تحديد الشركة الحالية"));
      const { error } = await (supabase as unknown as PartnerDeleteClient)
        .from('company_partners')
        .delete()
        .eq('id', partnerToDelete)
        .eq('company_id', companyId);
      
      if (error) throw error;
      
      toast({
        title: tr("تم حذف الشريك بنجاح"),
        description: tr("تم حذف بيانات الشريك من النظام"),
      });
      
      fetchPartners();
    } catch (error) {
      console.error("Error deleting partner:", error);
      toast({
        title: tr("خطأ في حذف الشريك"),
        description: tr("حدث خطأ أثناء محاولة حذف بيانات الشريك"),
        variant: "destructive",
      });
    } finally {
      setPartnerToDelete(null);
    }
  };

  const handleUploadDocument = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    setShowDocumentUpload(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-bold">{tr("الشركاء والمساهمين")}</h2>
        <Button onClick={() => navigate("/partners/add")}>
          <Plus className="ms-2 h-4 w-4" /> {' '}{tr("إضافة شريك")}{' '}</Button>
      </div>

      <PartnersCapitalInfo totalCapital={totalCapital} partnersCount={partners.length} />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{tr("قائمة الشركاء")}</CardTitle>
        </CardHeader>
        <CardContent>
          <PartnersTable 
            partners={partners} 
            loading={loading} 
            onDelete={setPartnerToDelete} 
            onUploadDocument={handleUploadDocument} 
          />
        </CardContent>
      </Card>

      <AlertDialog open={!!partnerToDelete} onOpenChange={() => setPartnerToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("هل أنت متأكد من حذف هذا الشريك؟")}</AlertDialogTitle>
            <AlertDialogDescription>
              {' '}{tr("سيتم حذف جميع بيانات الشريك بشكل نهائي. هذا الإجراء لا يمكن التراجع عنه.")}{' '}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("إلغاء")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeletePartner} className="bg-red-600 hover:bg-red-700">
              {' '}{tr("حذف")}{' '}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DocumentUploadDialog 
        isOpen={showDocumentUpload} 
        partnerId={selectedPartnerId} 
        onClose={() => setShowDocumentUpload(false)}
        onSuccess={() => {
          setShowDocumentUpload(false);
          fetchPartners();
        }}
      />
    </div>
  );
}
