// app/api/finance/wallets/[id]/route.ts
// GET    → single wallet with computed balance
// PATCH  → update name / type / status
// DELETE → archive the wallet (soft delete — never hard delete, transactions reference it)

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Wallet, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

// ─────────────────────────────────────────────
// Helper: compute balance (same logic as the list route)
// ─────────────────────────────────────────────
async function computeWalletBalance(walletId: Types.ObjectId): Promise<number> {
  const oid = new Types.ObjectId(walletId);

  const [inResult, outResult] = await Promise.all([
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
    Transaction.aggregate([
      {
        $match: {
          walletId: oid,
          type: { $in: ["withdrawal", "expense", "lending", "purchase", "repayment", "transfer"] },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);

  return (inResult[0]?.total ?? 0) - (outResult[0]?.total ?? 0);
}

// ─────────────────────────────────────────────
// GET /api/finance/wallets/[id]
// ─────────────────────────────────────────────
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const wallet = await Wallet.findById(id).lean();
    if (!wallet) {
      return NextResponse.json({ error: "المحفظة غير موجودة." }, { status: 404 });
    }

    const balance = await computeWalletBalance(wallet._id);

    return NextResponse.json({ ...wallet, balance });
  } catch (err) {
    console.error("GET /api/finance/wallets/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// PATCH /api/finance/wallets/[id]
// Body (all optional): { name?: string, type?: string, status?: string }
// ─────────────────────────────────────────────
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const body = await req.json();
    const { name, type, status } = body;

    // ── Guard: block archiving a wallet that still has a balance ─────────────────────
    if (status === "archived") {
      const currentWallet = await Wallet.findById(id).lean();
      if (!currentWallet) {
        return NextResponse.json({ error: "المحفظة غير موجودة." }, { status: 404 });
      }
      const balance = await computeWalletBalance(currentWallet._id);
      if (Math.abs(balance) > 0.001) {
        return NextResponse.json(
          {
            error: `لا يمكن أرشفة محفظة بها رصيد (${balance.toFixed(2)} ج.م). حوّل الرصيد أولاً ثم أعد المحاولة.`,
            balance,
          },
          { status: 422 }
        );
      }
    }

    // Build update object with only provided fields
    const update: Record<string, string> = {};
    if (name?.trim()) update.name = name.trim();
    if (type) update.type = type;
    if (status) update.status = status;

    if (Object.keys(update).length === 0) {
      return NextResponse.json(
        { error: "لا توجد بيانات للتحديث." },
        { status: 400 }
      );
    }

    const wallet = await Wallet.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean();

    if (!wallet) {
      return NextResponse.json({ error: "المحفظة غير موجودة." }, { status: 404 });
    }

    return NextResponse.json(wallet);
  } catch (err) {
    console.error("PATCH /api/finance/wallets/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/wallets/[id]
// Soft-archives the wallet. Hard delete is intentionally forbidden since
// transactions reference wallets by ID. Archiving is also blocked when the
// wallet has a non-zero balance to prevent silent wealth distortion.
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const wallet = await Wallet.findById(id).lean();
    if (!wallet) {
      return NextResponse.json({ error: "المحفظة غير موجودة." }, { status: 404 });
    }

    // ── Guard: refuse to archive a wallet that still holds a balance ───────────────
    // Net worth = Σ active wallets only, so archiving a wallet with money
    // would silently remove real wealth from the balance sheet.
    const balance = await computeWalletBalance(wallet._id);
    if (Math.abs(balance) > 0.001) {
      return NextResponse.json(
        {
          error: `لا يمكن أرشفة محفظة بها رصيد (${balance.toFixed(2)} ج.م). حوّل الرصيد إلى محفظة أخرى أولاً ثم أعد المحاولة.`,
          balance,
        },
        { status: 422 }
      );
    }

    // Balance is zero — safe to archive
    const archived = await Wallet.findByIdAndUpdate(
      id,
      { $set: { status: "archived" } },
      { new: true }
    ).lean();

    return NextResponse.json({ message: "تم أرشفة المحفظة.", wallet: archived });
  } catch (err) {
    console.error("DELETE /api/finance/wallets/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
