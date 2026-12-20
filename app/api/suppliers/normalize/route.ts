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
 * Normalizes the spec format of every product in place without creating any
 * new product, updating by _id only the fields that changed (name, price and
 * priceHistory are untouched).
 * dryRun=1 writes nothing and returns a report with examples and matching keys.
 */
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";

    const products = await SupplierProduct.find({})
      .select("supplierId name category condition cpu ram storage screenSize gpu")
      .lean<CleanProduct[]>();

    const updates: { id: Types.ObjectId; changes: Partial<Record<NormalizedField, string>> }[] = [];
    // Examples per field (up to 4 each) to show "before ← after" in the dry run
    const examplesByField = new Map<NormalizedField, string[]>();
    // Number of products whose key (makeProductKey) would match another product of the same supplier after normalization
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

      // Key after normalization: reveals the matches that would result, without merging them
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

    // At least one example per changed field, then fill the rest up to 15 examples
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
