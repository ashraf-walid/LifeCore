import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  workboxOptions: {
    skipWaiting: true, // Once you have downloaded the new update, activate it immediately and kill the old version, even if the user is still browsing the site.
    clientsClaim: true, // The new Service Worker immediately takes control of the current page and begins serving it.
    runtimeCaching: [
      {
        urlPattern: ({ request, url, sameOrigin }) => {
          return sameOrigin && !url.pathname.startsWith("/api/");
        },
        handler: 'NetworkFirst',
        options: {
          cacheName: 'app-pages-cache',
          networkTimeoutSeconds: 2, // Fallback to cache quickly if network is slow
          expiration: {
            maxEntries: 32,
            maxAgeSeconds: 30 * 24 * 60 * 60,
          },
        },
      },
    ],
  },
  fallbacks: {
    document: "/offline",
  },
});

const nextConfig: NextConfig = {
  /* config options here */
};

export default withPWA(nextConfig);
