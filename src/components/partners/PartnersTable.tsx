import { t as tr, currentLocale, toLatinDigits } from '../../i18n';

import { Partner } from "@/types/database";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Pencil, Trash, Upload, Users } from "lucide-react";
import { formatNumber, formatPercentage } from "@/utils/formatters";
import { useNavigate } from "react-router-dom";

interface PartnersTableProps {
  partners: Partner[];
  onDelete: (partnerId: string) => void;
  onUploadDocument: (partnerId: string) => void;
  loading: boolean;
}

export function PartnersTable({ partners, onDelete, onUploadDocument, loading }: PartnersTableProps) {
  const navigate = useNavigate();

  if (loading) {
    return <div className="text-center py-4">{tr("جاري تحميل البيانات...")}</div>;
  }
  
  if (partners.length === 0) {
    return (
      <div className="text-center py-8">
        <Users className="mx-auto h-12 w-12 text-muted-foreground" />
        <h3 className="mt-4 text-lg font-semibold">{tr("لا يوجد شركاء")}</h3>
        <p className="text-muted-foreground mt-2">{tr("لم يتم إضافة أي شركاء بعد. قم بإضافة شريك جديد للبدء.")}</p>
        <Button onClick={() => navigate("/partners/add")} className="mt-4">
          <span className="ms-2">+</span> {' '}{tr("إضافة شريك جديد")}{' '}</Button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[200px]">{tr("اسم الشريك")}</TableHead>
            <TableHead>{tr("الجنسية")}</TableHead>
            <TableHead>{tr("رقم الهوية")}</TableHead>
            <TableHead>{tr("رأس المال")}</TableHead>
            <TableHead>{tr("النسبة")}</TableHead>
            <TableHead>{tr("المنصب")}</TableHead>
            <TableHead className="text-end">{tr("الإجراءات")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {partners.map((partner) => (
            <TableRow key={partner.id}>
              <TableCell className="font-medium">{partner.name}</TableCell>
              <TableCell>{partner.nationality}</TableCell>
              <TableCell>{toLatinDigits(partner.identity_number)}</TableCell>
              <TableCell>{formatNumber(partner.capital_amount)} {' '}{tr("ريال")}</TableCell>
              <TableCell>{formatPercentage(partner.capital_percentage)}</TableCell>
              <TableCell>{partner.position}</TableCell>
              <TableCell className="flex items-center space-x-2 space-x-reverse">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(`/partners/edit/${partner.id}`)}
                >
                  <Pencil className="h-4 w-4" />
                  <span className="sr-only">{tr("تعديل")}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onUploadDocument(partner.id)}
                  className="text-blue-500 hover:text-blue-700 hover:bg-blue-50"
                >
                  <Upload className="h-4 w-4" />
                  <span className="sr-only">{tr("رفع مستند")}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDelete(partner.id)}
                  className="text-red-500 hover:text-red-700 hover:bg-red-50"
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
  );
}
