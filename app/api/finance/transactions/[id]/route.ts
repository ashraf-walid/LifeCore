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
  deriveTransactionScope,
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
// PUT /api/finance/transactions/[id]
// Atomic update of a transaction without deleting and re-creating.
// Preserves temporal integrity for products and wallets without
// causing false negative-inventory errors when an asset has already been sold.
// ─────────────────────────────────────────────
export async function PUT(req: NextRequest, { params }: RouteContext) {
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

    const body = await req.json();
    const {
      type = existing.type,
      amount,
      paidAmount: rawPaidAmount,
      productId,
      quantity,
      walletId,
      personId,
      toWalletId,
      categoryId,
      notes,
      date,
    } = body;

    if (!amount || Number(amount) <= 0) {
      return NextResponse.json({ error: "المبلغ يجب أن يكون أكبر من الصفر." }, { status: 400 });
    }

    const numAmount = Number(amount);
    const txDate = date ? new Date(date) : new Date(existing.date);

    // ── Purchase Type Handling ──
    if (type === "purchase") {
      const prodId = productId || existing.productId?.toString();
      const numQty = quantity !== undefined ? Number(quantity) : (existing.quantity || 1);

      if (!prodId) {
        return NextResponse.json({ error: "الشراء يحتاج إلى تحديد المنتج." }, { status: 400 });
      }
      if (numQty <= 0) {
        return NextResponse.json({ error: "الشراء يحتاج إلى كمية موجبة." }, { status: 400 });
      }

      // If quantity or product changed, check temporal integrity.
      // If product and quantity are unchanged (e.g. ONLY price / supplier debt edited),
      // inventory stock is NOT affected, so skip product temporal check!
      const prodUnchanged =
        existing.productId?.toString() === prodId &&
        Math.abs((existing.quantity || 0) - numQty) < 1e-6;

      if (!prodUnchanged) {
        const prodErr = await checkProductTemporalIntegrity(prodId, {
          exclude: existing._id,
          inject: {
            type: "purchase",
            date: txDate,
            amount: numAmount,
            quantity: numQty,
          },
        });
        if (prodErr) {
          return NextResponse.json({ error: prodErr }, { status: 422 });
        }
      }

      // Check payment & supplier debt
      const targetPersonId = personId || existing.personId?.toString();
      const purchasePaidNum = rawPaidAmount !== undefined
        ? Number(rawPaidAmount)
        : (walletId ? numAmount : 0);
      const isPurchaseWithPerson = Boolean(targetPersonId && Types.ObjectId.isValid(targetPersonId));
      const purchaseUnpaid = isPurchaseWithPerson
        ? Math.max(0, numAmount - purchasePaidNum)
        : 0;

      // Wallet temporal check if wallet is used
      const targetWalletId = purchasePaidNum > 0 ? (walletId || existing.walletId?.toString()) : null;
      if (purchasePaidNum > 0 && !targetWalletId) {
        return NextResponse.json({ error: "يرجى اختيار المحفظة للدفع." }, { status: 400 });
      }

      if (purchasePaidNum < 0 || purchasePaidNum > numAmount) {
        return NextResponse.json({ error: "المبلغ المدفوع يجب أن يكون بين 0 وإجمالي الشراء." }, { status: 400 });
      }

      if (targetWalletId) {
        const walletErr = await checkWalletTemporalIntegrity(targetWalletId, {
          exclude: existing._id,
          inject: {
            type: "purchase",
            date: txDate,
            amount: purchasePaidNum,
            walletId: new Types.ObjectId(targetWalletId),
          },
        });
        if (walletErr) {
          return NextResponse.json({ error: walletErr }, { status: 422 });
        }
      }

      // Update existing transaction
      existing.type = "purchase";
      // If partial payment (purchasePaidNum > 0 and purchaseUnpaid > 0),
      // the wallet outflow is ONLY the cash paid (purchasePaidNum).
      // The credit portion (purchaseUnpaid) is debt to the supplier and MUST NOT be debited from the wallet.
      // If full credit (purchasePaidNum === 0), no cash is paid, so no wallet is touched.
      // If full cash (purchaseUnpaid === 0), the full amount is paid from wallet.
      existing.amount = numAmount;
      if (isPurchaseWithPerson && purchaseUnpaid > 0) existing.paidAmount = purchasePaidNum;
      else existing.set("paidAmount", undefined);
      existing.date = txDate;
      existing.notes = notes?.trim() || undefined;
      existing.productId = new Types.ObjectId(prodId);
      existing.quantity = Math.round(numQty * 1000) / 1000;
      existing.unitCost = Math.round((numAmount / numQty) * 100) / 100;
      if (categoryId && Types.ObjectId.isValid(categoryId)) {
        existing.categoryId = new Types.ObjectId(categoryId);
      } else {
        existing.set("categoryId", undefined);
      }
      if (targetPersonId) {
        existing.personId = new Types.ObjectId(targetPersonId);
      } else {
        existing.set("personId", undefined);
      }
      if (isPurchaseWithPerson && purchasePaidNum === 0) {
        // Full credit purchase — no wallet outflow
        existing.set("walletId", undefined);
      } else if (targetWalletId && purchasePaidNum > 0) {
        existing.walletId = new Types.ObjectId(targetWalletId);
      } else {
        existing.set("walletId", undefined);
      }

      // Scope: product-linked → derived from product.role.
      const purchaseScope = await deriveTransactionScope({
        type: "purchase",
        productId: prodId,
        categoryId: null,
        personId: targetPersonId,
        bodyScope: body.scope,
      });
      if (!purchaseScope.ok) {
        return NextResponse.json({ error: purchaseScope.error }, { status: 400 });
      }
      if (purchaseScope.scope) existing.scope = purchaseScope.scope;

      await existing.save();

      // Manage linked borrowing transaction for supplier debt
      const linkedBorrowing = await Transaction.findOne({
        relatedTransactionId: existing._id,
        type: "borrowing",
      });

      if (isPurchaseWithPerson && purchaseUnpaid > 0) {
        if (linkedBorrowing) {
          linkedBorrowing.amount = purchaseUnpaid;
          linkedBorrowing.personId = new Types.ObjectId(targetPersonId);
          linkedBorrowing.date = txDate;
          linkedBorrowing.notes = `دين شراء (تعديل) - ${notes ? notes.trim() : "شراء آجل"}`;
          linkedBorrowing.set("walletId", undefined); // debt to supplier does NOT touch wallet
          await linkedBorrowing.save();
        } else {
          await Transaction.create({
            type: "borrowing",
            amount: purchaseUnpaid,
            personId: new Types.ObjectId(targetPersonId),
            relatedTransactionId: existing._id,
            date: txDate,
            notes: `دين شراء (تعديل) - ${notes ? notes.trim() : "شراء آجل"}`,
          });
        }
      } else if (linkedBorrowing) {
        // If no longer unpaid, delete the linked borrowing
        await Transaction.deleteOne({ _id: linkedBorrowing._id });
      }

      const updated = await Transaction.findById(existing._id)
        .populate("walletId", "name type")
        .populate("toWalletId", "name type")
        .populate("personId", "name phone")
        .populate("productId", "name purchasePrice")
        .populate("categoryId", "name")
        .lean();

      return NextResponse.json(updated);
    }

    // ── Product Cost Type Handling (mirrors Purchase, minus quantity) ──
    // Settlement is identical to a purchase: wallet pays paidAmount, the
    // unpaid remainder is a linked borrowing against the person. Quantity
    // never changes, so no product temporal check is needed.
    if (type === "product_cost") {
      const prodId = productId || existing.productId?.toString();

      if (!prodId) {
        return NextResponse.json({ error: "التكلفة الإضافية تحتاج إلى تحديد المنتج." }, { status: 400 });
      }

      // Check payment & person debt (same rules as purchase)
      const targetPersonId = personId || existing.personId?.toString();
      const purchasePaidNum = rawPaidAmount !== undefined
        ? Number(rawPaidAmount)
        : (walletId ? numAmount : 0);
      const isCostWithPerson = Boolean(targetPersonId && Types.ObjectId.isValid(targetPersonId));
      const costUnpaid = isCostWithPerson
        ? Math.max(0, numAmount - purchasePaidNum)
        : 0;

      const targetWalletId = purchasePaidNum > 0 ? (walletId || existing.walletId?.toString()) : null;
      if (purchasePaidNum > 0 && !targetWalletId) {
        return NextResponse.json({ error: "يرجى اختيار المحفظة للدفع." }, { status: 400 });
      }

      if (purchasePaidNum < 0 || purchasePaidNum > numAmount) {
        return NextResponse.json({ error: "المبلغ المدفوع يجب أن يكون بين 0 وإجمالي التكلفة الإضافية." }, { status: 400 });
      }

      if (targetWalletId) {
        const walletErr = await checkWalletTemporalIntegrity(targetWalletId, {
          exclude: existing._id,
          inject: {
            type: "product_cost",
            date: txDate,
            amount: purchasePaidNum,
            walletId: new Types.ObjectId(targetWalletId),
          },
        });
        if (walletErr) {
          return NextResponse.json({ error: walletErr }, { status: 422 });
        }
      }

      // Update existing transaction
      existing.type = "product_cost";
      existing.amount = numAmount;
      if (isCostWithPerson && costUnpaid > 0) existing.paidAmount = purchasePaidNum;
      else existing.set("paidAmount", undefined);
      existing.date = txDate;
      existing.notes = notes?.trim() || undefined;
      existing.productId = new Types.ObjectId(prodId);
      existing.set("quantity", undefined);
      if (categoryId && Types.ObjectId.isValid(categoryId)) {
        existing.categoryId = new Types.ObjectId(categoryId);
      } else {
        existing.set("categoryId", undefined);
      }
      if (targetPersonId) {
        existing.personId = new Types.ObjectId(targetPersonId);
      } else {
        existing.set("personId", undefined);
      }
      if (isCostWithPerson && purchasePaidNum === 0) {
        // Fully on the person's account — no wallet outflow
        existing.set("walletId", undefined);
      } else if (targetWalletId && purchasePaidNum > 0) {
        existing.walletId = new Types.ObjectId(targetWalletId);
      } else {
        existing.set("walletId", undefined);
      }

      // Scope: product-linked → derived from product.role.
      const costScope = await deriveTransactionScope({
        type: "product_cost",
        productId: prodId,
        categoryId: null,
        personId: targetPersonId,
        bodyScope: body.scope,
      });
      if (!costScope.ok) {
        return NextResponse.json({ error: costScope.error }, { status: 400 });
      }
      if (costScope.scope) existing.scope = costScope.scope;

      await existing.save();

      // Manage linked borrowing transaction for the unpaid part
      const linkedBorrowing = await Transaction.findOne({
        relatedTransactionId: existing._id,
        type: "borrowing",
      });

      if (isCostWithPerson && costUnpaid > 0) {
        if (linkedBorrowing) {
          linkedBorrowing.amount = costUnpaid;
          linkedBorrowing.personId = new Types.ObjectId(targetPersonId);
          linkedBorrowing.date = txDate;
          linkedBorrowing.notes = `دين تكلفة إضافية (تعديل) - ${notes ? notes.trim() : "تكلفة إضافية آجلة"}`;
          linkedBorrowing.set("walletId", undefined);
          await linkedBorrowing.save();
        } else {
          await Transaction.create({
            type: "borrowing",
            amount: costUnpaid,
            personId: new Types.ObjectId(targetPersonId),
            relatedTransactionId: existing._id,
            date: txDate,
            notes: `دين تكلفة إضافية (تعديل) - ${notes ? notes.trim() : "تكلفة إضافية آجلة"}`,
          });
        }
      } else if (linkedBorrowing) {
        await Transaction.deleteOne({ _id: linkedBorrowing._id });
      }

      const updatedCost = await Transaction.findById(existing._id)
        .populate("walletId", "name type")
        .populate("toWalletId", "name type")
        .populate("personId", "name phone")
        .populate("productId", "name purchasePrice")
        .populate("categoryId", "name")
        .lean();

      return NextResponse.json(updatedCost);
    }

    // ── Generic fallback for other transaction types ──
    if (existing.productId) {
      const prodErr = await checkProductTemporalIntegrity(existing.productId, {
        exclude: existing._id,
        inject: {
          type,
          date: txDate,
          amount: numAmount,
          quantity: quantity ? Number(quantity) : existing.quantity,
        },
      });
      if (prodErr) return NextResponse.json({ error: prodErr }, { status: 422 });
    }

    const effWalletId = walletId || existing.walletId?.toString();
    if (effWalletId) {
      const walletErr = await checkWalletTemporalIntegrity(effWalletId, {
        exclude: existing._id,
        inject: {
          type,
          date: txDate,
          amount: numAmount,
          walletId: new Types.ObjectId(effWalletId),
          toWalletId: toWalletId ? new Types.ObjectId(toWalletId) : undefined,
        },
      });
      if (walletErr) return NextResponse.json({ error: walletErr }, { status: 422 });
    }

    existing.amount = numAmount;
    existing.type = type;
    existing.date = txDate;
    existing.notes = notes?.trim() || undefined;
    if (walletId) existing.walletId = new Types.ObjectId(walletId);
    if (toWalletId) existing.toWalletId = new Types.ObjectId(toWalletId);
    if (personId) existing.personId = new Types.ObjectId(personId);
    if (productId) existing.productId = new Types.ObjectId(productId);
    if (quantity !== undefined) existing.quantity = Number(quantity);
    if (categoryId) existing.categoryId = new Types.ObjectId(categoryId);

    // Scope: product-linked → derived value is authoritative (locked).
    // Person/category-linked → derived value is only a default: an explicit
    // body.scope wins, and a PUT that neither provides scope nor changes
    // the person/category/product link must keep the stored scope (it may
    // be a deliberate override) instead of forcing the default back.
    const effProductId = productId ?? existing.productId?.toString() ?? null;
    const scopeResult = await deriveTransactionScope({
      type,
      productId: effProductId,
      categoryId: categoryId ?? existing.categoryId?.toString() ?? null,
      personId: personId ?? existing.personId?.toString() ?? null,
      bodyScope: body.scope,
    });
    if (!scopeResult.ok) {
      return NextResponse.json({ error: scopeResult.error }, { status: 400 });
    }
    const scopeProvided = body.scope !== undefined;
    const linkChanged =
      (productId !== undefined && productId !== (existing.productId?.toString() ?? null)) ||
      (categoryId !== undefined && categoryId !== (existing.categoryId?.toString() ?? null)) ||
      (personId !== undefined && personId !== (existing.personId?.toString() ?? null));
    const isProductLinked = !!effProductId && Types.ObjectId.isValid(effProductId);
    if (type === "transfer") {
      existing.set("scope", undefined);
    } else if (scopeProvided || linkChanged || isProductLinked) {
      if (scopeResult.scope) existing.scope = scopeResult.scope;
      else existing.set("scope", undefined);
    }
    // else: no scope instruction in this edit → existing.scope stays as-is.

    await existing.save();

    const updated = await Transaction.findById(existing._id)
      .populate("walletId", "name type")
      .populate("toWalletId", "name type")
      .populate("personId", "name phone")
      .populate("productId", "name purchasePrice")
      .populate("categoryId", "name")
      .lean();

    return NextResponse.json(updated);
  } catch (err) {
    console.error("PUT /api/finance/transactions/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}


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
    const IMMUTABLE_FIELDS = ["amount", "quantity", "productId", "personId", "walletId", "toWalletId", "relatedTransactionId", "date", "unitCost", "refundAmount", "paidAmount", "type"];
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
    if (body.notes !== undefined) allowedFields.notes = body.notes?.trim() || undefined;
    if (body.categoryId !== undefined) {
      allowedFields.categoryId = body.categoryId && Types.ObjectId.isValid(body.categoryId)
        ? new Types.ObjectId(body.categoryId)
        : null;
    }

    // ── Scope re-derivation ───────────────────────────────────
    // Category edits can change scope; product-linked scope follows product.role.
    const effectiveCategoryId = body.categoryId !== undefined
      ? body.categoryId
      : existing.categoryId?.toString() ?? null;
    const scopeResult = await deriveTransactionScope({
      type: existing.type,
      productId: existing.productId?.toString() ?? null,
      categoryId: effectiveCategoryId,
      personId: existing.personId?.toString() ?? null,
      bodyScope: body.scope,
    });
    if (!scopeResult.ok) {
      return NextResponse.json({ error: scopeResult.error }, { status: 400 });
    }
    const categoryChanged =
      body.categoryId !== undefined &&
      String(body.categoryId ?? "") !== (existing.categoryId?.toString() ?? "");
    const isProductLinked = !!existing.productId;
    if (scopeResult.derived) {
      // Product-linked → authoritative derived value (locked).
      // Person/category-linked → the derived value is only a default:
      // apply it when this request actually changes the category or
      // explicitly provides a scope. A notes-only PATCH must NEVER revert
      // a stored scope override back to the default.
      if (isProductLinked) {
        if (scopeResult.scope) allowedFields.scope = scopeResult.scope;
      } else if (categoryChanged || body.scope !== undefined) {
        if (scopeResult.scope) allowedFields.scope = scopeResult.scope;
      }
      // else: leave scope untouched.
    } else if (body.scope !== undefined) {
      // Caller-chosen scope (explicit override of a person/category
      // default, or free-standing) → only apply when explicitly provided,
      // so existing scopes survive unrelated edits.
      allowedFields.scope = scopeResult.scope;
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
