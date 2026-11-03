// app/features/suppliers/csv-import.ts
// تحليل ملف CSV (المصدَّر من Excel) إلى مصفوفة منتجات جاهزة للإرسال إلى الـ API.

import { CATEGORY_LABELS, CONDITION_LABELS, type ProductCategory, type ProductCondition } from "./client-types";

export interface ImportItem {
  name: string;
  price: number;
  category?: ProductCategory;
  condition?: ProductCondition;
  cpu?: string;
  ram?: string;
  storage?: string;
  screenSize?: string;
  gpu?: string;
  specs?: string;
  notes?: string;
  isAvailable?: boolean;
}

export interface ParsedImport {
  items: ImportItem[];
  errors: string[];
}

/** أسماء الأعمدة المقبولة لكل حقل (عربي/إنجليزي). */
const HEADER_ALIASES: Record<keyof ImportItem, string[]> = {
  name: ["اسم المنتج", "المنتج", "اسم الصنف", "name", "product", "product name"],
  price: ["السعر", "سعر", "price"],
  category: ["التصنيف", "النوع", "category", "type"],
  condition: ["الحالة", "condition", "state"],
  cpu: ["cpu", "المعالج"],
  ram: ["ram", "الرام", "الذاكرة"],
  storage: ["تخزين", "التخزين", "storage", "السعة"],
  screenSize: ["الشاشة", "شاشة", "screen", "screensize", "حجم الشاشة"],
  gpu: ["gpu", "كارت الشاشة", "كرت الشاشة"],
  specs: ["مواصفات", "المواصفات", "specs"],
  notes: ["ملاحظات", "notes", "note"],
  isAvailable: ["متوفر", "التوفر", "available", "isavailable", "availability"],
};

const normalizeHeader = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ").replace(/\u200f|\u200e/g, "");

const FIELD_BY_ALIAS = new Map<string, keyof ImportItem>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [keyof ImportItem, string[]][]) {
  for (const a of aliases) FIELD_BY_ALIAS.set(normalizeHeader(a), field);
}

const CATEGORY_BY_LABEL = new Map<string, ProductCategory>(
  (Object.entries(CATEGORY_LABELS) as [ProductCategory, string][]).map(([key, label]) => [normalizeHeader(label), key])
);
const CONDITION_BY_LABEL = new Map<string, ProductCondition>(
  (Object.entries(CONDITION_LABELS) as [ProductCondition, string][]).map(([key, label]) => [normalizeHeader(label), key])
);

/**
 * محلّل CSV متوافق مع RFC-4180: يدعم الحقول المُقتبسة، علامات الاقتباس المهرَّبة ("")
 * وأسطر CRLF/LF، ويتجاهل BOM في بداية الملف.
 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\r") { /* يُتجاهل، السطر ينتهي بـ \n */ }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

const resolveCategory = (raw: string): ProductCategory | undefined => {
  const v = normalizeHeader(raw);
  if (!v) return undefined;
  if (v in CATEGORY_LABELS) return v as ProductCategory;
  return CATEGORY_BY_LABEL.get(v);
};

const resolveCondition = (raw: string): ProductCondition | undefined => {
  const v = normalizeHeader(raw);
  if (!v) return undefined;
  if (v in CONDITION_LABELS) return v as ProductCondition;
  return CONDITION_BY_LABEL.get(v);
};

const TRUE_VALUES = ["نعم", "متوفر", "yes", "true", "1", "y"];
const FALSE_VALUES = ["لا", "غير متوفر", "no", "false", "0", "n"];
const resolveBool = (raw: string): boolean | undefined => {
  const v = normalizeHeader(raw);
  if (!v) return undefined;
  if (TRUE_VALUES.includes(v)) return true;
  if (FALSE_VALUES.includes(v)) return false;
  return undefined;
};

/** يحوّل نص CSV إلى قائمة منتجات مع أخطاء لكل صف غير صالح. */
export function parseProductsCsv(text: string): ParsedImport {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return { items: [], errors: ["الملف فارغ."] };

  const header = rows[0];
  const columnOf = new Map<keyof ImportItem, number>();
  header.forEach((cell, idx) => {
    const field = FIELD_BY_ALIAS.get(normalizeHeader(cell));
    if (field && !columnOf.has(field)) columnOf.set(field, idx);
  });

  if (!columnOf.has("name")) {
    return { items: [], errors: ["تعذّر العثور على عمود \"اسم المنتج\" في الملف."] };
  }
  if (!columnOf.has("price")) {
    return { items: [], errors: ["تعذّر العثور على عمود \"السعر\" في الملف."] };
  }

  const cellAt = (row: string[], field: keyof ImportItem) => {
    const idx = columnOf.get(field);
    return idx === undefined ? "" : (row[idx] ?? "").trim();
  };

  const items: ImportItem[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNo = i + 1; // رقم السطر كما يظهر في Excel (بما فيه رأس الجدول)
    const name = cellAt(row, "name");
    if (!name) { errors.push(`سطر ${rowNo}: اسم المنتج مطلوب`); continue; }

    const priceRaw = cellAt(row, "price");
    const price = Number(priceRaw);
    if (priceRaw === "" || !Number.isFinite(price) || price < 0) { errors.push(`سطر ${rowNo}: السعر غير صالح`); continue; }

    const item: ImportItem = { name, price };
    const category = resolveCategory(cellAt(row, "category"));
    if (category) item.category = category;
    const condition = resolveCondition(cellAt(row, "condition"));
    if (condition) item.condition = condition;
    const availability = resolveBool(cellAt(row, "isAvailable"));
    if (availability !== undefined) item.isAvailable = availability;

    for (const field of ["cpu", "ram", "storage", "screenSize", "gpu", "specs", "notes"] as const) {
      const val = cellAt(row, field);
      if (val) item[field] = val;
    }
    items.push(item);
  }

  return { items, errors };
}
