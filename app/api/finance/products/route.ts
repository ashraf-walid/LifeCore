// app/api/finance/products/route.ts
// GET  → list all products with computed quantity (from transactions) and inventory value
// POST → create a new product (optional opening stock via purchase transaction)

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Product, Transaction } from "@/features/finance/models";
import {
  getProductStock,
  getProductStockAndCost,
  getAllProductsWithStock,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

// ─────────────────────────────────────────────
// GET /api/finance/products
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const productsWithStock = await getAllProductsWithStock();
    return NextResponse.json(productsWithStock);
  } catch (err) {
    console.error("GET /api/finance/products error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// POST /api/finance/products
// Body: {
//   name: string,
//   purchasePrice: number,
//   notes?: string,
//   initialQuantity?: number, // if provided > 0, creates opening purchase transaction
//   walletId?: string         // optional: if provided, deducts from wallet; if omitted, pre-owned asset
// }
// ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const body = await req.json();
    const { name, purchasePrice, notes, initialQuantity, walletId, role } = body;

    if (!name?.trim()) {
      return NextResponse.json({ error: "اسم المنتج مطلوب." }, { status: 400 });
    }

    if (purchasePrice === undefined || purchasePrice === null || Number(purchasePrice) < 0) {
      return NextResponse.json(
        { error: "سعر الشراء مطلوب ويجب ألا يكون سالباً." },
        { status: 400 }
      );
    }

    if (role !== undefined && role !== "trading" && role !== "reserve") {
      return NextResponse.json({ error: "دور الأصل غير صحيح (trading أو reserve)." }, { status: 400 });
    }

    const priceNum = Number(purchasePrice);
    const roleValue: "trading" | "reserve" = role === "reserve" ? "reserve" : "trading";

    // 1. Create the product (Source of Truth for name & default cost)
    const product = await Product.create({
      name: name.trim(),
      purchasePrice: priceNum,
      role: roleValue,
      notes: notes?.trim(),
    });

    // 2. If opening quantity is specified, record it as an initial purchase transaction
    const initQty = initialQuantity ? Number(initialQuantity) : 0;
    if (initQty > 0) {
      const txData: Record<string, unknown> = {
        type: "purchase",
        amount: initQty * priceNum,
        quantity: initQty,
        productId: product._id,
        date: new Date(),
        // Product-linked → scope follows the product role.
        scope: roleValue === "reserve" ? "personal" : "business",
        notes: "رصيد افتتاحي للمخزون",
      };

      if (walletId && Types.ObjectId.isValid(walletId)) {
        txData.walletId = new Types.ObjectId(walletId);
      }

      await Transaction.create(txData);
    }

    const { quantity: currentStock, averageCost, inventoryValue } = await getProductStockAndCost(product._id);

    return NextResponse.json(
      {
        ...product.toObject(),
        quantity: currentStock,
        averageCost,
        inventoryValue,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/finance/products error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
