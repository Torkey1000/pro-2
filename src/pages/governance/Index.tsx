import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Governance from "@/components/governance/Governance";

export default function GovernancePage() {
  return (
    <div className="space-y-4">
      <PageHeader title={tr("الحوكمة والسياسات والصلاحيات")}
        description={tr("مراجع سعودية رسمية، من يصلح ماذا وبأي صلاحية، أتمتة غياب، سجل تدقيق وإصلاح بيانات")} />
      <Governance />
    </div>
  );
}
