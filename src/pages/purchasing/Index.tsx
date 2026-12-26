import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Purchasing from "@/components/purchasing/Purchasing";

export default function PurchasingPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("المشتريات")}
        description={tr("موردون وأوامر شراء واستلام ومطابقة ثلاثية وسداد بقيود تلقائية")}
      />
      <Purchasing />
    </div>
  );
}
