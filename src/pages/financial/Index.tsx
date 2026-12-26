import { t as tr, currentLocale } from '../../i18n';

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import { FileText, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/PageHeader";

export default function FinancialPage() {
  const { toast } = useToast();

  const handleGenerateReport = () => {
    toast({
      title: tr("جاري إنشاء التقرير"),
      description: tr("يتم الآن تجهيز التقرير المالي"),
    });
  };

  return (
    <>
      <div className="space-y-6">
        <PageHeader title={tr("التقارير المالية")} description={tr("تقارير مالية من الدفاتر المحاسبية")} />
        <Card>
          <CardHeader>
            <CardTitle className="text-primary flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {' '}{tr("التقارير المالية")}{' '}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <Button 
                className="w-full flex items-center gap-2"
                onClick={handleGenerateReport}
              >
                <Download className="h-4 w-4" />
                {' '}{tr("إنشاء تقرير مالي جديد")}{' '}</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
