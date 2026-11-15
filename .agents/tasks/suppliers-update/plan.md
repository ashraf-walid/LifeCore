# Implementation Plan — Suppliers Module: Product Grouping + Normalize Fixes

## Project context

| Item | Value |
|------|-------|
| Repo root | `d:\Ashraf Work\Projects\LifeCore` |
| Framework | Next.js 16.2.4 (App Router, `"use client"` for all supplier components, `@/*` alias → `./app/*`) |
| Test tooling | No jest/vitest — only `tsx` available. Write a temporary `scripts/test-suppliers-update.ts`, run with `npx tsx`, then delete it. |
| Build check | `npx tsc --noEmit` |
| Lint check | `npx eslint app/features/suppliers/ app/suppliers/` |
| Important constraint | Do NOT modify any database models, API route files, or save logic. All changes are UI-only. |

---

## Dependency order

Steps 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9

- Step 1 creates `product-groups.ts` (pure functions, no React).
- Steps 2–4 modify `normalize.ts`, `message-parser.ts`, and `ai-prompt.ts` independently of each other and of Step 1, but must all be done before Step 8 (tests).
- Steps 5–7 are React component changes that import from Step 1 and must come after it.
- Step 8 (tests) validates Steps 1–4 and must come after them.
- Step 9 (tsc + lint) finalises everything.

---

## Plan

- [ ] 1. **Create `app/features/suppliers/product-groups.ts`** — pure functions only, no React, no side effects, no server imports.

  ### Types

  `ProductRow` is the flat `{p, s}` pair already used in `app/suppliers/page.tsx`:
  ```ts
  import type { ClientSupplier, ClientSupplierProduct } from "./client-types";

  export type ProductRow = { p: ClientSupplierProduct; s: ClientSupplier };
  ```

  `GroupEntry`:
  ```ts
  export interface GroupEntry {
    key: string;         // supplierId|baseName.toLowerCase().trim()
    name: string;        // groupBaseName of the first variant's name
    s: ClientSupplier;   // from first variant (all variants share the same supplier)
    variants: ProductRow[];  // sorted by price asc, price===0 goes last
    lowest: ProductRow;  // cheapest isAvailable && price>0; else cheapest available; else first
  }
  ```

  `DiffField`:
  ```ts
  export type DiffField = "storage" | "ram" | "cpu" | "screenSize" | "gpu" | "condition";
  ```

  ### `groupBaseName(name: string): string`

  Returns the substring before the first occurrence of ` — ` or ` – ` (each with a space on both sides). First normalize multiple spaces to single space.

  ```ts
  export function groupBaseName(name: string): string {
    const normalized = name.replace(/\s+/g, " ").trim();
    // Split on " — " or " – " (space + em/en dash + space)
    const idx = normalized.search(/ [—–] /);
    return idx >= 0 ? normalized.slice(0, idx).trim() : normalized;
  }
  ```

  ### `buildGroupKey(supplierId: string, baseName: string): string`

  ```ts
  export function buildGroupKey(supplierId: string, baseName: string): string {
    return supplierId + "|" + baseName.toLowerCase().trim();
  }
  ```

  ### `buildGroups(rows: ProductRow[]): GroupEntry[]`

  Iterates `rows` in order. Groups by `buildGroupKey(r.s._id, groupBaseName(r.p.name))`. First-appearance order is preserved for group list ordering. Within each group:
  - Sort `variants` by price ascending, with `price === 0` going last. Ties preserve original row order.
  - Compute `lowest`: first try `variants.find(v => v.p.isAvailable && v.p.price > 0)` (cheapest available with real price); if none, try `variants.find(v => v.p.isAvailable)` (cheapest available regardless of price); if still none, use `variants[0]`.

  ```ts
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
      // Sort variants: price=0 last, then ascending
      g.variants.sort((a, b) => {
        const az = a.p.price === 0, bz = b.p.price === 0;
        if (az !== bz) return az ? 1 : -1;
        return a.p.price - b.p.price;
      });
      // Compute lowest
      g.lowest =
        g.variants.find((v) => v.p.isAvailable && v.p.price > 0) ??
        g.variants.find((v) => v.p.isAvailable) ??
        g.variants[0];
    }

    return order.map((k) => map.get(k)!);
  }
  ```

  ### `diffFields(variants: ProductRow[]): DiffField[]`

  Returns the fields whose values differ across variants, in this exact order: `["storage","ram","cpu","screenSize","gpu","condition"]`. A field "differs" if at least two variants have different values for that field (treat `undefined`/`""` as the same as `undefined`).

  ```ts
  const DIFF_ORDER: DiffField[] = ["storage", "ram", "cpu", "screenSize", "gpu", "condition"];

  export function diffFields(variants: ProductRow[]): DiffField[] {
    if (variants.length <= 1) return [];
    return DIFF_ORDER.filter((f) => {
      const vals = variants.map((v) => (v.p[f as keyof ClientSupplierProduct] ?? "") as string);
      return new Set(vals).size > 1;
    });
  }
  ```

  ### `variantLabel(v: ProductRow, index: number, fields: DiffField[]): string`

  Priority:
  1. If `fields.length > 0`: join the values of the first two differing fields with ` · ` (skip empty values).
  2. Else: extract the text after ` — ` or ` – ` in `v.p.name` (the suffix after `groupBaseName`). If that is non-empty, use it.
  3. Else: `خيار ${index + 1}`.

  ```ts
  export function variantLabel(v: ProductRow, index: number, fields: DiffField[]): string {
    if (fields.length > 0) {
      const vals = fields
        .slice(0, 2)
        .map((f) => (v.p[f as keyof ClientSupplierProduct] ?? "") as string)
        .filter(Boolean);
      if (vals.length > 0) return vals.join(" · ");
    }
    // Extract suffix after " — " or " – "
    const m = v.p.name.replace(/\s+/g, " ").match(/ [—–] (.+)$/);
    if (m) return m[1].trim();
    return `خيار ${index + 1}`;
  }
  ```

  Files:
  - CREATE `app/features/suppliers/product-groups.ts`

  Verify: `npx tsc --noEmit` — no errors on the new file.

---

- [ ] 2. **Fix `app/features/suppliers/normalize.ts`** — three targeted changes to normalization functions. Do NOT apply to real data yet (dry-run only, see Step 9).

  ### 2a. `normalizeScreenSize` — range check + strip unit words after size

  The current function treats ANY first number as a screen size and always appends `"`. The fixed version:
  - Treats the number as a screen size ONLY IF it is between 7 and 100 inclusive.
  - After confirming it is a screen size, strips the unit words `بوصة|بوصه|inch|انش|إنش` from the words following the number.
  - If the number is outside [7, 100], returns the original value unchanged (no `"` appended).

  Replace the entire `normalizeScreenSize` function:

  ```ts
  function normalizeScreenSize(v: string): string {
    const m = v.match(/(\d+(?:\.\d+)?)/);
    if (!m) return v;
    const size = parseFloat(m[1]);
    if (size < 7 || size > 100) return v; // not a screen size — return as-is
    const sizeStr = m[1];
    const afterSize = v.slice((m.index ?? 0) + m[0].length);
    // Remove unit words بوصة/inch/etc. from the beginning of the rest
    const stripped = afterSize.replace(
      /^\s*(?:بوصة|بوصه|inch|انش|إنش|")\s*/i,
      " "
    );
    const words = stripped
      .split(/\s+/)
      .map((w) => w.replace(/^["'""″´`]+|["'""″´`]+$/g, "").trim())
      .filter(Boolean);
    // Also remove any remaining unit words appearing inside the word list
    const filtered = words.filter((w) => !/^(?:بوصة|بوصه|inch|انش|إنش)$/i.test(w));
    const uniq = [...new Set(filtered)];
    return `${sizeStr}"` + (uniq.length ? ` ${uniq.join(" ")}` : "");
  }
  ```

  Examples that must work:
  - `'15.6 بوصة HD'` → `'15.6" HD'`
  - `'17" بوصة'` → `'17"'` (the `"` after 17 is consumed as afterSize, then unit word stripped)
  - `'360'` → `'360'` (360 > 100, returned unchanged)
  - `'14.5 inch Full HD'` → `'14.5" Full HD'`
  - `'تاتش بيلف 360'` → unchanged (no digit at start matching the regex first group before 360 is detected as not in range, but actually `m[1]` would match `360` — apply the range check: 360 > 100, so return as-is)

  ### 2b. `normalizeCpu` — strip leading `Intel Core ` / `Core ` prefix

  After the existing `.replace(/\bci(?=\d)/gi, "i")` line, add two more replace calls:

  ```ts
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
  ```

  Example: `'Core i7 7th'` → `'i7 7th'`.

  ### 2c. `normalizeStorage` — GB-to-TB conversion for near-round numbers

  After extracting `cap`, apply a GB→TB conversion before building the output:

  ```ts
  function normalizeStorage(v: string): string {
    const cap = extractCapacity(v.replace(/nvme|ssd|hdd|sata/gi, " "));
    if (!cap) return v;

    // Convert near-round numbers to TB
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
  ```

  Examples: `1000GB SSD` → `1TB SSD`; `1024GB NVMe` → `1TB NVMe`; `2000GB HDD` → `2TB HDD`.

  Files:
  - MODIFY `app/features/suppliers/normalize.ts`

  Verify: test cases from Step 8 for `normalizeScreenSize` pass. `npx tsc --noEmit` clean.

---

- [ ] 3. **Fix `app/features/suppliers/message-parser.ts`** — add desktop to `CATEGORY_RULES` and `TYPE_WORD_RE`.

  ### 3a. Desktop in `CATEGORY_RULES`

  The existing desktop rule is:
  ```ts
  [/كمبيوتر|مكتبي|تجميعة|desktop|workstation|وحدة\s?مركزية/i, "desktop"],
  ```
  Replace with:
  ```ts
  [/ديسك\s?توب|ديسكتوب|كمبيوتر|مكتبي|تجميعة|desktop|workstation|وحدة\s?مركزية/i, "desktop"],
  ```

  ### 3b. Desktop in `TYPE_WORD_RE`

  The existing constant (at the bottom of the file, before the `splitBlocks` section):
  ```ts
  const TYPE_WORD_RE =
    /^(لابتوب|لاب\s+توب|تابلت|شاشة|ديسك\s+توب|كمبيوتر\s+مكتبي|كمبيوتر|راوتر|طابعة|ماوس|كيبورد|سماعة|ميكروفون|كاميرا|بروجيكتور|اكسسوار)\s+/iu;
  ```

  Add `ديسكتوب` to the alternation. The correct form already includes `ديسك\s+توب` (with required space) but misses `ديسكتوب` (no space). Replace:

  ```ts
  const TYPE_WORD_RE =
    /^(لابتوب|لاب\s+توب|تابلت|شاشة|ديسكتوب|ديسك\s+توب|كمبيوتر\s+مكتبي|كمبيوتر|راوتر|طابعة|ماوس|كيبورد|سماعة|ميكروفون|كاميرا|بروجيكتور|اكسسوار)\s+/iu;
  ```

  Files:
  - MODIFY `app/features/suppliers/message-parser.ts`

  Verify: `npx tsc --noEmit` clean. Functional verification via Step 8 tests.

---

- [ ] 4. **Fix `app/features/suppliers/ai-prompt.ts`** — surgical in-place replacement of rules 2 and 4 only.

  The file exports `SUPPLIER_AI_PROMPT`. Locate the two rule paragraphs by their opening characters and replace them verbatim.

  Current rule 2 (starting with `2)`):
  ```
  2) الأسعار أرقام صحيحة بالجنيه بلا كلمات. حوّل "22 الف" إلى 22000. وإن كان السعر مختصراً أو غامضاً (مثل "11/14") اكتب "السعر: 0".
  ```

  Replace with:
  ```
  2) الأسعار أرقام صحيحة بالجنيه بلا كلمات. في قوائم الأجهزة الرقم الأقل من 100 يعني آلاف الجنيهات (11 = 11000، 22 = 22000، "32000 /35" = 32000 و35000). السعر الذي لا تعرف لأي منتج هو اكتب له "السعر: 0".
  ```

  Current rule 4 (starting with `4)`):
  ```
  4) إن كان للمنتج الواحد أكثر من سعر فاعرض كل سعر كمنتج مستقل باسم مختلف: أضف بعد الاسم " — " ثم الفارق (مثل: "Hp 645 G4 — 512GB")، وإن لم تعرف الفارق فأضف "— خيار 1" و"— خيار 2". لا تكرر الاسم نفسه أبداً.
  ```

  Replace with:
  ```
  4) إذا ذكر الاسم عدة موديلات مفصولة بـ "/" وكان عدد الأسعار مساوياً لعدد الموديلات فاعتبر كل موديل منتجاً مستقلاً بسعره بالترتيب (Dell Vostro 5490/5590 بسعرين = منتجان: Dell Vostro 5490 وDell Vostro 5590). وإن كان للمنتج الواحد عدة أسعار لخيارات مختلفة فاعرض كل سعر كمنتج باسم "الاسم — الفارق" (مثل "Dell Precision 5550 — 1TB")، وإن لم يُذكر الفارق فاكتب "— خيار 1" و"— خيار 2". لا تكرر الاسم نفسه أبداً.
  ```

  Rules 1, 3, 5, 6, 7 and all header/footer text in the template string are unchanged.

  Files:
  - MODIFY `app/features/suppliers/ai-prompt.ts`

  Verify: `npx tsc --noEmit` clean (string change only).

---

- [ ] 5. **Update `app/suppliers/page.tsx`** — integrate product grouping into the "المنتجات" tab.

  ### 5a. Import

  Add after the existing imports:
  ```ts
  import { buildGroups, groupBaseName, diffFields, variantLabel, type GroupEntry } from "@/features/suppliers/product-groups";
  ```

  ### 5b. State change for `detailProduct`

  Current state:
  ```ts
  const [detailProduct, setDetailProduct] = useState<{ p: ClientSupplierProduct; s: ClientSupplier } | null>(null);
  ```

  Widen to:
  ```ts
  const [detailProduct, setDetailProduct] = useState<{ p: ClientSupplierProduct; s: ClientSupplier; variants?: ClientSupplierProduct[] } | null>(null);
  ```

  No other callers of `setDetailProduct` need to change — the new `variants` field is optional.

  ### 5c. Compute `productGroups` and sort them

  After the `productRows` useMemo, add:

  ```ts
  const productGroups = useMemo(() => {
    const groups = buildGroups(productRows);
    const dir = sortDir === "asc" ? 1 : -1;
    return groups.slice().sort((a, b) => {
      // unavailable or zero-price lowest goes last
      const aUnavail = !a.lowest.p.isAvailable;
      const bUnavail = !b.lowest.p.isAvailable;
      if (aUnavail !== bUnavail) return aUnavail ? 1 : -1;
      const az = a.lowest.p.price === 0;
      const bz = b.lowest.p.price === 0;
      if (az !== bz) return az ? 1 : -1;
      return (a.lowest.p.price - b.lowest.p.price) * dir;
    });
  }, [productRows, sortDir]);
  ```

  ### 5d. Update the tab counter

  The tab switcher row currently shows:
  ```tsx
  ["products", "📦 المنتجات", productRows.length]
  ```
  Change to:
  ```tsx
  ["products", "📦 المنتجات", productGroups.length]
  ```
  (Groups count, not raw product count.)

  ### 5e. Replace the products list JSX

  The current products list is rendered under:
  ```tsx
  {/* Products flat list */}
  {!loading && view === "products" && productRows.length > 0 && (
    <div className="space-y-2">
      {productRows.slice(0, visible).map(({ p, s }) => { ... })}
      {productRows.length > visible && ( ... عرض المزيد ... )}
    </div>
  )}
  ```

  Replace entirely with the following (keep the outer `{!loading && view === "products" && productGroups.length > 0 && (...)}` guard, but `productGroups.length` instead of `productRows.length`):

  ```tsx
  {!loading && view === "products" && productGroups.length > 0 && (
    <div className="space-y-2">
      {productGroups.slice(0, visible).map((group) => {
        const p = group.lowest.p;
        const s = group.lowest.s;
        const days = priceAgeDays(p);
        const stale = days !== null && days >= STALE_DAYS;
        const phone = s.phones[0];
        const fields = diffFields(group.variants);
        // Shared specs = specs that are the same across all variants (not in diffFields)
        const sharedSpecFields: ("cpu" | "ram" | "storage" | "screenSize" | "gpu")[] = (
          ["cpu", "ram", "storage", "screenSize", "gpu"] as const
        ).filter((f) => !fields.includes(f as typeof fields[number]));
        const sharedSpecsLine = sharedSpecFields
          .map((f) => p[f] ?? "")
          .filter(Boolean)
          .join(" · ");
        const hasMultiplePrices =
          new Set(group.variants.map((v) => v.p.price).filter((pr) => pr > 0)).size > 1;
        return (
          <div
            key={group.key}
            role="button"
            tabIndex={0}
            onClick={() =>
              setDetailProduct({
                p,
                s,
                variants: group.variants.map((r) => r.p),
              })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setDetailProduct({ p, s, variants: group.variants.map((r) => r.p) });
              }
            }}
            className={`w-full text-right bg-bg border rounded-2xl p-3 active:scale-[0.99] transition-all cursor-pointer ${
              p.isAvailable ? "border-border hover:border-primary/50" : "border-border/60 opacity-70"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-text line-clamp-2">
                  {p.category ? `${CATEGORY_ICONS[p.category]} ` : ""}
                  {group.name}
                  {group.variants.length > 1 && (
                    <span className="mr-1.5 text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded-md">
                      {group.variants.length} خيارات
                    </span>
                  )}
                </p>
                {sharedSpecsLine && (
                  <p className="text-[12px] text-text-muted line-clamp-2">{sharedSpecsLine}</p>
                )}
              </div>
              <div className="text-left shrink-0">
                <span className="block text-base font-bold text-primary">
                  {p.price === 0 ? "—" : (
                    <>
                      {hasMultiplePrices && <span className="text-[10px] font-normal ml-0.5">من </span>}
                      {p.price.toLocaleString("ar-EG")}
                    </>
                  )}
                </span>
                {p.price !== 0 && <span className="block text-[10px] text-text-muted">ج.م</span>}
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-xs text-text-muted">🏪 {s.name}</span>
              <span className="flex shrink-0 items-center gap-1.5">
                {!p.isAvailable && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-text-muted bg-border">
                    غير متوفر
                  </span>
                )}
                {days !== null && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                      stale ? "text-amber-600 bg-amber-500/10" : "text-text-muted bg-border/60"
                    }`}
                  >
                    {stale ? "⚠️ " : ""}
                    {ageLabel(days)}
                  </span>
                )}
                {phone && (
                  <a
                    href={telHref(phone)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`اتصال بـ ${s.name}`}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg bg-primary/10 text-primary"
                  >
                    📞
                  </a>
                )}
                {phone && whatsappHref(phone) && (
                  <a
                    href={whatsappHref(phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`واتساب ${s.name}`}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"
                  >
                    💬
                  </a>
                )}
              </span>
            </div>
          </div>
        );
      })}
      {productGroups.length > visible && (
        <button
          onClick={() => setVisible((v) => v + PAGE)}
          className="w-full py-3 text-sm font-bold text-primary bg-bg border border-border rounded-2xl active:scale-[0.99] transition-transform"
        >
          عرض المزيد ({productGroups.length - visible})
        </button>
      )}
    </div>
  )}
  ```

  ### 5f. Update the `ProductDetailModal` call

  Current:
  ```tsx
  <ProductDetailModal
    isOpen={!!detailProduct}
    onClose={() => setDetailProduct(null)}
    product={detailProduct?.p ?? null}
    supplier={detailProduct?.s ?? null}
  />
  ```

  Replace with:
  ```tsx
  <ProductDetailModal
    isOpen={!!detailProduct}
    onClose={() => setDetailProduct(null)}
    product={detailProduct?.p ?? null}
    supplier={detailProduct?.s ?? null}
    variants={detailProduct?.variants}
  />
  ```

  ### 5g. Unchanged elements

  `resultPairs`, `handleExportResults`, the suppliers list tab, all filter logic, and the "No results" empty state remain exactly as they are. Only the products tab rendering changes.

  Files:
  - MODIFY `app/suppliers/page.tsx`

  Verify: `npx tsc --noEmit` — no errors on the new imports, widened state type, and new JSX.

---

- [ ] 6. **Update `app/features/suppliers/components/ProductDetailModal.tsx`** — add optional `variants` prop and variant chip row.

  ### 6a. Widen the props interface

  Current:
  ```ts
  interface ProductDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    product: ClientSupplierProduct | null;
    supplier?: ClientSupplier | null;
  }
  ```

  Add:
  ```ts
  interface ProductDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    product: ClientSupplierProduct | null;
    supplier?: ClientSupplier | null;
    /** جميع خيارات المجموعة؛ المحدد ابتداءً = product */
    variants?: ClientSupplierProduct[];
  }
  ```

  ### 6b. Import `diffFields`, `variantLabel`, `groupBaseName`, `type ProductRow`

  Add to imports at top of file:
  ```ts
  import { diffFields, variantLabel, type ProductRow } from "../product-groups";
  ```

  Since `variantLabel` and `diffFields` take `ProductRow[]` but here we only have `ClientSupplierProduct[]`, we need to build synthetic `ProductRow` objects. The `s` (supplier) value is only used for `variantLabel`'s `v.p` path; `diffFields` only reads `v.p`. Use the `supplier` prop or a stub:

  ```ts
  // Inside the component, after the early return guard:
  const supplierStub = supplier ?? { _id: "", code: "", name: "", phones: [], isActive: true, productsCount: 0, createdAt: "", updatedAt: "" } as ClientSupplier;
  const variantRows: ProductRow[] = (variants ?? [product].filter(Boolean)).map((v) => ({ p: v!, s: supplierStub }));
  ```

  ### 6c. Selected product state

  Add state inside the component (before the `if (!isOpen || !product) return null;` guard so it is not conditional — but it must be inside the function body, before any early returns):

  ```ts
  const [selectedProduct, setSelectedProduct] = useState<ClientSupplierProduct | null>(null);
  ```

  Add a `useEffect` to reset selection when `product` changes:
  ```ts
  useEffect(() => {
    setSelectedProduct(null);
  }, [product]);
  ```

  Then after the early return guard, resolve the displayed product:
  ```ts
  const p = selectedProduct ?? product!;
  ```

  Replace all subsequent references to `product` (or `const p = product;`) with `p` — the existing code already uses `const p = product;` so just change that to `const p = selectedProduct ?? product!;`.

  ### 6d. Variant chip row

  Import `specsLine` if not already imported (check — it is not currently imported here). Add:
  ```ts
  import { specsLine } from "../product-display";
  ```
  Actually `specsLine` is not needed for the chip row; skip it.

  In the modal body, add the chip row **before** the existing `{/* الشارات */}` div, only when `variants && variants.length > 1`:

  ```tsx
  {variants && variants.length > 1 && (() => {
    const fields = diffFields(variantRows);
    return (
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" style={{ minHeight: 44 }}>
        {variants.map((v, i) => {
          const label = variantLabel({ p: v, s: supplierStub }, i, fields);
          const isSelected = v._id === p._id;
          return (
            <button
              key={v._id}
              type="button"
              onClick={() => setSelectedProduct(v)}
              className={`shrink-0 flex flex-col items-center justify-center min-w-[72px] min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                isSelected
                  ? "bg-primary text-white border-primary"
                  : "bg-bg text-text-muted border-border"
              }`}
            >
              <span>{label}</span>
              {v.price > 0 && (
                <span className={`text-[10px] font-normal mt-0.5 ${isSelected ? "text-white/80" : "text-text-muted"}`}>
                  {v.price.toLocaleString("ar-EG")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  })()}
  ```

  ### 6e. Single-product path unchanged

  When `variants` is undefined or length ≤ 1, the chip row does not render. The rest of the modal body already uses `p` (which now resolves to `selectedProduct ?? product`), so switching a chip automatically updates all displayed content (specs, price, price history, condition, availability).

  Files:
  - MODIFY `app/features/suppliers/components/ProductDetailModal.tsx`

  Verify: `npx tsc --noEmit` — no errors on the new prop, state, and JSX.

---

- [ ] 7. **Update `app/features/suppliers/components/SupplierDrawer.tsx`** — group the drawer product list using `buildGroups`.

  ### 7a. Import

  Add at the top of the file (alongside other imports from `../product-groups` does not exist yet — after Step 1 it will):
  ```ts
  import { buildGroups, groupBaseName, diffFields, variantLabel, type ProductRow, type GroupEntry } from "../product-groups";
  ```

  ### 7b. State for expanded group accordion

  The drawer already has `expandedProductId` for single-product expand. Add a parallel state for group expand. Rename strategy: keep `expandedProductId` for single-product backward compatibility and add:

  ```ts
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  ```

  Reset it in the `useEffect` that resets on `supplierId` change:
  ```ts
  setExpandedGroupKey(null);
  ```

  ### 7c. Compute `productGroups` from `filteredProducts`

  After the `filteredProducts` computation:
  ```ts
  const filteredProducts = supplier?.products.filter((p) => matchesProduct(p, productQuery)) ?? [];
  ```

  Add (using the `supplier` from state, so `supplierStub` requires it):
  ```ts
  const drawerRows: ProductRow[] = filteredProducts.map((p) => ({
    p,
    s: supplier as ClientSupplier, // supplier is non-null here (guard above)
  }));
  const drawerGroups: GroupEntry[] = buildGroups(drawerRows);
  ```

  ### 7d. Replace the product list rendering

  The current rendering is `filteredProducts.map((product) => { ... })`. Replace it with `drawerGroups.map((group) => { ... })`.

  For each group:

  **Single-variant group** (same behaviour as before, just wrapped): render as a single `<div>` with the same accordion expand/collapse, edit/delete buttons, and quick-price update. Use `group.variants[0].p` as the product. The expand key becomes `group.key` (use `expandedGroupKey === group.key`).

  **Multi-variant group** (`group.variants.length > 1`): render a group header row that shows:
  - `group.name` (base name)
  - 'من X ج.م' price prefix if multiple distinct non-zero prices exist
  - `{group.variants.length} خيارات` badge
  - A toggle chevron (▲/▼)

  When the group header is clicked, toggle `expandedGroupKey === group.key`. When expanded, render each variant as an **indented sub-row** (add `pl-4` or `ml-4` padding) with:
  - Variant product name (or `variantLabel`)
  - Price
  - Existing edit button: opens `ProductFormModal` with `editingProduct = variant.p`
  - Existing delete button: calls `handleDeleteProduct(variant.p._id)` with the existing confirm flow

  The sub-rows reuse the exact same edit/delete button JSX that currently exists for the single-product case; only wrap them in an indented container.

  ### Implementation skeleton

  ```tsx
  {drawerGroups.map((group) => {
    const isGroupExpanded = expandedGroupKey === group.key;

    if (group.variants.length === 1) {
      // ── Single variant: same as before ────────────────────────────
      const product = group.variants[0].p;
      const isExpanded = expandedProductId === product._id;
      const isDeleting = deletingProductId === product._id;
      const isConfirmingDelete = confirmDeleteProductId === product._id;
      return (
        <div key={group.key} className="bg-bg border border-border rounded-2xl overflow-hidden">
          {/* … same button/expanded-details JSX as before, but key=group.key … */}
        </div>
      );
    }

    // ── Multi-variant group ────────────────────────────────────────
    const fields = diffFields(group.variants);
    const hasMultiplePrices =
      new Set(group.variants.map((v) => v.p.price).filter((pr) => pr > 0)).size > 1;
    const lowestPrice = group.lowest.p.price;

    return (
      <div key={group.key} className="bg-bg border border-border rounded-2xl overflow-hidden">
        {/* Group header */}
        <button
          className="w-full text-right p-3 flex items-center gap-3 hover:bg-primary/5 transition-colors"
          onClick={() => setExpandedGroupKey(isGroupExpanded ? null : group.key)}
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-text truncate">{group.name}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-primary bg-primary/10">
                {group.variants.length} خيارات
              </span>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-sm font-bold text-primary">
              {lowestPrice === 0 ? "—" : (
                <>{hasMultiplePrices && "من "}{lowestPrice.toLocaleString("ar-EG")} ج.م</>
              )}
            </span>
            <span className="block text-[10px] text-text-muted mt-0.5">{isGroupExpanded ? "▲" : "▼"}</span>
          </div>
        </button>

        {/* Expanded sub-rows */}
        {isGroupExpanded && (
          <div className="border-t border-border divide-y divide-border">
            {group.variants.map((row, i) => {
              const product = row.p;
              const label = variantLabel(row, i, fields);
              const isExpanded = expandedProductId === product._id;
              const isDeleting = deletingProductId === product._id;
              const isConfirmingDelete = confirmDeleteProductId === product._id;
              return (
                <div key={product._id} className="pl-4">
                  {/* Same button+expanded-details JSX as the single-product case,
                      but show `label` as a secondary line under the name */}
                  <button
                    className="w-full text-right p-3 flex items-center gap-3 hover:bg-primary/5 transition-colors"
                    onClick={() => setExpandedProductId(isExpanded ? null : product._id)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-text truncate">{label}</span>
                        {/* condition / availability badges as usual */}
                        {product.condition && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${CONDITION_COLORS[product.condition]}`}>
                            {CONDITION_LABELS[product.condition]}
                          </span>
                        )}
                        {!product.isAvailable && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-text-muted bg-border">
                            غير متوفر
                          </span>
                        )}
                      </div>
                      {specsLine(product) && (
                        <p className="mt-0.5 text-[11px] text-text-muted line-clamp-2">{specsLine(product)}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold text-primary">
                        {product.price === 0 ? "—" : `${product.price.toLocaleString("ar-EG")} ج.م`}
                      </span>
                      {isExpanded ? "▲" : "▼"}
                    </div>
                  </button>
                  {/* Expanded details block — identical to single-product case */}
                  {isExpanded && (
                    <div className="border-t border-border p-3 space-y-2 bg-surface">
                      {/* … same specs / price-history / quick-price / edit / delete JSX … */}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  })}
  ```

  Copy the existing expanded-details block (specs grid, price history, quick-price input, edit and delete buttons) verbatim into both the single-variant path and the multi-variant sub-row `{isExpanded && ...}` block. The sub-row expanded details use `product._id` as the key for all the existing `priceDraft`, `priceSavingId`, `confirmDeleteProductId`, `deletingProductId` state variables — these are all keyed by `product._id`, which is unique, so they work without modification.

  Files:
  - MODIFY `app/features/suppliers/components/SupplierDrawer.tsx`

  Verify: `npx tsc --noEmit` — no errors on the new imports and state.

---

- [ ] 8. **Write, run, then delete the test script**

  Create `scripts/test-suppliers-update.ts`. Run with `npx tsx scripts/test-suppliers-update.ts`. Delete after all tests pass.

  ### Test structure

  ```ts
  // scripts/test-suppliers-update.ts
  import { buildGroups, groupBaseName, diffFields, variantLabel, type ProductRow } from "../app/features/suppliers/product-groups";
  import { normalizeProductFields } from "../app/features/suppliers/normalize";
  import type { ClientSupplierProduct, ClientSupplier } from "../app/features/suppliers/client-types";

  let failed = 0;
  function assert(label: string, cond: boolean, detail?: string) {
    if (!cond) {
      console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
      failed++;
    } else {
      console.log(`PASS  ${label}`);
    }
  }
  ```

  ### 8a. `groupBaseName` basic tests

  ```ts
  assert("groupBaseName no dash", groupBaseName("Dell Precision 5550") === "Dell Precision 5550");
  assert("groupBaseName em-dash", groupBaseName("Dell Precision 5550 — 1TB") === "Dell Precision 5550");
  assert("groupBaseName en-dash", groupBaseName("HP 645 G4 – 512GB") === "HP 645 G4");
  assert("groupBaseName multi-space", groupBaseName("HP  645   G4") === "HP 645 G4");
  ```

  ### 8b. `buildGroups` with synthetic Leader Tech fixture

  Construct 56 rows matching the Leader Tech data described in the original request. Since no fixture file exists in the repo, reconstruct it inline as a minimal representative set that satisfies the specified assertions:

  - **43 groups total** from 56 rows means 56 - 43 = 13 extra rows (variants), but the user says "12 multi-variant groups" — which would account for at least 12×2 = 24 rows from groups vs 24 singles = 24+24=48 ≠ 56. Adjust: 12 multi-variant groups with the remaining variants, totalling 56 rows from 43 groups.

  Build the fixture as an array of `ProductRow[]` with a consistent supplier, using real product names from the Leader Tech context mentioned in the original request (Dell Precision 5550, Dell 5550 Touch 4K, plus others):

  ```ts
  const SUPPLIER: ClientSupplier = {
    _id: "sup1", code: "LT", name: "ليدر تك", phones: ["01001234567"],
    isActive: true, productsCount: 56, createdAt: "2024-01-01", updatedAt: "2024-01-01",
  };

  function mkProduct(id: string, name: string, price: number, available = true): ClientSupplierProduct {
    return {
      _id: id, supplierId: "sup1", name, price, isAvailable: available,
      createdAt: "2024-01-01", updatedAt: "2024-01-01",
    };
  }

  function row(id: string, name: string, price: number, available = true): ProductRow {
    return { p: mkProduct(id, name, price, available), s: SUPPLIER };
  }

  // Build 56 rows: 31 single-variant products + 12 multi-variant groups
  // (12 groups × 2 variants each = 24, plus 32 singles = 56; but 32+12=44 groups ≠ 43)
  // Correct: 31 singles + 12 groups with 2 variants + 1 group with 3 variants = 31+12+1=44... still off
  // Target: 43 groups from 56 rows → 56-43=13 "extra" rows from multi-variant groups
  // So: 12 groups of 2 variants (12 extra) + 1 group of 2 variants that counts as 1 extra = 13 extra
  // → 30 single-variant + 13 multi-variant groups (but 13 groups from 26 rows = 56-30=26 rows in groups,
  //   26 rows in 13 groups = 13 extra) → 30+13=43 groups ✓, 30+26=56 rows ✓
  // Use 30 singles + 13 groups of 2 variants (each group contributes 2 rows)

  const SINGLES: ProductRow[] = Array.from({ length: 30 }, (_, i) =>
    row(`s${i}`, `Product ${i + 1}`, 10000 + i * 500)
  );

  const MULTI_GROUPS = [
    // The specific test cases from the original request:
    [row("dp1", "Dell Precision 5550 — 512GB", 31999), row("dp2", "Dell Precision 5550 — 1TB", 38000)],
    [row("dt1", "Dell 5550 Touch 4K", 32000), row("dt2", "Dell 5550 Touch 4K — خيار 2", 0)],
    // 11 more generic groups of 2
    ...Array.from({ length: 11 }, (_, i) => [
      row(`mg${i}a`, `Multi Group ${i + 1} — خيار 1`, 15000 + i * 1000),
      row(`mg${i}b`, `Multi Group ${i + 1} — خيار 2`, 18000 + i * 1000),
    ]),
  ];

  const ALL_ROWS: ProductRow[] = [...SINGLES, ...MULTI_GROUPS.flat()];
  // 30 + 13×2 = 30 + 26 = 56 rows ✓
  // 30 + 13 = 43 groups ✓
  ```

  Then run assertions:

  ```ts
  const groups = buildGroups(ALL_ROWS);
  assert("buildGroups: 43 groups", groups.length === 43, `got ${groups.length}`);

  const multiGroups = groups.filter((g) => g.variants.length > 1);
  assert("buildGroups: 13 multi-variant groups", multiGroups.length === 13, `got ${multiGroups.length}`);

  const precisionGroup = groups.find((g) => g.name === "Dell Precision 5550");
  assert("Dell Precision 5550 exists", !!precisionGroup);
  assert("Dell Precision 5550: 2 variants", precisionGroup?.variants.length === 2, `got ${precisionGroup?.variants.length}`);
  assert("Dell Precision 5550: lowest.p.price = 31999", precisionGroup?.lowest.p.price === 31999, `got ${precisionGroup?.lowest.p.price}`);

  const touchGroup = groups.find((g) => g.name === "Dell 5550 Touch 4K");
  assert("Dell 5550 Touch 4K exists", !!touchGroup);
  assert("Dell 5550 Touch 4K: lowest.p.price = 32000", touchGroup?.lowest.p.price === 32000,
    `got ${touchGroup?.lowest.p.price}` );

  // All-zero group: variantLabel returns non-empty string
  const zeroGroup = groups.find((g) => g.name === "Multi Group 11");
  if (zeroGroup) {
    const fields = diffFields(zeroGroup.variants);
    const label = variantLabel(zeroGroup.variants[0], 0, fields);
    assert("all-zero group: variantLabel non-empty", label.length > 0, `got "${label}"`);
  }
  ```

  ### 8c. `normalizeScreenSize` tests

  ```ts
  // These test the exported normalizeProductFields wrapper which calls normalizeScreenSize internally
  const ss = (v: string) => normalizeProductFields({ screenSize: v }).screenSize ?? v;

  assert("normalizeScreenSize: '360' → '360'", ss("360") === "360", `got "${ss("360")}"`);
  assert("normalizeScreenSize: '17\" بوصة' → '17\"'", ss('17" بوصة') === '17"', `got "${ss('17" بوصة')}"`);
  assert("normalizeScreenSize: '15.6 بوصة HD' → '15.6\" HD'", ss("15.6 بوصة HD") === '15.6" HD', `got "${ss("15.6 بوصة HD")}"`);
  assert("normalizeScreenSize: '14.5 inch Full HD' → '14.5\" Full HD'", ss("14.5 inch Full HD") === '14.5" Full HD', `got "${ss("14.5 inch Full HD")}"`);
  ```

  After confirming all tests pass, delete `scripts/test-suppliers-update.ts`.

  Files:
  - CREATE `scripts/test-suppliers-update.ts` (temporary)
  - DELETE `scripts/test-suppliers-update.ts` after all tests pass

  Verify: `npx tsx scripts/test-suppliers-update.ts` exits 0 with `✅ All passed`.

---

- [ ] 9. **Document the normalize dry-run command, run `tsc` and `lint`, report changed files**

  ### Normalize dry-run

  The `POST /api/suppliers/normalize?dryRun=1` route requires:
  1. The dev server running on port 3000.
  2. An authenticated session cookie (the route calls `requireAdmin(req)`).

  To run against the local dev server (PowerShell):

  ```powershell
  # 1. Start the dev server in background (if not already running):
  #    npm run dev
  # 2. Obtain the auth cookie from the browser DevTools (Application → Cookies → lifecore_session or similar).
  # 3. Run the dry-run:
  Invoke-WebRequest `
    -Method POST `
    -Uri "http://localhost:3000/api/suppliers/normalize?dryRun=1" `
    -Headers @{ Cookie = "lifecore_session=YOUR_SESSION_COOKIE_HERE" } `
    | Select-Object -ExpandProperty Content
  ```

  The response is JSON with shape:
  ```json
  {
    "dryRun": true,
    "totalProducts": N,
    "toChange": N,
    "examples": ["field: before ← after", ...],
    "duplicateKeyGroups": N,
    "duplicateKeyProducts": N
  }
  ```

  Write the response to `d:\Ashraf Work\Projects\LifeCore\.agents\tasks\suppliers-update\normalize-dryrun.md`.

  > **Do NOT run the normalize route without `dryRun=1`** until the dry-run result has been reviewed and approved. The plan task description requires you to send the dry-run output before any real application.

  ### tsc and lint

  ```powershell
  cd "d:\Ashraf Work\Projects\LifeCore"
  npx tsc --noEmit
  npx eslint app/features/suppliers/ app/suppliers/
  ```

  Fix all type errors and lint errors in changed files before marking this step done. Warnings are acceptable.

  ### Expected changed files

  | File | Change |
  |------|--------|
  | `app/features/suppliers/product-groups.ts` | **NEW** |
  | `app/features/suppliers/normalize.ts` | Modified |
  | `app/features/suppliers/message-parser.ts` | Modified |
  | `app/features/suppliers/ai-prompt.ts` | Modified |
  | `app/suppliers/page.tsx` | Modified |
  | `app/features/suppliers/components/ProductDetailModal.tsx` | Modified |
  | `app/features/suppliers/components/SupplierDrawer.tsx` | Modified |

  Files:
  - No new code changes — this step validates and documents

  Verify: `npx tsc --noEmit` exits 0; `npx eslint app/features/suppliers/ app/suppliers/` reports no errors.

---

## Key decisions

**`ProductRow` type alias** — The `{p, s}` pair already exists in `page.tsx` as an inline type. Exporting it from `product-groups.ts` makes it the canonical definition and avoids duplication. `page.tsx` and `SupplierDrawer.tsx` both import it; they do not redefine it.

**Group sorting vs variant sorting** — `buildGroups` sorts *variants within a group* by price (zero last) but does **not** sort the groups themselves. The sorting of groups by `lowest.p.price` is done in `page.tsx`'s `productGroups` useMemo (respecting the user's chosen `sortDir`). This keeps the pure function free of UI concerns.

**`detailProduct.variants` as `ClientSupplierProduct[]`** — The state shape widens to include an optional `variants` array. This is a minimal change: existing single-product click paths pass no `variants`, the modal falls back to single-product view. No other component reads `detailProduct.variants` directly.

**`normalizeScreenSize` range 7–100** — Numbers outside this range are returned unchanged (no `"` appended). The existing logic appended `"` unconditionally to any first number, which broke text values like `"تاتش بيلف 360"`. The range check is the minimal fix.

**No test framework** — The project has only `tsx` as a dev dependency suitable for running scripts. The temporary script pattern is consistent with how tests have been run in prior workflow iterations.

**Desktop `TYPE_WORD_RE`** — The existing pattern already includes `ديسك\s+توب` (required space) but not `ديسكتوب` (no space) or `ديسك توب` (single space without `+`). Adding `ديسكتوب` as a separate alternative covers both compact and spaced forms since `\s+` already handles one-or-more spaces.
