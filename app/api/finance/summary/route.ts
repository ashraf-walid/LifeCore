// app/api/finance/summary/route.ts
// GET → financial snapshot: liquidity + assets + debts + net worth
//       plus scope-separated blocks (business / reserve / personal / deployable).
//
// Query params:
//   scope → all | business | personal  (default all). The scope only tells the
//           client which block to show — every block is always computed.
//   month → YYYY-MM (default = current calendar month, Africa/Cairo boundaries).
//           Drives the "this month" figures only.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Wallet, FinancePerson, Transaction, Category } from "@/features/finance/models";
import {
  getWalletBalance,
  getPersonBalance,
  getAllProductsWithStock,
  replayProductTransactions,
  roundTo2,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { resolveMonth, cairoMonthStartUTC } from "@/features/finance/services/cairo-month";
import { buildInsights } from "@/features/finance/services/insights";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);
    const { year, month, start: monthStart, end: monthEnd, label: monthLabel } = resolveMonth(searchParams.get("month"));

    // ── 1. Wallets & Liquidity ──────────────────────────────
    const allWallets = await Wallet.find({ status: "active" }).lean();
    const walletsWithBalance = await Promise.all(
      allWallets.map(async (w) => ({
        _id: w._id,
        name: w.name,
        type: w.type,
        balance: await getWalletBalance(w._id),
      }))
    );

    const liquidity = walletsWithBalance.reduce((sum, w) => sum + w.balance, 0);

    // ── 2. Inventory Value (derived strictly from transactions)
    const productsWithStock = await getAllProductsWithStock();
    // Only include in inventory if stock > 0
    const activeInventory = productsWithStock.filter((p) => p.quantity > 0);
    const inventoryValue = activeInventory.reduce(
      (sum, p) => sum + p.inventoryValue,
      0
    );

    // ── 3. Person Balances & Debts ──────────────────────────
    const allPersons = await FinancePerson.find().lean();
    const personsWithBalance = await Promise.all(
      allPersons.map(async (p) => ({
        _id: p._id,
        name: p.name,
        phone: p.phone,
        accountType: p.accountType ?? "personal",
        balance: await getPersonBalance(p._id),
      }))
    );

    const debtsOwedToMe = personsWithBalance
      .filter((p) => p.balance > 0)
      .reduce((sum, p) => sum + p.balance, 0);

    const debtsIOwe = personsWithBalance
      .filter((p) => p.balance < 0)
      .reduce((sum, p) => sum + Math.abs(p.balance), 0);

    // ── 4. Net Worth ────────────────────────────────────────
    const netWorth = liquidity + inventoryValue + debtsOwedToMe - debtsIOwe;

    // ── 5. Scope blocks ─────────────────────────────────────
    // Products split by role: trading (default) vs reserve.
    const tradingProducts = productsWithStock.filter((p) => p.role !== "reserve");
    const reserveProducts = productsWithStock.filter((p) => p.role === "reserve");

    const businessInventoryValue = tradingProducts
      .filter((p) => p.quantity > 0)
      .reduce((sum, p) => sum + p.inventoryValue, 0);
    const reserveValue = reserveProducts
      .filter((p) => p.quantity > 0)
      .reduce((sum, p) => sum + p.inventoryValue, 0);

    const realizedProfit = roundTo2(
      tradingProducts.reduce((sum, p) => sum + (p.realizedProfit || 0), 0)
    );

    // profitThisMonth: sale/credit_sale (trading products) dated in the month,
    // valued as (amount − replay COGS). Returns are ignored for this figure.
    const productTxs = await Transaction.find({
      productId: { $ne: null },
      type: { $in: ["purchase", "product_cost", "sale", "credit_sale", "sale_return", "purchase_return"] },
    })
      .sort({ date: 1, createdAt: 1 })
      .lean();

    const txByProduct = new Map<string, typeof productTxs>();
    for (const tx of productTxs) {
      if (!tx.productId) continue;
      const key = tx.productId.toString();
      const arr = txByProduct.get(key) ?? [];
      arr.push(tx);
      txByProduct.set(key, arr);
    }

    let profitThisMonth = 0;
    for (const p of tradingProducts) {
      const pId = p._id.toString();
      const list = txByProduct.get(pId) ?? [];
      if (list.length === 0) continue;
      const state = replayProductTransactions(list, p.purchasePrice || 0);
      for (const tx of list) {
        if (tx.type !== "sale" && tx.type !== "credit_sale") continue;
        const d = new Date(tx.date);
        if (d < monthStart || d >= monthEnd) continue;
        const cogs = state.salesCOGS.get(tx._id.toString())?.cogs ?? 0;
        profitThisMonth += (tx.amount || 0) - cogs;
      }
    }
    profitThisMonth = roundTo2(profitThisMonth);

    // Commission (broker) revenue — earned business income with no product
    // COGS. Only business-scope commissions count toward business profit
    // (same rule as business expenses below); a commission recorded with
    // personal scope stays out of trade results.
    const [commissionAllAgg, commissionMonthAgg] = await Promise.all([
      Transaction.aggregate([
        { $match: { type: "commission", scope: "business" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Transaction.aggregate([
        {
          $match: {
            type: "commission",
            scope: "business",
            date: { $gte: monthStart, $lt: monthEnd },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
    ]);
    const commissionTotal = roundTo2(commissionAllAgg[0]?.total ?? 0);
    const commissionThisMonth = roundTo2(commissionMonthAgg[0]?.total ?? 0);
    profitThisMonth = roundTo2(profitThisMonth + commissionThisMonth);

    // Expense / income aggregates scoped by transaction.scope.
    const [bizExpAllAgg, bizExpMonthAgg, persIncomeMonthAgg, persExpenseMonthAgg] = await Promise.all([
      Transaction.aggregate([
        { $match: { type: "expense", scope: "business" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Transaction.aggregate([
        {
          $match: {
            type: "expense",
            scope: "business",
            date: { $gte: monthStart, $lt: monthEnd },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Transaction.aggregate([
        {
          $match: {
            scope: "personal",
            date: { $gte: monthStart, $lt: monthEnd },
            $or: [
              { type: "income" },
              // deposits without a category are opening balances → excluded
              { type: "deposit", categoryId: { $ne: null } },
            ],
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Transaction.aggregate([
        {
          $match: {
            type: "expense",
            scope: "personal",
            date: { $gte: monthStart, $lt: monthEnd },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
    ]);

    const aggTotal = (rows: Array<{ total?: number }>) => roundTo2(rows[0]?.total ?? 0);

    const businessExpensesTotal = aggTotal(bizExpAllAgg);
    const businessExpensesThisMonth = aggTotal(bizExpMonthAgg);
    const incomeThisMonth = aggTotal(persIncomeMonthAgg);
    const expensesThisMonth = aggTotal(persExpenseMonthAgg);

    const netProfit = roundTo2(realizedProfit + commissionTotal - businessExpensesTotal);
    const netProfitThisMonth = roundTo2(profitThisMonth - businessExpensesThisMonth);
    const netThisMonth = roundTo2(incomeThisMonth - expensesThisMonth);

    // Persons by account type.
    const tradePersons = personsWithBalance.filter((p) => p.accountType === "trade");
    const receivables = roundTo2(
      tradePersons.filter((p) => p.balance > 0).reduce((sum, p) => sum + p.balance, 0)
    );
    const payables = roundTo2(
      tradePersons.filter((p) => p.balance < 0).reduce((sum, p) => sum + Math.abs(p.balance), 0)
    );

    const personalPersons = personsWithBalance.filter((p) => p.accountType === "personal");
    const liabilities = roundTo2(
      personalPersons.filter((p) => p.balance < 0).reduce((sum, p) => sum + Math.abs(p.balance), 0)
    );

    const mutualAccounts = personsWithBalance
      .filter((p) => p.accountType === "mixed")
      .map((p) => ({ personId: p._id, name: p.name, net: roundTo2(p.balance) }));

    const workingCapital = roundTo2(businessInventoryValue + receivables - payables);
    const deployable = roundTo2(liquidity + reserveValue);

    // ── 6. Insights ─────────────────────────────────────────
    // Two light aggregates only: (a) personal expenses grouped by category over
    // the current window + the equal-length window one month earlier, and
    // (b) the last movement date per person. All rules run in a pure function.
    const nowMs = Date.now();
    const currentEnd = new Date(Math.min(nowMs, monthEnd.getTime()));
    const prevMonthStart = cairoMonthStartUTC(
      month === 1 ? year - 1 : year,
      month === 1 ? 12 : month - 1
    );
    // Same-length window one month earlier (month-to-date vs. month-to-date).
    const prevWindowEnd = new Date(
      prevMonthStart.getTime() + (currentEnd.getTime() - monthStart.getTime())
    );
    // Whole days of the displayed window that have actually elapsed.
    const elapsedDays = Math.max(
      0,
      Math.floor((currentEnd.getTime() - monthStart.getTime()) / 86_400_000)
    );

    const [expenseByCatAgg, lastPersonAgg] = await Promise.all([
      Transaction.aggregate([
        {
          $match: {
            type: "expense",
            scope: "personal",
            date: { $gte: prevMonthStart, $lt: currentEnd },
          },
        },
        {
          $group: {
            _id: "$categoryId",
            cur: { $sum: { $cond: [{ $gte: ["$date", monthStart] }, "$amount", 0] } },
            prev: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ["$date", prevMonthStart] },
                      { $lt: ["$date", prevWindowEnd] },
                      { $lt: ["$date", monthStart] },
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
          },
        },
        { $lookup: { from: Category.collection.name, localField: "_id", foreignField: "_id", as: "cat" } },
      ]),
      Transaction.aggregate([
        { $match: { personId: { $ne: null } } },
        { $group: { _id: "$personId", last: { $max: "$date" } } },
      ]),
    ]);

    const expensesPrev = roundTo2(expenseByCatAgg.reduce((s, r) => s + (r.prev || 0), 0));

    let topRisingCategory: string | null = null;
    let topRise = 0;
    for (const r of expenseByCatAgg) {
      const rise = (r.cur || 0) - (r.prev || 0);
      if (rise > topRise) {
        topRise = rise;
        topRisingCategory = r.cat?.[0]?.name ?? null;
      }
    }

    const lastByPerson = new Map<string, number | null>(
      lastPersonAgg.map((r) => [String(r._id), r.last ? new Date(r.last).getTime() : null])
    );

    // Largest personal-expense category this window (share of the total).
    let topCategory: { name: string; share: number } | null = null;
    if (expensesThisMonth > 0) {
      for (const r of expenseByCatAgg) {
        const cur = r.cur || 0;
        const name = r.cat?.[0]?.name;
        if (!name || cur <= 0) continue;
        const share = cur / expensesThisMonth;
        if (!topCategory || share > topCategory.share) topCategory = { name, share };
      }
    }

    // Trading products still in stock: days since their earliest purchase.
    const stockProducts = tradingProducts
      .filter((p) => p.quantity > 0)
      .map((p) => {
        const list = txByProduct.get(p._id.toString()) ?? [];
        const firstPurchase = list.find((tx) => tx.type === "purchase");
        const daysInStock = firstPurchase
          ? Math.max(0, Math.floor((nowMs - new Date(firstPurchase.date).getTime()) / 86_400_000))
          : 0;
        return { name: p.name, daysInStock };
      });

    // Trade/mixed debtors with no installment plan — reminders cannot fire.
    const planByPerson = new Map(
      (allPersons as Array<{ _id: unknown; installment?: { amount?: number } }>).map(
        (p) => [String(p._id), Boolean(p.installment?.amount)]
      )
    );
    const owedWithoutPlan = personsWithBalance
      .filter(
        (p) =>
          p.balance > 0 &&
          p.accountType !== "personal" &&
          !planByPerson.get(String(p._id))
      )
      .map((p) => p.name);

    const insights = buildInsights({
      expensesThisMonth,
      expensesPrevWindow: expensesPrev,
      topRisingCategory,
      profitThisMonth,
      debtsIOwe: roundTo2(debtsIOwe),
      liquidity: roundTo2(liquidity),
      owedPersons: personsWithBalance
        // Personal accounts are not trade receivables — they never go stale.
        .filter((p) => p.balance > 0 && p.accountType !== "personal")
        .map((p) => ({ name: p.name, lastActivity: lastByPerson.get(String(p._id)) ?? null })),
      incomeThisMonth,
      topCategory,
      stockProducts,
      owedWithoutPlan,
      elapsedDays,
      now: nowMs,
    });

    return NextResponse.json({
      insights,
      liquidity,
      inventoryValue,
      debtsOwedToMe,
      debtsIOwe,
      netWorth,
      wallets: walletsWithBalance,
      persons: personsWithBalance.filter((p) => p.balance !== 0),
      inventory: activeInventory.map((p) => ({
        _id: p._id,
        name: p.name,
        quantity: p.quantity,
        purchasePrice: p.purchasePrice,
        totalValue: p.inventoryValue,
      })),
      month: monthLabel,
      business: {
        realizedProfit,
        profitThisMonth,
        businessExpensesTotal,
        businessExpensesThisMonth,
        netProfit,
        netProfitThisMonth,
        inventoryValue: roundTo2(businessInventoryValue),
        receivables,
        payables,
        workingCapital,
        mutualAccounts,
      },
      reserve: {
        value: roundTo2(reserveValue),
      },
      personal: {
        incomeThisMonth,
        expensesThisMonth,
        netThisMonth,
        liabilities,
      },
      deployable,
    });
  } catch (err) {
    console.error("GET /api/finance/summary error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
