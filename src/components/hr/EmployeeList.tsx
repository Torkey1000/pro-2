import { t as tr, currentLocale } from '../../i18n';

import React, { lazy, Suspense, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEmployees } from "@/hooks/useEmployees";
import EmployeeForm from "./EmployeeForm";
import EmployeeTable from "./EmployeeTable";
import EmployeeSearch from "./EmployeeSearch";
import type { Database } from "@/integrations/supabase/types";
// Excel/PDF (~900kB) لا تُنزَّل مع فتح قسم الموارد البشرية
const EmployeeExport = lazy(() => import("./EmployeeExport"));
const EmployeeImport = lazy(() => import("./EmployeeImport"));
type EmployeeRow = Database["public"]["Tables"]["employees"]["Row"];

const EmployeeList = () => {
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRow | null>(null);
  const { 
    employees, 
    filteredEmployees, 
    isLoading, 
    searchTerm, 
    setSearchTerm 
  } = useEmployees();

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="mb-4 flex justify-between items-center">
            <Skeleton className="h-10 w-[200px]" />
            <Skeleton className="h-10 w-[100px]" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-6">
        <Dialog open={Boolean(editingEmployee)} onOpenChange={(open) => { if (!open) setEditingEmployee(null); }}>
          {editingEmployee && <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{tr("تعديل بيانات الموظف")}</DialogTitle>
              <DialogDescription>{tr("عدّل الحقول المطلوبة أو الاختيارية ثم احفظها دفعة واحدة.")}</DialogDescription>
            </DialogHeader>
            <EmployeeForm
              key={editingEmployee.id}
              employee={editingEmployee}
              onSuccess={() => setEditingEmployee(null)}
            />
          </DialogContent>}
        </Dialog>
        <div className="mb-6 flex flex-col sm:flex-row justify-between gap-4">
          <EmployeeSearch searchTerm={searchTerm} setSearchTerm={setSearchTerm} />
          <div className="flex flex-wrap gap-2">
            <Suspense fallback={null}><EmployeeImport /></Suspense>
            <Suspense fallback={null}><EmployeeExport 
              employees={employees} 
              filteredEmployees={filteredEmployees} 
            /></Suspense>
          </div>
        </div>

        {filteredEmployees.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground">{tr("لا توجد بيانات للعرض")}</p>
          </div>
        ) : (
          <EmployeeTable employees={filteredEmployees} onEdit={setEditingEmployee} />
        )}
      </CardContent>
    </Card>
  );
};

export default EmployeeList;
