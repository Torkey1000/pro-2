import { t as tr } from '../../i18n';
import { useEffect, useState } from 'react';
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { PartnerData, initialPartnerData } from './types';

/* إضافة/تعديل شريك أو مساهم: company_id صريح دائماً (غيابه كان
   يجعل الإدراج يفشل تحت RLS أو يُنسب بلا شركة)، والتعديل يقرأ
   الصف داخل الشركة الحالية فقط ويحدّثه بمعرّفه وشركته معاً. */
type Loose = {
  from: (t: string) => {
    select: (c: string) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }> } } };
    insert: (v: unknown) => { select: () => Promise<{ error: { message: string } | null }> };
    update: (v: unknown) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => { select: (c: string) => Promise<{ data: unknown[] | null; error: { message: string } | null }> } } };
  };
};
const db = supabase as unknown as Loose;

export const usePartnerForm = (onSuccess?: () => void, partnerId?: string) => {
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingPartner, setIsLoadingPartner] = useState(!!partnerId);
  const [partnerLoadError, setPartnerLoadError] = useState<string | null>(null);
  const [partnerData, setPartnerData] = useState<PartnerData>(initialPartnerData);
  const { toast } = useToast();
  const isEditing = !!partnerId;

  useEffect(() => {
    if (!partnerId) return;
    let cancelled = false;
    (async () => {
      setIsLoadingPartner(true);
      setPartnerLoadError(null);
      try {
        const companyId = await fetchCurrentCompanyId();
        if (!companyId) {
          if (!cancelled) {
            setIsLoadingPartner(false);
            setPartnerLoadError(tr("تعذر تحديد الشركة الحالية"));
            toast({ variant: "destructive", title: tr("تعذر تحديد الشركة الحالية") });
          }
          return;
        }
        const { data, error } = await db.from('company_partners').select('*')
          .eq('id', partnerId).eq('company_id', companyId).maybeSingle();
        if (cancelled) return;
        setIsLoadingPartner(false);
        if (error || !data) {
          setPartnerLoadError(tr("لم يُعثر على الشريك في هذه الشركة"));
          toast({ variant: "destructive", title: tr("لم يُعثر على الشريك في هذه الشركة"),
            description: tr("تحقق من رابط التعديل أو ارجع إلى قائمة الشركاء") });
          return;
        }
        const contact = (data.contact_info && typeof data.contact_info === 'object' && !Array.isArray(data.contact_info))
          ? data.contact_info as Record<string, unknown> : {};
        const text = (v: unknown) => v == null ? '' : String(v);
        setPartnerData({
          name: text(data.name),
          nationality: text(contact.nationality),
          identity_number: text(contact.identity_number),
          partner_type: text(data.partner_type) || 'individual',
          ownership_percentage: Number(data.ownership_percentage) || 0,
          share_value: Number(data.share_value) || 0,
          position: text(contact.position),
          contact_info: { email: text(contact.email), phone: text(contact.phone) },
        });
      } catch {
        if (!cancelled) {
          setIsLoadingPartner(false);
          setPartnerLoadError(tr("تعذر تحميل بيانات الشريك"));
          toast({ variant: "destructive", title: tr("تعذر تحميل بيانات الشريك") });
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (name === 'email' || name === 'phone') {
      setPartnerData(prev => ({ ...prev, contact_info: { ...prev.contact_info, [name]: value } }));
    } else if (name === 'ownership_percentage' || name === 'share_value') {
      setPartnerData(prev => ({ ...prev, [name]: parseFloat(value) || 0 }));
    } else {
      setPartnerData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handlePartnerTypeChange = (value: string) =>
    setPartnerData(prev => ({ ...prev, partner_type: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerData.name.trim()) {
      toast({ variant: "destructive", title: tr("اسم الشريك مطلوب") }); return;
    }
    if (!(partnerData.ownership_percentage >= 0 && partnerData.ownership_percentage <= 100)) {
      toast({ variant: "destructive", title: tr("نسبة الملكية بين 0 و100") }); return;
    }
    if (!(partnerData.share_value >= 0)) {
      toast({ variant: "destructive", title: tr("قيمة الحصة لا تكون سالبة") }); return;
    }
    try {
      setIsLoading(true);
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("تعذر تحديد الشركة الحالية — أعد تسجيل الدخول"));
      const row = {
        company_id: companyId,
        name: partnerData.name.trim(),
        partner_type: partnerData.partner_type,
        ownership_percentage: partnerData.ownership_percentage,
        share_value: partnerData.share_value,
        contact_info: {
          ...partnerData.contact_info,
          nationality: partnerData.nationality || null,
          identity_number: partnerData.identity_number || null,
          position: partnerData.position || null,
        },
      };
      if (partnerId) {
        const { data, error } = await db.from('company_partners').update(row)
          .eq('id', partnerId).eq('company_id', companyId).select('id');
        if (error) throw error;
        if (!data?.length) throw new Error(tr("لم يُعثر على الشريك في هذه الشركة"));
        toast({ title: tr("تم حفظ تعديل الشريك بنجاح") });
      } else {
        const { error } = await db.from('company_partners')
          .insert([{ ...row, documents: [] }]).select();
        if (error) throw error;
        toast({ title: tr("تم إضافة الشريك بنجاح"),
          description: tr("تم إضافة {0} إلى قائمة الشركاء بنجاح.", partnerData.name) });
        setPartnerData(initialPartnerData);
      }
      onSuccess?.();
    } catch (error) {
      console.error("Error saving partner:", error);
      toast({ variant: "destructive", title: tr("خطأ في حفظ الشريك"),
        description: error instanceof Error ? error.message : tr("حدث خطأ أثناء محاولة حفظ بيانات الشريك.") });
    } finally { setIsLoading(false); }
  };

  return { partnerData, isLoading, isLoadingPartner, partnerLoadError, isEditing,
    handleChange, handlePartnerTypeChange, handleSubmit };
};
