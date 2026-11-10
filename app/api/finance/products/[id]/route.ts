// app/api/finance/products/[id]/route.ts
// GET    → single product with computed stock, average cost (WAC), inventory value, and recent history
// PATCH  → update product details (name, purchasePrice, notes)
// DELETE → delete product if no transactions exist

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Product, Transaction } from "@/features/finance/models";
import { getProductStockAndCost } from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

// ─────────────────────────────────────────────
// GET /api/finance/products/[id]
// ─────────────────────────────────────────────
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const product = await Product.findById(id).lean();
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get("limit") ?? "20"), 100);
    const skip  = Math.max(parseInt(searchParams.get("skip")  ?? "0"),  0);

    const oid = new Types.ObjectId(id);
    const [{ quantity, averageCost, inventoryValue, realizedProfit }, recentTransactions, transactionCount] = await Promise.all([
      getProductStockAndCost(oid),
      Transaction.find({ productId: oid })
        .populate("walletId", "name type")
        .populate("personId", "name")
        .sort({ date: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Transaction.countDocuments({ productId: oid }),
    ]);

    return NextResponse.json({
      ...product,
      quantity,
      averageCost,
      inventoryValue,
      realizedProfit,
      transactions: recentTransactions,
      transactionCount,
    });
  } catch (err) {
    console.error("GET /api/finance/products/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// PATCH /api/finance/products/[id]
// Body: { name?: string, purchasePrice?: number, notes?: string }
// Note: Stock quantity and cost are derived from transactions.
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
    const { name, purchasePrice, notes, role } = body;

    const update: Record<string, unknown> = {};
    if (name !== undefined) {
      if (!name.trim()) return NextResponse.json({ error: "اسم المنتج لا يمكن أن يكون فارغاً." }, { status: 400 });
      update.name = name.trim();
    }
    if (purchasePrice !== undefined) {
      if (Number(purchasePrice) < 0) return NextResponse.json({ error: "سعر الشراء لا يمكن أن يكون سالباً." }, { status: 400 });
      update.purchasePrice = Number(purchasePrice);
    }
    if (role !== undefined) {
      if (role !== "trading" && role !== "reserve") {
        return NextResponse.json({ error: "دور الأصل غير صحيح (trading أو reserve)." }, { status: 400 });
      }
      // Once a product has transactions its role is frozen: changing it would
      // silently re-classify every linked transaction's scope.
      const current = await Product.findById(id).select("role").lean();
      if (!current) {
        return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
      }
      if (current.role !== role) {
        const txCount = await Transaction.countDocuments({ productId: new Types.ObjectId(id) });
        if (txCount > 0) {
          return NextResponse.json(
            { error: "لا يمكن تغيير دور الأصل لوجود معاملات مالية مرتبطة به." },
            { status: 400 }
          );
        }
      }
      update.role = role;
    }
    if (notes !== undefined) {
      update.notes = notes.trim();
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "لا توجد بيانات للتحديث." }, { status: 400 });
    }

    const updated = await Product.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) {
      return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
    }

    const { quantity, averageCost, inventoryValue } = await getProductStockAndCost(new Types.ObjectId(id));

    return NextResponse.json({
      ...updated,
      quantity,
      averageCost,
      inventoryValue,
    });
  } catch (err) {
    console.error("PATCH /api/finance/products/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/products/[id]
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const count = await Transaction.countDocuments({
      productId: new Types.ObjectId(id),
    });

    if (count > 0) {
      return NextResponse.json(
        { error: "لا يمكن حذف المنتج لوجود معاملات مالية (شراء أو بيع) مسجلة عليه." },
        { status: 400 }
      );
    }

    const deleted = await Product.findByIdAndDelete(id).lean();
    if (!deleted) {
      return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
    }

    return NextResponse.json({ message: "تم حذف المنتج بنجاح." });
  } catch (err) {
    console.error("DELETE /api/finance/products/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
