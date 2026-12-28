// عميل Supabase الموحد للتطبيق. القيم تأتي من متغيرات البيئة عند توفرها.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://rosmvxigwcoclamawjps.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJvc212eGlnd2NvY2xhbWF3anBzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg5ODU4NTQsImV4cCI6MjA1NDU2MTg1NH0.rhbc7ns0dKio6LmATIbcQ0SFuUq-nFh3ZyOQZ3cr-QA";

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

// implicit صراحة: روابط لوحة Supabase (دعوة/استعادة) تأتي ببيانات الجلسة
// في الـhash، وPKCE يحتاج code_verifier في متصفح من بدأ الطلب فلا يعمل
// مع روابط أرسلها مسؤول من اللوحة إلى جوال العميل.
// قفل مصادقة بمهلة: updateUser في auth-js يطلب القفل بلا مهلة (-1)،
// فإذا أمسكه تبويب آخر (تبويبات كثيرة على الجوال) علّق تعيين كلمة المرور
// للأبد بلا طلب PUT. هنا ننتظر القفل 3 ثوانٍ كحد أقصى ثم ننفذ بدونه
// بدل التعليق الصامت.
async function boundedAuthLock<R>(
  name: string,
  acquireTimeout: number,
  fn: () => Promise<R>,
): Promise<R> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return fn();
  if (acquireTimeout === 0) {
    return locks.request(name, { mode: "exclusive", ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error(`Acquiring lock "${name}" immediately failed`);
      return fn();
    });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    return await locks.request(name, { mode: "exclusive", signal: controller.signal }, async () => fn());
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return fn();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "implicit", detectSessionInUrl: true, lock: boundedAuthLock },
});