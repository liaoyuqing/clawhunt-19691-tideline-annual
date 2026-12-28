import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "潮线鸟会 TIDELINE · 观测清单与年报台",
  description: "虚构观鸟组织的观测清单、年报与原始导出示例应用"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="topbar">
          <div className="topbar-inner">
            <Link href="/" className="brand">潮线鸟会 <span>TIDELINE</span></Link>
            <nav className="nav" aria-label="主导航">
              <Link href="/surveys">观测清单</Link>
              <Link href="/annual">观测年报</Link>
              <Link href="/taxa">物种档案</Link>
              <a href="/api/export/raw.csv">原始导出</a>
            </nav>
          </div>
        </header>
        <main className="container">{children}</main>
        <footer>潮线鸟会 TIDELINE · 虚构示例数据，仅用于离线演练</footer>
      </body>
    </html>
  );
}
