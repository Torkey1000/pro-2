import { DateText } from "@/i18n";
import { t as tr, currentLocale, toLatinDigits } from '../../i18n';

import React, { useState } from "react";
import Employee360Dialog from "./employee360/Employee360Dialog";
import type { Row } from "@/lib/ops";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatSalary } from "@/utils/formatters";
import type { Database } from "@/integrations/supabase/types";

type EmployeeRow = Database["public"]["Tables"]["employees"]["Row"];
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eye, Pencil, Trash, AlertCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface EmployeeTableProps {
  employees: EmployeeRow[];
  onDelete?: (id: string) => Promise<boolean>;
}

const EmployeeTable: React.FC<EmployeeTableProps> = ({ employees, onDelete }) => {
  const navigate = useNavigate();
  const [profileEmployee, setProfileEmployee] = useState<EmployeeRow | null>(null);

  const handleDelete = async (id: string) => {
    if (confirm(tr("هل أنت متأكد من رغبتك في حذف هذا الموظف؟"))) {
      if (onDelete) {
        await onDelete(id);
      }
    }
  };

  const getEmployeeTypeDisplay = (type: string) => {
    switch (type) {
      case 'saudi':
        return <Badge className="bg-green-100 text-green-800 hover:bg-green-200">{tr("سعودي")}</Badge>;
      case 'expat':
        return <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-200">{tr("وافد")}</Badge>;
      default:
        return <Badge variant="outline">{type || tr("غير محدد")}</Badge>;
    }
  };

  return (
    <div className="overflow-x-auto">
      <Employee360Dialog
        employee={profileEmployee as unknown as Row | null}
        onClose={() => setProfileEmployee(null)}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-start">{tr("الاسم")}</TableHead>
            <TableHead className="text-start">{tr("رقم الهوية")}</TableHead>
            <TableHead className="text-start">{tr("المنصب")}</TableHead>
            <TableHead className="text-start">{tr("القسم")}</TableHead>
            <TableHead className="text-start">{tr("تاريخ الالتحاق")}</TableHead>
            <TableHead className="text-start">{tr("الراتب")}</TableHead>
            <TableHead className="text-start">{tr("نوع العمالة")}</TableHead>
            <TableHead className="text-start">{tr("الإجراءات")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {employees.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                {' '}{tr("لا توجد بيانات للعرض")}{' '}</TableCell>
            </TableRow>
          ) : (
            employees.map((employee) => (
              <TableRow key={employee.id}>
                <TableCell className="font-medium">{employee.name || tr("غير محدد")}</TableCell>
                <TableCell>{employee.identity_number ? toLatinDigits(employee.identity_number) : tr("غير محدد")}</TableCell>
                <TableCell>{employee.position || tr("غير محدد")}</TableCell>
                <TableCell>{employee.department || tr("غير محدد")}</TableCell>
                <TableCell><DateText value={employee.joining_date} /></TableCell>
                <TableCell>{formatSalary(employee.salary)}</TableCell>
                <TableCell>{getEmployeeTypeDisplay(employee.employee_type)}</TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setProfileEmployee(employee)}>
                      <Eye className="h-4 w-4 me-1" /> {' '}{tr("ملف الموظف 360")}{' '}</Button>
                    <Button variant="outline" size="sm" onClick={() => navigate(`/hr/employees/edit/${employee.id}`)}>
                      <Pencil className="h-4 w-4 me-1" /> {' '}{tr("تعديل")}{' '}</Button>
                    {onDelete && (
                      <Button variant="outline" size="sm" className="text-red-600" onClick={() => handleDelete(employee.id)}>
                        <Trash className="h-4 w-4 me-1" /> {' '}{tr("حذف")}{' '}</Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
};

export default EmployeeTable;
