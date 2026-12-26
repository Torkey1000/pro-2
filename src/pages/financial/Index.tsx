import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Finance from "@/components/finance/Finance";

export default function FinancialPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("الفواتير والمال")}
        description={tr("فواتير وذمم وبنوك وقوائم من الدفاتر المرحَّلة")}
      />
      <Finance />
    </div>
  );
}
