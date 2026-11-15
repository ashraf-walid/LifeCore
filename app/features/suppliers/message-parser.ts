// app/features/suppliers/message-parser.ts
// «اللصق الذكي»: يحوّل رسالة مورد مُلصقة (واتساب / تيليجرام / نوت باد) إلى
// { supplier, items } جاهزة للمراجعة ثم الحفظ.
// دوال نقية بلا أي تبعيات وقت تشغيل، تُستورد من العميل مباشرة.
// ⚠️ لا تستورد utils.ts هنا لأنه يعتمد على next/server وموديلات mongoose.

import { parsePrice, type ImportItem } from "./csv-import";
import { normalizeProductFields, stripTrailingLabels } from "./normalize";
import type { ProductCategory, ProductCondition } from "./client-types";

export type ParseFlag =
  | "multiPrice"
  | "shortPrice"
  | "noPrice"
  | "shortName"
  | "duplicate"
  | "priceRange"
  | "sameSpecs";

/** نص مختصر لكل علامة لعرضه في واجهة المراجعة. */
export const FLAG_LABELS: Record<ParseFlag, string> = {
  multiPrice: "أسعار متعددة",
  shortPrice: "سعر مختصر",
  noPrice: "بلا سعر",
  shortName: "اسم قصير",
  duplicate: "مكرر",
  priceRange: "نطاق سعر",
  sameSpecs: "خيارات بمواصفات متطابقة — اطلب من الذكاء الاصطناعي تمييزها",
};

export interface ParsedRow extends ImportItem {
  flags: ParseFlag[];
  /** بقية الأسعار المرشّحة عند تعدّدها أو عند وجود نطاق. */
  altPrices?: number[];
  /** مُحدَّد افتراضياً للحفظ؛ يبدأ false للأسعار المفقودة/المكررة. */
  selected: boolean;
}

export interface ParsedSupplierInfo {
  name?: string;
  phones: string[];
  address?: string;
  website?: string;
  facebook?: string;
}

export interface ParsedMessage {
  supplier: ParsedSupplierInfo;
  items: ParsedRow[];
}

// ── أنماط مساعدة ────────────────────────────────────────────────────────────

const NUM_RE_SRC = String.raw`\d[\d.,٬٫]*`;

/** علامة بادئة تبدأ بها بنود المنتجات (نقطة/شرطة/رقم/إيموجي...). */
// الرقم لا يُعدّ علامة إلا إذا تبعه فاصل ثم مسافة (نمنع "15.6 full hd" من أن تصير بداية بند)
const MARKER_RE =
  /^\s*(?:[•‣⁃∙·▪▫◾◽■□◆◇❖➤▶►→➜✓✔✅⭐✨💠🔶🔷🔹🔸🔺🔻🔴🟢🟡🟠🔵🟣*\-–—]|\d{1,2}(?:[)\-–—]|\.(?!\d))\s+|[①-⑳])\s*/u;

/** سطر «الاسم - السعر» في بند واحد. */
const NAME_PRICE_LINE = new RegExp(`^(.+?)\\s*[-–—:|]\\s*(${NUM_RE_SRC})\\s*(?:ج\\S*|جنيه|egp|le|ك|ألف)?\\s*$`, "i");

const PHONE_LABEL_RE = /^\s*(?:☎|📞|📱|هاتف|تليفون|تلفون|موبايل|جوال|واتس|واتساب|واتس\s?أب|tel|phone|mobile|whatsapp)\s*[:：\-]?\s*(.+)$/i;
const ADDRESS_LABEL_RE = /^\s*(?:📍|🏠|العنوان|عنوان|address)\s*[:：\-]?\s*(.+)$/i;
const NAME_LABEL_RE = /^\s*(?:🏢|🏪|🏬|المورد|اسم\s?المورد|اسم\s?الشركة|الشركة|اسم\s?المتجر|supplier|company|store)\s*[:：\-]?\s*(.+)$/i;
const WEBSITE_RE = /(?:https?:\/\/|www\.)[^\s،,]+/i;
const DOMAIN_RE = /\b[a-z0-9][a-z0-9-]*\.(?:com|net|org|io|eg|co|store|shop)\b/i;
const FACEBOOK_RE = /(?:facebook\.com|fb\.me|fb\.com|m\.facebook\.com)/i;
const FACEBOOK_URL_RE = /(?:https?:\/\/)?(?:www\.|m\.)?(?:facebook|fb)\.(?:com|me)\/[^\s،,]*/i;
const FACEBOOK_WORD_RE = /فيسبوك|فيس\s?بوك/i;

const PHONE_TOKEN_RE = /\+?\d[\d\s\-()]{6,}\d/g;

// ── استخراج بيانات المورد ───────────────────────────────────────────────────

function extractPhones(s: string): string[] {
  const out: string[] = [];
  // نفصل الأرقام المتجاورة (مفصولة بشرطة/فاصلة/خط مائل) حتى لا تُدمج في رمز واحد
  const parts = s.split(/\s*[،,/\n]\s*|\s+[-–—]\s+/);
  for (const part of parts) {
    for (const m of part.match(PHONE_TOKEN_RE) ?? []) {
      const plus = m.trim().startsWith("+");
      const digits = m.replace(/\D/g, "");
      if (digits.length < 8 || digits.length > 15) continue;
      out.push((plus ? "+" : "") + digits);
    }
  }
  return out;
}

function extractUrl(s: string): string | undefined {
  const m = s.match(WEBSITE_RE) ?? s.match(FACEBOOK_RE);
  if (m) return m[0];
  const d = s.match(DOMAIN_RE);
  if (d) return `https://${d[0]}`;
  return undefined;
}

function matchesSupplierPattern(ln: string): boolean {
  return (
    PHONE_LABEL_RE.test(ln) ||
    ADDRESS_LABEL_RE.test(ln) ||
    NAME_LABEL_RE.test(ln) ||
    FACEBOOK_RE.test(ln) ||
    FACEBOOK_WORD_RE.test(ln) ||
    WEBSITE_RE.test(ln)
  );
}

function applySupplierLine(supplier: ParsedSupplierInfo, seen: Set<string>, ln: string): void {
  // الهواتف تُلتقط من أي سطر ترويسة
  for (const p of extractPhones(ln)) {
    if (!seen.has(p)) { seen.add(p); supplier.phones.push(p); }
  }

  if (FACEBOOK_RE.test(ln) || FACEBOOK_WORD_RE.test(ln)) {
    if (!supplier.facebook) {
      supplier.facebook =
        ln.match(FACEBOOK_URL_RE)?.[0] ??
        extractUrl(ln) ??
        ln.replace(/^(?:فيسبوك|فيس\s?بوك)\s*[:：\-]?\s*/i, "").trim();
    }
    return;
  }
  if (WEBSITE_RE.test(ln) || DOMAIN_RE.test(ln)) {
    if (!supplier.website) supplier.website = extractUrl(ln);
    return;
  }
  const addr = ln.match(ADDRESS_LABEL_RE);
  if (addr) { if (!supplier.address) supplier.address = addr[1].trim(); return; }

  const nm = ln.match(NAME_LABEL_RE);
  if (nm) { if (!supplier.name) supplier.name = nm[1].trim(); return; }

  // سطر هاتف موسوم: استُخرجت أرقامه أعلاه، ولا يصلح كاسم مورد
  if (PHONE_LABEL_RE.test(ln)) return;

  // سطر يحمل رقماً فقط بعد إزالة الهواتف → ليس اسماً
  const remainder = ln.replace(PHONE_TOKEN_RE, "").replace(/[:：\-()\s]/g, "");
  if (remainder === "") return;

  if (!supplier.name) supplier.name = ln.replace(MARKER_RE, "").trim();
}

// ── استخراج السعر ───────────────────────────────────────────────────────────

interface PriceInfo {
  main: number | null;
  all: number[];
  range: boolean;
  /** true عند وجود سعر موسوم/ملازم لعملة (أقوى من مجرد رقم داخل الاسم). */
  strong: boolean;
}

function numberCandidates(flat: string): number[] {
  const cleaned = flat
    .replace(/\b\d+(?:\.\d+)?\s?(?:GB|TB|MB|gb|tb|mb)\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:"|″|”|’|بوصة|انش|إنش|inch)\b/gi, " ")
    .replace(/DDR\s?\d/gi, " ");
  const out: number[] = [];
  const re = new RegExp(`(${NUM_RE_SRC})\\s*(ك|ألف|الف|k)?`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned))) {
    const before = cleaned[m.index - 1] ?? "";
    if (/[A-Za-z]/.test(before)) continue; // i5 / G5 / RTX4060
    let v = parsePrice(m[1]);
    if (!Number.isFinite(v)) continue;
    if (m[2] && /ك|ألف|الف|k/i.test(m[2])) v *= 1000;
    if (String(Math.trunc(v)).length < 3) continue; // تجاهل الأرقام القصيرة (موديلات)
    out.push(v);
  }
  return out;
}

const numbersIn = (s: string): Set<number> => {
  const set = new Set<number>();
  for (const m of s.match(/\d[\d.,٬٫]*/g) ?? []) {
    const v = parsePrice(m);
    if (Number.isFinite(v)) set.add(v);
  }
  return set;
};

function extractPriceInfo(flat: string, name: string): PriceInfo {
  const strong: number[] = [];
  const pushStrong = (v: number) => {
    if (Number.isFinite(v) && !strong.includes(v)) strong.push(v);
  };

  // 1) سعر موسوم صراحةً: «السعر: 45000»
  const lm = flat.match(new RegExp(`(?:السعر|سعر|بسعر|price)\\s*[:：]?\\s*(${NUM_RE_SRC})\\s*(ك|ألف|الف|k)?`, "i"));
  if (lm) {
    let v = parsePrice(lm[1]);
    if (lm[2] && /ك|ألف|الف|k/i.test(lm[2])) v *= 1000;
    pushStrong(v);
  }

  // 2) سعر ملازم لعملة: «45000 جنيه» · «45 ك» · «30k»
  const curRe = /(\d[\d.,٬٫]*)\s*(ج\.?م|جنيه|egp|le(?![a-z])|ك(?![a-z])|ألف|الف)/gi;
  let cm: RegExpExecArray | null;
  while ((cm = curRe.exec(flat))) {
    let v = parsePrice(cm[1]);
    if (!Number.isFinite(v)) continue;
    if (/ك|ألف|الف/i.test(cm[2])) v *= 1000;
    pushStrong(v);
  }

  // 3) نطاق سعر: «من 12000 إلى 15000» · «10000-12000 جنيه» · «السعر: 9500 - 10000»
  const explicitRange = flat.match(new RegExp(`(${NUM_RE_SRC})\\s*(?:~|إلى|الى|حتى|لحد)\\s*(${NUM_RE_SRC})`));
  if (explicitRange) {
    const a = parsePrice(explicitRange[1]);
    const b = parsePrice(explicitRange[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 100 && b >= 100) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      return { main: lo, all: [lo, hi], range: true, strong: true };
    }
  }
  const hasPriceContext = !!lm || /(?:ج\.?م|جنيه|egp|le(?![a-z]))/i.test(flat);
  if (hasPriceContext) {
    const dashRe = new RegExp(`(${NUM_RE_SRC})\\s*[-–—]\\s*(${NUM_RE_SRC})`, "g");
    let dm: RegExpExecArray | null;
    while ((dm = dashRe.exec(flat))) {
      const a = parsePrice(dm[1]);
      const b = parsePrice(dm[2]);
      if (Number.isFinite(a) && Number.isFinite(b) && a >= 1000 && b >= 1000) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        return { main: lo, all: [lo, hi], range: true, strong: true };
      }
    }
  }

  if (strong.length > 0) {
    return { main: strong[0], all: strong, range: false, strong: true };
  }

  // 4) أرقام عامة: نستبعد أرقام الموديل الظاهرة في اسم المنتج لتقليل الإنذارات الكاذبة
  let weak = numberCandidates(flat);
  if (name) {
    const inName = numbersIn(name);
    const filtered = weak.filter((v) => !inName.has(v));
    if (filtered.length > 0) weak = filtered;
  }
  if (weak.length === 0) return { main: null, all: [], range: false, strong: false };
  return { main: weak[weak.length - 1], all: weak, range: false, strong: false };
}

// ── استخراج المواصفات والتصنيف والحالة ──────────────────────────────────────

const SPEC_LABELS = {
  cpu: ["المعالج", "معالج", "cpu", "processor"],
  ram: ["الرام", "رام", "ram", "الذاكرة", "ذاكرة"],
  storage: ["التخزين", "تخزين", "storage", "الهارد", "هارد", "القرص", "القرص الصلب"],
  screenSize: ["حجم الشاشة", "الشاشة", "شاشة", "screen", "مقاس"],
  gpu: ["كارت الشاشة", "كرت الشاشة", "كارت الرسوميات", "gpu", "vga", "الجرافيك"],
};

/** «كارت الشاشة» تحتوي كلمة «الشاشة» — نحيّدها قبل قراءة مقاس الشاشة. */
const GPU_SCREEN_LABEL_RE = /(?:كارت|كرت)\s+ال?شاشة\s*[:：]/g;

/** كل التسميات المعروفة — لإيقاف قراءة القيمة عند بداية تسمية تالية. */
const ALL_SPEC_LABELS = [...new Set(Object.values(SPEC_LABELS).flat())];

/** نهاية القيمة: تسمية أخرى، أو تسمية حالة/سعر، أو فاصل، أو نهاية السطر. */
const VALUE_END = `(?=(?:${ALL_SPEC_LABELS.join("|")}|الحالة|السعر|سعر|الماركة|الموديل|اللون|الضمان)\\s*[:：]|[,،|\\n]|$)`;

/**
 * يستخرج قيمة موسومة «التسمية: القيمة».
 * - يُمرَّر النص بفواصل أسطره الأصلية، فلا تتجاوز القيمة نهاية السطر.
 * - وتتوقف عند أول تسمية تالية على السطر نفسه (لصق أسطر بلا فواصل).
 */
function labeledValue(text: string, labels: string[]): string | undefined {
  const m = text.match(new RegExp(`(?:${labels.join("|")})\\s*[:：]\\s*(.+?)${VALUE_END}`, "i"));
  return m ? m[1].trim().replace(/\s{2,}/g, " ").slice(0, 60).trim() : undefined;
}

function extractSpecs(block: string): Pick<ImportItem, "cpu" | "ram" | "storage" | "screenSize" | "gpu"> {
  // القيم الموسومة تُقرأ من النص بفواصل أسطره الأصلية (سطر لكل مواصفة)،
  // أما الأنماط الاحتياطية فتعمل على نسخة مسطّحة من الكتلة.
  const flat = block.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
  const out: Pick<ImportItem, "cpu" | "ram" | "storage" | "screenSize" | "gpu"> = {};

  out.cpu = labeledValue(block, SPEC_LABELS.cpu);
  out.ram = labeledValue(block, SPEC_LABELS.ram);
  out.storage = labeledValue(block, SPEC_LABELS.storage);
  out.screenSize = labeledValue(block.replace(GPU_SCREEN_LABEL_RE, " "), SPEC_LABELS.screenSize);
  out.gpu = labeledValue(block, SPEC_LABELS.gpu);

  if (!out.ram) {
    const m = flat.match(/\b(\d{1,3})\s?GB\s*(DDR\d)\b/i) ?? flat.match(/\b(DDR\d)\s*(\d{1,3})\s?GB\b/i);
    if (m) out.ram = m[0];
  }
  if (!out.storage) {
    const m = flat.match(/\b\d+(?:\.\d+)?\s?(?:GB|TB)\s?(?:NVMe|SSD|HDD|SATA)\b/i)
      ?? flat.match(/\b\d+(?:\.\d+)?\s?TB\b/i);
    if (m) out.storage = m[0];
  }
  if (!out.cpu) {
    const m = flat.match(/\bi[3579][\s-]?\d{0,4}[A-Za-z]{0,3}(?:\s+\d{1,2}\s?(?:th|st|nd|rd|gen))?\b/i)
      ?? flat.match(/\bRyzen\s?\d[\s\w-]{0,10}\b/i)
      ?? flat.match(/\b(?:Celeron|Pentium|Core\s?i\d)\b/i);
    if (m) out.cpu = m[0].trim();
  }
  if (!out.screenSize) {
    const m = flat.match(/\b\d{1,2}(?:\.\d)?\s*(?:"|″|بوصة|انش|إنش|inch)\b/i);
    if (m) out.screenSize = m[0];
  }
  if (!out.gpu) {
    const m = flat.match(/\b(?:RTX|GTX|RX|Radeon|GeForce|Quadro|Iris(?:\s?Xe)?|UHD|Vega)\s?\d{0,4}(?:\s?(?:Ti|Super))?\b/i);
    if (m) out.gpu = m[0].trim();
  }
  return out;
}

function detectCondition(flat: string): ProductCondition | undefined {
  if (/مستعمل|مستعملة|استعمال|used/i.test(flat)) return "used";
  if (/مستورد|وارد|imported/i.test(flat)) return "imported";
  if (/جديد|جديدة|زيرو|new|sealed/i.test(flat)) return "new";
  return undefined;
}

const CATEGORY_RULES: [RegExp, ProductCategory][] = [
  [/لابتوب|لاب\s?توب|نوت\s?بوك|notebook|laptop|ماك\s?بوك|macbook|الترابوك|ultrabook/i, "laptop"],
  [/تابلت|تاب|tablet|آيباد|ايباد|ipad|galaxy\s?tab/i, "tablet"],
  [/طابعة|طابعه|printer|برنتر|laserjet|inkjet|ماكينة\s?تصوير/i, "printer"],
  [/شاشة|شاشه|monitor|مونيتور|سكرين/i, "monitor"],
  [/راوتر|router|سويتش|switch|اكسس\s?بوينت|access\s?point|مودم|modem|شبكات|واي\s?فاي|wifi/i, "networking"],
  [/ديسك\s?توب|ديسكتوب|كمبيوتر|مكتبي|تجميعة|desktop|workstation|وحدة\s?مركزية/i, "desktop"],
  [/هارد|هاردسك|فلاشة|فلاش\s?ميموري|كارت\s?ميموري|\busb\b|memory\s?card|\bssd\b|\bhdd\b|external\s?drive/i, "storage"],
  [/ماوس|كيبورد|لوحة\s?مفاتيح|هيدفون|سماعة|سبيكر|كابل|شاحن|حقيبة|mouse|keyboard|headphone|charger|cable|speaker/i, "accessory"],
];

function detectCategory(name: string): ProductCategory | undefined {
  for (const [re, cat] of CATEGORY_RULES) if (re.test(name)) return cat;
  return undefined;
}

// ── استخراج الاسم ───────────────────────────────────────────────────────────

const NAME_SPEC_CUT_RE = /\s+(?=(?:\d+(?:\.\d+)?\s?(?:GB|TB|MB)\b)|(?:DDR\s?\d)|(?:i[3579][\s-]?\d)|(?:\d+(?:\.\d+)?\s*(?:"|″|بوصة|انش|إنش)))/i;

function extractName(block: string, flat: string): string {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  let name = lines[0] ?? flat;

  const m = name.match(NAME_PRICE_LINE);
  if (m) name = m[1];

  // إزالة الاسم من أي ذيل سعر ملتصق
  name = name.replace(new RegExp(`\\s*[-–—:|]?\\s*(?:السعر|سعر)\\s*[:：]?\\s*${NUM_RE_SRC}\\s*.*$`, "i"), "");
  name = name.replace(new RegExp(`\\s*[-–—:|]\\s*${NUM_RE_SRC}\\s*(?:ج\\.?م|جنيه|egp|le|ك|ألف|الف)?\\s*$`, "i"), "");

  // قصّ المواصفات المتصلة بالاسم في البند أحادي السطر
  if (lines.length === 1) {
    const parts = name.split(NAME_SPEC_CUT_RE);
    if (parts[0] && parts[0].trim().length >= 2) name = parts[0];
  }

  return name.replace(MARKER_RE, "").replace(/^[\s\-–—:|*]+|[\s\-–—:|*]+$/g, "").trim();
}

// ── كلمات نوع المنتج العربية (للحذف من بداية الاسم بعد كشف التصنيف) ──────────

const TYPE_WORD_RE =
  /^(لابتوب|لاب\s+توب|تابلت|شاشة|ديسكتوب|ديسك\s+توب|كمبيوتر\s+مكتبي|كمبيوتر|راوتر|طابعة|ماوس|كيبورد|سماعة|ميكروفون|كاميرا|بروجيكتور|اكسسوار)\s+/iu;

// ── تقسيم الرسالة إلى كتل ───────────────────────────────────────────────────

const isSingleItemLine = (l: string) => NAME_PRICE_LINE.test(l);

/** سطر يبدو بداية بند منتج (يحمل سعراً مع الاسم أو تسمية سعر) — لا يشمل أسطر بيانات المورد. */
const isItemLikeLine = (l: string): boolean => {
  if (matchesSupplierPattern(l)) return false;
  if (/(?:السعر|سعر)\s*[:：]/i.test(l)) return true;
  const m = l.match(NAME_PRICE_LINE);
  return !!m && m[2].replace(/\D/g, "").length < 8; // ليس رقم هاتف
};

function splitBlocks(rawLines: string[], bodyStart: number, useMarkers: boolean): string[] {
  const blocks: string[] = [];

  if (useMarkers) {
    let cur: string[] | null = null;
    for (let i = bodyStart; i < rawLines.length; i++) {
      const ln = rawLines[i];
      if (!ln.trim()) continue;
      if (MARKER_RE.test(ln)) {
        if (cur) blocks.push(cur.join("\n"));
        cur = [ln.replace(MARKER_RE, "").trim()];
      } else if (cur) {
        cur.push(ln.trim());
      }
    }
    if (cur) blocks.push(cur.join("\n"));
    return blocks;
  }

  const paras: string[][] = [];
  let cur: string[] = [];
  for (let i = bodyStart; i < rawLines.length; i++) {
    const ln = rawLines[i];
    if (!ln.trim()) { if (cur.length) { paras.push(cur); cur = []; } }
    else cur.push(ln.trim());
  }
  if (cur.length) paras.push(cur);

  for (const p of paras) {
    if (p.length > 1 && p.every(isSingleItemLine)) for (const l of p) blocks.push(l);
    else blocks.push(p.join("\n"));
  }
  return blocks;
}

// ── تحليل كتلة واحدة إلى صف ─────────────────────────────────────────────────

function parseBlock(block: string): ParsedRow {
  // استخراج سطر "ملاحظات: ..." (ما بعد النقطتين حتى نهاية السطر) وإزالته من الكتلة
  // حتى لا يُعامَل كمواصفة غير معروفة ولا يُلتقطه استخراج السعر/الاسم.
  const notesMatch = block.match(/^[ \t]*(?:ملاحظات|ملاحظة)\s*[:：]\s*(.+)$/mu);
  const notes = notesMatch ? notesMatch[1].trim() : undefined;
  const blockNoNotes = block.replace(/^[ \t]*(?:ملاحظات|ملاحظة)\s*[:：].*$/gmu, "");

  const flat = blockNoNotes.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
  const flags: ParseFlag[] = [];

  let name = extractName(blockNoNotes, flat);
  const pi = extractPriceInfo(flat, name);
  let altPrices: number[] | undefined;

  if (pi.range) {
    flags.push("priceRange");
    altPrices = pi.all.slice(1);
  } else if (pi.main !== null && pi.all.length >= 2) {
    const mx = Math.max(...pi.all);
    const mn = Math.min(...pi.all);
    if (pi.strong || (mn > 0 && mx / mn <= 10)) {
      const alts = pi.all.filter((v) => v !== pi.main);
      if (alts.length) {
        flags.push("multiPrice");
        altPrices = alts;
      }
    }
  }
  if (pi.main === null) flags.push("noPrice");

  // السعر الصريح 0 (الذكاء الاصطناعي كتب «السعر: 0») → noPrice
  if (pi.main === 0) {
    if (!flags.includes("noPrice")) flags.push("noPrice");
  }

  if (name.length < 3) flags.push("shortName");

  // كشف التصنيف أولاً، ثم حذف كلمة النوع من بداية الاسم إن وُجدت
  const category = detectCategory(name);
  if (category) {
    const stripped = name.replace(TYPE_WORD_RE, "").trim();
    if (stripped.length > 0) name = stripped;
  }

  // shortPrice: price > 0 && price < 1000 فقط
  const price = pi.main ?? 0;
  if (price > 0 && price < 1000) {
    flags.push("shortPrice");
  }

  const item: ParsedRow = {
    name,
    price,
    ...extractSpecs(blockNoNotes),
    flags,
    // selected = true فقط عند غياب أي علامة
    selected: flags.length === 0,
  };
  if (altPrices && altPrices.length) item.altPrices = altPrices;
  if (notes) item.notes = notes;
  // الاحتفاظ بالنص الأصلي لهذا المنتج (الكتلة الخام من رسالة المورد)
  item.rawText = block.trim();

  const condition = detectCondition(flat);
  if (condition) item.condition = condition;
  if (category) item.category = category;

  return normalizeProductFields(item) as ParsedRow;
}

// ── الدالة العامة ───────────────────────────────────────────────────────────

/**
 * يحلّل رسالة مورد كاملة إلى { supplier, items }.
 * - تُستخرج بيانات المورد من ترويسة الرسالة (قبل أول بند).
 * - تُقسَّم بقية الرسالة إلى بنود بالعلامة البادئة، أو بالفقرات عند غيابها.
 * - تُوسم كل صف بالعلامات (أسعار متعددة، بلا سعر، ...) ويبدأ مُحدَّداً للحفظ
 *   باستثناء الصفوف بلا سعر.
 */
export function parseSupplierMessage(text: string): ParsedMessage {
  const src = (text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .replace(/[ \t]+\n/g, "\n");

  const rawLines = src.split("\n");
  const supplier: ParsedSupplierInfo = { phones: [] };
  const seenPhones = new Set<string>();

  // أول سطر بند (يبدأ بعلامة بادئة)
  let firstItem = -1;
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i].trim() && MARKER_RE.test(rawLines[i])) { firstItem = i; break; }
  }

  // في غياب العلامات: أول سطر يبدو بند منتج («اسم - سعر» أو تسمية سعر)
  let firstItemLike = -1;
  if (firstItem < 0) {
    for (let i = 0; i < rawLines.length; i++) {
      const ln = rawLines[i].trim();
      if (ln && isItemLikeLine(ln)) { firstItemLike = i; break; }
    }
  }

  // في غياب العلامات: حدّ منطقة الترويسة = بداية فقرة أول بند منتج
  let headerEnd = -1;
  if (firstItem < 0 && firstItemLike >= 0) {
    let s = firstItemLike;
    while (s > 0 && rawLines[s - 1].trim()) s--;
    if (s === 0) {
      // بلا فواصل أسطر: نعتبر الأسطر الأولى بيانات مورد ما دامت تطابق أنماطها
      const head0 = rawLines[0].trim();
      if (/\p{L}/u.test(head0) && !matchesSupplierPattern(head0) && !isItemLikeLine(head0)) {
        let k = 1;
        while (k < firstItemLike && rawLines[k].trim() && matchesSupplierPattern(rawLines[k].trim())) k++;
        if (k > 1) s = k;
      }
    }
    headerEnd = s;
  }

  // ── بيانات المورد ──
  if (firstItem > 0) {
    for (let i = 0; i < firstItem; i++) {
      const ln = rawLines[i].trim();
      if (ln) applySupplierLine(supplier, seenPhones, ln);
    }
  } else if (firstItem < 0) {
    // بلا علامات: اسم المورد = أول سطر ذي حروف، بشرط أن تليه بيانات مورد واضحة
    // (هاتف/عنوان/رابط)؛ ثم نلتقط بقية أسطر بيانات المورد.
    const limit = headerEnd >= 0 ? headerEnd : rawLines.length;
    const firstNonEmpty = rawLines.findIndex((l) => l.trim());
    if (firstNonEmpty >= 0) {
      const head = rawLines[firstNonEmpty].trim();
      const hasInfo = rawLines
        .slice(firstNonEmpty + 1, limit)
        .some((l) => l.trim() && matchesSupplierPattern(l.trim()));
      if (hasInfo && /\p{L}/u.test(head) && !isItemLikeLine(head)) {
        supplier.name = head.replace(MARKER_RE, "").trim();
      }
    }
    for (let i = 0; i < rawLines.length; i++) {
      const ln = rawLines[i].trim();
      if (ln && matchesSupplierPattern(ln)) applySupplierLine(supplier, seenPhones, ln);
    }
  }

  // هل نستخدم العلامة البادئة لتقسيم البنود؟
  let markerCount = 0;
  for (let i = Math.max(firstItem, 0); i < rawLines.length; i++) {
    if (rawLines[i].trim() && MARKER_RE.test(rawLines[i])) markerCount++;
  }
  const useMarkers = markerCount >= 2;

  const bodyStart = firstItem >= 0 ? firstItem : (headerEnd >= 0 ? headerEnd : 0);
  const blocks = splitBlocks(rawLines, bodyStart, useMarkers);

  const items: ParsedRow[] = [];
  const seenKeys = new Set<string>();

  for (const block of blocks) {
    if (!block.trim()) continue;

    // استبعد الكتل التي ليس فيها سعر وليس فيها أي مواصفة (أسطر الترويسة)
    const blockFlat = block.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
    const hasPrice =
      /(?:السعر|سعر|بسعر|price)\s*[:：]/i.test(blockFlat) ||
      /\d[\d.,٬٫]*\s*(?:ج\.?م|جنيه|egp)/i.test(blockFlat);
    const hasSpec =
      /(?:المعالج|معالج|cpu|processor|الرام|رام|ram|التخزين|تخزين|storage|الهارد|هارد|الشاشة|شاشة|screen|كارت\s*الشاشة|كرت\s*الشاشة|gpu|vga)\s*[:：]/i.test(blockFlat) ||
      /\b\d{1,3}\s?GB\s*(?:DDR\d|SSD|HDD|NVMe)\b/i.test(blockFlat) ||
      /\bi[3579][\s-]?\d{0,4}[A-Za-z]{0,3}\b/i.test(blockFlat);
    if (!hasPrice && !hasSpec) continue;

    const row = parseBlock(block);

    // منع التكرار داخل الرسالة نفسها
    const key = row.name.trim().replace(/\s+/g, " ").toLowerCase();
    if (key && seenKeys.has(key)) {
      if (!row.flags.includes("duplicate")) row.flags.push("duplicate");
      row.selected = false;
    }
    if (key) seenKeys.add(key);

    // selected = true فقط للصفوف بلا علامات
    if (row.flags.length > 0) row.selected = false;

    items.push(row);
  }

  // تجميع الصفوف ذات الاسم الأساسي نفسه (النص قبل " — " بحروف صغيرة): إن تعدّدت
  // وتطابقت قيم (cpu/ram/storage/screenSize/gpu) في كل صفوفها فأضِف لكل منها علامة
  // sameSpecs واجعلها غير محددة افتراضياً (مواصفات متطابقة بين خيارات — تحتاج تمييزاً).
  const sameBaseGroups = new Map<string, ParsedRow[]>();
  for (const row of items) {
    const base = (row.name.split(/\s+[—–]\s+/)[0] || row.name).replace(/\s+/g, " ").trim().toLowerCase();
    const g = sameBaseGroups.get(base) ?? [];
    g.push(row);
    sameBaseGroups.set(base, g);
  }
  for (const g of sameBaseGroups.values()) {
    if (g.length <= 1) continue;
    const first = g[0];
    const specsIdentical = g.every((r) =>
      (r.cpu ?? "") === (first.cpu ?? "") &&
      (r.ram ?? "") === (first.ram ?? "") &&
      (r.storage ?? "") === (first.storage ?? "") &&
      (r.screenSize ?? "") === (first.screenSize ?? "") &&
      (r.gpu ?? "") === (first.gpu ?? "")
    );
    if (!specsIdentical) continue;
    for (const r of g) {
      if (!r.flags.includes("sameSpecs")) r.flags.push("sameSpecs");
      r.selected = false;
    }
  }

  return { supplier, items };
}
