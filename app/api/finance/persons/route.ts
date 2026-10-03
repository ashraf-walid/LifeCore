// app/api/finance/persons/route.ts
// GET  → list all finance persons with their computed debt balance
// POST → create a new finance person

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

// ─────────────────────────────────────────────
// Helper: compute a person's net balance from transactions
// Positive → person owes YOU (lending + credit sales)
// Negative → YOU owe person (borrowing)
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
// GET /api/finance/persons
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const persons = await FinancePerson.find().sort({ name: 1 }).lean();

    const withBalance = await Promise.all(
      persons.map(async (p) => ({
        ...p,
        balance: await getPersonBalance(p._id),
      }))
    );

    return NextResponse.json(withBalance);
  } catch (err) {
    console.error("GET /api/finance/persons error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// POST /api/finance/persons
// Body: { name: string, phone?: string, notes?: string }
// ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const { name, phone, notes } = await req.json();

    if (!name?.trim()) {
      return NextResponse.json({ error: "name مطلوب." }, { status: 400 });
    }

    const person = await FinancePerson.create({
      name: name.trim(),
      phone: phone?.trim(),
      notes: notes?.trim(),
    });

    return NextResponse.json(person, { status: 201 });
  } catch (err) {
    console.error("POST /api/finance/persons error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
