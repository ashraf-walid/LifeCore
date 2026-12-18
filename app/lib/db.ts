// lib/db.ts

import { openDB, IDBPDatabase } from "idb";
import { LifeCoreDB } from "./db.types";

export const DB_NAME = "life_core_db";
export const DB_VERSION = 7;

export const dbPromise: Promise<IDBPDatabase<LifeCoreDB> | null> =
  typeof window !== "undefined"
    ? openDB<LifeCoreDB>(DB_NAME, DB_VERSION, {
        upgrade(db, oldVersion, newVersion ) {
          console.log(`Upgrading DB from ${oldVersion} to ${newVersion}`);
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

          if (!db.objectStoreNames.contains("missions")) {
            const missionsStore = db.createObjectStore("missions", {
              keyPath: "id",
            });
            missionsStore.createIndex("createdAt", "createdAt");
            missionsStore.createIndex("updatedAt", "updatedAt");
            missionsStore.createIndex("priority", "priority");
            missionsStore.createIndex("dueDate", "dueDate");
            missionsStore.createIndex("completedAt", "completedAt");
          }

          if (!db.objectStoreNames.contains("settings")) {
            db.createObjectStore("settings", {
              keyPath: "key",
            });
          }

          if (!db.objectStoreNames.contains("attendance")) {
            db.createObjectStore("attendance", {
              keyPath: "date",
            });
          }

          if (!db.objectStoreNames.contains("person_events")) {
            const evStore = db.createObjectStore("person_events", {
              keyPath: "id",
            });
            evStore.createIndex("personId", "personId");
            evStore.createIndex("date", "date");
            evStore.createIndex("createdAt", "createdAt");
          }
        },
        blocked() {
          console.warn("IndexedDB open blocked: Close other tabs!");
        },
        blocking() {
          console.warn("IndexedDB blocking: DB version change pending.");
        },
        terminated() {
          console.error("IndexedDB terminated unexpectedly.");
        },
      }).catch((err) => {
        console.error("Failed to open IndexedDB:", err);
        return null;
      })
    : Promise.resolve(null);
