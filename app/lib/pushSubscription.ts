// app/lib/pushSubscription.ts
// ─────────────────────────────────────────────────────────────────────────────
// Helpers to persist / retrieve Web Push subscriptions in IndexedDB.
// We reuse the existing "settings" store with a dedicated key so there's no
// schema migration required.
// ─────────────────────────────────────────────────────────────────────────────

import { dbPromise } from "@/lib/db";

const PUSH_SUBSCRIPTION_KEY = "push_subscription";

/** Save (or overwrite) the push subscription object in IndexedDB. */
export async function savePushSubscription(
  subscription: PushSubscriptionJSON
): Promise<void> {
  const db = await dbPromise;
  if (!db) throw new Error("IndexedDB غير متاح");
  await db.put("settings", { key: PUSH_SUBSCRIPTION_KEY, value: subscription });
}

/** Retrieve the stored push subscription, or null if none exists. */
export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  const db = await dbPromise;
  if (!db) return null;
  const record = await db.get("settings", PUSH_SUBSCRIPTION_KEY);
  return record ? (record.value as PushSubscriptionJSON) : null;
}

/** Delete the stored push subscription from IndexedDB. */
export async function deletePushSubscription(): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.delete("settings", PUSH_SUBSCRIPTION_KEY);
}
