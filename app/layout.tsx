import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import ThemeProvider from "@/components/ThemeProvider";

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic"],
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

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
      dir="rtl"
      lang="ar"
      className={`${cairo.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/*
          Runs synchronously before first paint.
          Reads the new 'theme-preference' key ('light' | 'dark' | 'system').
          Falls back to the legacy 'theme' key written by older versions.
          Defaults to the OS preference when nothing is stored.
          Sets data-theme on <html> so CSS variables resolve immediately.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{
  var p=localStorage.getItem('theme-preference');
  if(!p){var l=localStorage.getItem('theme');if(l==='light'||l==='dark'){p=l;}}
  var dark=window.matchMedia('(prefers-color-scheme: dark)').matches;
  var t=(p==='light'||p==='dark')?p:(dark?'dark':'light');
  document.documentElement.setAttribute('data-theme',t);
}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-bg text-text">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
