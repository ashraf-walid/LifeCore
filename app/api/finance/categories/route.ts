// app/api/finance/categories/route.ts
// GET  → list all categories
// POST → create a new category

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Category } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

// ─────────────────────────────────────────────
// GET /api/finance/categories
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const categories = await Category.find().sort({ name: 1 }).lean();
    return NextResponse.json(categories);
  } catch (err) {
    console.error("GET /api/finance/categories error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// POST /api/finance/categories
// Body: { name: string }
// ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();
    const body = await req.json();
    const { name, scope } = body;

    if (!name?.trim()) {
      return NextResponse.json({ error: "اسم الفئة مطلوب." }, { status: 400 });
    }

    if (scope !== undefined && scope !== "business" && scope !== "personal") {
      return NextResponse.json({ error: "نطاق التصنيف غير صحيح (business أو personal)." }, { status: 400 });
    }

    const trimmedName = name.trim();

    // Check if category already exists (case-insensitive)
    const existing = await Category.findOne({
      name: { $regex: new RegExp(`^${trimmedName}$`, "i") },
    }).lean();

    if (existing) {
      return NextResponse.json(
        { error: "هذه الفئة موجودة بالفعل." },
        { status: 409 }
      );
    }

    const category = await Category.create({
      name: trimmedName,
      scope: scope === "business" ? "business" : "personal",
    });
    return NextResponse.json(category, { status: 201 });
  } catch (err) {
    console.error("POST /api/finance/categories error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
