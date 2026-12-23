// features/adhkar/adhkar.repo.ts
// Adhkar state in IndexedDB (settings store): per-period counters and the
// "opened this period" stamp that drives the home-tile badge.

import { dbPromise } from "@/lib/db";
import { ADHKAR } from "./adhkar";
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

/** Drops adhkar keys older than 90 days (history table reads them). */
async function pruneOldAdhkarKeys(): Promise<void> {
  try {
    const db = await dbPromise;
    if (!db) return;
    const cutoff = new Date(Date.now() - 90 * 86400000)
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

export type PeriodStatus = "full" | "partial" | "none";

export interface AdhkarDayHistory {
  dateKey: string;
  morning: PeriodStatus;
  evening: PeriodStatus;
}

function statusOf(counts: AdhkarCounts | undefined): PeriodStatus {
  if (!counts) return "none";
  const done = ADHKAR.filter((d) => (counts[d.id] ?? 0) >= d.target).length;
  if (done === ADHKAR.length) return "full";
  const started = ADHKAR.some((d) => (counts[d.id] ?? 0) > 0);
  return started ? "partial" : "none";
}

/** Completion history for the last `days` Cairo dates, newest first. */
export async function getAdhkarHistory(days: number): Promise<AdhkarDayHistory[]> {
  const db = await dbPromise;
  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
  }).format(new Date());
  const [y, m, d] = todayKey.split("-").map(Number);
  const out: AdhkarDayHistory[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.UTC(y, m - 1, d - i));
    const dateKey = date.toISOString().slice(0, 10);
    let morning: PeriodStatus = "none";
    let evening: PeriodStatus = "none";
    if (db) {
      const [am, pm] = await Promise.all([
        db.get("settings", countsKey(dateKey, "morning")),
        db.get("settings", countsKey(dateKey, "evening")),
      ]);
      morning = statusOf(am?.value as AdhkarCounts | undefined);
      evening = statusOf(pm?.value as AdhkarCounts | undefined);
    }
    out.push({ dateKey, morning, evening });
  }
  return out;
}
