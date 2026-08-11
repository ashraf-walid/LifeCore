// app/api/push/debug/route.ts
// ─────────────────────────────────────────────────────────────────────────────
// Temporary debug endpoint to inspect Supabase push notification tables.
// REMOVE before production release.
// ─────────────────────────────────────────────────────────────────────────────

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

export async function GET() {
  try {
    const nowStr = new Date().toISOString();

    // Fetch all push subscriptions
    const { data: subscriptions, error: subErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, client_id, endpoint, updated_at");

    // Fetch all scheduled reminders (latest 50)
    const { data: allReminders, error: allErr } = await supabaseAdmin
      .from("scheduled_reminders")
      .select("id, client_id, type, title, notify_at, is_sent, sent_at")
      .order("notify_at", { ascending: true })
      .limit(50);

    // Fetch pending reminders due now
    const { data: dueReminders, error: dueErr } = await supabaseAdmin
      .from("scheduled_reminders")
      .select("id, client_id, type, title, notify_at, is_sent")
      .eq("is_sent", false)
      .lte("notify_at", nowStr);

    return NextResponse.json({
      serverTime: nowStr,
      subscriptions: {
        count: subscriptions?.length ?? 0,
        data: subscriptions ?? [],
        error: subErr?.message,
      },
      allReminders: {
        count: allReminders?.length ?? 0,
        data: allReminders ?? [],
        error: allErr?.message,
      },
      dueNow: {
        count: dueReminders?.length ?? 0,
        data: dueReminders ?? [],
        error: dueErr?.message,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
