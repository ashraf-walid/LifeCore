// app/api/push/cron/route.ts
// ─────────────────────────────────────────────────────────────────────────────
// Serverless Cron Job endpoint.
// Designed to run periodically (e.g. hourly or daily at 09:00 AM) to fire
// queued offline push notifications.
//
// Recommended scheduler services: cron-job.org / Vercel Cron / GitHub Actions.
// Secure it using authorization headers if needed.
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import webpush from "web-push";

export async function GET(req: NextRequest) {
  return handleCron();
}

export async function POST(req: NextRequest) {
  return handleCron();
}

async function handleCron() {
  try {
    const isMock = process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder-url-for-build") || !process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (isMock) {
      return NextResponse.json({ success: true, message: "Mock config placeholder active. Build bypass." });
    }

    // Warm up webpush config dynamically at runtime
    webpush.setVapidDetails(
      "mailto:ashrafelgezery2014@gmail.com",
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!
    );

    // 0. Generate installment reminders server-side from MongoDB, so they
    //    exist even if the app has not been opened recently. Isolated: a
    //    generation failure must never block sending already-queued rows.
    //    Dynamic import keeps a missing MONGODB_URI from breaking this route.
    let installmentSync: unknown = null;
    try {
      const { syncInstallmentReminders } = await import(
        "@/features/finance/services/installment-reminder-sync"
      );
      installmentSync = await syncInstallmentReminders(supabaseAdmin);
    } catch (err) {
      console.warn("Installment reminder generation failed (continuing to send):", err);
      installmentSync = { error: err instanceof Error ? err.message : String(err) };
    }

    // 0b. Daily server-data backup to private Supabase Storage, so the
    //     MongoDB finance/suppliers data survives losing the database.
    //     Isolated like the step above; uploads at most once per day.
    let dailyBackup: unknown = null;
    try {
      const { storeDailyBackup } = await import("@/lib/finance-backup");
      dailyBackup = await storeDailyBackup(supabaseAdmin);
    } catch (err) {
      console.warn("Daily backup failed (continuing):", err);
      // Never fail silently: queue a push alert due now; the send step
      // below delivers it in this same run.
      let alert: unknown = null;
      try {
        const { queueBackupFailureAlert } = await import("@/lib/finance-backup");
        alert = await queueBackupFailureAlert(supabaseAdmin, err);
      } catch (alertErr) {
        console.warn("Backup failure alert failed too:", alertErr);
        alert = { error: alertErr instanceof Error ? alertErr.message : String(alertErr) };
      }
      dailyBackup = {
        error: err instanceof Error ? err.message : String(err),
        alert,
      };
    }

    // Read the clock only now, after the steps above: a backup-failure
    // alert queued moments ago carries notify_at = its queue time, and a
    // timestamp captured at the start of the run would exclude it from
    // this run's fetch, delaying it to the next cron.
    const nowStr = new Date().toISOString();

    // 1. Fetch pending reminders whose trigger time has passed
    const { data: reminders, error: reminderErr } = await supabaseAdmin
      .from("scheduled_reminders")
      .select("*")
      .eq("is_sent", false)
      .lte("notify_at", nowStr);

    if (reminderErr) {
      throw new Error(`Failed to fetch scheduled reminders: ${reminderErr.message}`);
    }

    if (!reminders || reminders.length === 0) {
      return NextResponse.json({ success: true, message: "No notifications due.", installmentSync, dailyBackup });
    }

    // 2. Group reminders by client_id to fetch subscriptions efficiently
    const clientIds = Array.from(new Set(reminders.map((r) => r.client_id)));

    // 3. Fetch push subscriptions for all target clients
    const { data: subscriptions, error: subErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("*")
      .in("client_id", clientIds);

    if (subErr) {
      throw new Error(`Failed to fetch subscriptions: ${subErr.message}`);
    }

    // Create a lookup map client_id -> subscriptions
    const subMap: Record<string, any[]> = {};
    subscriptions?.forEach((sub) => {
      if (!subMap[sub.client_id]) subMap[sub.client_id] = [];
      subMap[sub.client_id].push(sub);
    });

    let sentCount = 0;
    const sentReminderIds: string[] = [];
    const failedReminderIds: string[] = [];
    const sendErrors: string[] = [];

    // 4. Send web push notifications
    for (const reminder of reminders) {
      const clientSubs = subMap[reminder.client_id] || [];
      if (clientSubs.length === 0) {
        // No active subscriptions for this client, mark as processed to clean database
        sentReminderIds.push(reminder.id);
        continue;
      }

      const payload = JSON.stringify({
        title: reminder.title,
        body: reminder.body,
        url: reminder.url || "/",
        icon: "/icons/icon-192x192.png",
        badge: "/icons/icon-192x192.png",
      });

      // Send to all registered devices of this client
      let reminderSentOk = false;
      const sendPromises = clientSubs.map(async (clientSub) => {
        try {
          await webpush.sendNotification(clientSub.subscription, payload);
          sentCount++;
          reminderSentOk = true;
        } catch (err: any) {
          const errMsg = `sub#${clientSub.id}: ${err.statusCode ?? "?"} – ${err.message ?? err}`;
          sendErrors.push(errMsg);
          console.warn(`Failed sending to sub ${clientSub.id}:`, err.message || err);
          // If subscription is expired/invalid (404/410), delete it from database
          if (err.statusCode === 410 || err.statusCode === 404) {
            await supabaseAdmin
              .from("push_subscriptions")
              .delete()
              .eq("id", clientSub.id);
          }
        }
      });

      await Promise.all(sendPromises);

      // Only mark as sent if at least one push was delivered successfully
      if (reminderSentOk) {
        sentReminderIds.push(reminder.id);
      } else {
        failedReminderIds.push(reminder.id);
      }
    }

    // 5. Update sent status in database
    if (sentReminderIds.length > 0) {
      const { error: updateErr } = await supabaseAdmin
        .from("scheduled_reminders")
        .update({ is_sent: true, sent_at: nowStr })
        .in("id", sentReminderIds);

      if (updateErr) {
        console.warn("Failed updating sent reminders in Supabase:", updateErr.message);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Processed ${reminders.length} reminders. Sent ${sentCount} notifications.`,
      sent: sentReminderIds.length,
      failed: failedReminderIds.length,
      failedIds: failedReminderIds,
      errors: sendErrors,
      installmentSync,
      dailyBackup,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Cron handler error:", err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
