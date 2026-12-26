import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import SalonOperations from "@/components/salon/SalonOperations";

export default function SalonPage() {
  return (
    <div className="space-y-4">
      <PageHeader title={tr("عمليات الصالون الموجهة")}
        description={tr("خطوات مشروحة لكل عملية صالون، محاكاة موسومة قبل الافتتاح، مشغّل برمز PIN داخل حساب دخول واحد")} />
      <SalonOperations />
    </div>
  );
}
