// app/api/finance/dues/route.ts
// GET → installment dues needing attention: persons with a plan who still owe
// money and are either overdue or have a due date within the next 3 days.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
// Single source of truth for person balances / installment status (same
// functions used by /api/finance/persons and /summary)
import { getPersonBalance, getInstallmentStatus } from "@/features/finance/services/finance-calculator";
import { buildDuesList } from "@/features/finance/services/dues";

// ─────────────────────────────────────────────
// GET /api/finance/dues
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    // Only persons with an installment plan can have a dated due.
    const persons = await FinancePerson.find({ installment: { $exists: true, $ne: null } })
      .sort({ name: 1 })
      .lean();

    const withStatus = await Promise.all(
      persons.map(async (p) => {
        const balance = await getPersonBalance(p._id);
        const installmentStatus = p.installment
          ? await getInstallmentStatus(p._id, p.installment, balance)
          : undefined;
        return { ...p, _id: String(p._id), balance, installmentStatus };
      })
    );

    return NextResponse.json(buildDuesList(withStatus));
  } catch (err) {
    console.error("GET /api/finance/dues error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
