import { t as tr, currentLocale } from '../i18n';
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

const NotFound = () => {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-6 text-xl text-muted-foreground">{tr("الصفحة المطلوبة غير موجودة")}</p>
        <Button asChild>
          <Link to="/dashboard">{tr("العودة إلى لوحة المعلومات")}</Link>
        </Button>
      </div>
    </div>
  );
};

export default NotFound;
