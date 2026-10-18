import { NextResponse } from "next/server";
import { AuthError, ForbiddenError } from "@/lib/auth";
import { Supplier } from "./models";
import { ProductCondition, ProductCategory } from "./types";

export const makeNameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

const keyNorm = (v?: string) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export interface ProductKeyFields {
  name?: string;
  category?: ProductCategory;
  cpu?: string;
  ram?: string;
  storage?: string;
  screenSize?: string;
  gpu?: string;
  condition?: ProductCondition;
}

/**
 * توقيع المنتج للاستيراد: الاسم + المواصفات الهيكلية (تجاهل السعر/الملاحظات).
 * يمنع دمج منتجات متشابهة بالاسم لكن مختلفة المواصفات في منتج واحد.
 */
export function makeProductKey(p: ProductKeyFields): string {
  return [
    keyNorm(p.name),
    p.category ?? "",
    keyNorm(p.cpu),
    keyNorm(p.ram),
    keyNorm(p.storage),
    keyNorm(p.screenSize),
    keyNorm(p.gpu),
    p.condition ?? "",
  ].join("|");
}

export function parsePhones(v: unknown): string[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,،\n]/) : [];
  return [...new Set(arr.map((p) => String(p).trim()).filter(Boolean))];
}

/** يطبّع رابط الموقع: يضيف https:// عند غيابها، ويعيد "" للفراغ و null للرابط غير الصالح. */
export function normalizeWebsite(v: unknown): string | null {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const url = (() => {
    try { return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); }
    catch { return null; }
  })();
  if (!url || !url.hostname.includes(".")) return null;
  return url.toString();
}

export async function nextSupplierCode(): Promise<string> {
  const last = await Supplier.findOne().sort({ code: -1 }).select("code").lean();
  const n = last ? parseInt(last.code.replace("SUP-", ""), 10) + 1 : 1;
  return `SUP-${String(n).padStart(4, "0")}`;
}

export interface ProductInput {
  name?: string;
  category?: ProductCategory;
  cpu?: string;
  ram?: string;
  storage?: string;
  screenSize?: string;
  gpu?: string;
  condition?: ProductCondition;
  specs?: string;
  price?: number;
  isAvailable?: boolean;
  notes?: string;
}

const CONDITIONS: readonly string[] = ["new", "imported", "used"];
const PRODUCT_CATEGORIES: readonly string[] = ["laptop", "desktop", "monitor", "accessory", "tablet", "printer", "networking", "storage", "other"];
export function pickProductFields(body: Record<string, unknown>): ProductInput {
  const out: ProductInput = {};
  for (const k of ["name", "cpu", "ram", "storage", "screenSize", "gpu", "specs", "notes"] as const)
    if (body[k] !== undefined) out[k] = String(body[k]).trim();
  if (body.category !== undefined) {
    if (body.category === "") out.category = undefined;
    else if (PRODUCT_CATEGORIES.includes(String(body.category))) out.category = body.category as ProductCategory;
  }
  if (body.condition !== undefined) {
    if (body.condition === "") out.condition = undefined;
    else if (CONDITIONS.includes(String(body.condition))) out.condition = body.condition as ProductCondition;
  }
  if (body.isAvailable !== undefined) out.isAvailable = Boolean(body.isAvailable);
  if (body.price !== undefined) out.price = Number(body.price);
  return out;
}

export function handleError(label: string, err: unknown) {
  console.error(label, err);
  if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
  if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
  return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
}

export type DupError = { code?: number; keyPattern?: Record<string, unknown> };
