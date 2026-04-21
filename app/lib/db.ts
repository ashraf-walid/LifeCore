// lib/db.ts

import { openDB } from 'idb';

export const DB_NAME = 'life_core_db';
export const DB_VERSION = 1;

export const dbPromise = typeof window !== 'undefined'
  ? openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notes')) {
          const store = db.createObjectStore('notes', {
            keyPath: 'id',
          });

          store.createIndex('createdAt', 'createdAt');
          store.createIndex('updatedAt', 'updatedAt');
        }
      },
    })
  : Promise.resolve(null as any);