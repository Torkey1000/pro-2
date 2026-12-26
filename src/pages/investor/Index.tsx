import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import InvestorPortal from "@/components/investor/InvestorPortal";

export default function InvestorPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("بوابة المستثمر")}
        description={tr("ملكية المستثمر وتقاريره المجمعة من سجل الحصص، قراءة فقط")}
      />
      <InvestorPortal />
    </div>
  );
}
