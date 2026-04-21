import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: '#000000', // It controls the color of the browser interface surrounding your site (especially on mobile
  width: 'device-width', // Make the website width equal to the device screen width
  initialScale: 1, // Set the initial zoom level to 100%
  maximumScale: 1, // Prevent the user from zooming in or out
}

export const metadata: Metadata = {
  title: "Life Core",
  description: "Organize your life",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      dir="rtl" lang="ar"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
