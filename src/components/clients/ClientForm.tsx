import { t as tr } from '../../i18n';
import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";

export interface Client {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  type?: string;
  vat_number?: string;
  cr_number?: string;
  contact_person?: string;
  created_at?: string;
  updated_at?: string;
}

type ClientFormProps = {
  initialData?: Client;
  onSubmit?: (data: Client) => void;
  onSuccess?: () => void;
  onCancel?: () => void;
};

/**
 * نموذج عميل بحالة محلية فقط: الحفظ التلقائي القاعدي أثناء التعبئة كان
 * يفشل ويعرض Autosave failed، فأزيل؛ الحفظ صريح بزر الحفظ في clients.
 */
const ClientForm: React.FC<ClientFormProps> = ({ initialData, onSubmit, onSuccess, onCancel }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState<Partial<Client>>(initialData ?? { type: "company" });
  const [saving, setSaving] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      toast({ variant: "destructive", title: tr("خطأ في البيانات"), description: tr("يرجى إدخال اسم العميل") });
      return;
    }
    const row = {
      name: formData.name.trim(),
      email: formData.email || null,
      phone: formData.phone || null,
      type: formData.type || "company",
      vat_number: formData.vat_number || null,
      cr_number: formData.cr_number || null,
      contact_person: formData.contact_person || null,
    };
    setSaving(true);
    const { error } = initialData?.id
      ? await supabase.from("clients").update(row).eq("id", initialData.id)
      : await supabase.from("clients").insert({ ...row, company_id: await fetchCurrentCompanyId() } as never);
    setSaving(false);
    if (error) {
      toast({ variant: "destructive", title: tr("خطأ في حفظ العميل"), description: error.message });
      return;
    }
    toast({ title: tr("تم حفظ العميل بنجاح") });
    await queryClient.invalidateQueries({ queryKey: ["clients"] });
    onSubmit?.({ ...formData, ...row } as Client);
    onSuccess?.();
  };

  const field = (name: keyof Client, label: string, type = "text") => (
    <div className="grid gap-2">
      <Label htmlFor={name}>{tr(label)}</Label>
      <Input id={name} name={name} type={type} value={(formData[name] as string) ?? ""} onChange={handleChange} />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{initialData?.id ? tr("تعديل العميل") : tr("عميل جديد")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {field("name", "اسم العميل")}
          <div className="grid gap-4 md:grid-cols-2">
            {field("email", "البريد الإلكتروني", "email")}
            {field("phone", "رقم الهاتف")}
            {field("contact_person", "الشخص المسؤول")}
            <div className="grid gap-2">
              <Label htmlFor="type">{tr("النوع")}</Label>
              <select id="type" name="type" className="h-10 rounded-md border bg-background px-2"
                value={formData.type ?? "company"} onChange={(e) => setFormData((p) => ({ ...p, type: e.target.value }))}>
                <option value="company">{tr("شركة")}</option>
                <option value="individual">{tr("فرد")}</option>
              </select>
            </div>
            {field("vat_number", "الرقم الضريبي")}
            {field("cr_number", "السجل التجاري")}
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? tr("جاري الحفظ...") : tr("حفظ العميل")}
            </Button>
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>{tr("إلغاء")}</Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

export default ClientForm;
