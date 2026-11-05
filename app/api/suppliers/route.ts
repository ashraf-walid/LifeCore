import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { makeNameKey, parsePhones, normalizeWebsite, nextSupplierCode, handleError, DupError } from "@/features/suppliers/utils";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const suppliers = await Supplier.find({ isActive: true }).sort({ name: 1 }).lean();
    const products = await SupplierProduct.find({ supplierId: { $in: suppliers.map((s) => s._id) } })
      .sort({ name: 1 })
      .select({ priceHistory: { $slice: -1 } }) // آخر تغيير سعر فقط: حجم صغير + يغذّي شارة "آخر تحديث"
      .lean();
    const bySupplier = new Map<string, typeof products>();
    for (const p of products) {
      const key = String(p.supplierId);
      const list = bySupplier.get(key);
      if (list) list.push(p); else bySupplier.set(key, [p]);
    }
    return NextResponse.json(suppliers.map((s) => {
      const list = bySupplier.get(String(s._id)) ?? [];
      return { ...s, products: list, productsCount: list.length };
    }));
  } catch (err) { return handleError("GET /api/suppliers error:", err); }
}

export async function POST(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const { name, phones, address, notes, website, facebook } = await req.json();
    if (!name?.trim()) return NextResponse.json({ error: "اسم المورد مطلوب." }, { status: 400 });
    const site = normalizeWebsite(website);
    if (site === null) return NextResponse.json({ error: "رابط الموقع غير صالح." }, { status: 400 });
    const fb = normalizeWebsite(facebook);
    if (fb === null) return NextResponse.json({ error: "رابط فيسبوك غير صالح." }, { status: 400 });

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const supplier = await Supplier.create({
          code: await nextSupplierCode(),
          name: name.trim(),
          nameKey: makeNameKey(name),
          phones: parsePhones(phones),
          address: address?.trim(),
          website: site || undefined,
          facebook: fb || undefined,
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