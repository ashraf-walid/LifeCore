// app/api/finance/search/route.ts
// GET ?q= → Arabic-insensitive search across finance data.
//
// Matching is normalization + typo tolerant (features/search/arabic.ts), so
// «زبداى» finds the expense whose note says «زبادي». Transactions are matched
// on notes + category/person/product/wallet names + amount; persons,
// products, categories, wallets and suppliers (with their product names)
// are matched on their own fields. Results are grouped and capped.

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import {
  Wallet,
  Category,
  FinancePerson,
  Product,
  Transaction,
} from "@/features/finance/models";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { searchScore } from "@/features/search/arabic";

const TX_LIMIT = 30;
const GROUP_LIMIT = 10;

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
    if (q.length < 2) {
      return NextResponse.json({
        transactions: [],
        persons: [],
        products: [],
        categories: [],
        wallets: [],
        suppliers: [],
      });
    }

    await connectDB();

    const [transactions, persons, products, categories, wallets, suppliers, supplierProducts] =
      await Promise.all([
        Transaction.find().sort({ date: -1, createdAt: -1 }).lean(),
        FinancePerson.find().lean(),
        Product.find().lean(),
        Category.find().lean(),
        Wallet.find().lean(),
        Supplier.find().lean(),
        SupplierProduct.find().lean(),
      ]);

    const nameOf = (list: Array<{ _id: unknown; name: string }>) =>
      new Map(list.map((x) => [String(x._id), x.name]));
    const personNames = nameOf(persons);
    const productNames = nameOf(products);
    const categoryNames = nameOf(categories);
    const walletNames = nameOf(wallets);
    const supplierNames = nameOf(suppliers);

    // ── Transactions: notes + resolved names + amount ──────────
    const txResults = transactions
      .map((tx) => {
        const labels = {
          personName: tx.personId ? personNames.get(String(tx.personId)) ?? null : null,
          productName: tx.productId ? productNames.get(String(tx.productId)) ?? null : null,
          categoryName: tx.categoryId ? categoryNames.get(String(tx.categoryId)) ?? null : null,
          walletName: tx.walletId ? walletNames.get(String(tx.walletId)) ?? null : null,
        };
        const haystack = [
          tx.notes ?? "",
          labels.personName ?? "",
          labels.productName ?? "",
          labels.categoryName ?? "",
          labels.walletName ?? "",
          String(tx.amount ?? ""),
        ].join(" ");
        return { tx, labels, score: searchScore(haystack, q) };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score) // stable: newest first within a score
      .slice(0, TX_LIMIT)
      .map(({ tx, labels }) => ({ ...tx, _id: String(tx._id), ...labels }));

    const simple = <T extends { _id: unknown }>(
      list: T[],
      haystackOf: (item: T) => string
    ) =>
      list
        .map((item) => ({ item, score: searchScore(haystackOf(item), q) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, GROUP_LIMIT)
        .map(({ item }) => ({ ...item, _id: String(item._id) }));

    // Supplier products grouped under their supplier for the haystack.
    const productsBySupplier = new Map<string, string[]>();
    for (const sp of supplierProducts) {
      const key = String(sp.supplierId);
      const arr = productsBySupplier.get(key) ?? [];
      arr.push(`${sp.name} ${sp.price}`);
      productsBySupplier.set(key, arr);
    }

    return NextResponse.json({
      transactions: txResults,
      persons: simple(persons, (p) => `${p.name} ${p.phone ?? ""} ${p.notes ?? ""}`),
      products: simple(products, (p) => `${p.name} ${p.notes ?? ""}`),
      categories: simple(categories, (c) => c.name),
      wallets: simple(wallets, (w) => w.name),
      suppliers: simple(
        suppliers,
        (s) =>
          `${s.name} ${(s.phones ?? []).join(" ")} ${s.notes ?? ""} ${(productsBySupplier.get(String(s._id)) ?? []).join(" ")}`
      ).map((s) => ({
        ...s,
        matchedProducts: supplierProducts
          .filter(
            (sp) =>
              String(sp.supplierId) === s._id &&
              searchScore(`${sp.name} ${supplierNames.get(s._id) ?? ""}`, q) > 0
          )
          .slice(0, 5)
          .map((sp) => ({ name: sp.name, price: sp.price })),
      })),
    });
  } catch (err) {
    console.error("GET /api/finance/search error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
