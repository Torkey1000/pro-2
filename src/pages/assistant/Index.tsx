import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Assistant from "@/components/assistant/Assistant";

export default function AssistantPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("مساعد النظام")}
        description={tr("إجابات من بيانات النظام المحلية بمصادر وروابط وأرقام، وإجراءات مقترحة بلا تنفيذ وبلا مفتاح خارجي")}
      />
      <Assistant />
    </div>
  );
}
