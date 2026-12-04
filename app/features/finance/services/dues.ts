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

function monthsWord(n: number): string {
  if (n === 1) return "شهر";
  if (n === 2) return "شهرين";
  return "أشهر";
}

/**
 * Reminder specs for a single person:
 * - ok + nextDue → at nextDue − 1 day 09:00 and nextDue day 09:00
 *   (instants already past are skipped).
 * - overdue → the next 09:00 (today if still ahead, else tomorrow), +3d, +7d.
 *   The overdue amount is part of the id, so a changed shortfall re-notifies.
 * Anything else (no plan, settled, balance ≤ 0) → no specs.
 */
export function buildInstallmentReminderSpecs(
  person: DuesPersonLike,
  formatAmount: (n: number) => string,
  now = new Date()
): InstallmentReminderSpec[] {
  if (!person.installment || !person.installmentStatus) return [];
  if ((person.balance ?? 0) <= 0) return [];

  const status = person.installmentStatus;
  const planAmount = person.installment.amount;
  const specs: InstallmentReminderSpec[] = [];

  if (status.state === "overdue") {
    // Next 09:00 local — today if it is still ahead, otherwise tomorrow.
    let base = atNineAM(now);
    if (base.getTime() <= now.getTime()) base = addDays(base, 1);

    const amountKey = round2(status.overdueAmount);
    for (const offset of [0, 3, 7]) {
      const when = atNineAM(addDays(base, offset));
      specs.push({
        id: `installment-od-${person._id}-${amountKey}-${offset}`,
        targetId: String(person._id),
        title: "⚠️ قسط متأخر",
        body: `${person.name}: قسط متأخر ${formatAmount(status.overdueAmount)} — متأخر ${status.monthsBehind} ${monthsWord(status.monthsBehind)}`,
        notifyAt: when.toISOString(),
      });
    }
    return specs;
  }

  if (status.state === "ok" && status.nextDue) {
    const due = new Date(status.nextDue);
    const nextDueDateStr = localDateStr(due);
    const dueDateLabel = due.toLocaleDateString("ar-EG", {
      day: "numeric",
      month: "long",
    });

    for (const offset of [1, 0]) {
      const when = atNineAM(addDays(due, -offset));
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
