import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Inventory from "@/components/inventory/Inventory";

export default function InventoryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("المخزون")}
        description={tr("منتجات ومستودعات وحركات وتقييم بالمتوسط المرجح وتنبيه حد أدنى")}
      />
      <Inventory />
    </div>
  );
}
