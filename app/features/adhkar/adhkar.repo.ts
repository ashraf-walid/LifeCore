// features/adhkar/adhkar.repo.ts
// Adhkar state in IndexedDB (settings store): per-period counters and the
// "opened this period" stamp that drives the home-tile badge.

import { dbPromise } from "@/lib/db";
import type { AdhkarPeriod } from "./prayerTimes";

const countsKey = (dateKey: string, period: AdhkarPeriod) =>
  `adhkar_counts_${dateKey}_${period}`;
const openedKey = (dateKey: string, period: AdhkarPeriod) =>
  `adhkar_opened_${dateKey}_${period}`;

export type AdhkarCounts = Record<string, number>;

export async function getAdhkarCounts(
  dateKey: string,
  period: AdhkarPeriod
): Promise<AdhkarCounts> {
  const db = await dbPromise;
  if (!db) return {};
  const row = await db.get("settings", countsKey(dateKey, period));
  return (row?.value as AdhkarCounts) ?? {};
}

export async function saveAdhkarCounts(
  dateKey: string,
  period: AdhkarPeriod,
  counts: AdhkarCounts
): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put("settings", { key: countsKey(dateKey, period), value: counts });
}

export async function wasAdhkarOpened(
  dateKey: string,
  period: AdhkarPeriod
): Promise<boolean> {
  const db = await dbPromise;
  if (!db) return true; // no storage → never badge
  const row = await db.get("settings", openedKey(dateKey, period));
  return typeof row?.value === "number";
}

export async function markAdhkarOpened(
  dateKey: string,
  period: AdhkarPeriod
): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put("settings", { key: openedKey(dateKey, period), value: Date.now() });
  void pruneOldAdhkarKeys();
}

/** Drops adhkar keys older than 7 days so the settings store stays small. */
async function pruneOldAdhkarKeys(): Promise<void> {
  try {
    const db = await dbPromise;
    if (!db) return;
    const cutoff = new Date(Date.now() - 7 * 86400000)
      .toISOString()
      .slice(0, 10);
    const keys = await db.getAllKeys("settings");
    for (const key of keys) {
      const match = String(key).match(/^adhkar_(?:counts|opened)_(\d{4}-\d{2}-\d{2})_/);
      if (match && match[1] < cutoff) await db.delete("settings", key);
    }
  } catch {
    // silent
  }
}
