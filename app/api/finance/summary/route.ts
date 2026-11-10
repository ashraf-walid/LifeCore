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
import { Wallet, FinancePerson, Transaction } from "@/features/finance/models";
import {
  getWalletBalance,
  getPersonBalance,
  getAllProductsWithStock,
  replayProductTransactions,
  roundTo2,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { resolveMonth } from "@/features/finance/services/cairo-month";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);
    const { start: monthStart, end: monthEnd, label: monthLabel } = resolveMonth(searchParams.get("month"));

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
      type: { $in: ["purchase", "sale", "credit_sale", "sale_return", "purchase_return"] },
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

    const netProfit = roundTo2(realizedProfit - businessExpensesTotal);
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

    return NextResponse.json({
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
