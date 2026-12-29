import { t as tr } from "../../i18n";
import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Upload } from "lucide-react";
import * as XLSX from "xlsx";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { db, str } from "@/lib/ops";
import { fetchCurrentCompanyId } from "@/lib/currentCompany";
import { subscriptionLimitError } from "@/lib/subscriptionGuard";
import { logAudit } from "@/lib/audit";
import { mapEmployeeImport } from "./importCalc";

/* استيراد Excel حقيقي: يقرأ الورقة، يتحقق، يمنع تكرار الهوية،
   ويحفظ دفعة واحدة في employees؛ النتيجة بعدّاد محفوظ/مكرر/خطأ
   صريح، ولا نجاح مدعى بلا حفظ. */
const EmployeeImport: React.FC = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function processFile(file: File) {
    setBusy(true);
    try {
      const limitError = await subscriptionLimitError("employees");
      if (limitError) {
        toast({ title: tr("حد الاشتراك"), description: tr(limitError), variant: "destructive" });
        return;
      }
      if (file.size > 5*1024*1024) throw new Error(tr("حجم الملف يتجاوز 5MB"));
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      if (sheetRows.length > 5000) throw new Error(tr("الملف يتجاوز حد 5000 صف"));
      if (!sheetRows.length) throw new Error(tr("الملف لا يحتوي على بيانات"));
      const companyId = await fetchCurrentCompanyId();
      if (!companyId) throw new Error(tr("تعذر تحديد الشركة الحالية للاستيراد"));
      const existing = await db.from("employees").select("*");
      const existingIds = (existing.data ?? [])
        .filter((e) => !e.company_id || str(e.company_id) === companyId)
        .map((e) => str(e.identity_number));
      const { rows, errors, skippedDuplicates } = mapEmployeeImport(sheetRows, existingIds);
      if (!rows.length) {
        toast({
          title: tr("لم يُحفظ أي موظف"),
          description: errors[0] ?? tr("كل الصفوف مكررة بالهوية أو ناقصة الاسم"),
          variant: "destructive",
        });
        return;
      }
      const { data: auth } = await db.auth.getUser();
      const payload = rows.map((r) => ({ ...r, company_id: companyId, created_by: auth.user?.id ?? null }));
      let res = await db.from("employees").insert(payload);
      if (res.error && /column|schema/i.test(res.error.message)) {
        // قبل هجرة مرحلة 4: احفظ الأساسي بلا أعمدة التأمينات الجديدة، معلناً.
        const stripped = payload.map((r) => {
          const copy = { ...r } as Record<string, unknown>;
          delete copy.gosi_new_system;
          delete copy.other_allowances_amount;
          delete copy.iban;
          delete copy.bank_name;
          return copy;
        });
        res = await db.from("employees").insert(stripped);
        if (!res.error) {
          toast({ title: tr("حُفظ الأساسي — نظام التأمينات والبدلات الرقمية بعد تطبيق هجرة مرحلة 4") });
        }
      }
      if (res.error) throw new Error(res.error.message);
      await logAudit("الموارد البشرية", "employees", "استيراد Excel",
        `${rows.length} موظف، مكرر متجاوز ${skippedDuplicates}، أخطاء ${errors.length}`);
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast({
        title: tr("تم استيراد وحفظ {0} موظف", rows.length),
        description: [
          skippedDuplicates ? tr("تجاوز {0} مكرر بالهوية", skippedDuplicates) : "",
          errors.length ? tr("{0} صف بأخطاء لم يُحفظ: {1}", errors.length, errors[0]) : "",
        ].filter(Boolean).join("؛ ") || undefined,
      });
    } catch (error) {
      toast({
        title: tr("خطأ في معالجة الملف"),
        description: error instanceof Error ? error.message : tr("حدث خطأ أثناء معالجة الملف المستورد."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <>
      <input ref={fileInputRef} type="file" style={{ display: "none" }}
        accept=".xlsx,.xls,.csv"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void processFile(f); }} />
      <Button variant="outline" size="sm" className="flex items-center gap-2"
        disabled={busy} onClick={() => fileInputRef.current?.click()}>
        <Upload className="h-4 w-4" />
        {busy ? tr("جارٍ الاستيراد والحفظ…") : tr("استيراد من Excel")}
      </Button>
    </>
  );
};

export default EmployeeImport;
