import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { SupplierProduct } from "@/features/suppliers/models";
import { handleError, makeProductKey } from "@/features/suppliers/utils";
import {
  MAX_NORMALIZE_EXAMPLES,
  NORMALIZED_FIELDS,
  normalizeProductFields,
  type NormalizedField,
  type ProductInput,
} from "@/features/suppliers/normalize";

interface CleanProduct {
  _id: Types.ObjectId;
  supplierId: Types.ObjectId;
  name?: string;
  category?: ProductInput["category"];
  condition?: ProductInput["condition"];
  cpu?: string;
  ram?: string;
  storage?: string;
  screenSize?: string;
  gpu?: string;
}

/**
 * POST /api/suppliers/normalize?dryRun=1
 * يوحّد صيغة مواصفات كل منتج في مكانه دون إنشاء أي منتج جديد، ويحدّث بالـ _id
 * الحقول التي تغيّرت فقط (لا يمس الاسم ولا السعر ولا priceHistory).
 * dryRun=1 لا يكتب شيئاً ويعيد تقريراً بالأمثلة والمفاتيح المتطابقة.
 */
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";

    const products = await SupplierProduct.find({})
      .select("supplierId name category condition cpu ram storage screenSize gpu")
      .lean<CleanProduct[]>();

    const updates: { id: Types.ObjectId; changes: Partial<Record<NormalizedField, string>> }[] = [];
    // أمثلة لكل حقل (حتى 4 لكل حقل) لعرض "قبل ← بعد" في التنظيف الجاف
    const examplesByField = new Map<NormalizedField, string[]>();
    // عدد المنتجات التي سيتطابق مفتاحها (makeProductKey) مع منتج آخر لنفس المورد بعد التوحيد
    const keyCounts = new Map<string, number>();

    for (const p of products) {
      const current: Pick<ProductInput, NormalizedField> = {
        cpu: p.cpu, ram: p.ram, storage: p.storage, screenSize: p.screenSize, gpu: p.gpu,
      };
      const normalized = normalizeProductFields(current);

      const changes: Partial<Record<NormalizedField, string>> = {};
      for (const field of NORMALIZED_FIELDS) {
        const before = current[field];
        const after = normalized[field];
        if (typeof before === "string" && typeof after === "string" && before !== after) {
          changes[field] = after;
          const list = examplesByField.get(field) ?? [];
          if (list.length < 4) list.push(`${before} ← ${after}`);
          examplesByField.set(field, list);
        }
      }
      if (Object.keys(changes).length) updates.push({ id: p._id, changes });

      // المفتاح بعد التوحيد: يكشف التطابقات التي ستنتج دون دمجها
      const key = `${String(p.supplierId)}|${makeProductKey({
        name: p.name,
        category: p.category,
        condition: p.condition,
        cpu: normalized.cpu,
        ram: normalized.ram,
        storage: normalized.storage,
        screenSize: normalized.screenSize,
        gpu: normalized.gpu,
      })}`;
      keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
    }

    // مثال واحد على الأقل لكل حقل تغيّر، ثم إكمال البقية حتى 15 مثالاً
    const examples: string[] = [];
    for (const field of NORMALIZED_FIELDS) {
      const list = examplesByField.get(field);
      if (list?.length && examples.length < MAX_NORMALIZE_EXAMPLES) examples.push(`${field}: ${list[0]}`);
    }
    for (const field of NORMALIZED_FIELDS) {
      for (const ex of examplesByField.get(field)?.slice(1) ?? []) {
        if (examples.length >= MAX_NORMALIZE_EXAMPLES) break;
        examples.push(`${field}: ${ex}`);
      }
    }

    const duplicateKeyGroups = [...keyCounts.values()].filter((n) => n > 1).length;
    const duplicateKeyProducts = [...keyCounts.values()].reduce((acc, n) => acc + (n > 1 ? n : 0), 0);

    const report = {
      dryRun,
      totalProducts: products.length,
      toChange: updates.length,
      examples: examples.slice(0, MAX_NORMALIZE_EXAMPLES),
      duplicateKeyGroups,
      duplicateKeyProducts,
    };

    if (dryRun) return NextResponse.json(report);

    if (updates.length)
      await SupplierProduct.bulkWrite(
        updates.map((u) => ({ updateOne: { filter: { _id: u.id }, update: { $set: u.changes } } })),
      );

    return NextResponse.json({
      ...report,
      dryRun: false,
      updated: updates.length,
      totalAfter: await SupplierProduct.countDocuments({}),
    });
  } catch (err) { return handleError("POST /api/suppliers/normalize error:", err); }
}
