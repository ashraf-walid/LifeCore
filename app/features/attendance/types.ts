// features/attendance/types.ts
// One record per attended work day, keyed by its Cairo date.

export type Shift = "morning" | "evening";

export interface AttendanceDay {
  /** YYYY-MM-DD */
  date: string;
  shift: Shift;
  /** مكافأة — a bonus was earned this day. */
  bonus: boolean;
  updatedAt: number;
}
