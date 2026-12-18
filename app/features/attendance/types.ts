// features/attendance/types.ts
// One record per marked day, keyed by its Cairo date. A day can carry a
// shift (attendance) and/or flags: مكافأة, إجازة مقدمة, أجازة رسمية with
// its occasion, and يوم استلام القبض. Fridays are shaded as the usual
// weekly holiday unless a record says otherwise.

export type Shift = "morning" | "evening";

export interface AttendanceDay {
  /** YYYY-MM-DD */
  date: string;
  /** Attendance shift; absent when the day is only leave/holiday/payday. */
  shift?: Shift;
  /** مكافأة — a bonus was earned this day. */
  bonus: boolean;
  /** إجازة مقدمة — advance leave taken this day. */
  advanceLeave?: boolean;
  /** أجازة رسمية — official holiday; value is the occasion name. */
  officialHoliday?: string;
  /** يوم استلام القبض — payday. */
  payday?: boolean;
  updatedAt: number;
}
