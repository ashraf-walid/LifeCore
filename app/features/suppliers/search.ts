// app/features/suppliers/search.ts
import {
  CATEGORY_LABELS, CONDITION_LABELS,
  type ClientSupplier, type ClientSupplierProduct,
} from "./client-types";

/** Normalizes text for search: lowercase and single spaces. */
export const normalizeQuery = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Compact version with no spaces/separators — so "لابتوب" matches "لاب توب". */
export const flattenQuery = (v: string) => v.replace(/[\s•|,٬]+/g, "");

/** All product data as one searchable text. */
export function productSearchText(p: ClientSupplierProduct): string {
  return [
    p.name,
    p.category, p.category ? CATEGORY_LABELS[p.category] : "",
    p.condition, p.condition ? CONDITION_LABELS[p.condition] : "",
    p.cpu, p.ram, p.storage, p.screenSize, p.gpu, p.specs, p.notes,
    p.price, p.price?.toLocaleString("ar-EG"),
    p.isAvailable ? "متوفر" : "غير متوفر",
  ].map(normalizeQuery).filter(Boolean).join(" • ");
}

/** The supplier's own data (without its products). */
export function supplierSearchText(s: ClientSupplier): string {
  return [s.name, s.code, s.address, s.website, s.facebook, s.notes, ...s.phones]
    .map(normalizeQuery).filter(Boolean).join(" • ");
}

export function matchesProduct(p: ClientSupplierProduct, q: string): boolean {
  if (!q) return true;
  const text = productSearchText(p);
  return text.includes(q) || flattenQuery(text).includes(flattenQuery(q));
}

export function matchesSupplierFields(s: ClientSupplier, q: string): boolean {
  if (!q) return true;
  const text = supplierSearchText(s);
  return text.includes(q) || flattenQuery(text).includes(flattenQuery(q));
}

/** Matching products inside the supplier. */
export function matchedProducts(s: ClientSupplier, q: string): ClientSupplierProduct[] {
  if (!q) return [];
  return (s.products ?? []).filter((p) => matchesProduct(p, q));
}
