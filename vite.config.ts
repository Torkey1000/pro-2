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
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/](xlsx|jspdf|jspdf-autotable|html2canvas|file-saver)[\\/]/.test(id)) return "vendor-export";
          if (/[\\/](recharts|d3-[^\\/]+)[\\/]/.test(id)) return "vendor-charts";
          if (id.includes("@supabase")) return "vendor-supabase";
          if (id.includes("@radix-ui")) return "vendor-radix";
          if (/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return "vendor-react";
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
