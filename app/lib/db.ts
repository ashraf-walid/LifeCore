// lib/db.ts

import { openDB, IDBPDatabase } from "idb";
import { LifeCoreDB } from "./db.types";

export const DB_NAME = "life_core_db";
export const DB_VERSION = 2;

export const dbPromise: Promise<IDBPDatabase<LifeCoreDB>> =
  typeof window !== "undefined"
    ? openDB<LifeCoreDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains("notes")) {
            const store = db.createObjectStore("notes", {
              keyPath: "id",
            });

            store.createIndex("createdAt", "createdAt");
            store.createIndex("updatedAt", "updatedAt");
          }

          if (!db.objectStoreNames.contains("people")) {
            const store = db.createObjectStore("people", {
              keyPath: "id",
            });

            store.createIndex("createdAt", "createdAt");
            store.createIndex("updatedAt", "updatedAt");
            store.createIndex("relation", "relation");
          }
        },
      })
    : (Promise.resolve(null) as unknown as Promise<IDBPDatabase<LifeCoreDB>>);
