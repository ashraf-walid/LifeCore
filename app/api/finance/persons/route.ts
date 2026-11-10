// app/api/finance/persons/route.ts
// GET  → list all finance persons with their computed debt balance
// POST → create a new finance person

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
// Single source of truth for person balances (same function used by /summary)
import { getPersonBalance, getInstallmentStatus } from "@/features/finance/services/finance-calculator";

// ─────────────────────────────────────────────
// GET /api/finance/persons
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const persons = await FinancePerson.find().sort({ name: 1 }).lean();

    const withBalance = await Promise.all(
      persons.map(async (p) => {
        const balance = await getPersonBalance(p._id);
        const installmentStatus = p.installment
          ? await getInstallmentStatus(p._id, p.installment, balance)
          : undefined;
        return { ...p, balance, installmentStatus };
      })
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
    const { name, phone, notes, accountType } = await req.json();

    if (!name?.trim()) {
      return NextResponse.json({ error: "name مطلوب." }, { status: 400 });
    }
    if (accountType !== undefined && !["trade", "personal", "mixed"].includes(accountType)) {
      return NextResponse.json({ error: "نوع الحساب غير صحيح." }, { status: 400 });
    }

    const person = await FinancePerson.create({
      name: name.trim(),
      phone: phone?.trim(),
      notes: notes?.trim(),
      ...(accountType ? { accountType } : {}),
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