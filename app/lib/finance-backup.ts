// lib/finance-backup.ts
// Builds the full server-data backup payload (finance + suppliers) and
// stores a daily copy in a private Supabase Storage bucket, so MongoDB
// data survives even if the database itself is lost. The cron calls
// storeDailyBackup() on every run; it uploads at most once per Cairo day
// and keeps the newest 30 daily files.

import type { SupabaseClient } from "@supabase/supabase-js";
import { connectDB } from "@/lib/mongodb";
import {
  Wallet,
  Category,
  FinancePerson,
  Product,
  Transaction,
} from "@/features/finance/models";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { getWalletBalance } from "@/features/finance/services/finance-calculator";

export async function buildFinanceBackup() {
  await connectDB();
  const [
    walletsRaw,
    categories,
    persons,
    products,
    transactions,
    suppliers,
    supplierProducts,
  ] = await Promise.all([
    Wallet.find().lean(),
    Category.find().lean(),
    FinancePerson.find().lean(),
    Product.find().lean(),
    Transaction.find().sort({ date: 1, createdAt: 1 }).lean(),
    Supplier.find().lean(),
    SupplierProduct.find().lean(),
  ]);

  const wallets = await Promise.all(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    walletsRaw.map(async ({ balance: _legacy, ...w }: any) => ({
      ...w,
      computedBalance: await getWalletBalance(w._id),
    }))
  );

  return {
    app: "lifecore",
    format: "finance-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    counts: {
      wallets: wallets.length,
      categories: categories.length,
      persons: persons.length,
      products: products.length,
      transactions: transactions.length,
      suppliers: suppliers.length,
      supplierProducts: supplierProducts.length,
    },
    collections: {
      wallets,
      categories,
      persons,
      products,
      transactions,
      suppliers,
      supplierProducts,
    },
  };
}

const BUCKET = "lifecore-backups";
const KEEP = 30;

function cairoDateKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function storeDailyBackup(supabaseAdmin: SupabaseClient) {
  const fileName = `finance-${cairoDateKey()}.json`;

  // Ensure the private bucket exists (no-op error if it already does).
  await supabaseAdmin.storage.createBucket(BUCKET, { public: false });

  const { data: existing, error: listError } = await supabaseAdmin.storage
    .from(BUCKET)
    .list("", { limit: 100, sortBy: { column: "name", order: "desc" } });
  if (listError) throw new Error(`backup list failed: ${listError.message}`);

  const names = (existing ?? []).map((f: { name: string }) => f.name);
  if (names.includes(fileName)) {
    return { stored: false, reason: "already stored today", fileName };
  }

  const payload = await buildFinanceBackup();
  const { error: uploadError } = await supabaseAdmin.storage
    .from(BUCKET)
    .upload(fileName, JSON.stringify(payload), {
      contentType: "application/json",
      upsert: false,
    });
  if (uploadError) throw new Error(`backup upload failed: ${uploadError.message}`);

  // Prune old daily files beyond the newest KEEP.
  const all = [...names, fileName].sort().reverse();
  const stale = all.slice(KEEP);
  if (stale.length > 0) {
    await supabaseAdmin.storage.from(BUCKET).remove(stale);
  }

  return { stored: true, fileName, counts: payload.counts, pruned: stale.length };
}

/**
 * Queues a push alert (due immediately, delivered by the cron's send step
 * in the same run) when the daily backup fails, so a broken backup never
 * fails silently. One row per subscribed device, id anchored to the Cairo
 * date so repeated cron runs that day do not re-alert.
 */
export async function queueBackupFailureAlert(
  supabaseAdmin: SupabaseClient,
  error: unknown
) {
  const { data: subscriptions, error: subError } = await supabaseAdmin
    .from("push_subscriptions")
    .select("client_id");
  if (subError) throw new Error(`backup alert lookup failed: ${subError.message}`);

  const clientIds = [
    ...new Set((subscriptions ?? []).map((s: { client_id: string }) => s.client_id)),
  ];
  if (clientIds.length === 0) return { queued: 0 };

  const dateKey = cairoDateKey();
  const message = error instanceof Error ? error.message : String(error);
  const rows = clientIds.map((clientId) => ({
    id: `backup-fail-${dateKey}-${clientId}`,
    client_id: clientId,
    target_id: "daily-backup",
    type: "backup_alert",
    title: "⚠️ النسخ الاحتياطي اليومي فشل",
    body: `نسخة المالية والموردين بتاعة النهاردة ما اتحفظتش على Supabase. السبب: ${message}`,
    notify_at: new Date().toISOString(),
    url: "/settings",
  }));

  const { error: upsertError } = await supabaseAdmin
    .from("scheduled_reminders")
    .upsert(rows, { onConflict: "id" });
  if (upsertError) throw new Error(`backup alert queue failed: ${upsertError.message}`);

  return { queued: rows.length };
}
