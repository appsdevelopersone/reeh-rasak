import type { Metadata } from "next";
import "./globals.css";

// القيمة الافتراضية للمرحلة الأولى؛ عند دمج next-intl فعليًا (T-03 تكملة)
// يُستبدل هذا بمنطق قراءة اللغة من الكوكيز/الجلسة وتمريرها هنا ديناميكيًا.
const DEFAULT_LOCALE: "ar" | "en" = "ar";

export const metadata: Metadata = {
  title: "ريّح راسك",
  description: "إدارة المصروفات والتسويات الجماعية — صاحب المشروع: أمجد حمودة",
  manifest: "/manifest.json", // يُنشأ فعليًا عند تنفيذ T-72 (PWA)
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const dir = DEFAULT_LOCALE === "ar" ? "rtl" : "ltr";
  return (
    <html lang={DEFAULT_LOCALE} dir={dir}>
      <body className="bg-[#EFF3EE] text-[#122019] font-body min-h-screen">{children}</body>
    </html>
  );
}
