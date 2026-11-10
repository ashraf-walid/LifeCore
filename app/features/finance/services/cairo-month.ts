// app/features/finance/services/cairo-month.ts
//
// Single source of truth for the Africa/Cairo month boundaries.
//
// Both /api/finance/summary and /api/finance/summary/breakdown resolve the
// requested month to the SAME [start, end) UTC window through resolveMonth(),
// so their month-scoped figures (profitThisMonth, income, ...) can never drift.

/** Offset of Africa/Cairo from UTC (in minutes) at the given instant. */
export function cairoOffsetMinutes(date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const map: Record<string, number> = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUTC = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  return (asUTC - date.getTime()) / 60000;
}

/** UTC instant of 00:00 Africa/Cairo on the first day of (year, month 1-based). */
export function cairoMonthStartUTC(year: number, month: number): Date {
  const guess = Date.UTC(year, month - 1, 1, 0, 0, 0);
  const off = cairoOffsetMinutes(new Date(guess));
  return new Date(guess - off * 60000);
}

export interface CairoMonth {
  year: number;
  month: number;
  start: Date;
  end: Date;
  label: string;
}

/** Resolve the requested month (or the current Cairo month) to [start, end). */
export function resolveMonth(monthParam: string | null): CairoMonth {
  let year: number;
  let month: number;

  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    year = Number(monthParam.slice(0, 4));
    month = Number(monthParam.slice(5, 7));
  } else {
    const map: Record<string, number> = {};
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
    });
    for (const p of dtf.formatToParts(new Date())) {
      if (p.type !== "literal") map[p.type] = Number(p.value);
    }
    year = map.year;
    month = map.month;
  }

  const start = cairoMonthStartUTC(year, month);
  const end = month === 12 ? cairoMonthStartUTC(year + 1, 1) : cairoMonthStartUTC(year, month + 1);
  const label = `${year}-${String(month).padStart(2, "0")}`;
  return { year, month, start, end, label };
}
