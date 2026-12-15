// app/layout.tsx
import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import PWASetup from "./components/PWASetup";
import { ThemeProvider } from "./components/ThemeProvider";
import { LocaleProvider } from "@/lib/i18n";
import { beuiMessages } from "@/lib/beui-messages";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "DayMind",
  description: "Lucid Planner · AI 日程与习惯助手",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-512.png", apple: "/icon-512.png" },
  appleWebApp: { capable: true, title: "DayMind", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef2fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1020" },
  ],
};

/**
 * 首屏同步脚本：在 React 水合前按 localStorage 与系统偏好给 <html> 加 .dark，
 * 避免深色用户看到一帧浅色闪烁。非法存储值按「跟随系统」处理。
 */
const themeInitScript = `(function(){try{var s=localStorage.getItem('daymind-theme');var m=(s==='light'||s==='dark'||s==='system')?s:'system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className={`${geistSans.variable} antialiased`}>
        {/* beUI 组件的无障碍文案与数字格式统一按简体中文；应用自身文案不经过这里 */}
        <ThemeProvider>
          <LocaleProvider locale="zh-CN" messages={beuiMessages}>
            {children}
          </LocaleProvider>
        </ThemeProvider>
        <PWASetup />
      </body>
    </html>
  );
}
