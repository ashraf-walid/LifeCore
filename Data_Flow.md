# LifeCore Data Flow (Notes Feature)

The application follows a clean architecture that separates concerns between the UI, state management, and the database to ensure speed and local-first reliability.

## 1. System Layers

### 📄 1. Patterns (Types) - `types.ts`
* The source of truth for the data structure.
* Defines the essential fields for each note, such as `id`, `title`, `content`, `createdAt`, etc.

### 🏠 2. Infrastructure (DB Config) - `db.ts`
* Initializes and opens the local `IndexedDB` database in the browser.
* Ensures that the necessary object stores (tables) and indices exist.

### 🏢 3. Repository - `notes.repo.ts`
* Acts as the direct bridge between the database and the rest of the application.
* Contains CRUD operations (Create, Read, Delete) to interact with IndexedDB.
* Abstracts the database logic away from the UI and Store.

### 🧠 4. State Management (Store) - `notes.store.ts`
* Built with **Zustand** to manage application data in memory.
* Serves as the "Single Source of Truth" for the UI.
* Synchronizes both the database and the memory state simultaneously.

### 🖥️ 5. User Interface (UI) - `page.tsx`
* The interactive layer the user sees.
* Subscribes to the Store's state; any update in the store triggers an automatic re-render without page refreshes.

---

## 2. Data Flow Diagram

```mermaid
graph LR
    User([User]) --> UI[UI - Page]
    UI --> Store[Store - Zustand]
    Store --> Repo[Repository]
    Repo --> DB[(Database - IndexedDB)]
    DB -.-> Repo
    Repo -.-> Store
    Store -.-> UI
```

---

## 3. Why is it Instant? (Optimistic Reactivity)
The reason added notes appear immediately is that `notes.store.ts` updates the displayed list in memory (the React state) as soon as the `addNote` action is triggered. Since the UI is "reactive" and bound to this store, it re-renders in milliseconds. Meanwhile, the actual database persistence happens asynchronously in the background.

---
> [!TIP]
> This design ensures a lightning-fast "Offline-First" experience while guaranteeing that data persists even if the browser is closed or refreshed.
