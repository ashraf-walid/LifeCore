import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { SupplierProduct } from "@/features/suppliers/models";
import { pickProductFields, handleError } from "@/features/suppliers/utils";

type Ctx = { params: Promise<{ id: string; productId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id, productId } = await params;
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(productId))
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    const existing = await SupplierProduct.findOne({ _id: productId, supplierId: id });
    if (!existing) return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
    const f = pickProductFields(await req.json());
    if (f.name === "") return NextResponse.json({ error: "اسم المنتج مطلوب." }, { status: 400 });
    if (f.price !== undefined && !(Number(f.price) >= 0))
      return NextResponse.json({ error: "السعر غير صالح." }, { status: 400 });
    if (f.price !== undefined && f.price !== existing.price)
      existing.priceHistory.push({ price: f.price as number, date: new Date() });
    existing.set(f);
    await existing.save();
    return NextResponse.json(existing);
  } catch (err) { return handleError("PATCH products error:", err); }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id, productId } = await params;
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(productId))
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    const res = await SupplierProduct.deleteOne({ _id: productId, supplierId: id });
    if (!res.deletedCount) return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) { return handleError("DELETE products error:", err); }
}