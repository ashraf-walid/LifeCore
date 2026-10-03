// app/api/finance/wallets/route.ts
// GET  → list all wallets with their computed balance
// POST → create a new wallet

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Wallet, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

// ─────────────────────────────────────────────
// Helper: compute the balance of a wallet from its transactions
// Balance = IN amounts − OUT amounts
//
// IN  types: deposit, borrowing, collection, sale
//            + transfer where toWalletId = this wallet
// OUT types: withdrawal, expense, lending, purchase
//            + transfer where walletId = this wallet
// ─────────────────────────────────────────────
async function computeWalletBalance(walletId: Types.ObjectId): Promise<number> {
  const oid = new Types.ObjectId(walletId);

  const [inResult, outResult] = await Promise.all([
    // Transactions that bring money INTO this wallet
    Transaction.aggregate([
      {
        $match: {
          $or: [
            { walletId: oid, type: { $in: ["deposit", "borrowing", "collection", "sale"] } },
            { toWalletId: oid, type: "transfer" },
          ],
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),

    // Transactions that take money OUT of this wallet
    Transaction.aggregate([
      {
        $match: {
          walletId: oid,
          type: { $in: ["withdrawal", "expense", "lending", "purchase", "transfer"] },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);

  const totalIn = inResult[0]?.total ?? 0;
  const totalOut = outResult[0]?.total ?? 0;

  return totalIn - totalOut;
}

// ─────────────────────────────────────────────
// GET /api/finance/wallets
// Returns all wallets, each with its computed balance
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const wallets = await Wallet.find().sort({ createdAt: 1 }).lean();

    const walletsWithBalance = await Promise.all(
      wallets.map(async (wallet) => ({
        ...wallet,
        balance: await computeWalletBalance(wallet._id),
      }))
    );

    return NextResponse.json(walletsWithBalance);
  } catch (err) {
    console.error("GET /api/finance/wallets error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// POST /api/finance/wallets
// Body: { name: string, type: "cash" | "bank" | "digital" }
// ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const body = await req.json();
    const { name, type } = body;

    if (!name?.trim() || !type) {
      return NextResponse.json(
        { error: "name و type مطلوبان." },
        { status: 400 }
      );
    }

    const wallet = await Wallet.create({ name: name.trim(), type });

    return NextResponse.json(wallet, { status: 201 });
  } catch (err) {
    console.error("POST /api/finance/wallets error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
