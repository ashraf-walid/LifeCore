# Life Core — Offline-First PWA

**Primary Language:** Arabic (RTL)  
**Design Contract:** Light & Dark Theme · Mobile-First · Arabic-First

---

## 🧠 Vision

Life Core is a personal offline-first system designed to capture, organize, connect, and recall all important aspects of life.

The goal is not just storing data — but building a living system that helps you:

- Remember
- Reflect
- Act
- Improve over time

---

## ✅ Current Status

### Infrastructure
- [x] Next.js 16 with TypeScript and strict mode enabled
- [x] Tailwind CSS v4 configured with a custom design token system
- [x] PWA configured via `@ducanh2912/next-pwa` with Workbox (Service Worker generated and working)
- [x] `manifest.json` created
- [x] Offline fallback page (`/offline`) implemented

### Design System
- [x] CSS custom properties defined for both light and dark themes
- [x] Theme priority: `data-theme` manual override → `prefers-color-scheme` OS preference → light default
- [x] Inline script in `<head>` applies the correct theme before first paint (no flash)
- [x] `ThemeProvider` — three-way preference (`'light' | 'dark' | 'system'`), stored in `localStorage` under `theme-preference`, live OS-change listener, migration from legacy `theme` key
- [x] `useTheme()` hook exposes `theme` (resolved), `preference` (stored), `setPreference()`, and `toggleTheme()`
- [x] `ThemeToggle` button — sun/moon SVG icons, uses `useSyncExternalStore` for hydration-safe mounting (no cascading setState)
- [x] Inline `<head>` script updated to read `theme-preference` key and handle `'system'` value
- [x] `themeColor` meta tag responds to both light and dark OS preferences
- [x] Tailwind theme mapped to CSS variables via `@theme inline`
- [x] Base RTL direction set on `<html dir="rtl" lang="ar">`
- [x] Cairo Arabic font loaded via `next/font/google`
- [x] Safe area insets applied (`env(safe-area-inset-top/bottom)`)
- [x] `viewport-fit=cover` set for iPhone X notch support

### Layout
- [x] `AppShell` wraps all pages — flex column, `<main>` grows, safe-area-aware top and bottom padding
- [x] `BottomNav` — 5 items with inline SVG icons + Arabic labels, design token colors, safe-area bottom padding
- [x] Home page — full Arabic date, bordered cards, Quick Actions linked to routes (ThemeToggle moved to Settings)

### Data Layer
- [x] `lib/db.types.ts` — `LifeCoreDB` interface extends `DBSchema` for fully typed `idb` usage (version 3)
- [x] `lib/db.ts` — IndexedDB opened with `openDB<LifeCoreDB>`, no `any` types, SSR-safe null guards
- [x] `notes` store — `createdAt`, `updatedAt` indexes
- [x] `people` store — `createdAt`, `updatedAt`, `relation` indexes
- [x] `links` store — `createdAt`, `updatedAt`, `category` indexes

### Features — Notes ✅
- [x] `Note` type (`features/notes/types.ts`)
- [x] Repository — `createNote`, `getAllNotes`, `deleteNote`
- [x] Zustand store — `loadNotes`, `addNote`, `removeNote`
- [x] `/notes` page — add form (Ctrl+Enter shortcut, disabled until title filled), note cards, relative timestamps, two-tap delete confirmation, empty state, note count in header

### Features — People ✅
- [x] `Person` type with `PersonRelation` union (`features/people/types.ts`)
- [x] Repository — `createPerson`, `getAllPeople`, `deletePerson`, `updatePerson` (all SSR-safe)
- [x] Zustand store — `loadPeople`, `addPerson`, `removePerson`, loading state
- [x] `/people` page — collapsible add form, relation selector, phone + notes fields, avatar icon, clickable phone link, two-tap delete, empty state, person count in header

### Features — Links ✅
- [x] `Link` type with `LinkCategory` union (`features/links/types.ts`)
- [x] Repository — `createLink`, `getAllLinks`, `deleteLink`, `updateLink` (all SSR-safe)
- [x] Zustand store — `loadLinks`, `addLink`, `removeLink`
- [x] `/links` page — collapsible add form, 6-category grid selector, favicon via Google S2 API with emoji fallback, external open button, filter bar (only shows populated categories), two-tap delete, empty state, link count in header

### Features — Settings ✅
- [x] `/settings` page — iOS-style grouped sections with dividers
- [x] **Appearance** section — three-way theme selector (☀️ فاتح / 🌙 داكن / ⚙️ تلقائي) with radio-style checkmark indicator, wired to `setPreference()`
- [x] **Data** section — storage info row (IndexedDB badge) + clear-all-data with a three-state confirmation flow (idle → confirming inline prompt → clearing → done → redirect to `/`)
- [x] **Notifications** section — placeholder row for future push notification support
- [x] **About** section — app name, description, version, platform, storage, and font info rows
- [x] **PWA** section — offline status (مفعّل badge) and Service Worker info row

---

## ⚡ Next Step

**Build the Missions module** — tasks and goals with optional due dates and completion tracking.

This is the first module that introduces **state** beyond creation and deletion. A mission can be: pending, completed, or overdue. This sets the foundation for the Reminders system later.

### Tasks

1. **Type** — create `features/missions/types.ts` with a `Mission` type
   - Fields: `id`, `title`, `description?`, `dueDate?` (timestamp), `completedAt?` (timestamp), `priority: 'low' | 'medium' | 'high'`, `tags`, `createdAt`, `updatedAt`
2. **DB** — add `missions` object store to `lib/db.types.ts` and `lib/db.ts` (bump `DB_VERSION` to 4)
   - Indexes: `createdAt`, `completedAt`, `dueDate`, `priority`
3. **Repository** — `features/missions/db/missions.repo.ts`
   - `createMission`, `getAllMissions`, `updateMission` (for toggling completion), `deleteMission`
4. **Store** — `features/missions/store/missions.store.ts`
   - `loadMissions`, `addMission`, `toggleMission`, `removeMission`
5. **Page** — `app/missions/page.tsx`
   - Two tabs/sections: **مستمرة** (pending) and **مكتملة** (completed)
   - Tap a mission card to toggle completion (with strikethrough + checkmark)
   - Priority badge on each card
   - Overdue indicator (red date) when `dueDate` has passed
   - Empty state for both sections

---

## 🏗️ Architecture

```
IndexedDB (source of truth)
    ↕
Repository Layer  (features/[name]/db/[name].repo.ts)
    ↕
Zustand Store     (features/[name]/store/[name].store.ts)
    ↕
UI Components     (app/[route]/page.tsx)
```

**Service Worker** handles asset and page caching only — no data logic lives there.

---

## 🗂️ Project Structure

```
app/
├── components/
│   ├── ThemeProvider.tsx      ✅ done  (three-way preference)
│   ├── ThemeToggle.tsx        ✅ done
│   └── layout/
│       ├── AppShell.tsx       ✅ done
│       └── BottomNav.tsx      ✅ done
├── features/
│   ├── notes/
│   │   ├── db/
│   │   │   └── notes.repo.ts  ✅ done
│   │   ├── store/
│   │   │   └── notes.store.ts ✅ done
│   │   └── types.ts           ✅ done
│   ├── people/
│   │   ├── db/
│   │   │   └── people.repo.ts ✅ done
│   │   ├── store/
│   │   │   └── people.store.ts✅ done
│   │   └── types.ts           ✅ done
│   └── links/
│       ├── db/
│       │   └── links.repo.ts  ✅ done
│       ├── store/
│       │   └── links.store.ts ✅ done
│       └── types.ts           ✅ done
├── lib/
│   ├── db.ts                  ✅ done  (DB_VERSION 3)
│   └── db.types.ts            ✅ done
├── notes/
│   └── page.tsx               ✅ done
├── people/
│   └── page.tsx               ✅ done
├── links/
│   └── page.tsx               ✅ done
├── settings/
│   └── page.tsx               ✅ done
├── missions/
│   └── page.tsx               ⬜ next
├── offline/
│   └── page.tsx               ✅ done
├── globals.css                ✅ done
├── layout.tsx                 ✅ done
└── page.tsx                   ✅ done

public/
├── icons/
│   └── icon-192x192.png
├── manifest.json              ✅ done
├── sw.js                      ✅ generated by next-pwa
└── workbox-*.js               ✅ generated by next-pwa
```

---

## 🧩 Core Data Types

### Notes

```ts
type Note = {
  id: string;
  title: string;
  content: string;
  searchText: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
};
```

### People

```ts
type PersonRelation = 'family' | 'friend' | 'coworker' | 'other';

type Person = {
  id: string;
  name: string;
  relation: PersonRelation;
  phone?: string;
  notes?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
};
```

### Links

```ts
type LinkCategory =
  | 'article' | 'video' | 'tool'
  | 'reference' | 'social' | 'other';

type Link = {
  id: string;
  url: string;
  title: string;
  description?: string;
  category: LinkCategory;
  favicon?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
};
```

### Planned — Future Entities

```ts
type Relation = {
  fromId: string;
  toId: string;
  type?: string;
};

type Reminder = {
  id: string;
  entityId: string;
  time: number;
  repeat?: 'daily' | 'weekly';
  enabled: boolean;
};
```

---

## 🎨 Design System

### Theme Tokens

| Token          | Light     | Dark      |
|----------------|-----------|-----------|
| `--bg`         | `#f8fafc` | `#0f172a` |
| `--surface`    | `#ffffff` | `#1e293b` |
| `--border`     | `#e2e8f0` | `#334155` |
| `--text-main`  | `#0f172a` | `#e2e8f0` |
| `--text-muted` | `#64748b` | `#94a3b8` |
| `--primary`    | `#2563eb` | `#3b82f6` |

### Theme Behaviour

| Signal                                | Result                                  |
|---------------------------------------|-----------------------------------------|
| `data-theme="dark"` on `<html>`       | Always dark (manual override)           |
| `data-theme="light"` on `<html>`      | Always light (manual override)          |
| OS set to dark, no stored preference  | Dark (follows OS)                       |
| OS set to light, no stored preference | Light (follows OS)                      |
| OS changes while app is open          | Follows OS (only if no manual override) |
| Stored preference in `localStorage`   | Overrides OS on next load               |

### Design Contract

| Rule          | Value                                           |
|---------------|-------------------------------------------------|
| Theme         | Light & Dark 🌙☀️ (OS default + manual toggle) |
| Language      | Arabic Only (RTL)                               |
| Navigation    | Full Bottom Nav (5 items with icons)            |
| Quick Actions | Direct buttons (no single FAB)                  |
| Layout        | Cards-based                                     |
| Density       | Comfortable                                     |
| Identity      | Calm, minimal                                   |
| Notifications | In-App + Push (push is future)                  |

---

## 📦 Tech Stack

| Concern       | Solution                         |
|---------------|----------------------------------|
| Framework     | Next.js 16 (App Router)          |
| Language      | TypeScript (strict mode)         |
| Styling       | Tailwind CSS v4                  |
| State         | Zustand                          |
| Local Storage | IndexedDB via `idb`              |
| Offline / PWA | `@ducanh2912/next-pwa` (Workbox) |
| Font          | Cairo (Arabic) via `next/font`   |

---

## 📱 Target Device

Primary design target: **iPhone X**

- Logical viewport: `375 × 812 pt`
- Pixel ratio: `3×`
- Safe area insets applied for notch and home indicator

---

## 🗺️ Life Areas (Modules)

| Module         | Status      |
|----------------|------------ |
| 📝 Notes       | ✅ Done    |
| 👥 People      | ✅ Done    |
| 🔗 Links       | ✅ Done    |
| ⚙️ Settings    | ✅ Done    |
| ✅ Missions    | ⬜ Next     |
| 💼 Work        | ⬜ Planned  |
| 💻 Programming | ⬜ Planned  |
| 🕌 Worship     | ⬜ Planned  |

### Settings — Planned Features

#### 📲 Install Button ("Add to Home Screen")

#### 🌐 PWA Explanation — How Pages Load

Add an informational card or expandable row in the **PWA** section that explains how the app works offline. This helps users understand why some pages might show stale content or why a new version requires reopening the app.

**Arabic text to display (suggested):**

> **كيف يعمل التطبيق؟**
>
> هذا التطبيق يعمل عبر تقنية PWA — مما يعني أنه يُحفظ في متصفحك ويعمل بدون إنترنت.
>
> - **أول تشغيل:** تحتاج إلى اتصال بالإنترنت لتحميل التطبيق لأول مرة.
> - **بعد ذلك:** الصفحات تُحمَّل فوراً من الذاكرة المحلية، حتى بدون إنترنت.
> - **تحديث جديد:** إذا صدر إصدار جديد، يعمل التطبيق في الخلفية على تنزيله. أغلق التطبيق وأعد فتحه لتطبيق التحديث.
> - **صفحة غير مزارة:** إذا فتحت رابطاً لم تزره من قبل وأنت غير متصل، ستظهر صفحة "غير متصل".
