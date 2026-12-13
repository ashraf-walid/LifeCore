# LifeCore

**Live app:** https://life-core-bice.vercel.app

LifeCore is a mobile-first, offline-first Arabic RTL Progressive Web App for personal finance and everyday life management. It is designed for fast phone use: important balances, installment due dates, people, suppliers, tasks, notes, and saved links are available in a simple interface without showing large amounts of information at once.

## Highlights

- Personal finance with wallets, income, expenses, transfers, receivables, payables, product costs, commissions, and person statements
- Installment plans with due-date tracking and scheduled Web Push reminders
- People and supplier records with balances and statements
- Missions/tasks with ongoing-item badges
- Notes and saved links, including last-opened indicators for links
- App-wide Arabic-insensitive search across finance records, people, products, suppliers, tasks, notes, and links
- Offline fallback, installable PWA behavior, light/dark themes, and Arabic RTL layout
- Persistent, version-checked local caching so repeat phone opens are fast and use less mobile data
- Session verification and a sensitive-numbers lock for financial data

## Tech stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **UI:** Tailwind CSS 4, Arabic RTL, mobile-first design
- **State and local data:** Zustand, IndexedDB via `idb`
- **Server data:** MongoDB with Mongoose, Supabase services where used by the app
- **PWA and notifications:** Service Worker, Web Push, Vercel Cron
- **Authentication:** JWT-based session handling

## Architecture

LifeCore keeps the interface simple while separating finance, people, suppliers, missions, notes, links, search, and settings into feature modules. Read-mostly finance views use a persistent local cache gated by a lightweight server version check; the cache is cleared on logout. Installment reminders are generated server-side on a daily schedule so opening the app is not required to receive them.

## Run locally

```bash
npm install
npm run dev
```

Create `.env.local` with the services you want to enable. Depending on the feature set, the app uses variables such as:

```env
MONGODB_URI=
JWT_SECRET=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
ADMIN_USERNAME=
ADMIN_PASSWORD=
```

## Scripts

```bash
npm run dev     # development server
npm run build   # production build
npm run start   # production server
npm run lint    # ESLint
```

## Status

Active personal project, deployed on Vercel and used on mobile. The product direction is deliberately practical: less entry friction, clear reminders, and quick access to old records when they are needed.

## Author

**Ashraf Elgezery** — Full-Stack Developer building Arabic RTL financial and operational systems.

- Portfolio: https://ashraf-portfolio-seven.vercel.app
- GitHub: https://github.com/ashraf-walid
