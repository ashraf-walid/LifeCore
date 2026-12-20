// app/features/suppliers/csv-import.ts
// Parse a CSV file (exported from Excel) into an array of products ready to send to the API.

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
  rawText?: string;
  isAvailable?: boolean;
}

export interface ParsedImport {
  items: ImportItem[];
  errors: string[];
}

/** Accepted column names per field (Arabic/English). */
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
  rawText: ["rawText", "النص الأصلي", "source", "raw"],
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
 * Reads the actual CSV delimiter from the header row: Excel with Arabic/European
 * settings may save the file with a semicolon ; or tab \t instead of a comma.
 */
function detectDelimiter(src: string): string {
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const counts: [string, number][] = [",", ";", "\t"].map((d) => [d, first.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/**
 * Converts price text to a number, tolerating Arabic-Indic digits (٠-٩), thousands
 * separators and currency symbols, e.g. «25,000», «٢٥٠٠٠» or «25000 ج.م».
 */
export function parsePrice(raw: string): number {
  const s = raw
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  const m = s.match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

/**
 * RFC-4180-compatible CSV parser: supports quoted fields, escaped quotes ("")
 * and CRLF/LF lines, and ignores a BOM at the start of the file.
 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const delim = detectDelimiter(src);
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
    else if (ch === delim) { row.push(field); field = ""; }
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

/** Converts CSV text to a product list with errors for each invalid row. */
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
    const rowNo = i + 1; // Line number as shown in Excel (including the header row)
    const name = cellAt(row, "name");
    if (!name) { errors.push(`سطر ${rowNo}: اسم المنتج مطلوب`); continue; }

    const priceRaw = cellAt(row, "price");
    const price = parsePrice(priceRaw);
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

/** Matches a line in «name - price» form (split by hyphen/long dash/colon/pipe), with optional currency. */
const NAME_PRICE_LINE = /^(.+?)\s*[-–—:|]\s*([\d٠-٩][\d٠-٩.,٬٫]*)\s*(?:ج\S*|جنيه|egp|le)?\s*$/i;

/**
 * Parses text pasted from WhatsApp/Notepad. Uses the CSV parser first (if a header
 * row exists), otherwise reads «name - price» or «name\tprice» lines.
 */
export function parsePastedProducts(text: string): ParsedImport {
  const byHeader = parseProductsCsv(text);
  if (byHeader.items.length > 0 || !byHeader.errors.some((e) => e.startsWith("تعذّر العثور"))) return byHeader;
  const items: ImportItem[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    let name: string | undefined;
    let price = NaN;
    if (t.includes("\t")) { const c = t.split("\t"); name = c[0].trim(); price = parsePrice(c[1] ?? ""); }
    else { const m = t.match(NAME_PRICE_LINE); if (m) { name = m[1].trim(); price = parsePrice(m[2]); } }
    if (!name || !Number.isFinite(price) || price < 0) { errors.push(`سطر ${i + 1}: تعذّر قراءة الاسم والسعر`); return; }
    items.push({ name, price });
  });
  return { items, errors };
}

// ── Supplier import ──────────────────────────────────────────────────

export interface SupplierImportItem {
  name: string;
  code?: string;
  phones?: string;
  address?: string;
  website?: string;
  facebook?: string;
  notes?: string;
}

export interface ParsedSupplierImport {
  items: SupplierImportItem[];
  errors: string[];
}

/** Accepted column names per supplier field (Arabic/English). */
const SUPPLIER_HEADER_ALIASES: Record<keyof SupplierImportItem, string[]> = {
  name: ["اسم المورد", "المورد", "اسم الشركة", "اسم التاجر", "supplier", "supplier name", "name"],
  code: ["كود المورد", "الكود", "كود", "code", "supplier code"],
  phones: ["الهواتف", "هاتف", "الهاتف", "التليفون", "الموبايل", "أرقام الهاتف", "phones", "phone", "mobile"],
  address: ["العنوان", "address"],
  website: ["الموقع", "رابط الموقع", "الموقع الإلكتروني", "website", "url", "site", "web"],
  facebook: ["فيسبوك", "فيس بوك", "رابط فيسبوك", "صفحة فيسبوك", "facebook", "fb", "facebook page"],
  notes: ["ملاحظات", "notes", "note"],
};

const SUPPLIER_FIELD_BY_ALIAS = new Map<string, keyof SupplierImportItem>();
for (const [field, aliases] of Object.entries(SUPPLIER_HEADER_ALIASES) as [keyof SupplierImportItem, string[]][]) {
  for (const a of aliases) SUPPLIER_FIELD_BY_ALIAS.set(normalizeHeader(a), field);
}

/** Converts CSV text (standalone suppliers file) to a supplier list with errors for each invalid row. */
export function parseSuppliersCsv(text: string): ParsedSupplierImport {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return { items: [], errors: ["الملف فارغ."] };

  const header = rows[0];
  const columnOf = new Map<keyof SupplierImportItem, number>();
  header.forEach((cell, idx) => {
    const field = SUPPLIER_FIELD_BY_ALIAS.get(normalizeHeader(cell));
    if (field && !columnOf.has(field)) columnOf.set(field, idx);
  });

  if (!columnOf.has("name")) {
    return { items: [], errors: ["تعذّر العثور على عمود \"اسم المورد\" في الملف."] };
  }

  const cellAt = (row: string[], field: keyof SupplierImportItem) => {
    const idx = columnOf.get(field);
    return idx === undefined ? "" : (row[idx] ?? "").trim();
  };

  const items: SupplierImportItem[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNo = i + 1; // Line number as shown in Excel
    const name = cellAt(row, "name");
    if (!name) { errors.push(`سطر ${rowNo}: اسم المورد مطلوب`); continue; }

    const item: SupplierImportItem = { name };
    for (const field of ["code", "phones", "address", "website", "facebook", "notes"] as const) {
      const val = cellAt(row, field);
      if (val) item[field] = val;
    }
    items.push(item);
  }

  return { items, errors };
}
