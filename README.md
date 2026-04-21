# Life Core — Offline-First PWA

**Primary Language:** Arabic (RTL support)

## Overview

Life Core is a Progressive Web App (PWA) designed to run primarily on mobile phones. As the name suggests, 
the goal of this application is to help organize and manage the core areas of my life in one place.

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4
- **Offline Storage:** IndexedDB (for all application data)
- **Offline Support:** Service Worker (for caching pages and assets)

## Mobile-First Design

All layouts are designed starting from the mobile screen size, with a primary target device of the **iPhone X**:

- **Logical viewport:** 375 × 812 pt
- **Pixel ratio:** 3× (logical scale factor)

The application is built to display correctly and comfortably on phone screens.

## Life Areas (Modules)

The app covers the following areas of life:

- 🕌 Worship of God
- 👨‍👩‍👧‍👦 Family
- 👥 Friends & Coworkers
- 💼 Current Work
- 💻 Programming
- 📝 Notes
- ✅ Missions (Tasks & Goals)

## PWA Features

- **Service Worker** — caches pages and static assets for offline access
- **IndexedDB** — persists all user data locally in the browser
- **Offline-first** — the app is fully functional without an internet connection
```

---

Here is my feedback before you write any code:

---

## Feedback & Recommendations

### 1. PWA Setup with Next.js 16
Next.js does not include a built-in Service Worker. You'll need a dedicated PWA package. The most popular option is **`next-pwa`**, but verify it supports Next.js 16 before installing — some versions only go up to Next.js 14/15. A solid alternative that is actively maintained is **`@ducanh2912/next-pwa`** or **`serwist`** (which `next-pwa` was migrated to). Check compatibility carefully.

### 2. RTL / Arabic Support
- Tailwind CSS v4 supports logical properties (e.g. `ms-`, `me-`, `ps-`, `pe-`) which are RTL-aware out of the box — use these instead of `ml-`, `mr-`, `pl-`, `pr-`.
- Set `<html dir="rtl" lang="ar">` in your root `layout.tsx`. This is the single most important step.
- Choose an Arabic-friendly font (e.g. **Noto Kufi Arabic**, **Cairo**, **Tajawal**) and load it via `next/font`.
- Common mistakes: Using left/right instead of start/end

### 3. IndexedDB Abstraction
Raw IndexedDB has a verbose, callback-based API. Consider using a wrapper library like **`idb`** (a tiny, promise-based wrapper by Jake Archibald) to keep your data layer clean and maintainable.

### 4. Mobile Viewport / Safe Areas
For iPhone X and newer notch/Dynamic Island devices, add the `viewport-fit=cover` meta tag and use CSS environment variables:
- `env(safe-area-inset-top)`
- `env(safe-area-inset-bottom)`

This prevents content from being hidden behind the notch or home indicator.

### 5. Project Structure
Since you have multiple life modules, plan a clear folder structure early. A feature-based structure inside `app/` works well:
```/dev/null/structure.txt#L1-10
app/
  worship/
  family/
  friends/
  work/
  programming/
  notes/
  missions/
```

### 6. TypeScript Strictness
Enable `"strict": true` in `tsconfig.json` from day one. It's much harder to add later and will save you many bugs.

### 7. State Management
Since all data lives in IndexedDB (no backend), decide early how you'll manage app state. Options range from React Context (simple) to **Zustand** (lightweight, great for this scale) to **TanStack Query** with a custom IndexedDB adapter.

IndexedDB = source of truth
Zustand = cache in memory