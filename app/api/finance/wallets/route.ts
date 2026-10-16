// app/api/finance/wallets/route.ts
// GET  → list all wallets with their computed balance
// POST → create a new wallet

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Wallet } from "@/features/finance/models";
import { getWalletBalance } from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

// ─────────────────────────────────────────────
// GET /api/finance/wallets
// Returns all wallets with:
//   balance        → Single Source of Truth (replayed from transactions)
//   cachedBalance  → Snapshot stored in Wallet.balance document
//   balanceDrift   → (cachedBalance - balance). Non-zero = DRIFT ALERT.
//
// IMPORTANT: balance is the ONLY authoritative value the UI/validators should
//            trust. cachedBalance/drift exist for debugging and user awareness.
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const wallets = await Wallet.find().sort({ createdAt: 1 }).lean();

   const walletsWithBalance = await Promise.all(
     wallets.map(async (w) => ({ ...w, balance: await getWalletBalance(w._id) }))
   );
    // const walletsWithBalance = await Promise.all(
    //   wallets.map(async (wallet) => {
    //     const cachedBalance = wallet.balance ?? 0;
    //     const balance = await getWalletBalance(wallet._id);
    //     const drift = cachedBalance - balance;
    //     return {
    //       ...wallet,
    //       balance,
    //       cachedBalance,
    //       balanceDrift: drift,
    //       hasDrift: Math.abs(drift) > 1e-6,
    //     };
    //   })
    // );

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
