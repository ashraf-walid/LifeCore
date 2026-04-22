# Life Core — Offline-First PWA

**Primary Language:** Arabic (RTL support)

## Overview

Life Core is a personal offline-first system to capture, organize,
and recall all important aspects of life.

## Core Concepts

- Entities:  can be anything (people, places, things, ideas, etc.)
- Tags:      used to categorize entities
- Relations: used to link entities together
- Reminders: used to remind you of things

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4
- **Offline Storage:** IndexedDB (with **`idb`** promise-based wrapper)
- **Offline Support:** Service Worker (via **`@ducanh2912/next-pwa`**)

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

### 1. RTL / Arabic Support
- Tailwind CSS v4 supports logical properties (e.g. `ms-`, `me-`, `ps-`, `pe-`) which are RTL-aware out of the box — use these instead of `ml-`, `mr-`, `pl-`, `pr-`.
- Set `<html dir="rtl" lang="ar">` in your root `layout.tsx`. This is the single most important step.
- Choose an Arabic-friendly font (e.g. **Noto Kufi Arabic**, **Cairo**, **Tajawal**) and load it via `next/font`.
- Common mistakes: Using left/right instead of start/end

### 2. Mobile Viewport / Safe Areas
For iPhone X and newer notch/Dynamic Island devices, add the `viewport-fit=cover` meta tag and use CSS environment variables:
- `env(safe-area-inset-top)`
- `env(safe-area-inset-bottom)`

This prevents content from being hidden behind the notch or home indicator.

### 3. Project Structure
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

### 4. TypeScript Strictness
Enable `"strict": true` in `tsconfig.json` from day one. It's much harder to add later and will save you many bugs.

### 5. State Management
Since all data lives in IndexedDB (no backend), decide early how you'll manage app state. Options range from React Context (simple) to **Zustand** (lightweight, great for this scale) to **TanStack Query** with a custom IndexedDB adapter.

IndexedDB = Source of truth
Zustand = Runtime state

## Design Principles

- Offline-first
- Mobile-first
- Arabic-first (RTL)
- Extensible system

## Design Contract

- Dark Mode Only 🌙
- Arabic Only (RTL)
- Full Bottom Nav (5 elements)
- Quick Actions Direct (Not a single FAB)
- Home = Balanced
- UI = Cards
- Density = Comfortable
- Identity = Calm
- Notifications = In-App + Push
- Future-proof = Yes