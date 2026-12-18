// features/attendance/attendance.repo.ts
// Attendance records in IndexedDB ("attendance" store, keyed by date).

import { dbPromise } from "@/lib/db";
import type { AttendanceDay } from "./types";

/** All attendance records of one month (YYYY-MM), keyed by date. */
export async function getMonthAttendance(
  monthKey: string
): Promise<Record<string, AttendanceDay>> {
  const db = await dbPromise;
  if (!db) return {};
  const rows = await db.getAll(
    "attendance",
    IDBKeyRange.bound(`${monthKey}-01`, `${monthKey}-31`)
  );
  return Object.fromEntries(rows.map((r) => [r.date, r]));
}

/** All attendance records between two months inclusive (YYYY-MM keys). */
export async function getRangeAttendance(
  fromMonthKey: string,
  toMonthKey: string
): Promise<AttendanceDay[]> {
  const db = await dbPromise;
  if (!db) return [];
  const [from, to] =
    fromMonthKey <= toMonthKey
      ? [fromMonthKey, toMonthKey]
      : [toMonthKey, fromMonthKey];
  return db.getAll("attendance", IDBKeyRange.bound(`${from}-01`, `${to}-31`));
}

/**
 * Saves a day record; a record with nothing marked (no shift, no bonus,
 * no leave/holiday/payday) is deleted instead of stored empty.
 */
export async function saveAttendanceDay(
  record: Omit<AttendanceDay, "updatedAt">
): Promise<AttendanceDay | null> {
  const db = await dbPromise;
  const isEmpty =
    !record.shift &&
    !record.bonus &&
    !record.advanceLeave &&
    !record.officialHoliday &&
    !record.payday;
  if (isEmpty) {
    if (db) await db.delete("attendance", record.date);
    return null;
  }
  const saved: AttendanceDay = { ...record, updatedAt: Date.now() };
  if (db) await db.put("attendance", saved);
  return saved;
}

export async function deleteAttendanceDay(date: string): Promise<void> {
  const db = await dbPromise;
  if (db) await db.delete("attendance", date);
}
