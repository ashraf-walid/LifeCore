// features/attendance/attendance.repo.ts
// Attendance records in IndexedDB ("attendance" store, keyed by date).

import { dbPromise } from "@/lib/db";
import type { AttendanceDay, Shift } from "./types";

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

export async function setAttendanceDay(
  date: string,
  shift: Shift,
  bonus: boolean
): Promise<AttendanceDay> {
  const record: AttendanceDay = { date, shift, bonus, updatedAt: Date.now() };
  const db = await dbPromise;
  if (db) await db.put("attendance", record);
  return record;
}

export async function deleteAttendanceDay(date: string): Promise<void> {
  const db = await dbPromise;
  if (db) await db.delete("attendance", date);
}
