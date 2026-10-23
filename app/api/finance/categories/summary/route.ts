// app/api/finance/categories/summary/route.ts
// GET → totals and itemized transactions per category for a given date or date range.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Transaction, Category } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { roundTo2 } from "@/features/finance/services/finance-calculator";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    // Build date filter
    const matchFilter: Record<string, unknown> = {
      type: "expense",
    };

    if (fromParam || toParam) {
      const dateFilter: Record<string, Date> = {};
      if (fromParam) {
        const fromDate = new Date(fromParam);
        if (!isNaN(fromDate.getTime())) dateFilter.$gte = fromDate;
      }
      if (toParam) {
        const toDate = new Date(toParam);
        if (!isNaN(toDate.getTime())) dateFilter.$lte = toDate;
      }
      if (Object.keys(dateFilter).length > 0) {
        matchFilter.date = dateFilter;
      }
    }

    // 1. Fetch all registered categories from DB
    const allCategories = await Category.find().sort({ name: 1 }).lean();

    // 2. Fetch all matching transactions in this date range
    const transactions = await Transaction.find(matchFilter)
      .populate("walletId", "name type")
      .populate("categoryId", "name")
      .sort({ date: -1, createdAt: -1 })
      .lean();

    // 3. Group transactions by category
    const categoryMap = new Map<
      string,
      {
        _id: string;
        name: string;
        total: number;
        count: number;
        transactions: typeof transactions;
      }
    >();

    // Initialize all existing categories with 0 total
    for (const cat of allCategories) {
      categoryMap.set(cat._id.toString(), {
        _id: cat._id.toString(),
        name: cat.name,
        total: 0,
        count: 0,
        transactions: [],
      });
    }

    // Special entry for uncategorized
    const uncategorizedKey = "uncategorized";
    const uncategorizedEntry = {
      _id: uncategorizedKey,
      name: "بدون تصنيف",
      total: 0,
      count: 0,
      transactions: [] as typeof transactions,
    };

    let totalExpense = 0;

    for (const tx of transactions) {
      const amount = tx.amount || 0;
      totalExpense += amount;

      const rawCat = tx.categoryId as unknown;
      const catId = rawCat
        ? typeof rawCat === "object" && "_id" in (rawCat as Record<string, unknown>)
          ? String((rawCat as { _id: unknown })._id)
          : String(rawCat)
        : null;

      if (catId && categoryMap.has(catId)) {
        const entry = categoryMap.get(catId)!;
        entry.total += amount;
        entry.count += 1;
        entry.transactions.push(tx);
      } else {
        uncategorizedEntry.total += amount;
        uncategorizedEntry.count += 1;
        uncategorizedEntry.transactions.push(tx);
      }
    }

    // Convert map to array
    const resultCategories = Array.from(categoryMap.values()).map((c) => ({
      ...c,
      total: roundTo2(c.total),
      percentage: totalExpense > 0 ? roundTo2((c.total / totalExpense) * 100) : 0,
    }));

    // If there are uncategorized expenses, add them to the list
    if (uncategorizedEntry.count > 0) {
      resultCategories.push({
        ...uncategorizedEntry,
        total: roundTo2(uncategorizedEntry.total),
        percentage: totalExpense > 0 ? roundTo2((uncategorizedEntry.total / totalExpense) * 100) : 0,
      });
    }

    // Sort: categories with spending first (highest total first), then 0-spending categories alphabetically
    resultCategories.sort((a, b) => {
      if (b.total !== a.total) {
        return b.total - a.total;
      }
      return a.name.localeCompare(b.name, "ar");
    });

    return NextResponse.json({
      from: fromParam || null,
      to: toParam || null,
      totalExpense: roundTo2(totalExpense),
      totalCount: transactions.length,
      categories: resultCategories,
    });
  } catch (err) {
    console.error("GET /api/finance/categories/summary error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
