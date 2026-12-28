import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    mode === 'development' &&
    componentTagger(),
  ].filter(Boolean),
  build: {
    chunkSizeWarningLimit: 700,
    // لا تحميل مسبق لحزم التصدير/الرسوم في الصفحة الأولى؛ تُنزَّل
    // عند فتح قسم يحتاجها فعلاً.
    modulePreload: {
      resolveDependencies: (_filename: string, deps: string[]) =>
        deps.filter((d) => !/vendor-(export|charts)/.test(d)),
    },
    rollupOptions: {
      output: {
        // حزم بائع مستقرة قابلة للتخزين: تنزيل القسم لا يعيد تنزيل
        // React/Supabase/Radix، وExcel/PDF/الرسوم لا تدخل التحميل الأول.
        // لا manualChunks: تقسيم البائع يدوياً خلق استيراداً دائرياً
        // (vendor-charts تستورد React قبل تهيئته) فصارت الصفحة بيضاء
        // رغم 200. تقسيم Rollup الطبيعي مع lazy routes آمن ومقاس.
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
