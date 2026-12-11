// features/finance/services/dues.ts
// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers for installment dues — no DB, no framework imports, so the
// same logic can run on the server (GET /api/finance/dues), on the client
// (push-reminder generation in supabaseReminders.ts) and in tests.
//
// All installment MATH stays in finance-calculator.ts (computeInstallmentStatus);
// this file only filters/sorts already-computed statuses and turns them into
// reminder specs.
// ─────────────────────────────────────────────────────────────────────────────

export interface InstallmentStatusLike {
  state: "ok" | "overdue" | "settled";
  overdueAmount: number;
  monthsBehind: number;
  nextDue: string | null;
}

export interface DuesPersonLike {
  _id: string;
  name: string;
  installment?: { amount: number; dueDay: number; startDate: Date | string };
  balance?: number;
  installmentStatus?: InstallmentStatusLike;
}

export interface DueItem {
  personId: string;
  name: string;
  planAmount: number;
  state: "overdue" | "ok";
  overdueAmount: number;
  monthsBehind: number;
  nextDue: string | null;
  balance: number;
  /** Calendar days until nextDue — only set for due-soon (non-overdue) items. */
  daysUntilDue?: number;
}

export interface DuesResult {
  dues: DueItem[];
  overdueCount: number;
  dueSoonCount: number;
  totalOverdueAmount: number;
}

/** A person is "due soon" when the next due date is today or within 3 days. */
export const DUE_SOON_WINDOW_DAYS = 3;

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole calendar days from `now`'s local date to the local date of `date`. */
export function calendarDaysUntil(date: Date, now: Date): number {
  const ms = startOfLocalDay(date).getTime() - startOfLocalDay(now).getTime();
  return Math.round(ms / 86_400_000);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Filter persons down to actionable installment dues:
 * has a plan, still owes money (balance > 0), and is either overdue or has a
 * due date within the next DUE_SOON_WINDOW_DAYS days (today included).
 * Sort: overdue first (largest shortfall first), then due-soon by nextDue asc.
 */
export function buildDuesList(persons: DuesPersonLike[], now = new Date()): DuesResult {
  const dues: DueItem[] = [];

  for (const p of persons) {
    if (!p.installment || !p.installmentStatus) continue;
    const balance = p.balance ?? 0;
    if (balance <= 0) continue;

    const status = p.installmentStatus;
    const base: DueItem = {
      personId: String(p._id),
      name: p.name,
      planAmount: p.installment.amount,
      state: status.state === "overdue" ? "overdue" : "ok",
      overdueAmount: status.overdueAmount,
      monthsBehind: status.monthsBehind,
      nextDue: status.nextDue,
      balance,
    };

    if (status.state === "overdue") {
      dues.push(base);
      continue;
    }

    if (status.state === "ok" && status.nextDue) {
      const days = calendarDaysUntil(new Date(status.nextDue), now);
      if (days >= 0 && days <= DUE_SOON_WINDOW_DAYS) {
        dues.push({ ...base, daysUntilDue: days });
      }
    }
    // "settled" (or ok with no nextDue) → not a due.
  }

  dues.sort((a, b) => {
    if (a.state !== b.state) return a.state === "overdue" ? -1 : 1;
    if (a.state === "overdue") return b.overdueAmount - a.overdueAmount;
    return new Date(a.nextDue ?? 0).getTime() - new Date(b.nextDue ?? 0).getTime();
  });

  const overdue = dues.filter((d) => d.state === "overdue");
  return {
    dues,
    overdueCount: overdue.length,
    dueSoonCount: dues.length - overdue.length,
    totalOverdueAmount: round2(overdue.reduce((s, d) => s + d.overdueAmount, 0)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Push-reminder specs for one person's installment plan.
// The caller (supabaseReminders.ts) maps specs to scheduled_reminders rows.
// ─────────────────────────────────────────────────────────────────────────────

export interface InstallmentReminderSpec {
  id: string;
  targetId: string;
  title: string;
  body: string;
  /** ISO timestamp — always 09:00 local on the trigger day. */
  notifyAt: string;
}

function localDateStr(d: Date): string {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function atNineAM(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0, 0, 0);
}

function addDays(day: Date, days: number): Date {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

// ── Timezone-aware calendar helpers ──────────────────────────────────────────
// Server-side generation runs in UTC (Vercel), but reminders must land at
// 09:00 in the user's timezone. These helpers convert between an instant and
// a calendar day in a named IANA zone using Intl (DST-safe).

interface CalendarDay {
  y: number;
  m: number; // 1-12
  d: number;
}

function calendarDayInZone(instant: Date, timeZone: string): CalendarDay {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

function addCalendarDays(day: CalendarDay, days: number): CalendarDay {
  const d = new Date(Date.UTC(day.y, day.m - 1, day.d + days));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/** UTC instant of `hour`:00 on the given calendar day in `timeZone`. */
function zonedHourToUtc(day: CalendarDay, hour: number, timeZone: string): Date {
  // Guess the instant as if the zone were UTC, measure the zone's offset at
  // that guess, then shift by it. One iteration is exact except within the
  // DST transition hour itself, which 09:00 never is.
  const guess = Date.UTC(day.y, day.m - 1, day.d, hour);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return new Date(guess - (asUtc - guess));
}

function calendarDayStr(day: CalendarDay): string {
  return [day.y, String(day.m).padStart(2, "0"), String(day.d).padStart(2, "0")].join("-");
}

function addCalendarMonths(day: CalendarDay, months: number): CalendarDay {
  const total = day.y * 12 + (day.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, d: Math.min(day.d, lastDay) };
}

function monthsWord(n: number): string {
  if (n === 1) return "شهر";
  if (n === 2) return "شهرين";
  return "أشهر";
}

/**
 * Reminder specs for a single person:
 * - ok + nextDue → at nextDue − 1 day 09:00 and nextDue day 09:00
 *   (instants already past are skipped).
 * - overdue → one spec at the next weekly anchor after the most recently
 *   missed due date (missed + 1 day, then every 7 days), 09:00. Anchoring
 *   to the missed date — not to generation day — keeps daily server-side
 *   regeneration idempotent: the same spec is produced until it fires, then
 *   the next anchor takes over. The overdue amount is part of the id, so a
 *   changed shortfall re-notifies.
 * Anything else (no plan, settled, balance ≤ 0) → no specs.
 *
 * `timeZone` (IANA name, e.g. "Africa/Cairo") pins the 09:00 trigger and all
 * calendar-day math to that zone — required when generating on a UTC server.
 * Omitted → the runtime's local zone (browser behaviour, unchanged).
 */
export function buildInstallmentReminderSpecs(
  person: DuesPersonLike,
  formatAmount: (n: number) => string,
  now = new Date(),
  timeZone?: string
): InstallmentReminderSpec[] {
  if (!person.installment || !person.installmentStatus) return [];
  if ((person.balance ?? 0) <= 0) return [];

  const status = person.installmentStatus;
  const planAmount = person.installment.amount;
  const specs: InstallmentReminderSpec[] = [];

  // 09:00 on the calendar day that is `offsetDays` from the calendar day of
  // `anchor`, in the requested zone (or local time when no zone is given).
  const nineAM = (anchor: Date, offsetDays: number): Date => {
    if (!timeZone) return atNineAM(addDays(anchor, offsetDays));
    const day = addCalendarDays(calendarDayInZone(anchor, timeZone), offsetDays);
    return zonedHourToUtc(day, 9, timeZone);
  };

  if (status.state === "overdue") {
    // Most recently missed due date = nextDue minus one month. Weekly
    // anchors run from the morning after it; emit only the next anchor
    // still in the future.
    const missedAnchor: Date = status.nextDue
      ? (() => {
          const nextDueDay = timeZone
            ? calendarDayInZone(new Date(status.nextDue), timeZone)
            : (() => {
                const d = new Date(status.nextDue);
                return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
              })();
          const missed = addCalendarMonths(nextDueDay, -1);
          return timeZone
            ? zonedHourToUtc(missed, 9, timeZone)
            : new Date(missed.y, missed.m - 1, missed.d, 9, 0, 0, 0);
        })()
      : nineAM(now, -1);

    let when = nineAM(missedAnchor, 1);
    while (when.getTime() <= now.getTime()) {
      when = nineAM(when, 7);
    }
    const whenDay = timeZone
      ? calendarDayInZone(when, timeZone)
      : { y: when.getFullYear(), m: when.getMonth() + 1, d: when.getDate() };

    const amountKey = round2(status.overdueAmount);
    specs.push({
      id: `installment-od-${person._id}-${amountKey}-${calendarDayStr(whenDay)}`,
      targetId: String(person._id),
      title: "⚠️ قسط متأخر",
      body: `${person.name}: قسط متأخر ${formatAmount(status.overdueAmount)} — متأخر ${status.monthsBehind} ${monthsWord(status.monthsBehind)}`,
      notifyAt: when.toISOString(),
    });
    return specs;
  }

  if (status.state === "ok" && status.nextDue) {
    const due = new Date(status.nextDue);
    const nextDueDateStr = timeZone
      ? calendarDayStr(calendarDayInZone(due, timeZone))
      : localDateStr(due);
    const dueDateLabel = due.toLocaleDateString("ar-EG", {
      day: "numeric",
      month: "long",
      ...(timeZone ? { timeZone } : {}),
    });

    for (const offset of [1, 0]) {
      const when = nineAM(due, -offset);
      if (when.getTime() <= now.getTime()) continue; // instant already past
      specs.push({
        id: `installment-${person._id}-${nextDueDateStr}-${offset}`,
        targetId: String(person._id),
        title: "تذكير بقسط مستحق",
        body:
          offset === 1
            ? `${person.name}: قسط ${formatAmount(planAmount)} يُستحق بكرة (${dueDateLabel})`
            : `${person.name}: قسط ${formatAmount(planAmount)} يُستحق النهاردة (${dueDateLabel})`,
        notifyAt: when.toISOString(),
      });
    }
  }

  return specs;
}
