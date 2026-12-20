// app/features/suppliers/normalize.ts
// Normalizing product spec format (CPU / RAM / storage / screen / GPU).
// Pure functions with no runtime dependencies: called from write paths (form, CSV, paste, PATCH)
// and from the cleanup path POST /api/suppliers/normalize.

import type { ProductCategory, ProductCondition } from "./types";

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
  rawText?: string;
}

/** Maximum number of examples the dry run returns. */
export const MAX_NORMALIZE_EXAMPLES = 15;

/** Fields that normalization operates on. */
export const NORMALIZED_FIELDS = ["cpu", "ram", "storage", "screenSize", "gpu"] as const;
export type NormalizedField = (typeof NORMALIZED_FIELDS)[number];

interface Capacity {
  num: string;
  unit: string;
}

/**
 * Extracts the first clear capacity from text: number + unit (GB/TB/MB).
 * With no unit, GB is assumed, but a number that is part of a token like "M.2" or "DDR5" is not matched.
 */
function extractCapacity(v: string): Capacity | null {
  const withUnit = v.match(/(\d+(?:\.\d+)?)\s*(GB|TB|MB)\b/i);
  if (withUnit) return { num: withUnit[1], unit: withUnit[2].toUpperCase() };
  const bare = v.match(/(?<![\d.])(\d+(?:\.\d+)?)/);
  if (bare) return { num: bare[1], unit: "GB" };
  return null;
}

/** "8gb" ← "8GB" · "16gb ddr4" ← "16GB DDR4" · "DDR5 16GB" ← "16GB DDR5". */
function normalizeRam(v: string): string {
  const ddr = v.match(/DDR\s?([0-9]+)/i);
  const cap = extractCapacity(v.replace(/DDR\s?[0-9]+/gi, " "));
  const parts: string[] = [];
  if (cap) parts.push(`${cap.num}${cap.unit}`);
  if (ddr) parts.push(`DDR${ddr[1]}`);
  return parts.length ? parts.join(" ") : v;
}

/** Normalized storage drive types and their order in the output. */
const STORAGE_TYPES: [RegExp, string][] = [
  [/nvme/i, "NVMe"],
  [/ssd/i, "SSD"],
  [/hdd/i, "HDD"],
  [/sata/i, "SATA"],
];

/** "512gb" ← "512GB" · "1tb ssd" ← "1TB SSD" · "1000GB SSD" ← "1TB SSD". */
function normalizeStorage(v: string): string {
  const cap = extractCapacity(v.replace(/nvme|ssd|hdd|sata/gi, " "));
  if (!cap) return v;

  // Convert GB near rounded numbers to TB
  let { num, unit } = cap;
  if (unit === "GB") {
    const gb = parseFloat(num);
    if (gb >= 950 && gb <= 1049) { num = "1"; unit = "TB"; }
    else if (gb === 1024) { num = "1"; unit = "TB"; }
    else if (gb >= 1950 && gb <= 2049) { num = "2"; unit = "TB"; }
  }

  const types: string[] = [];
  for (const [re, label] of STORAGE_TYPES) if (re.test(v) && !types.includes(label)) types.push(label);
  return [`${num}${unit}`, ...types].join(" ");
}

/** "ci7 12th Gen" ← "i7 12th" · "Core i5 10th" ← "i5 10th" · "Intel Core i7" ← "i7". */
function normalizeCpu(v: string): string {
  const out = v
    .replace(/\bci(?=\d)/gi, "i")
    .replace(/^Intel\s+Core\s+/i, "")
    .replace(/^Core\s+/i, "")
    .replace(/\bgen\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return out || v;
}

/** "15.6 بوصة HD" ← '15.6" HD' · '17" بوصة' ← '17"' · "360" ← "360" (outside the 7-100 range). */
function normalizeScreenSize(v: string): string {
  const m = v.match(/(\d+(?:\.\d+)?)/);
  if (!m) return v;
  const size = parseFloat(m[1]);
  if (size < 7 || size > 100) return v; // Not a screen size — return as-is
  const sizeStr = m[1];
  const afterSize = v.slice((m.index ?? 0) + m[0].length);
  // Remove unit words (بوصة/inch/...) from the start of what follows the number
  const stripped = afterSize.replace(/^\s*(?:بوصة|بوصه|inch|انش|إنش|")\s*/i, " ");
  const words = stripped
    .split(/\s+/)
    .map((w) => w.replace(/^["'""″´`]+|["'""″´`]+$/g, "").trim())
    .filter(Boolean);
  // Remove remaining unit words inside the list
  const filtered = words.filter((w) => !/^(?:بوصة|بوصه|inch|انش|إنش)$/i.test(w));
  const uniq = [...new Set(filtered)];
  return `${sizeStr}"` + (uniq.length ? ` ${uniq.join(" ")}` : "");
}

/** Normalize chip names, fix common mistakes, and unify the memory unit. */
function normalizeGpu(v: string): string {
  return v
    .replace(/\bnvidia\b/gi, "Nvidia")
    .replace(/\bamd\b/gi, "AMD")
    .replace(/\bintel\b/gi, "Intel")
    .replace(/\bradeon\b/gi, "Radeon")
    .replace(/\b(redon|readon)\b/gi, "Radeon")
    .replace(/(\d+(?:\.\d+)?)\s*g(?:b)?\b/gi, "$1GB");
}

/**
 * A spec/status/price label that leaked into a value (artifact of old pasting without line breaks).
 * Example: cpu = «Core i7 10th H الرام: 32GB DDR4 التخزين: 512GB SSD».
 */
const JUNK_LABEL_RE =
  /\s*(?:المعالج|معالج|الرام|رام|الذاكرة|ذاكرة|التخزين|تخزين|الهارد|هارد|القرص(?:\s?الصلب)?|الشاشة|شاشة|مقاس|كارت\s?الشاشة|كرت\s?الشاشة|كارت\s?الرسوميات|الجرافيك|الحالة|السعر|سعر|cpu|processor|ram|storage|screen|gpu|vga)\s*[:：][\s\S]*$/i;

/** Trims leaked labels after the actual value (artifact of old data pasted without line breaks). */
export const stripTrailingLabels = (v: string): string => v.replace(JUNK_LABEL_RE, "").trim();

/**
 * Normalizes only the spec fields that exist, and adds no empty fields.
 * Any missing (or empty) field is left as-is.
 */
export function normalizeProductFields(f: ProductInput): ProductInput {
  const out: ProductInput = { ...f };
  if (typeof out.ram === "string" && out.ram.trim()) out.ram = normalizeRam(stripTrailingLabels(out.ram));
  if (typeof out.storage === "string" && out.storage.trim()) out.storage = normalizeStorage(stripTrailingLabels(out.storage));
  if (typeof out.cpu === "string" && out.cpu.trim()) out.cpu = normalizeCpu(stripTrailingLabels(out.cpu));
  if (typeof out.gpu === "string" && out.gpu.trim()) out.gpu = normalizeGpu(stripTrailingLabels(out.gpu));
  if (typeof out.screenSize === "string" && out.screenSize.trim()) {
    const s = stripTrailingLabels(out.screenSize);
    // Screen size carries no memory unit (4GB); its presence means the value was stolen from another field
    out.screenSize = /(?:GB|TB|MB)\b/i.test(s) ? "" : normalizeScreenSize(s);
  }
  return out;
}
