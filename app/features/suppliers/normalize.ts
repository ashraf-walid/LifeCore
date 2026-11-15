// app/features/suppliers/normalize.ts
// توحيد صيغة مواصفات المنتج (CPU / RAM / التخزين / الشاشة / GPU).
// دوال نقية بلا أي تبعيات وقت التشغيل: تُستدعى من مسارات الكتابة (النموذج، CSV، اللصق، PATCH)
// ومن مسار التنظيف POST /api/suppliers/normalize.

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

/** الحد الأقصى لعدد الأمثلة التي يُعيدها التنظيف الجاف. */
export const MAX_NORMALIZE_EXAMPLES = 15;

/** الحقول التي يعمل عليها التوحيد. */
export const NORMALIZED_FIELDS = ["cpu", "ram", "storage", "screenSize", "gpu"] as const;
export type NormalizedField = (typeof NORMALIZED_FIELDS)[number];

interface Capacity {
  num: string;
  unit: string;
}

/**
 * يستخرج أول سعة واضحة من نص: الرقم + الوحدة (GB/TB/MB).
 * عند غياب الوحدة يُفترض GB، لكن لا يُطابق رقماً جزءاً من رمز مثل "M.2" أو "DDR5".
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

/** أنواع أقراص التخزين المُوحَّدة وترتيب ظهورها في الناتج. */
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

  // تحويل GB القريبة من الأرقام المُدوَّرة إلى TB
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

/** "15.6 بوصة HD" ← '15.6" HD' · '17" بوصة' ← '17"' · "360" ← "360" (خارج نطاق 7-100). */
function normalizeScreenSize(v: string): string {
  const m = v.match(/(\d+(?:\.\d+)?)/);
  if (!m) return v;
  const size = parseFloat(m[1]);
  if (size < 7 || size > 100) return v; // ليس مقاس شاشة — أعده كما هو
  const sizeStr = m[1];
  const afterSize = v.slice((m.index ?? 0) + m[0].length);
  // إزالة كلمات الوحدة (بوصة/inch/...) من بداية ما بعد الرقم
  const stripped = afterSize.replace(/^\s*(?:بوصة|بوصه|inch|انش|إنش|")\s*/i, " ");
  const words = stripped
    .split(/\s+/)
    .map((w) => w.replace(/^["'""″´`]+|["'""″´`]+$/g, "").trim())
    .filter(Boolean);
  // إزالة كلمات الوحدة المتبقية داخل القائمة
  const filtered = words.filter((w) => !/^(?:بوصة|بوصه|inch|انش|إنش)$/i.test(w));
  const uniq = [...new Set(filtered)];
  return `${sizeStr}"` + (uniq.length ? ` ${uniq.join(" ")}` : "");
}

/** توحيد أسماء الشرائح وتصحيح الأخطاء الشائعة وتوحيد وحدة الذاكرة. */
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
 * تسمية مواصفة/حالة/سعر تسرّبت داخل قيمة (أثر لصق قديم بلا فواصل أسطر).
 * مثال: cpu = «Core i7 10th H الرام: 32GB DDR4 التخزين: 512GB SSD».
 */
const JUNK_LABEL_RE =
  /\s*(?:المعالج|معالج|الرام|رام|الذاكرة|ذاكرة|التخزين|تخزين|الهارد|هارد|القرص(?:\s?الصلب)?|الشاشة|شاشة|مقاس|كارت\s?الشاشة|كرت\s?الشاشة|كارت\s?الرسوميات|الجرافيك|الحالة|السعر|سعر|cpu|processor|ram|storage|screen|gpu|vga)\s*[:：][\s\S]*$/i;

/** يقصّ ما تسرّب من تسميات بعد القيمة الفعلية (أثر بيانات قديمة لُصقت بلا فواصل أسطر). */
export const stripTrailingLabels = (v: string): string => v.replace(JUNK_LABEL_RE, "").trim();

/**
 * يوحّد حقول المواصفات الموجودة فقط، ولا يضيف حقولاً فارغة.
 * أي حقل غير موجود (أو فارغ) يُترك كما هو.
 */
export function normalizeProductFields(f: ProductInput): ProductInput {
  const out: ProductInput = { ...f };
  if (typeof out.ram === "string" && out.ram.trim()) out.ram = normalizeRam(stripTrailingLabels(out.ram));
  if (typeof out.storage === "string" && out.storage.trim()) out.storage = normalizeStorage(stripTrailingLabels(out.storage));
  if (typeof out.cpu === "string" && out.cpu.trim()) out.cpu = normalizeCpu(stripTrailingLabels(out.cpu));
  if (typeof out.gpu === "string" && out.gpu.trim()) out.gpu = normalizeGpu(stripTrailingLabels(out.gpu));
  if (typeof out.screenSize === "string" && out.screenSize.trim()) {
    const s = stripTrailingLabels(out.screenSize);
    // مقاس الشاشة لا يحمل وحدة ذاكرة (4GB)؛ وجودها يعني أن القيمة مسروقة من حقل آخر
    out.screenSize = /(?:GB|TB|MB)\b/i.test(s) ? "" : normalizeScreenSize(s);
  }
  return out;
}
