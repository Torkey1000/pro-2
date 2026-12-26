import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Payroll from "@/components/payroll/Payroll";

export default function PayrollPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("الرواتب")}
        description={tr("هياكل ومكونات وتأمينات ومسير شهري باعتماد وقيود وملف حماية أجور")}
      />
      <Payroll />
    </div>
  );
}
