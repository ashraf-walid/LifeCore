import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { pickProductFields, makeProductKey, handleError } from "@/features/suppliers/utils";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id } = await params;
    if (!Types.ObjectId.isValid(id))
      return NextResponse.json({ error: "معرّف غير صالح." }, { status: 400 });
    if (!(await Supplier.exists({ _id: id })))
      return NextResponse.json({ error: "المورد غير موجود." }, { status: 404 });
    const products = await SupplierProduct.find({ supplierId: id }).sort({ name: 1 }).lean();
    return NextResponse.json(products);
  } catch (err) { return handleError("GET /api/suppliers/[id]/products error:", err); }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id } = await params;
    if (!Types.ObjectId.isValid(id) || !(await Supplier.exists({ _id: id })))
      return NextResponse.json({ error: "المورد غير موجود." }, { status: 404 });

    const body = await req.json();

    // ── Bulk import: array of products (upsert by name + specs) ─────────────
    if (Array.isArray(body)) {
      const results: {
        created: number; updated: number; errors: string[];
        priceChanges: { name: string; from: number; to: number }[];
      } = { created: 0, updated: 0, errors: [], priceChanges: [] };
      const existingDocs = await SupplierProduct.find({ supplierId: id });
      const byKey = new Map(existingDocs.map((d) => [makeProductKey(d), d]));

      for (let i = 0; i < body.length; i++) {
        const f = pickProductFields(body[i] as Record<string, unknown>);
        if (!f.name) { results.errors.push(`صف ${i + 1}: اسم المنتج مطلوب`); continue; }
        if (typeof f.price !== "number" || !(f.price >= 0)) { results.errors.push(`صف ${i + 1}: السعر غير صالح`); continue; }

        const key = makeProductKey(f);
        try {
          const existing = byKey.get(key);
          if (existing) {
            // Updating a duplicate: record the price change, then apply the new fields
            if (existing.price !== f.price) {
              results.priceChanges.push({ name: existing.name, from: existing.price, to: f.price });
              existing.priceHistory.push({ price: f.price, date: new Date() });
            }
            existing.set(f);
            await existing.save();
            results.updated++;
          } else {
            const created = await SupplierProduct.create({
              ...f, name: f.name, price: f.price, supplierId: id,
              priceHistory: [{ price: f.price, date: new Date() }],
            });
            byKey.set(key, created);
            results.created++;
          }
        } catch (e) {
          results.errors.push(`صف ${i + 1}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return NextResponse.json(results, { status: results.created + results.updated > 0 ? 201 : 400 });
    }

    // ── Single product (with duplicate prevention) ───────────────────────────
    const f = pickProductFields(body as Record<string, unknown>);
    if (!f.name) return NextResponse.json({ error: "اسم المنتج مطلوب." }, { status: 400 });
    if (typeof f.price !== "number" || !(f.price >= 0)) return NextResponse.json({ error: "السعر غير صالح." }, { status: 400 });

    // Dedupe: same name + structural specs → update the existing one instead of creating a copy
    const key = makeProductKey(f);
    const existingDocs = await SupplierProduct.find({ supplierId: id });
    const match = existingDocs.find((d) => makeProductKey(d) === key);
    if (match) {
      if (match.price !== f.price) match.priceHistory.push({ price: f.price as number, date: new Date() });
      match.set(f);
      await match.save();
      return NextResponse.json({ ...match.toObject(), deduped: true }, { status: 200 });
    }

    const product = await SupplierProduct.create({
      ...f, name: f.name, price: f.price, supplierId: id,
      priceHistory: [{ price: f.price, date: new Date() }],
    });
    return NextResponse.json(product, { status: 201 });
  } catch (err) { return handleError("POST /api/suppliers/[id]/products error:", err); }
}

/**
 * DELETE /api/suppliers/[id]/products
 * Deletes all of the supplier's products at once. Returns { deleted: number }.
 */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    requireAdmin(req); await connectDB();
    const { id } = await params;
    if (!Types.ObjectId.isValid(id) || !(await Supplier.exists({ _id: id })))
      return NextResponse.json({ error: "المورد غير موجود." }, { status: 404 });
    const result = await SupplierProduct.deleteMany({ supplierId: id });
    return NextResponse.json({ deleted: result.deletedCount ?? 0 });
  } catch (err) { return handleError("DELETE /api/suppliers/[id]/products error:", err); }
}
