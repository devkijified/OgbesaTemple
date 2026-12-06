import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Babalawo",
  description:
    "A Babalawo's own record house: client files, idafa sessions, payments, invoices and a workspace, with a passcode each client uses to track their own progress.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/assets/icon.webp",
    apple: "/icons/apple-180.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Babalawo",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  userScalable: false,
  colorScheme: "light dark",
  themeColor: "#141b31",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
