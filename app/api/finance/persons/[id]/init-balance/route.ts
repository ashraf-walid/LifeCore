// app/api/finance/persons/[id]/init-balance/route.ts
//
// POST → record an opening-balance entry for a person.
//
// This is deliberately separate from the main /transactions endpoint because
// opening-balance entries have one key difference:
//   • They affect the PERSON's debt balance (lending / borrowing).
//   • They do NOT touch any wallet — the cash already existed before the user
//     started tracking it in this app.
//
// Internally they are stored as ordinary "lending" or "borrowing" transactions
// with no walletId, so:
//   • getPersonBalance()   picks them up correctly  ✅
//   • getWalletBalance()   ignores them completely  ✅  (queries by walletId)
//   • Temporal integrity checks on wallets are skipped (no walletId to check).
//   • Person temporal integrity is still validated to prevent over-collection.

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson, Transaction } from "@/features/finance/models";
import { checkPersonTemporalIntegrity } from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();

    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف الشخص غير صالح." }, { status: 400 });
    }

    const person = await FinancePerson.findById(id).lean();
    if (!person) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    const body = await req.json();
    const { direction, amount, date, notes } = body as {
      direction: "lending" | "borrowing";
      amount: number;
      date?: string;
      notes?: string;
    };

    // ── Validate ───────────────────────────────────────────
    if (direction !== "lending" && direction !== "borrowing") {
      return NextResponse.json(
        { error: "direction يجب أن يكون lending أو borrowing." },
        { status: 400 }
      );
    }

    if (!amount || Number(amount) <= 0) {
      return NextResponse.json(
        { error: "المبلغ يجب أن يكون أكبر من الصفر." },
        { status: 400 }
      );
    }

    const txDate = date ? new Date(date) : new Date();
    const amountNum = Number(amount);
    const personOid = new Types.ObjectId(id);

    // ── Person temporal integrity check ───────────────────
    // Ensures this entry doesn't cause over-collection in person's timeline.
    const personError = await checkPersonTemporalIntegrity(personOid, {
      inject: {
        type: direction,
        date: txDate,
        amount: amountNum,
        personId: personOid,
      },
    });
    if (personError) {
      return NextResponse.json({ error: personError }, { status: 422 });
    }

    // ── Create transaction (no walletId) ──────────────────
    const tx = await Transaction.create({
      type: direction,
      amount: amountNum,
      personId: personOid,
      // walletId intentionally omitted → no wallet effect
      date: txDate,
      // Free-standing (no product / no category) → defaults to personal,
      // so scope stays absent only for transfers.
      scope: "personal",
      notes: notes?.trim() || "رصيد افتتاحي",
    });

    return NextResponse.json(tx, { status: 201 });
  } catch (err) {
    console.error("POST /api/finance/persons/[id]/init-balance error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
