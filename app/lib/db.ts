// lib/db.ts

import { openDB, IDBPDatabase } from "idb";
import { LifeCoreDB } from "./db.types";

export const DB_NAME = "life_core_db";
export const DB_VERSION = 3;

export const dbPromise: Promise<IDBPDatabase<LifeCoreDB>> =
  typeof window !== "undefined"
    ? openDB<LifeCoreDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains("notes")) {
            const notesStore = db.createObjectStore("notes", {
              keyPath: "id",
            });
            notesStore.createIndex("createdAt", "createdAt");
            notesStore.createIndex("updatedAt", "updatedAt");
          }

          if (!db.objectStoreNames.contains("people")) {
            const peopleStore = db.createObjectStore("people", {
              keyPath: "id",
            });
            peopleStore.createIndex("createdAt", "createdAt");
            peopleStore.createIndex("updatedAt", "updatedAt");
            peopleStore.createIndex("relation", "relation");
          }

          if (!db.objectStoreNames.contains("links")) {
            const linksStore = db.createObjectStore("links", {
              keyPath: "id",
            });
            linksStore.createIndex("createdAt", "createdAt");
            linksStore.createIndex("updatedAt", "updatedAt");
            linksStore.createIndex("category", "category");
          }
        },
      })
    : (Promise.resolve(null) as unknown as Promise<IDBPDatabase<LifeCoreDB>>);
