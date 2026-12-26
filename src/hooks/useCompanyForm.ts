import { t as tr, currentLocale } from '../i18n';

import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import type { Address, CompanyInfo, JsonValue } from "@/types/database";
import useAutoSave from "@/hooks/useAutoSave";

export const useCompanyForm = () => {
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  
  const { formData, setFormData, isLoading: autoSaveLoading, lastSaved } = useAutoSave<CompanyInfo>({
    formType: 'company_info',
    initialData: companyInfo,
    debounceMs: 2000
  });

  // جلب معلومات الشركة
  useEffect(() => {
    const fetchCompanyInfo = async () => {
      try {
        setLoading(true);
        
        const { data, error } = await supabase
          .from('companies' as never)
          .select('*')
          .limit(1)
          .maybeSingle();
        
        if (error) {
          throw error;
        }
        
        if (data) {
          const row = data as unknown as Record<string, unknown>;
          const addr = (row.address && typeof row.address === 'object' ? row.address : {}) as Record<string, string>;
          const contact = (row.contact && typeof row.contact === 'object' ? row.contact : {}) as Record<string, string>;
          const formattedData: CompanyInfo = {
            id: String(row.id ?? ""),
            company_name: String(row.name ?? ""),
            company_type: "", establishment_date: "",
            commercial_registration: String(row.cr_number ?? ""),
            unified_national_number: "", social_insurance_number: "", hrsd_number: "",
            bank_name: "", bank_iban: "", nitaqat_activity: "", economic_activity: "",
            tax_number: String(row.tax_number ?? ""),
            address: { street: addr.street ?? "", city: addr.city ?? "", postal_code: addr.postal_code ?? "", district: addr.district ?? "", building: addr.building ?? "" },
            metadata: { email: contact.email ?? "", phone: contact.phone ?? "", website: contact.website ?? "" },
            license_expiry_date: "",
            created_at: String(row.created_at ?? ""),
          };
          setCompanyInfo(formattedData);
          setFormData(formattedData);
        }
      } catch (error) {
        console.error("Error fetching company info:", error);
        toast({
          variant: "destructive",
          title: tr("خطأ في جلب بيانات الشركة"),
          description: tr("حدث خطأ أثناء محاولة جلب بيانات الشركة")
        });
      } finally {
        setLoading(false);
      }
    };
    
    fetchCompanyInfo();
  }, [toast]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    
    if (name.startsWith('address.')) {
      const addressField = name.split('.')[1];
      setFormData(prev => ({
        ...prev,
        address: {
          ...(typeof prev.address === "object" ? prev.address : {}),
          [addressField]: value
        }
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleLogoChange = (logoUrl: string | null) => {
    setFormData(prev => ({
      ...prev,
      metadata: {
        ...(prev.metadata || {}),
        logo_url: logoUrl
      }
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      setSaving(true);
      
      // الحفظ في companies بالأعمدة الموجودة فقط (name/tax_number/cr_number/address/contact)
      const addr = (typeof formData.address === "object" && formData.address ? formData.address : {}) as Record<string, unknown>;
      const meta = (formData.metadata ?? {}) as Record<string, unknown>;
      const formDataToSave = {
        name: formData.company_name,
        tax_number: formData.tax_number || null,
        cr_number: formData.commercial_registration || null,
        address: { city: addr.city ?? "", district: addr.district ?? "", street: addr.street ?? "", building: addr.building ?? "", country: "السعودية" },
        contact: { email: meta.email ?? "", phone: meta.phone ?? "", website: meta.website ?? "" },
      };
      let result;
      if (companyInfo?.id) {
        result = await supabase.from('companies' as never).update(formDataToSave as never).eq('id', companyInfo.id);
      } else {
        result = await supabase.from('companies' as never).insert([formDataToSave] as never);
      }
      const { error } = result;
      
      if (error) throw error;
      
      toast({
        title: tr("تم الحفظ بنجاح"),
        description: tr("تم حفظ معلومات الشركة بنجاح")
      });
    } catch (error) {
      console.error("Error saving company info:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ في حفظ البيانات"),
        description: tr("حدث خطأ أثناء محاولة حفظ معلومات الشركة")
      });
    } finally {
      setSaving(false);
    }
  };

  return {
    formData,
    loading,
    saving,
    autoSaveLoading,
    lastSaved,
    handleInputChange,
    handleSelectChange,
    handleLogoChange,
    handleSubmit
  };
};
