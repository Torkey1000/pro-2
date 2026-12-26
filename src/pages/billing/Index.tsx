import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Billing from "@/components/billing/Billing";

export default function BillingPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("اشتراك الشركة والفوترة")}
        description={tr("خطط سنوية وتجربة وحدود استخدام وفواتير اشتراك بسداد يدوي بلا بوابة دفع")}
      />
      <Billing />
    </div>
  );
}
