import { t as tr, currentLocale } from '../../i18n';

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Save } from "lucide-react";
import CompanyLogoUpload from "./CompanyLogoUpload";
import { useCompanyForm } from "@/hooks/useCompanyForm";
import { BasicInfoFields } from "./BasicInfoFields";
import { RegistrationFields } from "./RegistrationFields";
import { ActivityFields } from "./ActivityFields";
import { BankingFields } from "./BankingFields";
import { AddressFields } from "./AddressFields";

export function CompanyInfoForm() {
  const {
    formData,
    loading,
    saving,
    autoSaveLoading,
    lastSaved,
    handleInputChange,
    handleSelectChange,
    handleLogoChange,
    handleSubmit
  } = useCompanyForm();

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="flex justify-between items-center">
          <span>{tr("معلومات الشركة")}</span>
          {lastSaved && (
            <span className="text-sm font-normal text-muted-foreground">
              {autoSaveLoading ? tr("جاري الحفظ...") : tr("آخر حفظ: {0}", lastSaved)}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="md:col-span-2">
            <CompanyLogoUpload 
              initialLogoUrl={typeof formData?.metadata?.logo_url === 'string' ? formData.metadata.logo_url : undefined} 
              onLogoChange={handleLogoChange}
            />
          </div>
          
          <BasicInfoFields 
            formData={formData} 
            handleInputChange={handleInputChange}
            handleSelectChange={handleSelectChange}
          />
          
          <RegistrationFields 
            formData={formData} 
            handleInputChange={handleInputChange}
          />
          
          <ActivityFields 
            formData={formData} 
            handleInputChange={handleInputChange}
          />
          
          <BankingFields 
            formData={formData} 
            handleInputChange={handleInputChange}
          />
          
          <AddressFields 
            formData={formData} 
            handleInputChange={handleInputChange}
          />
          
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? <Loader2 className="ms-2 h-4 w-4 animate-spin" /> : <Save className="ms-2 h-4 w-4" />}
            {' '}{tr("حفظ معلومات الشركة")}{' '}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default CompanyInfoForm;
