// app/api/suppliers/version/route.ts
// GET → a tiny version stamp for the suppliers dataset (suppliers + their
// products), mirroring /api/finance/version. The client caches the list
// persistently and asks only this endpoint whether anything changed, so an
// unchanged open downloads ~100 bytes instead of every supplier and product.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { requireAdmin } from "@/lib/auth";
import { handleError } from "@/features/suppliers/utils";

interface VersionedModel {
  findOne: () => {
    sort: (s: Record<string, number>) => {
      select: (f: string) => { lean: () => Promise<{ updatedAt?: Date } | null> };
    };
  };
  countDocuments: () => Promise<number>;
}

const MODELS = [Supplier, SupplierProduct] as unknown as VersionedModel[];

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const parts = await Promise.all(
      MODELS.map(async (Model) => {
        const [latest, count] = await Promise.all([
          Model.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean(),
          Model.countDocuments(),
        ]);
        const ts = latest?.updatedAt ? new Date(latest.updatedAt).getTime() : 0;
        return `${ts}.${count}`;
      })
    );

    return NextResponse.json({ version: parts.join("-") });
  } catch (err) {
    return handleError("GET /api/suppliers/version error:", err);
  }
}
