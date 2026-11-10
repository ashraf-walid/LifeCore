// app/api/finance/categories/[id]/route.ts
// PATCH  → rename category
// DELETE → delete category if not linked to any transactions

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Category, Transaction } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

// ─────────────────────────────────────────────
// PATCH /api/finance/categories/[id]
// Body: { name: string }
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
    const { name, scope } = body;

    if (!name?.trim()) {
      return NextResponse.json({ error: "اسم الفئة لا يمكن أن يكون فارغاً." }, { status: 400 });
    }

    if (scope !== undefined && scope !== "business" && scope !== "personal") {
      return NextResponse.json({ error: "نطاق التصنيف غير صحيح (business أو personal)." }, { status: 400 });
    }

    const trimmedName = name.trim();

    // Check for duplicate name in other categories
    const existing = await Category.findOne({
      _id: { $ne: new Types.ObjectId(id) },
      name: { $regex: new RegExp(`^${trimmedName}$`, "i") },
    }).lean();

    if (existing) {
      return NextResponse.json(
        { error: "هذا الاسم مستخدم بالفعل لفئة أخرى." },
        { status: 409 }
      );
    }

    const update: Record<string, unknown> = { name: trimmedName };
    if (scope !== undefined) {
      // Once a category has transactions its scope is frozen: changing it would
      // silently re-classify every transaction filed under it.
      const current = await Category.findById(id).select("scope").lean();
      if (!current) {
        return NextResponse.json({ error: "الفئة غير موجودة." }, { status: 404 });
      }
      if (current.scope !== scope) {
        const txCount = await Transaction.countDocuments({ categoryId: new Types.ObjectId(id) });
        if (txCount > 0) {
          return NextResponse.json(
            { error: "لا يمكن تغيير نطاق التصنيف لوجود معاملات مالية مرتبطة به." },
            { status: 400 }
          );
        }
      }
      update.scope = scope;
    }

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true }
    ).lean();

    if (!category) {
      return NextResponse.json({ error: "الفئة غير موجودة." }, { status: 404 });
    }

    return NextResponse.json(category);
  } catch (err) {
    console.error("PATCH /api/finance/categories/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// DELETE /api/finance/categories/[id]
// ─────────────────────────────────────────────
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    requireAdmin(req);
    await connectDB();
    const { id } = await params;

    if (!Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    }

    const inUse = await Transaction.countDocuments({
      categoryId: new Types.ObjectId(id),
    });

    if (inUse > 0) {
      return NextResponse.json(
        { error: "لا يمكن حذف الفئة لوجود معاملات مالية مصنفة تحتها." },
        { status: 400 }
      );
    }

    const deleted = await Category.findByIdAndDelete(id).lean();
    if (!deleted) {
      return NextResponse.json({ error: "الفئة غير موجودة." }, { status: 404 });
    }

    return NextResponse.json({ message: "تم حذف الفئة بنجاح." });
  } catch (err) {
    console.error("DELETE /api/finance/categories/[id] error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
