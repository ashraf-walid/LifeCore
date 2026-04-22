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
- [x] `ThemeProvider` client component syncs theme with `localStorage` and listens for OS changes
- [x] `useTheme()` hook exposes `theme`, `setTheme()`, and `toggleTheme()` to any component
- [x] `ThemeToggle` button component — sun/moon SVG icons, wired to `useTheme()`
- [x] `themeColor` meta tag responds to both light and dark OS preferences
- [x] Tailwind theme mapped to CSS variables via `@theme inline`
- [x] Base RTL direction set on `<html dir="rtl" lang="ar">`
- [x] Cairo Arabic font loaded via `next/font/google`
- [x] Safe area insets applied (`env(safe-area-inset-top/bottom)`)
- [x] `viewport-fit=cover` set for iPhone X notch support

### Layout
- [x] `AppShell` wraps all pages — flex column, `<main>` grows, safe-area-aware bottom padding
- [x] `BottomNav` — 5 items with inline SVG icons + Arabic labels, design token colors, safe-area bottom padding
- [x] Home page — theme toggle in header, full Arabic date, bordered cards, Quick Actions linked to routes

### Data Layer
- [x] `lib/db.types.ts` — `LifeCoreDB` interface extends `DBSchema` for fully typed `idb` usage
- [x] `lib/db.ts` — IndexedDB opened with `openDB<LifeCoreDB>`, no `any` types, SSR-safe
- [x] `notes` object store with `createdAt` and `updatedAt` indexes
- [x] `Note` type defined (`features/notes/types.ts`)
- [x] Notes repository (`features/notes/db/notes.repo.ts`) — `createNote`, `getAllNotes`, `deleteNote`
- [x] Zustand notes store (`features/notes/store/notes.store.ts`) — `loadNotes`, `addNote`, `removeNote`

### Pages
- [x] `/` — Home page (Arabic UI, theme toggle, linked quick actions)
- [x] `/notes` — Notes page — fully styled, Arabic, add form with Ctrl+Enter shortcut, relative timestamps, two-tap delete confirmation, empty state
- [x] `/offline` — Offline fallback page (Arabic)

---

## ⚡ Next Step

**Build the People module** — following the exact same architecture pattern established by Notes.

The People module stores contacts: family members, friends, and coworkers. It is the second simplest module (no reminders yet) and will validate that the feature architecture scales cleanly.

### Tasks

1. **Type** — create `features/people/types.ts` with a `Person` type
2. **DB** — add the `people` object store to `lib/db.types.ts` and `lib/db.ts` (bump `DB_VERSION` to 2)
3. **Repository** — create `features/people/db/people.repo.ts` with `createPerson`, `getAllPeople`, `deletePerson`
4. **Store** — create `features/people/store/people.store.ts` with Zustand (`loadPeople`, `addPerson`, `removePerson`)
5. **Page** — create `app/people/page.tsx` — styled to the design contract, fully Arabic, with add form, cards list, empty state, and two-tap delete confirmation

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
│   ├── ThemeProvider.tsx      ✅ done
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
│   └── people/
│       ├── db/
│       │   └── people.repo.ts ⬜ next
│       ├── store/
│       │   └── people.store.ts⬜ next
│       └── types.ts           ⬜ next
├── lib/
│   ├── db.ts                  ✅ done
│   └── db.types.ts            ✅ done
├── notes/
│   └── page.tsx               ✅ done
├── people/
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

### Implemented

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

### Planned — People

```ts
type Person = {
  id: string;
  name: string;
  relation: 'family' | 'friend' | 'coworker' | 'other';
  phone?: string;
  notes?: string;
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

| Rule          | Value                                            |
|---------------|--------------------------------------------------|
| Theme         | Light & Dark 🌙☀️ (OS default + manual toggle)  |
| Language      | Arabic Only (RTL)                                |
| Navigation    | Full Bottom Nav (5 items with icons)             |
| Quick Actions | Direct buttons (no single FAB)                   |
| Layout        | Cards-based                                      |
| Density       | Comfortable                                      |
| Identity      | Calm, minimal                                    |
| Notifications | In-App + Push (push is future)                   |

---

## 📦 Tech Stack

| Concern       | Solution                          |
|---------------|-----------------------------------|
| Framework     | Next.js 16 (App Router)           |
| Language      | TypeScript (strict mode)          |
| Styling       | Tailwind CSS v4                   |
| State         | Zustand                           |
| Local Storage | IndexedDB via `idb`               |
| Offline / PWA | `@ducanh2912/next-pwa` (Workbox)  |
| Font          | Cairo (Arabic) via `next/font`    |

---

## 📱 Target Device

Primary design target: **iPhone X**

- Logical viewport: `375 × 812 pt`
- Pixel ratio: `3×`
- Safe area insets applied for notch and home indicator

---

## 🗺️ Life Areas (Modules)

| Module        | Status       |
|---------------|--------------|
| 📝 Notes      | ✅ Done       |
| 👥 People     | ⬜ Next       |
| 🔗 Links      | ⬜ Planned    |
| ✅ Missions   | ⬜ Planned    |
| 💼 Work       | ⬜ Planned    |
| 💻 Programming| ⬜ Planned    |
| 🕌 Worship    | ⬜ Planned    |