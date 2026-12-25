import {
  LayoutDashboard,
  Wallet,
  Users,
  Calculator,
  FileText,
  Settings,
  UserSquare2,
  FolderKanban,
  Briefcase,
  BarChart3,
  CircleDollarSign,
} from "lucide-react";
import { MenuItem } from "@/types/navigation";

/**
 * قائمة التنقّل: روابط للمسارات الموجودة فعلياً فقط.
 * أُزيلت الروابط الميتة (/capital، /tax-reports، /tax-records، /payroll،
 * /company، /calendar) حتى تُبنى صفحاتها، بدل تحويل صامت للوحة المعلومات.
 */
export function getNavigationMenu(): MenuItem[] {
  return [
    {
      title: "لوحة المعلومات",
      icon: LayoutDashboard,
      href: "/dashboard",
      group: "الرئيسية",
    },
    {
      title: "المحاسبة",
      icon: Wallet,
      href: "/accounting",
      group: "المالية",
      children: [
        {
          title: "القيود اليومية",
          icon: FileText,
          href: "/accounting",
        },
        {
          title: "التقارير المالية",
          icon: BarChart3,
          href: "/financial",
        },
      ],
    },
    {
      title: "إدارة الشركاء",
      icon: Briefcase,
      href: "/partners",
      group: "المالية",
    },
    {
      title: "الزكاة والضرائب",
      icon: Calculator,
      href: "/zakat",
      group: "المالية",
      children: [
        {
          title: "حاسبة الزكاة",
          icon: CircleDollarSign,
          href: "/zakat",
        },
      ],
    },
    {
      title: "الموارد البشرية",
      icon: Users,
      href: "/hr",
      group: "التشغيل",
      children: [
        {
          title: "الموظفين",
          icon: Users,
          href: "/hr",
        },
      ],
    },
    {
      title: "إدارة المشاريع",
      icon: FolderKanban,
      href: "/projects",
      group: "التشغيل",
    },
    {
      title: "إدارة العملاء",
      icon: UserSquare2,
      href: "/clients",
      group: "التشغيل",
    },
    {
      title: "المستندات",
      icon: FileText,
      href: "/documents",
      group: "الشركة",
    },
    {
      title: "إدارة النظام",
      icon: Settings,
      href: "/settings",
      group: "النظام",
      disabled: false,
    },
  ];
}
