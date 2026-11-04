import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { makeNameKey, parsePhones, normalizeWebsite, handleError, DupError } from "@/features/suppliers/utils";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id } = await params;
    if (!Types.ObjectId.isValid(id)) return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    const supplier = await Supplier.findById(id).lean();
    if (!supplier) return NextResponse.json({ error: "المورد غير موجود." }, { status: 404 });
    const products = await SupplierProduct.find({ supplierId: id }).sort({ name: 1 }).lean();
    return NextResponse.json({ ...supplier, products });
  } catch (err) { return handleError("GET /api/suppliers/[id] error:", err); }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id } = await params;
    if (!Types.ObjectId.isValid(id)) return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    const { name, phones, address, notes, isActive, website, facebook } = await req.json();
    const set: Record<string, unknown> = {};
    if (name !== undefined) {
      if (!String(name).trim()) return NextResponse.json({ error: "اسم المورد مطلوب." }, { status: 400 });
      set.name = String(name).trim(); set.nameKey = makeNameKey(String(name));
    }
    if (phones !== undefined) set.phones = parsePhones(phones);
    if (address !== undefined) set.address = String(address).trim();
    if (website !== undefined) {
      const site = normalizeWebsite(website);
      if (site === null) return NextResponse.json({ error: "رابط الموقع غير صالح." }, { status: 400 });
      set.website = site;
    }
    if (facebook !== undefined) {
      const fb = normalizeWebsite(facebook);
      if (fb === null) return NextResponse.json({ error: "رابط فيسبوك غير صالح." }, { status: 400 });
      set.facebook = fb;
    }
    if (notes !== undefined) set.notes = String(notes).trim();
    if (isActive !== undefined) set.isActive = Boolean(isActive);
    if (!Object.keys(set).length) return NextResponse.json({ error: "لا توجد بيانات للتحديث." }, { status: 400 });
    try {
      const supplier = await Supplier.findByIdAndUpdate(id, { $set: set }, { new: true, runValidators: true }).lean();
      if (!supplier) return NextResponse.json({ error: "المورد غير موجود." }, { status: 404 });
      return NextResponse.json(supplier);
    } catch (e) {
      if ((e as DupError).code === 11000)
        return NextResponse.json({ error: "يوجد مورد بهذا الاسم بالفعل." }, { status: 409 });
      throw e;
    }
  } catch (err) { return handleError("PATCH /api/suppliers/[id] error:", err); }
}