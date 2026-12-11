// features/finance/services/installment-reminder-sync.ts
// ─────────────────────────────────────────────────────────────────────────────
// Server-side generation of installment push reminders.
//
// Previously these rows were generated in the browser (supabaseReminders.ts)
// whenever the app was opened, so reminders silently stopped if the app was
// not opened for a while. Now the daily push cron calls this first: it reads
// installment plans straight from MongoDB, builds reminder specs with the
// same pure helper the client used, and upserts one row per subscribed
// client into Supabase `scheduled_reminders`. The cron's existing send step
// then delivers whatever is due — no app open required.
//
// Spec ids are date-anchored (see dues.ts), so regenerating daily is
// idempotent: the same rows are produced until they fire.
// ─────────────────────────────────────────────────────────────────────────────

import type { SupabaseClient } from "@supabase/supabase-js";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson } from "@/features/finance/models";
import { formatMoney } from "@/features/finance/utils";
import {
  getPersonBalance,
  getInstallmentStatus,
} from "./finance-calculator";
import { buildInstallmentReminderSpecs } from "./dues";

/** Reminders land at 09:00 in this zone, regardless of server timezone. */
export const REMINDER_TIME_ZONE = "Africa/Cairo";

export interface InstallmentSyncResult {
  clients: number;
  generated: number;
  pruned: number;
}

export async function syncInstallmentReminders(
  supabaseAdmin: SupabaseClient
): Promise<InstallmentSyncResult> {
  // One reminder row per subscribed client (device/browser install).
  const { data: subs, error: subErr } = await supabaseAdmin
    .from("push_subscriptions")
    .select("client_id");
  if (subErr) throw new Error(`Failed to fetch subscriptions: ${subErr.message}`);

  const clientIds = Array.from(
    new Set((subs ?? []).map((s) => s.client_id).filter(Boolean))
  ) as string[];
  if (clientIds.length === 0) return { clients: 0, generated: 0, pruned: 0 };

  await connectDB();

  const persons = await FinancePerson.find({
    installment: { $exists: true, $ne: null },
  }).lean();

  const now = new Date();
  const rows: Array<Record<string, unknown>> = [];
  const generatedIds = new Set<string>();

  for (const p of persons) {
    if (!p.installment) continue;
    const balance = await getPersonBalance(p._id);
    const installmentStatus = await getInstallmentStatus(p._id, p.installment, balance);
    const specs = buildInstallmentReminderSpecs(
      {
        _id: String(p._id),
        name: p.name,
        installment: p.installment,
        balance,
        installmentStatus,
      },
      formatMoney,
      now,
      REMINDER_TIME_ZONE
    );

    for (const clientId of clientIds) {
      for (const spec of specs) {
        // Scope the id per client so devices don't overwrite each other's
        // rows; spec.id already starts with "installment-".
        const id = `installment-${clientId}-${spec.id.replace(/^installment-/, "")}`;
        generatedIds.add(id);
        rows.push({
          id,
          client_id: clientId,
          target_id: spec.targetId,
          type: "installment",
          title: spec.title,
          body: spec.body,
          notify_at: spec.notifyAt,
          url: "/finance",
          // is_sent intentionally omitted: PostgREST upsert only updates
          // provided columns, so an existing row keeps its sent state and a
          // new row takes the column default (false).
        });
      }
    }
  }

  if (rows.length > 0) {
    const { error } = await supabaseAdmin
      .from("scheduled_reminders")
      .upsert(rows, { onConflict: "id" });
    if (error) throw new Error(`Failed to upsert installment reminders: ${error.message}`);
  }

  // Prune future installment rows that are no longer generated (plan
  // settled/removed, amount changed, or legacy client-generated rows).
  // Rows already due are spared so the send step can still deliver them.
  let pruned = 0;
  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from("scheduled_reminders")
    .select("id, notify_at")
    .eq("type", "installment")
    .eq("is_sent", false);
  if (!fetchErr && existing) {
    const staleIds = existing
      .filter((r) => !generatedIds.has(r.id) && new Date(r.notify_at).getTime() > now.getTime())
      .map((r) => r.id);
    if (staleIds.length > 0) {
      const { error: delErr } = await supabaseAdmin
        .from("scheduled_reminders")
        .delete()
        .in("id", staleIds);
      if (!delErr) pruned = staleIds.length;
    }
  }

  return { clients: clientIds.length, generated: rows.length, pruned };
}
