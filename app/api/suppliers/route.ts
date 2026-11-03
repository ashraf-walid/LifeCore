import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { makeNameKey, parsePhones, nextSupplierCode, handleError, DupError } from "@/features/suppliers/utils";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const suppliers = await Supplier.find({ isActive: true }).sort({ name: 1 }).lean();
    const counts = await SupplierProduct.aggregate([{ $group: { _id: "$supplierId", n: { $sum: 1 } } }]);
    const map = new Map(counts.map((c) => [String(c._id), c.n as number]));
    return NextResponse.json(suppliers.map((s) => ({ ...s, productsCount: map.get(String(s._id)) ?? 0 })));
  } catch (err) { return handleError("GET /api/suppliers error:", err); }
}

export async function POST(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const { name, phones, address, notes } = await req.json();
    if (!name?.trim()) return NextResponse.json({ error: "اسم المورد مطلوب." }, { status: 400 });

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const supplier = await Supplier.create({
          code: await nextSupplierCode(),
          name: name.trim(),
          nameKey: makeNameKey(name),
          phones: parsePhones(phones),
          address: address?.trim(),
          notes: notes?.trim(),
        });
        return NextResponse.json(supplier, { status: 201 });
      } catch (e) {
        const d = e as DupError;
        if (d.code === 11000 && d.keyPattern?.nameKey)
          return NextResponse.json({ error: "يوجد مورد بهذا الاسم بالفعل." }, { status: 409 });
        if (d.code === 11000 && d.keyPattern?.code) continue; // سباق على الكود، أعد التوليد
        throw e;
      }
    }
    return NextResponse.json({ error: "تعذّر توليد كود المورد، أعد المحاولة." }, { status: 500 });
  } catch (err) { return handleError("POST /api/suppliers error:", err); }
}