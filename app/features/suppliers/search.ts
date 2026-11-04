// app/features/suppliers/search.ts
import {
  CATEGORY_LABELS, CONDITION_LABELS,
  type ClientSupplier, type ClientSupplierProduct,
} from "./client-types";

/** يوحّد النص للبحث: حروف صغيرة ومسافات مفردة. */
export const normalizeQuery = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** نسخة مضغوطة بلا مسافات/فواصل — ليتطابق "لابتوب" مع "لاب توب". */
export const flattenQuery = (v: string) => v.replace(/[\s•|,٬]+/g, "");

/** كل بيانات المنتج كنص واحد قابل للبحث. */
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

/** بيانات المورد نفسه (بدون منتجاته). */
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

/** المنتجات المطابقة داخل المورد. */
export function matchedProducts(s: ClientSupplier, q: string): ClientSupplierProduct[] {
  if (!q) return [];
  return (s.products ?? []).filter((p) => matchesProduct(p, q));
}
