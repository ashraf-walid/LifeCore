// app/api/finance/backup/route.ts
// GET → downloads a full JSON backup of every finance collection.
//
// Admin-only. The file contains all financial data, so it is never cached
// and should be stored somewhere private by whoever downloads it.
//
// Note: this is a readable safety copy, not a replacement for mongodump.
// ObjectIds are serialized as strings and dates as ISO strings (Mongoose
// casts them back automatically when re-inserting through the models).

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import {
  Wallet,
  Category,
  FinancePerson,
  Product,
  Transaction,
} from "@/features/finance/models";
import { getWalletBalance } from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const [walletsRaw, categories, persons, products, transactions] = await Promise.all([
      Wallet.find().lean(),
      Category.find().lean(),
      FinancePerson.find().lean(),
      Product.find().lean(),
      Transaction.find().sort({ date: 1, createdAt: 1 }).lean(),
    ]);

    const wallets = await Promise.all(
      walletsRaw.map(async ({ balance: _legacy, ...w }: any) => ({
        ...w,
        computedBalance: await getWalletBalance(w._id),
      }))
    );

    const now = new Date();
    const payload = {
      app: "lifecore",
      format: "finance-backup",
      version: 1,
      exportedAt: now.toISOString(),
      counts: {
        wallets: wallets.length,
        categories: categories.length,
        persons: persons.length,
        products: products.length,
        transactions: transactions.length,
      },
      collections: { wallets, categories, persons, products, transactions },
    };

    return new NextResponse(JSON.stringify(payload), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="lifecore-backup-${now.toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/finance/backup error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
