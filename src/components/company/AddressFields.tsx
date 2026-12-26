import { t as tr, currentLocale } from '../../i18n';

import React from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CompanyInfo } from "@/types/database";

interface AddressFieldsProps {
  formData: Partial<CompanyInfo>;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
}

export const AddressFields: React.FC<AddressFieldsProps> = ({
  formData,
  handleInputChange
}) => {
  return (
    <div className="space-y-2">
      <Label>{tr("العنوان")}</Label>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Input
          id="address.street"
          name="address.street"
          value={(typeof formData?.address === 'object' ? formData.address?.street : '') || ''}
          onChange={handleInputChange}
          placeholder={tr("الشارع")}
        />
        <Input
          id="address.city"
          name="address.city"
          value={(typeof formData?.address === 'object' ? formData.address?.city : '') || ''}
          onChange={handleInputChange}
          placeholder={tr("المدينة")}
        />
        <Input
          id="address.postal_code"
          name="address.postal_code"
          value={(typeof formData?.address === 'object' ? formData.address?.postal_code : '') || ''}
          onChange={handleInputChange}
          placeholder={tr("الرمز البريدي")}
          dir="ltr"
        />
      </div>
    </div>
  );
};
