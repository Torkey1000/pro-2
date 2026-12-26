import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Assets from "@/components/assets/Assets";

export default function AssetsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("الأصول الثابتة والإهلاك")}
        description={tr("سجل أصول وإهلاك قسط ثابت ومتناقص وقيود شراء وإهلاك واستبعاد")}
      />
      <Assets />
    </div>
  );
}
