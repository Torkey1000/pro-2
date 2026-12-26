import { currentLang } from "@/i18n";
import { t as tr, currentLocale } from '../../i18n';

import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Document } from "@/types/database";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Trash, FileText, Search } from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { ar, enGB } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export default function DocumentsList() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const { toast } = useToast();

  useEffect(() => {
    fetchDocuments();
  }, []);

  const fetchDocuments = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from("company_documents")
        .select("*")
        .order("expiry_date", { ascending: true });

      if (error) throw error;

      if (data) {
        // معالجة البيانات وإضافة حالة المستند
        const processedDocuments = data.map(doc => {
          const expiryDate = new Date(doc.expiry_date);
          const today = new Date();
          const daysRemaining = differenceInDays(expiryDate, today);
          
          let status: 'active' | 'expired' | 'soon-expire';
          
          if (daysRemaining < 0) {
            status = 'expired';
          } else if (daysRemaining < 30) {
            status = 'soon-expire';
          } else {
            status = 'active';
          }
          
          return {
            ...doc,
            status,
            id: doc.id,
          } as Document;
        });

        setDocuments(processedDocuments);
      }
    } catch (error) {
      console.error("Error fetching documents:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ في جلب البيانات"),
        description: tr("حدث خطأ أثناء محاولة جلب بيانات المستندات"),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    
    try {
      const { error } = await supabase
        .from("company_documents")
        .delete()
        .eq("id", deleteId);

      if (error) throw error;

      toast({
        title: tr("تم الحذف بنجاح"),
        description: tr("تم حذف المستند بنجاح"),
      });
      
      // تحديث القائمة
      setDocuments(prev => prev.filter(doc => doc.id !== deleteId));
    } catch (error) {
      console.error("Error deleting document:", error);
      toast({
        variant: "destructive",
        title: tr("خطأ في حذف المستند"),
        description: tr("حدث خطأ أثناء محاولة حذف المستند"),
      });
    } finally {
      setDeleteId(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return <Badge className="bg-green-500">{tr("ساري")}</Badge>;
      case 'expired':
        return <Badge variant="destructive">{tr("منتهي")}</Badge>;
      case 'soon-expire':
        return <Badge variant="outline" className="text-yellow-600 border-yellow-600">{tr("قريب الانتهاء")}</Badge>;
      default:
        return <Badge variant="outline">{tr("غير معروف")}</Badge>;
    }
  };

  const getDaysRemaining = (expiryDate: string) => {
    const today = new Date();
    const expiry = new Date(expiryDate);
    const days = differenceInDays(expiry, today);
    
    if (days < 0) {
      return <span className="text-red-500">{tr("انتهى منذ")}{' '}{Math.abs(days)} {' '}{tr("يوم")}</span>;
    } else if (days === 0) {
      return <span className="text-yellow-500">{tr("ينتهي اليوم")}</span>;
    } else {
      return <span className={days < 30 ? "text-yellow-500" : "text-green-500"}>{tr("متبقي")}{' '}{days} {' '}{tr("يوم")}</span>;
    }
  };

  const query = search.trim().toLowerCase();
  const visibleDocuments = query
    ? documents.filter((doc) =>
        [doc.title, doc.type, doc.number, doc.status]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query)),
      )
    : documents;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tr("المستندات والتراخيص")}</CardTitle>
        <CardDescription>
          {' '}{tr("قائمة بجميع مستندات وتراخيص الشركة وتواريخ انتهائها")}{' '}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="relative mb-4">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("ابحث بالاسم أو النوع أو الرقم أو الحالة…")}
            className="ps-10"
            aria-label={tr("بحث المستندات")}
          />
        </div>
        {loading ? (
          <div className="text-center py-8">{tr("جاري التحميل...")}</div>
        ) : visibleDocuments.length === 0 ? (
          <div className="text-center py-8">
            <FileText className="mx-auto h-12 w-12 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-semibold">{documents.length === 0 ? tr("لا توجد مستندات") : tr("لا نتائج مطابقة")}</h3>
            <p className="text-muted-foreground mt-2">{documents.length === 0 ? tr("لم يتم إضافة أي مستندات بعد.") : tr("جرّب كلمة بحث أخرى.")}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr("المستند")}</TableHead>
                  <TableHead>{tr("النوع")}</TableHead>
                  <TableHead>{tr("الرقم")}</TableHead>
                  <TableHead>{tr("تاريخ الإصدار")}</TableHead>
                  <TableHead>{tr("تاريخ الانتهاء")}</TableHead>
                  <TableHead>{tr("المتبقي")}</TableHead>
                  <TableHead>{tr("الحالة")}</TableHead>
                  <TableHead className="text-end">{tr("الإجراءات")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleDocuments.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-medium">{doc.title}</TableCell>
                    <TableCell>{doc.type}</TableCell>
                    <TableCell dir="ltr">{doc.number || '-'}</TableCell>
                    <TableCell>
                      {format(new Date(doc.issue_date), 'yyyy/MM/dd', { locale: currentLang() === "ar" ? ar : enGB })}
                    </TableCell>
                    <TableCell>
                      {format(new Date(doc.expiry_date), 'yyyy/MM/dd', { locale: currentLang() === "ar" ? ar : enGB })}
                    </TableCell>
                    <TableCell>{getDaysRemaining(doc.expiry_date)}</TableCell>
                    <TableCell>{getStatusBadge(doc.status)}</TableCell>
                    <TableCell className="flex items-center space-x-2 space-x-reverse">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-500"
                        onClick={() => setDeleteId(doc.id)}
                      >
                        <Trash className="h-4 w-4" />
                        <span className="sr-only">{tr("حذف")}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("تأكيد حذف المستند")}</AlertDialogTitle>
            <AlertDialogDescription>
              {' '}{tr("هل أنت متأكد من رغبتك في حذف هذا المستند؟ هذا الإجراء لا يمكن التراجع عنه.")}{' '}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("إلغاء")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
              {' '}{tr("حذف")}{' '}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
