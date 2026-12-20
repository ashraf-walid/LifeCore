// app/features/suppliers/product-groups.ts
// Pure functions for grouping a supplier's products by base name.
// No React or runtime dependencies.

import type { ClientSupplier, ClientSupplierProduct } from "./client-types";

export type ProductRow = { p: ClientSupplierProduct; s: ClientSupplier };

export interface GroupEntry {
  key: string;
  name: string;
  s: ClientSupplier;
  variants: ProductRow[];
  lowest: ProductRow;
}

export type DiffField = "storage" | "ram" | "cpu" | "screenSize" | "gpu" | "condition";

/**
 * Returns the part before the first " — " or " – " (with spaces around the dash).
 * Normalizes multiple spaces first.
 */
export function groupBaseName(name: string): string {
  const normalized = name.replace(/\s+/g, " ").trim();
  const idx = normalized.search(/ [—–] /);
  return idx >= 0 ? normalized.slice(0, idx).trim() : normalized;
}

/**
 * Group key = supplierId + "|" + base name lowercased.
 */
export function buildGroupKey(supplierId: string, baseName: string): string {
  return supplierId + "|" + baseName.toLowerCase().trim();
}

/**
 * Groups rows by supplier + base name,
 * preserving the order of each group's first appearance.
 * Inside each group: options sorted ascending (price 0 last).
 * lowest = cheapest available option with price > 0, else cheapest available, else first option.
 */
export function buildGroups(rows: ProductRow[]): GroupEntry[] {
  const map = new Map<string, GroupEntry>();
  const order: string[] = [];

  for (const row of rows) {
    const base = groupBaseName(row.p.name);
    const key = buildGroupKey(row.s._id, base);
    if (!map.has(key)) {
      map.set(key, { key, name: base, s: row.s, variants: [], lowest: row });
      order.push(key);
    }
    map.get(key)!.variants.push(row);
  }

  for (const key of order) {
    const g = map.get(key)!;
    g.variants.sort((a, b) => {
      const az = a.p.price === 0;
      const bz = b.p.price === 0;
      if (az !== bz) return az ? 1 : -1;
      return a.p.price - b.p.price;
    });
    g.lowest =
      g.variants.find((v) => v.p.isAvailable && v.p.price > 0) ??
      g.variants.find((v) => v.p.isAvailable) ??
      g.variants[0];
  }

  return order.map((k) => map.get(k)!);
}

const DIFF_ORDER: DiffField[] = ["storage", "ram", "cpu", "screenSize", "gpu", "condition"];

/**
 * Returns the fields whose values differ between options, in the defined order.
 */
export function diffFields(variants: ProductRow[]): DiffField[] {
  if (variants.length <= 1) return [];
  return DIFF_ORDER.filter((f) => {
    const vals = variants.map((v) => ((v.p[f as keyof ClientSupplierProduct] ?? "") as string));
    return new Set(vals).size > 1;
  });
}

/**
 * Returns a short label for the option:
 * 1. Values of the first two differing fields (from diffFields) joined by " · ".
 * 2. Text after " — " or " – " in the product name.
 * 3. "خيار {index+1}" as a fallback.
 */
export function variantLabel(v: ProductRow, index: number, fields: DiffField[]): string {
  if (fields.length > 0) {
    const vals = fields
      .slice(0, 2)
      .map((f) => ((v.p[f as keyof ClientSupplierProduct] ?? "") as string))
      .filter(Boolean);
    if (vals.length > 0) return vals.join(" · ");
  }
  const m = v.p.name.replace(/\s+/g, " ").match(/ [—–] (.+)$/);
  if (m) return m[1].trim();
  return `خيار ${index + 1}`;
}
