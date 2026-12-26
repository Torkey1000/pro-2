import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Projects from "@/components/projects/Projects";

export default function ProjectsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title={tr("المشاريع")}
        description={tr("عقود ومراحل ومهام وميزانية وربحية ومخاطر وأوامر تغيير — إدارة مشاريع كاملة")} />
      <Projects />
    </div>
  );
}
