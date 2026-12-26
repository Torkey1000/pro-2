import { t as tr, currentLocale } from '../../i18n';

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import useAutoSave from "@/hooks/useAutoSave";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

// Define the Client type here since it's not defined in @/types/database
interface Client {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  created_at?: string;
  updated_at?: string;
}

type ClientFormProps = {
  initialData?: Client;
  onSubmit?: (data: Client) => void;
  onSuccess?: () => void;
};

const ClientForm: React.FC<ClientFormProps> = ({ initialData, onSubmit, onSuccess }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();

const { formData, setFormData, isLoading } = useAutoSave<Partial<Client>>({
  formType: "client_form",
  initialData: initialData || {}
});

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  // الحفظ الفعلي في clients (type مطلوب)؛ سابقاً لم يكن أي إدراج، فقط autosave يفشل.
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData?.name?.trim()) {
      toast({ variant: "destructive", title: tr("خطأ في البيانات"), description: tr("يرجى إدخال اسم العميل") });
      return;
    }
    const row = {
      name: formData.name.trim(),
      email: formData.email || null,
      phone: formData.phone || null,
      type: "company",
    };
    const { error } = initialData?.id
      ? await supabase.from("clients").update(row).eq("id", initialData.id)
      : await supabase.from("clients").insert(row);
    if (error) {
      toast({ variant: "destructive", title: tr("خطأ في حفظ العميل"), description: error.message });
      return;
    }
    toast({ title: tr("تم حفظ العميل بنجاح") });
    await queryClient.invalidateQueries({ queryKey: ["clients"] });
    onSubmit?.(formData as Client);
    onSuccess?.();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tr("Client Information")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="name">{tr("Name")}</Label>
            <Input
              id="name"
              name="name"
              value={formData?.name || ""}
              onChange={handleChange}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">{tr("Email")}</Label>
            <Input
              id="email"
              name="email"
              type="email"
              value={formData?.email || ""}
              onChange={handleChange}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="phone">{tr("Phone")}</Label>
            <Input
              id="phone"
              name="phone"
              value={formData?.phone || ""}
              onChange={handleChange}
            />
          </div>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? tr("جاري الحفظ...") : tr("حفظ العميل")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export default ClientForm;
