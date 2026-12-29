import { t as tr, currentLocale } from '../../i18n';

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PartnerFormProps } from './types';
import { usePartnerForm } from './usePartnerForm';
import BasicInfoFields from './BasicInfoFields';
import OwnershipFields from './OwnershipFields';
import ContactInfoFields from './ContactInfoFields';

const PartnerForm: React.FC<PartnerFormProps> = ({ onSuccess, partnerId }) => {
  const navigate = useNavigate();
  const {
    partnerData,
    isLoading,
    handleChange,
    handlePartnerTypeChange,
    handleSubmit,
    isEditing, isLoadingPartner, partnerLoadError,
  } = usePartnerForm(onSuccess, partnerId);

  if (isEditing && partnerLoadError) {
    return (
      <Card>
        <CardContent className="pt-6 space-y-4">
          <p role="alert">{partnerLoadError}</p>
          <Button type="button" onClick={() => navigate('/partners')}>
            {tr("العودة إلى قائمة الشركاء")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <BasicInfoFields 
            partnerData={partnerData}
            handleChange={handleChange}
            handlePartnerTypeChange={handlePartnerTypeChange}
          />
          
          <OwnershipFields 
            partnerData={partnerData}
            handleChange={handleChange}
          />
          
          <ContactInfoFields 
            partnerData={partnerData}
            handleChange={handleChange}
          />
          
          <Button type="submit" className="w-full" disabled={isLoading || isLoadingPartner}>
            {isLoadingPartner ? tr("جاري تحميل بيانات الشريك...") : isLoading ? tr("جاري الحفظ...") : isEditing ? tr("حفظ تعديل الشريك") : tr("إضافة شريك")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export default PartnerForm;
