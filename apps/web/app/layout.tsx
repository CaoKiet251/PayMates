import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PayMates — Quản lý chi tiêu nhóm",
  description: "Quản lý chi tiêu nhóm, bóc tách hóa đơn bằng AI OCR và đối soát VietQR.",
  icons: {
    icon: '/assets/agent/smile.jpg',
    shortcut: '/assets/agent/smile.jpg',
    apple: '/assets/agent/smile.jpg',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
