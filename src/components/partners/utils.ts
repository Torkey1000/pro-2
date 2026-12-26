import { t as tr, currentLocale } from '../../i18n';

import { Partner } from "@/types/database";

interface CompanyPartnerRecord {
  id?: string;
  name: string;
  partner_type?: string;
  ownership_percentage?: number;
  share_value?: number;
  contact_info?: unknown;
  documents?: unknown;
  created_at: string;
  updated_at?: string;
}

export const transformPartnerData = (item: CompanyPartnerRecord): Partner => {
  let contactInfo: Record<string, unknown> = {};
  
  if (item.contact_info) {
    if (typeof item.contact_info === 'object' && item.contact_info !== null && !Array.isArray(item.contact_info)) {
      contactInfo = item.contact_info as Record<string, unknown>;
    } else if (typeof item.contact_info === 'string') {
      try {
        contactInfo = JSON.parse(item.contact_info) as Record<string, unknown>;
      } catch (e) {
        console.error("Failed to parse contact_info string:", e);
      }
    }
  }
  
  const text = (key: string) => typeof contactInfo[key] === 'string' || typeof contactInfo[key] === 'number' ? String(contactInfo[key]) : '';
  const phone = typeof contactInfo.phone === 'string' || typeof contactInfo.phone === 'number' ? String(contactInfo.phone) : '';
  const email = typeof contactInfo.email === 'string' || typeof contactInfo.email === 'number' ? String(contactInfo.email) : '';
  
  // Ensure we have a valid ID
  const id = (item.id !== undefined) ? item.id.toString() : String(Date.now());
  
  return {
    id,
    name: item.name || '',
    nationality: text('nationality') || tr("غير محدد"),
    identity_number: text('identity_number') || tr("غير محدد"),
    capital_amount: item.share_value || 0,
    capital_percentage: item.ownership_percentage || 0,
    contact_phone: phone,
    contact_email: email,
    position: text('position') || tr("شريك"),
    created_at: item.created_at
  };
};
