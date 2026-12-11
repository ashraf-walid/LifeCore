// app/api/finance/version/route.ts
// GET → a tiny version stamp for the whole finance dataset.
//
// The client caches finance data persistently (localStorage) and, on open,
// asks only this endpoint whether anything changed. The stamp is the max
// updatedAt + document count of every finance collection, so any create,
// edit or delete anywhere changes it. ~100 bytes instead of refetching
// wallets/products/persons/categories/summary/transactions on every open.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import {
  Wallet,
  Category,
  FinancePerson,
  Product,
  Transaction,
} from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

interface VersionedModel {
  findOne: () => {
    sort: (s: Record<string, number>) => {
      select: (f: string) => { lean: () => Promise<{ updatedAt?: Date } | null> };
    };
  };
  countDocuments: () => Promise<number>;
}

const MODELS = [Transaction, FinancePerson, Wallet, Product, Category] as unknown as VersionedModel[];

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
    console.error("GET /api/finance/version error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
