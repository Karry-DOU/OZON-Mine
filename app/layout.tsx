import type { Metadata } from "next";
import reportAssets from "../public/native-report.manifest.json";
import "./globals.css";
import "./price-alert-summary.css";
import "./atmospheric-glass.css";
import "./price-updates.css";
import "./account-permissions.css";
import "./price-editing.css";
import "./workbench-theme.css";
import "./workbench-type.css";
import "./price-workspace.css";
import "./sync-button.css";
import "./order-monitor.css";
import "./reason-breakdown.css";
import "./compact.css";

export const metadata: Metadata = {
  title: "K · OZON 工作台",
  description: "按集群和货号监控库存、预测补货需求。",
  icons: {
    icon: "/ozon-glass.webp",
    shortcut: "/ozon-glass.webp",
  },
};

const restoreAppearance = `try {
  const root = document.documentElement;
  root.dataset.theme = localStorage.getItem('kroom:theme') === 'dark' ? 'dark' : 'light';
  root.dataset.material = 'solid';
} catch{/* Storage may be disabled. Keep the in-memory preference or default. */}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-theme="light" data-material="solid" suppressHydrationWarning>
      <head><link rel="stylesheet" href={"/unified.css?v="+reportAssets["unified.css"]}/><script dangerouslySetInnerHTML={{__html:restoreAppearance}}/></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
