// app/api/finance/transactions/[id]/route.ts
// GET    → single transaction with populated references
// PATCH  → edit safe fields only (notes, categoryId); structural fields are immutable
// DELETE → delete a transaction; temporal integrity is validated before deletion
//
// Immutability rule:
//   Financial fields (amount, quantity, date, productId, personId, walletId,
//   relatedTransactionId, unitCost, refundAmount, type) cannot be changed on an
//   existing transaction. Delete and re-create instead.
//   Only notes and categoryId may be updated via PATCH.

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB, withTransactionSafe } from "@/lib/mongodb";
import { Transaction } from "@/features/finance/models";
import {
  checkProductTemporalIntegrity,
  checkWalletTemporalIntegrity,
  checkTransactionDependencies,
  // syncWalletCachedBalance,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };


// ─────────────────────────────────────────────
// GET /api/finance/transactions/[id]
// ─────────────────────────────────────────────
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const transaction = await Transaction.findById(id)
      .populate("walletId", "name type")
      .populate("toWalletId", "name type")
      .populate("personId", "name phone")
      .populate("productId", "name purchasePrice")
      .populate("categoryId", "name")
      .lean();

    if (!transaction) {
      return NextResponse.json({ error: "المعاملة غير موجودة." }, { status: 404 });
    }

    return NextResponse.json(transaction);
  } catch (err) {
    console.error("GET /api/finance/transactions/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// PATCH /api/finance/transactions/[id]
// Editable fields: date, amount, notes, categoryId, walletId, quantity
// Type, productId, personId, and toWalletId are intentionally immutable
// (changing them would alter the semantic meaning of the transaction).
//
// Temporal integrity is validated by:
//   1. Excluding the old transaction from the timeline.
//   2. Injecting the new (edited) version.
//   3. Replaying chronologically — reject if quantity or balance < 0 anywhere.
// ─────────────────────────────────────────────
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const existing = await Transaction.findById(id);
    if (!existing) {
      return NextResponse.json({ error: "المعاملة غير موجودة." }, { status: 404 });
    }

    // ── Check for dependent transactions ──────────────────────
    // A transaction with children cannot be deleted or have its structural
    // fields changed. Only notes and categoryId are editable via PATCH.
    const dependencies = await checkTransactionDependencies(id);
    if (dependencies.hasDependent) {
      return NextResponse.json(
        {
          error: `لا يمكن حذف هذه المعاملة لأنها مرتبطة بمعاملات أخرى: ${dependencies.dependentTypes?.join("، ")}. يجب حذف المعاملات المرتبطة أولاً.`,
        },
        { status: 422 }
      );
    }

    const body = await req.json();

    // ── Apply the edit ────────────────────────────────────────
    // Only safe, non-structural fields may be edited.
    // Changing amount, quantity, date, productId, personId, walletId, or
    // relatedTransactionId would alter the financial timeline and must be
    // done by deleting and re-creating the transaction instead.
    const IMMUTABLE_FIELDS = ["amount", "quantity", "productId", "personId", "walletId", "toWalletId", "relatedTransactionId", "date", "unitCost", "refundAmount", "type"];
    const attemptedImmutable = IMMUTABLE_FIELDS.filter(
      (f) => body[f] !== undefined && String(body[f]) !== String((existing as unknown as Record<string, unknown>)[f])
    );
    if (attemptedImmutable.length > 0) {
      return NextResponse.json(
        { error: `لا يمكن تعديل الحقول التالية في معاملة موجودة: ${attemptedImmutable.join("، ")}. احذف المعاملة وأعد إنشاءها.` },
        { status: 422 }
      );
    }

    const allowedFields: Record<string, unknown> = {};
    if (body.notes     !== undefined) allowedFields.notes     = body.notes?.trim() || undefined;
    if (body.categoryId !== undefined) {
      allowedFields.categoryId = body.categoryId && Types.ObjectId.isValid(body.categoryId)
        ? new Types.ObjectId(body.categoryId)
        : null;
    }

    const updated = await Transaction.findByIdAndUpdate(
      id,
      { $set: allowedFields },
      { new: true, runValidators: true }
    )
      .populate("walletId", "name type")
      .populate("toWalletId", "name type")
      .populate("personId", "name phone")
      .populate("productId", "name purchasePrice")
      .populate("categoryId", "name")
      .lean();

    return NextResponse.json(updated);
  } catch (err) {
    console.error("PATCH /api/finance/transactions/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/transactions/[id]
//
// Before deleting, simulates the timeline without this transaction.
// Rejects if removing it would cause a product quantity or wallet balance
// to go negative at any historical point.
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const transaction = await Transaction.findById(id);
    if (!transaction) {
      return NextResponse.json({ error: "المعاملة غير موجودة." }, { status: 404 });
    }

    // ── Check for dependent transactions ──────────────────────
    const dependencies = await checkTransactionDependencies(id);
    if (dependencies.hasDependent) {
      return NextResponse.json(
        {
          error: `لا يمكن حذف هذه المعاملة لأنها مرتبطة بمعاملات أخرى: ${dependencies.dependentTypes?.join("، ")}. يجب حذف المعاملات المرتبطة أولاً.`,
        },
        { status: 422 }
      );
    }

    const excludeId = new Types.ObjectId(id);

    // ── Temporal Check: Product ───────────────────────────────
    if (transaction.productId) {
      const productError = await checkProductTemporalIntegrity(transaction.productId, {
        exclude: excludeId,
      });
      if (productError) {
        return NextResponse.json({ error: productError }, { status: 422 });
      }
    }

    // ── Temporal Check: Wallet ────────────────────────────────
    if (transaction.walletId) {
      const walletError = await checkWalletTemporalIntegrity(transaction.walletId, {
        exclude: excludeId,
      });
      if (walletError) {
        return NextResponse.json({ error: walletError }, { status: 422 });
      }
    }
    if (transaction.toWalletId) {
      const toWalletError = await checkWalletTemporalIntegrity(transaction.toWalletId, {
        exclude: excludeId,
      });
      if (toWalletError) {
        return NextResponse.json({ error: toWalletError }, { status: 422 });
      }
    }

    // ── Atomic delete + wallet cache sync ─────────────────────
    const walletsToSync = new Set<string>();
    if (transaction.walletId) walletsToSync.add(transaction.walletId.toString());
    if (transaction.toWalletId) walletsToSync.add(transaction.toWalletId.toString());

    await Transaction.deleteOne({ _id: id });
    // await withTransactionSafe(async (session) => {
    //   const sessionOpt = session ? { session } : {};
    //   await Transaction.deleteOne({ _id: id }, sessionOpt);

    //   for (const wid of walletsToSync) {
    //     await syncWalletCachedBalance(wid, { session });
    //   }
    // });

    return NextResponse.json({ message: "تم حذف المعاملة بنجاح وعكس تأثيرها التلقائي." });
  } catch (err) {
    console.error("DELETE /api/finance/transactions/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
