import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import {
  APP_NAME,
  APP_TAGLINE,
  BRAND_NAME,
  COMPANY_ADDRESS,
  COMPANY_NAME,
} from "@/lib/brand";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const APP_DESCRIPTION =
  `${BRAND_NAME} (${COMPANY_NAME}) — Trụ sở: ${COMPANY_ADDRESS}. ` +
  "Hệ thống quản lý tập trung đơn hàng từ Web boisaffron.vn, Haravan Sale, Facebook và Hợp đồng Doanh nghiệp, " +
  "đồng bộ realtime 2 tab Google Sheets Khách lẻ & Doanh nghiệp.";

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: `${APP_NAME} — ${APP_TAGLINE}`,
  description: APP_DESCRIPTION,
  authors: [{ name: COMPANY_NAME }],
  keywords: [BRAND_NAME, COMPANY_NAME, "quản lý đơn hàng Tết", "Google Sheets", "Haravan"],
  openGraph: {
    title: `${APP_NAME} — ${BRAND_NAME}`,
    description: APP_DESCRIPTION,
    siteName: APP_NAME,
    locale: "vi_VN",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={beVietnamPro.variable}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
