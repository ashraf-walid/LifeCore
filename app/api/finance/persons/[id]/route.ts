// app/api/finance/persons/[id]/route.ts
// GET    → single person with computed balance and transaction history
// PATCH  → update person (name, phone, notes)
// DELETE → delete person if no transactions exist

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

// ─────────────────────────────────────────────
// Helper: compute a person's net balance from transactions
// ─────────────────────────────────────────────
async function getPersonBalance(personId: Types.ObjectId): Promise<number> {
  const oid = new Types.ObjectId(personId);
  const [owedRes, paidRes] = await Promise.all([
    Transaction.aggregate([
      { $match: { personId: oid, type: { $in: ["lending", "sale"] } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Transaction.aggregate([
      { $match: { personId: oid, type: { $in: ["collection", "borrowing"] } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);
  return (owedRes[0]?.total ?? 0) - (paidRes[0]?.total ?? 0);
}

// ─────────────────────────────────────────────
// GET /api/finance/persons/[id]
// ─────────────────────────────────────────────
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const person = await FinancePerson.findById(id).lean();
    if (!person) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    const oid = new Types.ObjectId(id);
    const [balance, recentTransactions, transactionCount] = await Promise.all([
      getPersonBalance(oid),
      Transaction.find({ personId: oid })
        .populate("walletId", "name type")
        .populate("productId", "name")
        .sort({ date: -1 })
        .limit(20)
        .lean(),
      Transaction.countDocuments({ personId: oid }),
    ]);

    return NextResponse.json({
      ...person,
      balance,
      transactions: recentTransactions,
      transactionCount,
    });
  } catch (err) {
    console.error("GET /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// PATCH /api/finance/persons/[id]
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
    const { name, phone, notes } = body;

    const update: Record<string, string> = {};
    if (name !== undefined) update.name = name.trim();
    if (phone !== undefined) update.phone = phone.trim();
    if (notes !== undefined) update.notes = notes.trim();

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "لا توجد بيانات للتحديث." }, { status: 400 });
    }

    const person = await FinancePerson.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean();

    if (!person) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    return NextResponse.json(person);
  } catch (err) {
    console.error("PATCH /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/persons/[id]
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    // Check if any transactions reference this person
    const transactionCount = await Transaction.countDocuments({
      personId: new Types.ObjectId(id),
    });

    if (transactionCount > 0) {
      return NextResponse.json(
        { error: "لا يمكن حذف الشخص لوجود معاملات مالية مرتبطة به." },
        { status: 400 }
      );
    }

    const deleted = await FinancePerson.findByIdAndDelete(id).lean();
    if (!deleted) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    return NextResponse.json({ message: "تم حذف الشخص بنجاح." });
  } catch (err) {
    console.error("DELETE /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
