import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Periods from "@/components/periods/Periods";

export default function PeriodsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("إقفال الفترات")}
        description={tr("فتح وقفل فترات تمنع القيود المرحلة فيها وإقفال سنوي اختياري وتقارير فترة")}
      />
      <Periods />
    </div>
  );
}
