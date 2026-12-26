import { t as tr } from "../../i18n";
import PageHeader from "@/components/PageHeader";
import Attendance from "@/components/attendance/Attendance";

export default function AttendancePage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title={tr("الحضور والانصراف")}
        description={tr("جداول دوام وتسجيل يدوي وQR وملخص شهري يغذي مسير الرواتب")}
      />
      <Attendance />
    </div>
  );
}
