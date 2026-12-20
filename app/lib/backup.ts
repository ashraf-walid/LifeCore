// lib/backup.ts
// One-file backup of everything: local IndexedDB stores (notes, people,
// links, missions, settings, person events, attendance), small
// localStorage preferences, and — when online and signed in — the full
// server finance + suppliers data from /api/finance/backup.
//
// Import restores the local part. The server part is a safety copy for
// manual recovery; it is never auto-restored over live finance data.

import { dbPromise } from "./db";

const LOCAL_STORES = [
  "notes",
  "people",
  "links",
  "missions",
  "settings",
  "person_events",
  "attendance",
] as const;

const PREF_KEYS = ["attendance_stats_range", "attendance_controls_visible"];
export const LAST_BACKUP_KEY = "last_backup_at";

export interface BackupPayload {
  version: number;
  exportedAt: string;
  financeIncluded: boolean;
  data: Record<string, unknown[]>;
  prefs?: Record<string, string>;
  finance?: unknown;
}

export async function exportBackup(): Promise<BackupPayload> {
  const db = await dbPromise;
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const data: Record<string, unknown[]> = {};
  for (const store of LOCAL_STORES) {
    data[store] = await db.getAll(store);
  }

  const prefs: Record<string, string> = {};
  for (const key of PREF_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) prefs[key] = value;
  }

  let finance: unknown;
  let financeIncluded = false;
  try {
    const res = await fetch("/api/finance/backup", { cache: "no-store" });
    if (res.ok) {
      finance = await res.json();
      financeIncluded = true;
    }
  } catch {
    // Offline or signed out: local-only backup, flagged in the file.
  }

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    financeIncluded,
    data,
    prefs,
    ...(financeIncluded ? { finance } : {}),
  };
}

export async function importBackup(payload: BackupPayload): Promise<void> {
  const db = await dbPromise;
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  if (!payload?.data) throw new Error("ملف النسخة الاحتياطية غير صالح");

  for (const store of LOCAL_STORES) {
    const items = payload.data[store];
    if (!Array.isArray(items)) continue; // older backups lack newer stores
    const tx = db.transaction(store, "readwrite");
    await tx.store.clear();
    for (const item of items) {
      await tx.store.put(item as never);
    }
    await tx.done;
  }

  if (payload.prefs) {
    for (const [key, value] of Object.entries(payload.prefs)) {
      if (PREF_KEYS.includes(key)) localStorage.setItem(key, value);
    }
  }
}
