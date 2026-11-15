// app/features/suppliers/product-groups.ts
// دوال نقية لتجميع منتجات المورد في مجموعات حسب الاسم الأساسي.
// لا توجد تبعيات React أو تبعيات وقت التشغيل.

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
 * يعيد الجزء قبل أول " — " أو " – " (بمسافات حول الشرطة).
 * يوحّد المسافات المتعددة أولاً.
 */
export function groupBaseName(name: string): string {
  const normalized = name.replace(/\s+/g, " ").trim();
  const idx = normalized.search(/ [—–] /);
  return idx >= 0 ? normalized.slice(0, idx).trim() : normalized;
}

/**
 * مفتاح المجموعة = supplierId + "|" + الاسم الأساسي بحروف صغيرة.
 */
export function buildGroupKey(supplierId: string, baseName: string): string {
  return supplierId + "|" + baseName.toLowerCase().trim();
}

/**
 * يجمع الصفوف في مجموعات بحسب المورد + الاسم الأساسي،
 * ويحافظ على ترتيب أول ظهور كل مجموعة.
 * داخل كل مجموعة: يرتب الخيارات تصاعدياً (السعر 0 آخراً).
 * lowest = أرخص خيار متاح وسعره > 0، وإلا أرخص متاح، وإلا أول خيار.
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
 * يعيد الحقول التي تختلف قيمها بين الخيارات، بالترتيب المحدد.
 */
export function diffFields(variants: ProductRow[]): DiffField[] {
  if (variants.length <= 1) return [];
  return DIFF_ORDER.filter((f) => {
    const vals = variants.map((v) => ((v.p[f as keyof ClientSupplierProduct] ?? "") as string));
    return new Set(vals).size > 1;
  });
}

/**
 * يعيد تسمية مختصرة للخيار:
 * 1. قيم أول حقلين مختلفين (من diffFields) مفصولة بـ " · ".
 * 2. النص بعد " — " أو " – " في اسم المنتج.
 * 3. "خيار {index+1}" كاحتياطي.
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
