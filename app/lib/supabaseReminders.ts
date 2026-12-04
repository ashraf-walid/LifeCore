// app/lib/supabaseReminders.ts
// ─────────────────────────────────────────────────────────────────────────────
// Generates and synchronizes upcoming reminders to Supabase.
// This allows the server-side cron job to trigger push notifications even
// when the app is completely closed.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase, getOrCreateClientId } from "./supabase";
import { formatMoney } from "@/features/finance/utils";
import { buildInstallmentReminderSpecs } from "@/features/finance/services/dues";

interface ScheduledReminderUpsert {
  id: string; // generated uniquely per reminder target and trigger day
  client_id: string;
  target_id: string;
  type: "birthday" | "event" | "mission" | "installment";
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

  // ── D. Process Finance Installments ──
  // Finance data is server-side (MongoDB); the persons endpoint already
  // returns balance + installmentStatus, so no installment math happens here.
  // If finance is locked/unreachable the fetch fails and we skip silently —
  // and, importantly, we do NOT prune existing installment rows in that case.
  let financeSyncOk = false;
  const generatedInstallmentIds = new Set<string>();
  try {
    const res = await fetch("/api/finance/persons");
    if (res.ok) {
      const persons = await res.json();
      if (Array.isArray(persons)) {
        financeSyncOk = true;
        for (const person of persons) {
          const specs = buildInstallmentReminderSpecs(person, formatMoney, new Date());
          for (const spec of specs) {
            generatedInstallmentIds.add(spec.id);
            remindersToUpsert.push({
              id: spec.id,
              client_id: clientId,
              target_id: spec.targetId,
              type: "installment",
              title: spec.title,
              body: spec.body,
              notify_at: spec.notifyAt,
              url: "/finance",
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn("syncRemindersToSupabase: installment processing failed", err);
  }

  // Prune unsent installment rows that were not regenerated this run
  // (plan settled, removed, or its due/overdue state changed). Scoped to
  // type "installment" only — other reminder types are untouched — and only
  // when the finance fetch succeeded, so a locked finance section can never
  // wipe valid reminders.
  const pruneInstallmentReminders = async (): Promise<void> => {
    if (!financeSyncOk) return;
    try {
      const { data: cloudInstallments, error } = await supabase
        .from("scheduled_reminders")
        .select("id")
        .eq("client_id", clientId)
        .eq("type", "installment")
        .eq("is_sent", false);
      if (error || !cloudInstallments) return;
      const staleIds = cloudInstallments
        .map((r) => r.id)
        .filter((id) => !generatedInstallmentIds.has(id));
      if (staleIds.length > 0) {
        await supabase.from("scheduled_reminders").delete().in("id", staleIds);
      }
    } catch (err) {
      console.warn("syncRemindersToSupabase: installment prune failed", err);
    }
  };

  // 3. Write reminders to Supabase
  if (remindersToUpsert.length === 0) {
    // Nothing to upsert — still prune stale installment rows (e.g. every
    // plan was settled) when the finance fetch succeeded.
    await pruneInstallmentReminders();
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
    cloudMetadata?.forEach((item) => {
      if (item.type === "mission" && !activeMissionIds.has(item.target_id)) {
        idsToDelete.push(item.id);
      }
    });

    if (idsToDelete.length > 0) {
      await supabase.from("scheduled_reminders").delete().in("id", idsToDelete);
    }

    // Prune stale installment reminders (settled/changed plans)
    await pruneInstallmentReminders();

  } catch (err) {
    console.warn("syncRemindersToSupabase database sync failure:", err);
  }
}
