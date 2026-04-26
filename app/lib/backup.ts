// lib/backup.ts
// Exports and imports all IndexedDB data as a JSON blob

import { dbPromise } from "./db";

export interface BackupPayload {
  version: number;
  exportedAt: string;
  data: {
    notes: any[];
    people: any[];
    links: any[];
    missions: any[];
    settings: any[];
  };
}

export async function exportBackup(): Promise<BackupPayload> {
  const db = await dbPromise;
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const [notes, people, links, missions, settings] = await Promise.all([
    db.getAll("notes"),
    db.getAll("people"),
    db.getAll("links"),
    db.getAll("missions"),
    db.getAll("settings"),
  ]);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { notes, people, links, missions, settings },
  };
}

export async function importBackup(payload: BackupPayload): Promise<void> {
  const db = await dbPromise;
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  if (!payload?.data) throw new Error("ملف النسخة الاحتياطية غير صالح");

  const { notes, people, links, missions, settings } = payload.data;

  // Clear and re-populate each store in transactions
  const stores = ["notes", "people", "links", "missions", "settings"] as const;

  for (const store of stores) {
    const tx = db.transaction(store, "readwrite");
    await tx.store.clear();
    const items: any[] =
      store === "notes"    ? notes    :
      store === "people"   ? people   :
      store === "links"    ? links    :
      store === "missions" ? missions :
                             settings;

    for (const item of items ?? []) {
      await tx.store.put(item);
    }
    await tx.done;
  }
}
