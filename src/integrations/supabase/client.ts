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
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "implicit", detectSessionInUrl: true },
});