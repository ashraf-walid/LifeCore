// app/lib/notificationScheduler.ts
// ─────────────────────────────────────────────────────────────────────────────
// Reminder engine for Life Core.
//
// Called once per app-open (client-side only). Checks a "last run" sentinel in
// IndexedDB; if the check was already done today it exits immediately.
//
// Checks performed:
//   1. 🎂  Birthdays  — based on settings.birthdayReminderDays
//   2. 📅  Person Events — based on settings.eventReminderDays
//   3. 🎯  Mission deadlines — 1-day warning + day-of warning
// ─────────────────────────────────────────────────────────────────────────────

const LAST_RUN_KEY = "notification_scheduler_last_run";
const SENT_KEY     = "notification_sent_ids"; // JSON array of "type:id:YYYY-MM-DD" keys

// ── Tiny helpers ──────────────────────────────────────────────────────────────

function todayStr(): string {
  return new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
}

/** Days until a future date string (YYYY-MM-DD). Negative if in the past. */
function daysUntil(dateStr: string): number {
  const now = new Date();
  const target = new Date(dateStr);
  const diffMs = target.getTime() - now.setHours(0, 0, 0, 0);
  return Math.round(diffMs / 86_400_000);
}

/**
 * Days until the *next occurrence* of a birthday (MM-DD) regardless of year.
 * Returns 0 if today is the birthday. Always in [0, 365].
 */
function daysUntilBirthday(birthDateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [, mm, dd] = birthDateStr.split("-").map(Number);
  const thisYear = new Date(today.getFullYear(), mm - 1, dd);
  if (thisYear < today) thisYear.setFullYear(today.getFullYear() + 1);
  return Math.round((thisYear.getTime() - today.getTime()) / 86_400_000);
}

// ── IndexedDB small helpers (direct, not through dbPromise) ───────────────────

async function getSettingValue(key: string): Promise<unknown> {
  const { dbPromise } = await import("@/lib/db");
  const db = await dbPromise;
  if (!db) return null;
  const rec = await db.get("settings", key);
  return rec?.value ?? null;
}

async function setSettingValue(key: string, value: unknown): Promise<void> {
  const { dbPromise } = await import("@/lib/db");
  const db = await dbPromise;
  if (!db) return;
  await db.put("settings", { key, value });
}

// ── Push helper ───────────────────────────────────────────────────────────────

async function sendPush(params: {
  title: string;
  body: string;
  url?: string;
  icon?: string;
}): Promise<void> {
  const { getPushSubscription } = await import("@/lib/pushSubscription");
  const subscription = await getPushSubscription();
  if (!subscription) return; // user hasn't subscribed

  try {
    await fetch("/api/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription, ...params }),
    });
  } catch (err) {
    console.warn("notificationScheduler: push failed", err);
  }
}

// ── Sent-IDs guard (avoid re-sending same notification twice in one day) ──────

async function markSent(id: string, sentIds: Set<string>): Promise<void> {
  sentIds.add(id);
  await setSettingValue(SENT_KEY, [...sentIds]);
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function runNotificationScheduler(): Promise<void> {
  // Guard: client-only
  if (typeof window === "undefined") return;

  // Guard: push notifications must be active
  const { checkSubscription } = await import("@/lib/enableNotifications");
  const isSubscribed = await checkSubscription();
  if (!isSubscribed) return;

  // Guard: run at most once per calendar day
  const lastRun = (await getSettingValue(LAST_RUN_KEY)) as string | null;
  const today = todayStr();
  if (lastRun === today) return;

  // Mark as run for today immediately (even if nothing fires, no retry spam)
  await setSettingValue(LAST_RUN_KEY, today);

  // Clear old sent-IDs that are no longer for today (reset daily)
  await setSettingValue(SENT_KEY, []);
  const sentIds = new Set<string>();

  // ── Load app settings ─────────────────────────────────────────────────────
  const { settingsRepo } = await import(
    "@/features/settings/repo/settings.repo"
  );
  const appSettings = await settingsRepo.getSettings();
  const birthdayWindow = appSettings.birthdayReminderDays ?? 30;
  const eventWindow    = appSettings.eventReminderDays ?? 30;

  // ── 1. Birthdays ──────────────────────────────────────────────────────────
  try {
    const { getAllPeople } = await import("@/features/people/db/people.repo");
    const people = await getAllPeople();

    for (const person of people) {
      if (!person.birthDate) continue;

      const days = daysUntilBirthday(person.birthDate);
      if (days > birthdayWindow) continue;

      const sentKey = `birthday:${person.id}:${today}`;
      if (sentIds.has(sentKey)) continue;

      let title = "";
      let body = "";

      if (days === 0) {
        title = `🎂 عيد ميلاد ${person.name} اليوم!`;
        body  = "لا تنسَ تهنئته/تهنئتها 🎉";
      } else if (days === 1) {
        title = `🎂 عيد ميلاد ${person.name} غداً!`;
        body  = "تذكّر أن تحضّر تهنئتك مسبقاً.";
      } else if (days === 7) {
        title = `🎂 عيد ميلاد ${person.name} بعد أسبوع`;
        body  = `موعد عيد ميلاده/ها خلال 7 أيام.`;
      } else if (days <= birthdayWindow) {
        title = `🎂 تذكير: عيد ميلاد ${person.name}`;
        body  = days === 1 ? "غداً!" : `خلال ${days} يوم.`;
      } else {
        continue;
      }

      await sendPush({ title, body, url: `/people/${person.id}` });
      await markSent(sentKey, sentIds);
    }
  } catch (err) {
    console.warn("notificationScheduler: birthday check failed", err);
  }

  // ── 2. Person Events ──────────────────────────────────────────────────────
  try {
    const { getAllPeople } = await import("@/features/people/db/people.repo");
    const { getUpcomingPersonEvents } = await import(
      "@/features/people/db/people-events.repo"
    );

    // Build personId → name lookup
    const people = await getAllPeople();
    const nameMap: Record<string, string> = {};
    for (const p of people) nameMap[p.id] = p.name;

    const events = await getUpcomingPersonEvents(eventWindow);

    for (const ev of events) {
      const days = daysUntil(ev.date);
      if (days < 0 || days > eventWindow) continue;

      const sentKey = `event:${ev.id}:${today}`;
      if (sentIds.has(sentKey)) continue;

      const personName = nameMap[ev.personId] ?? "";
      let body = personName ? `${personName} — ` : "";
      if (days === 0)      body += "اليوم!";
      else if (days === 1) body += "غداً!";
      else                 body += `خلال ${days} يوم.`;

      await sendPush({
        title: `${ev.icon ?? "📅"} ${ev.title}`,
        body,
        url: `/people/${ev.personId}`,
      });
      await markSent(sentKey, sentIds);
    }
  } catch (err) {
    console.warn("notificationScheduler: events check failed", err);
  }

  // ── 3. Mission Deadlines ──────────────────────────────────────────────────
  try {
    const { getAllMissions } = await import(
      "@/features/missions/db/missions.repo"
    );
    const missions = await getAllMissions();

    for (const mission of missions) {
      // Skip completed or missions without a deadline
      if (mission.completedAt || !mission.dueDate) continue;

      const deadlineStr = new Date(mission.dueDate).toISOString().slice(0, 10);
      const days = daysUntil(deadlineStr);

      // Only warn: today / tomorrow / 3 days / 7 days
      const WARN_DAYS = [0, 1, 3, 7];
      if (days < 0 || !WARN_DAYS.includes(days)) continue;

      const sentKey = `mission:${mission.id}:${today}`;
      if (sentIds.has(sentKey)) continue;

      let urgency = "";
      if (days === 0)      urgency = "⚠️ الموعد النهائي اليوم!";
      else if (days === 1) urgency = "⏰ الموعد النهائي غداً!";
      else if (days === 3) urgency = "🔔 الموعد النهائي بعد 3 أيام";
      else                 urgency = "📌 الموعد النهائي بعد أسبوع";

      await sendPush({
        title: `${urgency}`,
        body:  mission.title,
        url:   "/missions",
        icon:  mission.priority === "high" ? "/icons/icon-192x192.png" : undefined,
      });
      await markSent(sentKey, sentIds);
    }
  } catch (err) {
    console.warn("notificationScheduler: missions check failed", err);
  }
}
