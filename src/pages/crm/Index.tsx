import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Crm from "@/components/crm/Crm";

export default function CrmPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("علاقات العملاء CRM")}
        description={tr("فرص بمراحل واحتمالية وقيمة وعروض أسعار وتحويل فاتورة أو مشروع ومتابعات ومهام")}
      />
      <Crm />
    </div>
  );
}
