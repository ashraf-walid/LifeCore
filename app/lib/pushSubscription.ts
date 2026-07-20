// app/lib/pushSubscription.ts
// ─────────────────────────────────────────────────────────────────────────────
// Helpers to persist / retrieve Web Push subscriptions in IndexedDB.
// We reuse the existing "settings" store with a dedicated key so there's no
// schema migration required.
// ─────────────────────────────────────────────────────────────────────────────

import { dbPromise } from "@/lib/db";
import { supabase, getOrCreateClientId } from "@/lib/supabase";

const PUSH_SUBSCRIPTION_KEY = "push_subscription";

/** Save (or overwrite) the push subscription object in IndexedDB and Supabase. */
export async function savePushSubscription(
  subscription: PushSubscriptionJSON
): Promise<void> {
  // 1. Save locally in IndexedDB
  const db = await dbPromise;
  if (!db) throw new Error("IndexedDB غير متاح");
  await db.put("settings", { key: PUSH_SUBSCRIPTION_KEY, value: subscription });

  // 2. Sync to Supabase
  try {
    const clientId = getOrCreateClientId();
    if (!subscription.endpoint) return;

    const { error } = await supabase
      .from("push_subscriptions")
      .upsert({
        client_id: clientId,
        endpoint: subscription.endpoint,
        subscription: subscription,
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });

    if (error) {
      console.warn("فشل مزامنة الاشتراك مع سوبابيز:", error.message);
    }
  } catch (err) {
    console.warn("خطأ أثناء الاتصال بسوبابيز:", err);
  }
}

/** Retrieve the stored push subscription, or null if none exists. */
export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  const db = await dbPromise;
  if (!db) return null;
  const record = await db.get("settings", PUSH_SUBSCRIPTION_KEY);
  return record ? (record.value as PushSubscriptionJSON) : null;
}

/** Delete the stored push subscription from IndexedDB and Supabase. */
export async function deletePushSubscription(): Promise<void> {
  // 1. Delete locally from IndexedDB
  const db = await dbPromise;
  if (db) {
    await db.delete("settings", PUSH_SUBSCRIPTION_KEY);
  }

  // 2. Delete from Supabase
  try {
    const localSub = await getPushSubscription();
    if (localSub?.endpoint) {
      await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", localSub.endpoint);
    } else {
      // Fallback: Delete all subscriptions for this client
      const clientId = getOrCreateClientId();
      await supabase
        .from("push_subscriptions")
        .delete()
        .eq("client_id", clientId);
    }
  } catch (err) {
    console.warn("خطأ أثناء حذف الاشتراك من سوبابيز:", err);
  }
}
