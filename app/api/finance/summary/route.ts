// app/api/finance/summary/route.ts
// GET → financial snapshot: liquidity + assets + debts + net worth

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Wallet, FinancePerson } from "@/features/finance/models";
import {
  getWalletBalance,
  getPersonBalance,
  getAllProductsWithStock,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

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
    });
  } catch (err) {
    console.error("GET /api/finance/summary error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
