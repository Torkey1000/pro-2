import { t as tr, currentLocale, toLatinDigits } from '../../i18n';

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Trash2, MoreVertical, Mail, Phone, Pencil } from "lucide-react";
import ClientForm from "./ClientForm";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

type Client = {
  id: string;
  name: string;
  email: string;
  phone: string;
  type: string;
  vat_number: string;
  cr_number: string;
  contact_person: string;
};

export default function ClientList() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [search, setSearch] = useState("");
  const [clientToEdit, setClientToEdit] = useState<Client | null>(null);

  // استعلام لجلب العملاء
  const { data: clients, isLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as Client[];
    },
  });

  // حذف عميل
  const deleteClientMutation = useMutation({
    mutationFn: async (clientId: string) => {
      const { error } = await supabase
        .from("clients")
        .delete()
        .eq("id", clientId);
      
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      toast({
        title: tr("تم حذف العميل بنجاح"),
        description: tr("تم حذف العميل من قاعدة البيانات"),
      });
      setDeleteDialogOpen(false);
      setClientToDelete(null);
    },
    onError: (error) => {
      console.error("Error deleting client:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ في حذف العميل"),
        description: tr("حدث خطأ أثناء محاولة حذف العميل")
      });
    }
  });

  // تأكيد حذف العميل
  const confirmDeleteClient = (client: Client) => {
    setClientToDelete(client);
    setDeleteDialogOpen(true);
  };

  // تنفيذ حذف العميل
  const executeDeleteClient = () => {
    if (clientToDelete) {
      deleteClientMutation.mutate(clientToDelete.id);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  const visible = (clients ?? []).filter((c) =>
    [c.name, c.email, c.phone, c.contact_person].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr("بحث بالاسم أو البريد أو الهاتف…")} className="max-w-md bg-card" />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="min-w-[980px]">
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[220px]">{tr("اسم العميل")}</TableHead>
              <TableHead>{tr("النوع")}</TableHead>
              <TableHead>{tr("البريد الإلكتروني")}</TableHead>
              <TableHead>{tr("رقم الهاتف")}</TableHead>
              <TableHead>{tr("الرقم الضريبي")}</TableHead>
              <TableHead>{tr("السجل التجاري")}</TableHead>
              <TableHead>{tr("الشخص المسؤول")}</TableHead>
              <TableHead className="min-w-[72px] text-center">{tr("الإجراءات")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-6 text-muted-foreground">
                  {' '}{tr("لا عملاء مطابقين. أضف عميلاً جديداً أو غيّر البحث.")}{' '}</TableCell>
              </TableRow>
            ) : (
              visible.map((client) => (
                <TableRow key={client.id}>
                  <TableCell className="min-w-[220px] whitespace-normal break-words font-medium">{client.name}</TableCell>
                  <TableCell>
                    <Badge variant={client.type === "company" ? "outline" : "secondary"}>
                      {client.type === "company" ? tr("شركة") : tr("فرد")}
                    </Badge>
                  </TableCell>
                  <TableCell>{client.email || "-"}</TableCell>
                  <TableCell dir="ltr">{toLatinDigits(client.phone || "-")}</TableCell>
                  <TableCell dir="ltr">{toLatinDigits(client.vat_number || "-")}</TableCell>
                  <TableCell dir="ltr">{toLatinDigits(client.cr_number || "-")}</TableCell>
                  <TableCell>{client.contact_person || "-"}</TableCell>
                  <TableCell className="min-w-[72px] text-center">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>{tr("خيارات العميل")}</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="gap-2" onClick={() => setClientToEdit(client)}>
                          <Pencil className="h-4 w-4" />
                          {' '}{tr("تعديل العميل")}{' '}</DropdownMenuItem>
                        <DropdownMenuItem
                          className="gap-2 text-destructive focus:text-destructive"
                          onClick={() => confirmDeleteClient(client)}
                        >
                          <Trash2 className="h-4 w-4" />
                          {' '}{tr("حذف العميل")}{' '}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="gap-2"
                          disabled={!client.email}
                          onClick={() => { window.location.href = `mailto:${client.email}`; }}
                        >
                          <Mail className="h-4 w-4" />
                          {' '}{tr("مراسلة")}{' '}</DropdownMenuItem>
                        <DropdownMenuItem
                          className="gap-2"
                          disabled={!client.phone}
                          onClick={() => { window.location.href = `tel:${client.phone}`; }}
                        >
                          <Phone className="h-4 w-4" />
                          {' '}{tr("اتصال")}{' '}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!clientToEdit} onOpenChange={(open) => { if (!open) setClientToEdit(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{tr("تعديل العميل")}</DialogTitle></DialogHeader>
          {clientToEdit && (
            <ClientForm
              key={clientToEdit.id}
              initialData={clientToEdit}
              onCancel={() => setClientToEdit(null)}
              onSuccess={() => setClientToEdit(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* حوار تأكيد الحذف */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("هل أنت متأكد من حذف العميل؟")}</AlertDialogTitle>
            <AlertDialogDescription>
              {' '}{tr("هذا الإجراء لا يمكن التراجع عنه. سيتم حذف العميل نهائياً من قاعدة البيانات.")}{' '}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("إلغاء")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={executeDeleteClient}
              className="bg-destructive hover:bg-destructive/90"
            >
              {' '}{tr("حذف")}{' '}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
