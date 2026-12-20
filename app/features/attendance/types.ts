// features/attendance/types.ts
// One record per marked day, keyed by its Cairo date. A day can carry a
// shift (attendance) and/or flags: bonus, advance leave, official holiday with
// its occasion, and payday. Fridays are shaded as the usual
// weekly holiday unless a record says otherwise.

export type Shift = "morning" | "evening";

export interface AttendanceDay {
  /** YYYY-MM-DD */
  date: string;
  /** Attendance shift; absent when the day is only leave/holiday/payday. */
  shift?: Shift;
  /** Bonus — a bonus was earned this day. */
  bonus: boolean;
  /** Advance leave — advance leave taken this day. */
  advanceLeave?: boolean;
  /** Official holiday — official holiday; value is the occasion name. */
  officialHoliday?: string;
  /** Payday — payday. */
  payday?: boolean;
  updatedAt: number;
}
