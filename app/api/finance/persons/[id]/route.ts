// app/api/finance/persons/[id]/route.ts
// GET    → single person with computed balance and transaction history
// PATCH  → update person (name, phone, notes)
// DELETE → delete person if no transactions exist

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { FinancePerson, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
// Single source of truth for person balances (same function used by /summary)
import { getPersonBalance, getInstallmentStatus } from "@/features/finance/services/finance-calculator";

type RouteContext = { params: Promise<{ id: string }> };

// ─────────────────────────────────────────────
// GET /api/finance/persons/[id]
// ─────────────────────────────────────────────
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const person = await FinancePerson.findById(id).lean();
    if (!person) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get("limit") ?? "20"), 100);
    const skip  = Math.max(parseInt(searchParams.get("skip")  ?? "0"),  0);

    const oid = new Types.ObjectId(id);
    const [balance, recentTransactions, transactionCount] = await Promise.all([
      getPersonBalance(oid),
      Transaction.find({ personId: oid })
        .populate("walletId", "name type")
        .populate("productId", "name")
        .sort({ date: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Transaction.countDocuments({ personId: oid }),
    ]);

    const installmentStatus = person.installment
      ? await getInstallmentStatus(oid, person.installment, balance)
      : undefined;

    return NextResponse.json({
      ...person,
      balance,
      installmentStatus,
      transactions: recentTransactions,
      transactionCount,
    });
  } catch (err) {
    console.error("GET /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// PATCH /api/finance/persons/[id]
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
    const { name, phone, notes, accountType, installment } = body;

    if (accountType !== undefined && !["trade", "personal", "mixed"].includes(accountType)) {
      return NextResponse.json({ error: "نوع الحساب غير صحيح." }, { status: 400 });
    }

    const setFields: Record<string, unknown> = {};
    if (name !== undefined) setFields.name = String(name).trim();
    if (phone !== undefined) setFields.phone = String(phone).trim();
    if (notes !== undefined) setFields.notes = String(notes).trim();
    if (accountType !== undefined) setFields.accountType = accountType;

    // installment === null  → remove the plan
    // installment = {...}   → set/replace the plan
    const ops: Record<string, unknown> = {};
    if (installment === null) {
      ops.$unset = { installment: "" };
    } else if (installment !== undefined) {
      const { amount, dueDay, startDate } = installment as Record<string, unknown>;
      const amountNum  = Number(amount);
      const dueDayNum  = Number(dueDay);
      const startMs    = new Date(startDate as string).getTime();
      if (!(amountNum > 0) || !(dueDayNum >= 1 && dueDayNum <= 31) || isNaN(startMs)) {
        return NextResponse.json({ error: "بيانات خطة القسط غير صالحة." }, { status: 400 });
      }
      setFields.installment = { amount: amountNum, dueDay: dueDayNum, startDate: new Date(startDate as string) };
    }

    if (Object.keys(setFields).length > 0) ops.$set = setFields;
    if (Object.keys(ops).length === 0) {
      return NextResponse.json({ error: "لا توجد بيانات للتحديث." }, { status: 400 });
    }

    const person = await FinancePerson.findByIdAndUpdate(
      id,
      ops,
      { new: true, runValidators: true }
    ).lean();

    if (!person) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    // When the account type changes, re-derive the scope of this person's
    // person-only transactions (no product, no category, not a transfer) so the
    // business/personal split stays consistent with the new type. Product- or
    // category-linked transactions keep their own derived scope.
    if (accountType !== undefined) {
      const newScope = accountType === "trade" ? "business" : "personal";
      await Transaction.updateMany(
        {
          personId: new Types.ObjectId(id),
          productId: null,
          categoryId: null,
          type: { $ne: "transfer" },
        },
        { $set: { scope: newScope } }
      );
    }

    return NextResponse.json(person);
  } catch (err) {
    console.error("PATCH /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/persons/[id]
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    // Check if any transactions reference this person
    const transactionCount = await Transaction.countDocuments({
      personId: new Types.ObjectId(id),
    });

    if (transactionCount > 0) {
      return NextResponse.json(
        { error: "لا يمكن حذف الشخص لوجود معاملات مالية مرتبطة به." },
        { status: 400 }
      );
    }

    const deleted = await FinancePerson.findByIdAndDelete(id).lean();
    if (!deleted) {
      return NextResponse.json({ error: "الشخص غير موجود." }, { status: 404 });
    }

    return NextResponse.json({ message: "تم حذف الشخص بنجاح." });
  } catch (err) {
    console.error("DELETE /api/finance/persons/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}