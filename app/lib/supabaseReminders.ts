// app/lib/supabaseReminders.ts
// ─────────────────────────────────────────────────────────────────────────────
// Generates and synchronizes upcoming reminders to Supabase.
// This allows the server-side cron job to trigger push notifications even
// when the app is completely closed.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase, getOrCreateClientId } from "./supabase";

// NOTE: installment reminders are NOT generated here anymore. The daily push
// cron generates them server-side from MongoDB
// (features/finance/services/installment-reminder-sync.ts), so they fire
// even if the app is not opened. This client sync covers only the
// local-data types: birthdays, person events and missions.

interface ScheduledReminderUpsert {
  id: string; // generated uniquely per reminder target and trigger day
  client_id: string;
  target_id: string;
  type: "birthday" | "event" | "mission" | "installment" | "adhkar";
  title: string;
  body: string;
  notify_at: string; // ISO timestamp
  url: string;
  is_sent?: boolean;
}

// Helper to construct a notification datetime at 9:00 AM of the given date.
// Parses the date parts directly to avoid UTC-vs-local timezone shift
// that occurs when using `new Date("YYYY-MM-DD")` (which is UTC midnight).
function getNotifyDateTime(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const d = new Date(year, month - 1, day, 9, 0, 0, 0); // local 09:00 AM
  return d.toISOString(); // converts to UTC correctly based on device timezone
}

export async function syncRemindersToSupabase(): Promise<void> {
  // Prevent sync attempts if Supabase configuration is not active (placeholder values during build)
  if (process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder-url-for-build") || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return;
  }

  const clientId = getOrCreateClientId();

  // 1. Fetch check subscription status
  const { checkSubscription } = await import("./enableNotifications");
  const isSubscribed = await checkSubscription();
  if (!isSubscribed) {
    // If user has unsubscribed, remove their scheduled reminders from cloud
    await supabase.from("scheduled_reminders").delete().eq("client_id", clientId);
    return;
  }

  // 2. Load configurations and data
  const { settingsRepo } = await import("@/features/settings/repo/settings.repo");
  const settings = await settingsRepo.getSettings();
  const birthdayWindow = settings.birthdayReminderDays ?? 30;
  const eventWindow = settings.eventReminderDays ?? 30;

  const remindersToUpsert: ScheduledReminderUpsert[] = [];

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  // ── A. Process Birthdays ──
  try {
    const { getAllPeople } = await import("@/features/people/db/people.repo");
    const people = await getAllPeople();

    for (const person of people) {
      if (!person.birthDate) continue;

      const [, mm, dd] = person.birthDate.split("-").map(Number);
      
      // Calculate next occurrences of birthday (this year and next year)
      const currentYear = now.getFullYear();
      let targetDate = new Date(currentYear, mm - 1, dd);
      if (targetDate < now) {
        targetDate.setFullYear(currentYear + 1);
      }

      // Schedule reminders for: 0 days before, 1 day before, 7 days before
      const triggerOffsets = [0, 1, 7];
      for (const offset of triggerOffsets) {
        if (offset > birthdayWindow) continue;

        const triggerDate = new Date(targetDate.getTime());
        triggerDate.setDate(triggerDate.getDate() - offset);

        // Don't schedule if trigger day is already in the past
        if (triggerDate < now) continue;

        // Use LOCAL date parts to avoid UTC midnight shift (critical for UTC+3)
        const localDateStr = [
          triggerDate.getFullYear(),
          String(triggerDate.getMonth() + 1).padStart(2, "0"),
          String(triggerDate.getDate()).padStart(2, "0"),
        ].join("-");
        let notifyAt = getNotifyDateTime(localDateStr);
        // If already past 9am today, schedule 2 min from now
        if (new Date(notifyAt) < new Date()) {
          const soon = new Date();
          soon.setMinutes(soon.getMinutes() + 2);
          notifyAt = soon.toISOString();
        }

        let title = "";
        let body = "";

        if (offset === 0) {
          title = `🎂 عيد ميلاد ${person.name} اليوم!`;
          body = "لا تنسَ تهنئته/تهنئتها 🎉";
        } else if (offset === 1) {
          title = `🎂 عيد ميلاد ${person.name} غداً!`;
          body = "تذكّر أن تحضّر تهنئتك مسبقاً.";
        } else {
          title = `🎂 تذكير بعيد ميلاد ${person.name}`;
          body = `موعد عيد ميلاده/ها خلال ${offset} أيام.`;
        }

        const id = `birthday-${person.id}-${offset}-${targetDate.getFullYear()}`;
        remindersToUpsert.push({
          id,
          client_id: clientId,
          target_id: person.id,
          type: "birthday",
          title,
          body,
          notify_at: notifyAt,
          url: `/people/${person.id}`,
        });
      }
    }
  } catch (err) {
    console.warn("syncRemindersToSupabase: birthday processing failed", err);
  }

  // ── B. Process Person Events ──
  try {
    const { getUpcomingPersonEvents } = await import(
      "@/features/people/db/people-events.repo"
    );
    const { getAllPeople } = await import("@/features/people/db/people.repo");

    const people = await getAllPeople();
    const nameMap: Record<string, string> = {};
    for (const p of people) nameMap[p.id] = p.name;

    const events = await getUpcomingPersonEvents(eventWindow);

    for (const ev of events) {
      const triggerDate = new Date(ev.date);
      triggerDate.setHours(0,0,0,0);
      if (triggerDate < now) continue;

      // Use LOCAL date parts to avoid UTC midnight shift
      const localDateStr = [
        triggerDate.getFullYear(),
        String(triggerDate.getMonth() + 1).padStart(2, "0"),
        String(triggerDate.getDate()).padStart(2, "0"),
      ].join("-");
      let notifyAt = getNotifyDateTime(localDateStr);
      // If already past 9am today, schedule 2 min from now
      if (new Date(notifyAt) < new Date()) {
        const soon = new Date();
        soon.setMinutes(soon.getMinutes() + 2);
        notifyAt = soon.toISOString();
      }
      const personName = nameMap[ev.personId] ?? "";

      const id = `event-${ev.id}`;
      remindersToUpsert.push({
        id,
        client_id: clientId,
        target_id: ev.personId,
        type: "event",
        title: `${ev.icon ?? "📅"} ${ev.title}`,
        body: personName ? `حدث قادم يتعلق بـ ${personName}` : "حدث قادم اليوم!",
        notify_at: notifyAt,
        url: `/people/${ev.personId}`,
      });
    }
  } catch (err) {
    console.warn("syncRemindersToSupabase: event processing failed", err);
  }

  // ── C. Process Missions ──
  try {
    const { getAllMissions } = await import(
      "@/features/missions/db/missions.repo"
    );
    const missions = await getAllMissions();

    for (const mission of missions) {
      if (mission.completedAt || !mission.dueDate) {
        // If completed or deleted, delete in Supabase later via clean up
        continue;
      }

      // dueDate is a timestamp (ms). Extract local date parts to avoid UTC shift.
      const dueTs = new Date(mission.dueDate);
      const deadline = new Date(
        dueTs.getFullYear(),
        dueTs.getMonth(),
        dueTs.getDate(),
        0, 0, 0, 0
      ); // local midnight of due date

      // Warning triggers: 0, 1, 3, 7 days before
      const triggerOffsets = [0, 1, 3, 7];
      for (const offset of triggerOffsets) {
        const triggerDate = new Date(deadline.getTime());
        triggerDate.setDate(triggerDate.getDate() - offset);

        if (triggerDate < now) continue;

        // Extract LOCAL date string to avoid UTC date shift (critical for UTC+3)
        const localDateStr = [
          triggerDate.getFullYear(),
          String(triggerDate.getMonth() + 1).padStart(2, "0"),
          String(triggerDate.getDate()).padStart(2, "0"),
        ].join("-");

        let notifyAt = getNotifyDateTime(localDateStr);

        // If the trigger time is already in the past (e.g. offset=0 and it's past 9am),
        // schedule it 2 minutes from now so the next cron call picks it up immediately.
        if (new Date(notifyAt) < new Date()) {
          const soon = new Date();
          soon.setMinutes(soon.getMinutes() + 2);
          notifyAt = soon.toISOString();
        }

        let urgency = "";
        if (offset === 0) urgency = "⚠️ الموعد النهائي اليوم!";
        else if (offset === 1) urgency = "⏰ الموعد النهائي غداً!";
        else urgency = `🔔 الموعد النهائي بعد ${offset} أيام`;

        const id = `mission-${mission.id}-${offset}`;
        remindersToUpsert.push({
          id,
          client_id: clientId,
          target_id: mission.id,
          type: "mission",
          title: urgency,
          body: mission.title,
          notify_at: notifyAt,
          url: "/missions",
        });
      }
    }
  } catch (err) {
    console.warn("syncRemindersToSupabase: mission processing failed", err);
  }

  // ── D. Adhkar (morning after Fajr, evening after Asr — Damietta) ──
  // Generated 14 days ahead on every sync; date-anchored ids make
  // regeneration idempotent and the prune step drops stale rows.
  try {
    const { upcomingPrayerTimes } = await import(
      "@/features/adhkar/prayerTimes"
    );
    const nowMs = Date.now();
    for (const day of upcomingPrayerTimes(14)) {
      const specs = [
        {
          period: "morning",
          at: day.fajr,
          title: "🌅 أذكار الصباح",
          body: "حان وقت أذكار الصباح — ابدأ يومك بذكر الله",
        },
        {
          period: "evening",
          at: day.asr,
          title: "🌙 أذكار المساء",
          body: "حان وقت أذكار المساء — اختم يومك بذكر الله",
        },
      ] as const;
      for (const spec of specs) {
        if (spec.at.getTime() <= nowMs) continue;
        remindersToUpsert.push({
          id: `adhkar-${clientId}-${day.dateKey}-${spec.period}`,
          client_id: clientId,
          target_id: `adhkar-${spec.period}`,
          type: "adhkar",
          title: spec.title,
          body: spec.body,
          notify_at: spec.at.toISOString(),
          url: "/adhkar",
        });
      }
    }
  } catch (err) {
    console.warn("syncRemindersToSupabase: adhkar processing failed", err);
  }

  // 3. Write reminders to Supabase
  if (remindersToUpsert.length === 0) {
    return;
  }

  try {
    // Break upsert into chunks to avoid large requests
    const CHUNK_SIZE = 100;
    for (let i = 0; i < remindersToUpsert.length; i += CHUNK_SIZE) {
      const chunk = remindersToUpsert.slice(i, i + CHUNK_SIZE);
      const { error } = await supabase.from("scheduled_reminders").upsert(chunk, {
        onConflict: "id",
      });
      if (error) {
        console.warn("Error upserting reminders to Supabase:", error.message);
      }
    }

    // Clean up old sent or completed mission reminders
    // Fetch upcoming reminders in Supabase for this client to prune orphaned records
    const { data: cloudMetadata, error: fetchErr } = await supabase
      .from("scheduled_reminders")
      .select("id, target_id, type")
      .eq("client_id", clientId)
      .eq("is_sent", false);

    if (fetchErr) return;

    // Prune logic: If a mission was completed or deleted, delete it from cloud
    const { getAllMissions } = await import(
      "@/features/missions/db/missions.repo"
    );
    const activeMissions = await getAllMissions();
    const activeMissionIds = new Set(
      activeMissions.filter((m) => !m.completedAt).map((m) => m.id)
    );

    const idsToDelete: string[] = [];
    const todayKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
    }).format(new Date());
    cloudMetadata?.forEach((item) => {
      if (item.type === "mission" && !activeMissionIds.has(item.target_id)) {
        idsToDelete.push(item.id);
      }
      if (item.type === "adhkar") {
        const match = item.id.match(/-(\d{4}-\d{2}-\d{2})-(?:morning|evening)$/);
        if (match && match[1] < todayKey) idsToDelete.push(item.id);
      }
    });

    if (idsToDelete.length > 0) {
      await supabase.from("scheduled_reminders").delete().in("id", idsToDelete);
    }


  } catch (err) {
    console.warn("syncRemindersToSupabase database sync failure:", err);
  }
}
