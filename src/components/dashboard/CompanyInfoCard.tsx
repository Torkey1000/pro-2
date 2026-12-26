import { t as tr, currentLocale } from '../../i18n';

import React, { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { CompanyInfoRecord, Address } from "@/types/database";

/**
 * بطاقة معلومات الشركة: تجلب صف companies الوحيد (مصدر الحقيقة). company_Info القديم فارغ بعد المسح فكانت البطاقة تقول لا توجد بيانات.
 * (كان الاستعلام يبحث عن id='1' بينما العمود UUID فيفشل دائماً بـ400.)
 * غياب السجل حالة فارغة نظيفة، لا خطأ.
 */
const CompanyInfoCard: React.FC = () => {
  const [company, setCompany] = useState<CompanyInfoRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchCompanyInfo() {
      try {
        setLoading(true);
        
        const { data, error } = await supabase
          .from('companies' as never)
          .select('*')
          .limit(1)
          .maybeSingle();

        if (error) {
          setCompany(null);
          return;
        }

        if (data) {
          const row = data as unknown as Record<string, unknown>;
          const addr = (row.address && typeof row.address === 'object' ? row.address : {}) as Record<string, string>;
          const contact = (row.contact && typeof row.contact === 'object' ? row.contact : {}) as Record<string, string>;
          const formattedData: CompanyInfoRecord = {
            id: String(row.id ?? ""),
            company_name: String(row.name ?? ""),
            company_type: [addr.city, addr.district].filter(Boolean).join(" — "),
            establishment_date: "",
            commercial_registration: String(row.cr_number ?? "—"),
            unified_national_number: contact.email ?? "—",
            social_insurance_number: contact.phone ?? "—",
            hrsd_number: "",
            bank_name: "", bank_iban: "", nitaqat_activity: "", economic_activity: "",
            tax_number: String(row.tax_number ?? "—"),
            address: addr as Address,
            metadata: {},
            license_expiry_date: "",
            created_at: String(row.created_at ?? ""),
          };
          setCompany(formattedData);
        }
      } catch {
        setCompany(null);
      } finally {
        setLoading(false);
      }
    }

    fetchCompanyInfo();
  }, []);

  if (loading) {
    return (
      <Card>
        <CardHeader className="space-y-0 pb-3">
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-3/4" />
        </CardContent>
      </Card>
    );
  }

  if (!company) {
    return (
      <Card>
        <CardHeader className="flex justify-between items-center pb-3">
          <CardTitle className="text-lg font-medium">{tr("معلومات الشركة")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">{tr("لا توجد بيانات للشركة")}</p>
        </CardContent>
      </Card>
    );
  }

  const logoUrl = company?.metadata && typeof company.metadata === 'object' && 'logo_url' in company.metadata 
    ? company.metadata.logo_url 
    : undefined;

  return (
    <Card>
      <CardHeader className="flex justify-between items-center pb-3">
        <CardTitle className="text-lg font-medium">{tr("معلومات الشركة")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center space-x-3 space-x-reverse">
          {logoUrl ? (
            <div className="h-12 w-12 rounded-full overflow-hidden bg-gray-100 flex items-center justify-center">
              <img 
                src={logoUrl as string} 
                alt={company.company_name} 
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center">
              <span className="text-lg font-semibold text-gray-500">
                {company.company_name.charAt(0)}
              </span>
            </div>
          )}
          <div>
            <h3 className="font-medium">{company.company_name}</h3>
            <p className="text-sm text-muted-foreground">{company.company_type}</p>
          </div>
        </div>
        
        <div className="grid gap-1">
          <div className="flex justify-between py-1 border-b">
            <span className="text-sm text-muted-foreground">{tr("السجل التجاري")}</span>
            <span className="text-sm font-medium">{company.commercial_registration}</span>
          </div>
          <div className="flex justify-between py-1 border-b">
            <span className="text-sm text-muted-foreground">{tr("البريد الإلكتروني")}</span>
            <span className="text-sm font-medium">{company.unified_national_number}</span>
          </div>
          <div className="flex justify-between py-1 border-b">
            <span className="text-sm text-muted-foreground">{tr("الهاتف")}</span>
            <span className="text-sm font-medium">{company.social_insurance_number}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-sm text-muted-foreground">{tr("الرقم الضريبي")}</span>
            <span className="text-sm font-medium">
              {company.tax_number}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default CompanyInfoCard;
