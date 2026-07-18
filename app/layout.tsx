import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import ThemeProvider from "@/components/ThemeProvider";
import NotificationSchedulerMounter from "@/components/NotificationSchedulerMounter";

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic"],
});

export const viewport: Viewport = {
  // themeColor is intentionally omitted here.
  // The inline <script> in <head> sets the correct color synchronously before
  // first paint, and ThemeProvider.syncThemeColor() keeps it in sync on every
  // theme change and route transition.
  // Adding themeColor here would cause Next.js App Router to re-inject a static
  // default value on every page navigation, producing a brief color flash.
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Life Core",
  description: "نظام تنظيم الحياة الشخصي",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    // "black-translucent" is the only iOS value that lets the status bar
    // blend with the page background colour (driven by theme-color).
    // "default" forces an opaque white bar regardless of theme-color.
    statusBarStyle: "black-translucent",
    title: "Life Core",
  },
  formatDetection: {
    telephone: false,
  },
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
          Manual theme-color meta tag — NOT declared in the viewport export.
          If declared in viewport, Next.js App Router re-injects the static
          default value on every client-side navigation, causing a brief flash
          before ThemeProvider re-syncs it.
          By placing it here as a plain <meta> and letting the inline script
          set it immediately, we avoid any flash.
        */}
        <meta name="theme-color" content="#0f172a" />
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
  var c=t==='dark'?'#0f172a':'#f8fafc';
  document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute('content',c);});
}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-bg text-text">
        <ThemeProvider>{children}</ThemeProvider>
        <NotificationSchedulerMounter />
      </body>
    </html>
  );
}
