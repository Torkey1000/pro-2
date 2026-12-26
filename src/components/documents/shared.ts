import { t as tr, formatNumber } from "../../i18n";
import type { OwnerKind } from "./calc";

export const OWNER_LABEL: Record<OwnerKind, string> = {
  company: "مستند شركة", employee: "مستند موظف", partner: "مستند شريك",
};

export function daysLeftText(daysLeft: number | null): string {
  if (daysLeft === null) return tr("غير مسجل");
  if (daysLeft < 0) return tr("انتهى منذ {0} يوم", formatNumber(Math.abs(daysLeft)));
  if (daysLeft === 0) return tr("ينتهي اليوم");
  return tr("متبقي {0} يوم", formatNumber(daysLeft));
}
