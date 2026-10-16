// app/api/finance/expenses/summary/route.ts
// GET → total expenses within a date range, computed on the server.
//
// Query params (both required, ISO date strings):
//   from → start of range (inclusive)
//   to   → end of range (inclusive)
//
// Why server-side? The transactions list on the client only holds the latest
// 60 rows, so summing it would be wrong for older days/months.
//
// `expense` and `withdrawal` are reported separately on purpose: per the
// module design, a withdrawal is cash leaving the tracked system, not spending,
// and mixing them would double count.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { roundTo2 } from "@/features/finance/services/finance-calculator";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);
    const from = new Date(searchParams.get("from") ?? "");
    const to = new Date(searchParams.get("to") ?? "");

    if (isNaN(from.getTime()) || isNaN(to.getTime()) || from > to) {
      return NextResponse.json({ error: "نطاق التاريخ غير صالح (from / to)." }, { status: 400 });
    }

    const rows: Array<{ _id: string; total: number; count: number }> =
      await Transaction.aggregate([
        {
          $match: {
            type: { $in: ["expense", "withdrawal"] },
            date: { $gte: from, $lte: to },
          },
        },
        { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]);

    const pick = (type: string) => {
      const row = rows.find((r) => r._id === type);
      return { total: roundTo2(row?.total ?? 0), count: row?.count ?? 0 };
    };

    return NextResponse.json({
      from: from.toISOString(),
      to: to.toISOString(),
      expense: pick("expense"),
      withdrawal: pick("withdrawal"),
    });
  } catch (err) {
    console.error("GET /api/finance/expenses/summary error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
