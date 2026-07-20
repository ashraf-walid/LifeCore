"use client";
// app/components/NotificationSchedulerMounter.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Invisible client component that triggers the reminder scheduler once per
// app-open, on the client side only.
//
// Mounted in the root layout so it runs on every page — but the scheduler
// itself exits immediately if it already ran today.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect } from "react";

export default function NotificationSchedulerMounter() {
  useEffect(() => {
    // Small delay so the page renders first — notifications are non-critical
    const timer = setTimeout(async () => {
      try {
        const { runNotificationScheduler } = await import(
          "@/lib/notificationScheduler"
        );
        await runNotificationScheduler();

        // Sync local reminders to Supabase for offline/closed-app notifications
        const { syncRemindersToSupabase } = await import(
          "@/lib/supabaseReminders"
        );
        await syncRemindersToSupabase();
      } catch (err) {
        console.warn("NotificationSchedulerMounter:", err);
      }
    }, 3000);

    return () => clearTimeout(timer);
  }, []);

  // Renders nothing — purely a side-effect component
  return null;
}
