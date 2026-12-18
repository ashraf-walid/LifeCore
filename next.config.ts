import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  // Never reload the page under the user when connectivity returns
  // (e.g. mid-adhkar counting); caches refresh in the background instead.
  reloadOnOnline: false,
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
    runtimeCaching: [
      // Pages + RSC payloads: serve from cache instantly (offline-first,
      // fast loading), refresh in the background. Overrides the default
      // NetworkFirst entries (same cacheName) which waited on the network
      // and expired after a day.
      {
        urlPattern: ({ request, url: { pathname }, sameOrigin }) =>
          "1" === request.headers.get("RSC") &&
          "1" === request.headers.get("Next-Router-Prefetch") &&
          sameOrigin &&
          !pathname.startsWith("/api/"),
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "pages-rsc-prefetch",
          expiration: { maxEntries: 64, maxAgeSeconds: 30 * 86400 },
        },
      },
      {
        urlPattern: ({ request, url: { pathname }, sameOrigin }) =>
          "1" === request.headers.get("RSC") &&
          sameOrigin &&
          !pathname.startsWith("/api/"),
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "pages-rsc",
          expiration: { maxEntries: 64, maxAgeSeconds: 30 * 86400 },
        },
      },
      {
        urlPattern: ({ url: { pathname }, sameOrigin }) =>
          sameOrigin && !pathname.startsWith("/api/"),
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "pages",
          expiration: { maxEntries: 64, maxAgeSeconds: 30 * 86400 },
        },
      },
      // APIs: data already lives in localStorage/IndexedDB; this cache is
      // only a backup, so fail fast offline instead of hanging 10s.
      {
        urlPattern: ({ sameOrigin, url: { pathname } }) =>
          sameOrigin && pathname.startsWith("/api/"),
        handler: "NetworkFirst",
        method: "GET",
        options: {
          cacheName: "apis",
          expiration: { maxEntries: 32, maxAgeSeconds: 7 * 86400 },
          networkTimeoutSeconds: 4,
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
