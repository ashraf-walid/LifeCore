// app/suppliers/page.tsx
"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import AppShell from "@/components/layout/AppShell";
import LoginModal from "@/features/finance/components/LoginModal";
import { useSuppliersData, clearSuppliersCache } from "@/features/suppliers/hooks/useSuppliersData";
import SupplierFormModal from "@/features/suppliers/components/SupplierFormModal";
import SupplierDrawer from "@/features/suppliers/components/SupplierDrawer";
import ProductFormModal from "@/features/suppliers/components/ProductFormModal";
import ProductDetailModal from "@/features/suppliers/components/ProductDetailModal";
import PasteProductsModal from "@/features/suppliers/components/PasteProductsModal";
import { CATEGORY_ICONS, CATEGORY_LABELS, CONDITION_LABELS, type ClientSupplier, type ClientSupplierProduct, type ProductCategory, type ProductCondition } from "@/features/suppliers/client-types";
import { normalizeQuery, matchesProduct, matchesSupplierFields } from "@/features/suppliers/search";
import { parseSuppliersCsv, parsePrice as parseCsvPrice } from "@/features/suppliers/csv-import";
import { specsLine, priceAgeDays, priceUpdatedAt, ageLabel, STALE_DAYS } from "@/features/suppliers/product-display";
import { toCsv, downloadText, downloadUrl, safeFilename } from "@/features/suppliers/csv-export";
import { cpuFamilies, matchesCpu } from "@/features/suppliers/cpu";
import { telHref, whatsappHref } from "@/features/suppliers/phone";
import { useToast, ToastViewport } from "@/features/suppliers/components/Toast";
import { buildGroups, diffFields } from "@/features/suppliers/product-groups";
import type { GroupEntry } from "@/features/suppliers/product-groups";

type AuthStatus = "checking" | "authenticated" | "unauthenticated";

// Session verified once per app session (same pattern as the finance page):
// page switches remount this page but must not re-verify or flash
// «جاري التحقق...». The module mirror survives remounts within the app
// session; the sessionStorage flag covers a full reload while the app
// stays open, and doubles as the offline fallback.
const AUTH_FLAG_KEY = "suppliers_authed_v1";
let sessionKnownAuthed = false;
type PriceOp = "lt" | "gt";
const PAGE = 30; // Number of supplier cards shown before the «عرض المزيد» button

/** Converts a price field value to a valid number, or null if empty/invalid.
 * Uses the same parsePrice logic as import to support Arabic digits and thousands separators. */
const parsePrice = (v: string): number | null => {
  const n = parseCsvPrice(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export default function SuppliersPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>(() =>
    sessionKnownAuthed ? "authenticated" : "checking"
  );
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [priceOp, setPriceOp] = useState<PriceOp>("lt");
  const [priceValue, setPriceValue] = useState("");
  const [debouncedPrice, setDebouncedPrice] = useState("");
  const [cpuFilter, setCpuFilter] = useState(""); // Family name like "i7"
  const [minGen, setMinGen] = useState(0);
  const [catFilter, setCatFilter] = useState<ProductCategory[]>([]); // Product type filter
  const [condFilter, setCondFilter] = useState<ProductCondition[]>([]); // Product status filter
  const [visible, setVisible] = useState(PAGE);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<ClientSupplier | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<{ p: ClientSupplierProduct; s: ClientSupplier; variants?: ClientSupplierProduct[] } | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement>(null);
  const supplierImportRef = useRef<HTMLInputElement>(null);
  const [importingSuppliers, setImportingSuppliers] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [view, setView] = useState<"suppliers" | "products">("suppliers");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const { toasts, show, dismiss } = useToast();

  // ── Auth check: once per app session ───────────────────────
  useEffect(() => {
    if (sessionKnownAuthed) return; // already verified this app session
    let knownAuthed = false;
    try {
      knownAuthed = sessionStorage.getItem(AUTH_FLAG_KEY) === "1";
    } catch {
      // ignore
    }
    if (knownAuthed) sessionKnownAuthed = true;
    (async () => {
      try {
        const res = await fetch("/api/suppliers/session");
        if (res.status === 401 || res.status === 403) {
          try { sessionStorage.removeItem(AUTH_FLAG_KEY); } catch { /* ignore */ }
          sessionKnownAuthed = false;
          clearSuppliersCache();
          setAuthStatus("unauthenticated");
        } else {
          try { sessionStorage.setItem(AUTH_FLAG_KEY, "1"); } catch { /* ignore */ }
          sessionKnownAuthed = true;
          setAuthStatus("authenticated");
        }
      } catch {
        // Offline: keep the cached view if the session was known.
        setAuthStatus(knownAuthed ? "authenticated" : "unauthenticated");
      }
    })();
  }, []);

  // ── Close overflow menu on outside tap / Escape ────────────
  useEffect(() => {
    if (!overflowOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (overflowRef.current && !overflowRef.current.contains(t)) setOverflowOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverflowOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [overflowOpen]);

  // ── Delay applying search/price filter until the user stops typing ──
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedPrice(priceValue);
    }, 300);
    return () => clearTimeout(t);
  }, [search, priceValue]);

  // Reset the number of displayed cards when any filter/search factor changes
  useEffect(() => setVisible(PAGE), [debouncedSearch, debouncedPrice, priceOp, cpuFilter, minGen, catFilter, condFilter, view, sortDir]);

  const { suppliers, loading, refreshing, invalidate } = useSuppliersData(authStatus === "authenticated");

  // CPU families actually available in the products, with a product count per family
  const cpuFamilyOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of suppliers) for (const p of s.products ?? [])
      for (const f of cpuFamilies(p.cpu)) counts.set(f, (counts.get(f) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [suppliers]);

  // Product types and statuses actually present, sorted by most numerous — to build the filter chips
  const [categoryOptions, conditionOptions] = useMemo(() => {
    const cats = new Map<ProductCategory, number>();
    const conds = new Map<ProductCondition, number>();
    for (const s of suppliers) for (const p of s.products ?? []) {
      if (p.category) cats.set(p.category, (cats.get(p.category) ?? 0) + 1);
      if (p.condition) conds.set(p.condition, (conds.get(p.condition) ?? 0) + 1);
    }
    const byCount = <K,>(m: Map<K, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return [byCount(cats), byCount(conds)] as const;
  }, [suppliers]);

  /** Toggles a value inside a multi-value filter. */
  const toggleIn = <T,>(list: T[], v: T, set: (next: T[]) => void) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // Previous cpu/ram/storage values to suggest in the product form (datalist)
  const specSuggestions = useMemo(() => {
    const uniq = (vals: (string | undefined)[]) =>
      [...new Set(vals.map((v) => (v ?? "").trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
    const prods = suppliers.flatMap((s) => s.products ?? []);
    return { cpu: uniq(prods.map((p) => p.cpu)), ram: uniq(prods.map((p) => p.ram)), storage: uniq(prods.map((p) => p.storage)) };
  }, [suppliers]);

  // Search + price filter + CPU filter cover supplier data and all product fields
  const [matchedMap, filtered] = useMemo(() => {
    const q = normalizeQuery(debouncedSearch);
    const pv = parsePrice(debouncedPrice);
    const cpuOn = cpuFilter !== "" || minGen > 0;
    const catOn = catFilter.length > 0;
    const condOn = condFilter.length > 0;
    const productFilterOn = pv !== null || cpuOn || catOn || condOn;

    if (!q && !productFilterOn) return [new Map<string, ClientSupplierProduct[]>(), suppliers] as const;

    const map = new Map<string, ClientSupplierProduct[]>();
    const list: ClientSupplier[] = [];
    for (const s of suppliers) {
      const matched = (s.products ?? []).filter(
        (p) =>
          (!q || matchesProduct(p, q)) &&
          (pv === null || (priceOp === "lt" ? p.price <= pv : p.price >= pv)) &&
          matchesCpu(p.cpu, cpuFilter, minGen) &&
          (!catOn || (p.category !== undefined && catFilter.includes(p.category))) &&
          (!condOn || (p.condition !== undefined && condFilter.includes(p.condition)))
      );
      if (matched.length > 0) map.set(s._id, matched);
      // When a product filter is active, do not show a supplier with no matching products
      if (matched.length > 0 || (!productFilterOn && matchesSupplierFields(s, q))) list.push(s);
    }
    return [map, list] as const;
  }, [suppliers, debouncedSearch, debouncedPrice, priceOp, cpuFilter, minGen, catFilter, condFilter]);

  const activePrice = parsePrice(debouncedPrice);
  const cpuActive = cpuFilter !== "" || minGen > 0;
  const activeFilterCount =
    (activePrice !== null ? 1 : 0) + (cpuFilter !== "" ? 1 : 0) + (minGen > 0 ? 1 : 0) + catFilter.length + condFilter.length;

  /** Clears all filters at once (keeps the search as-is). */
  const clearFilters = () => {
    setPriceValue("");
    setPriceOp("lt");
    setCpuFilter("");
    setMinGen(0);
    setCatFilter([]);
    setCondFilter([]);
  };

  const matchedCount = useMemo(
    () => filtered.reduce((acc, s) => acc + (matchedMap.get(s._id)?.length ?? 0), 0),
    [filtered, matchedMap]
  );

  // Flat product list: same search and filters, cheapest first and unavailable last
  const productRows = useMemo(() => {
    const q = normalizeQuery(debouncedSearch);
    const pv = parsePrice(debouncedPrice);
    const rows: { p: ClientSupplierProduct; s: ClientSupplier }[] = [];
    for (const s of suppliers) {
      const supplierHit = q !== "" && normalizeQuery(s.name).includes(q);
      for (const p of s.products ?? []) {
        if (q && !supplierHit && !matchesProduct(p, q)) continue;
        // Price 0 means "unspecified": it does not enter the price filter
        if (pv !== null && p.price !== 0 && (priceOp === "lt" ? p.price > pv : p.price < pv)) continue;
        if (!matchesCpu(p.cpu, cpuFilter, minGen)) continue;
        if (catFilter.length > 0 && !(p.category !== undefined && catFilter.includes(p.category))) continue;
        if (condFilter.length > 0 && !(p.condition !== undefined && condFilter.includes(p.condition))) continue;
        rows.push({ p, s });
      }
    }
    const dir = sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      const avail = Number(!a.p.isAvailable) - Number(!b.p.isAvailable);
      if (avail) return avail;
      // Price 0 (unspecified) is always placed last
      const az = a.p.price === 0, bz = b.p.price === 0;
      if (az !== bz) return az ? 1 : -1;
      return (a.p.price - b.p.price) * dir;
    });
    return rows;
  }, [suppliers, debouncedSearch, debouncedPrice, priceOp, cpuFilter, minGen, catFilter, condFilter, sortDir]);

  // Product groups: group productRows by base name, then sort by price
  const productGroups = useMemo((): GroupEntry[] => {
    const groups = buildGroups(productRows);
    const dir = sortDir === "asc" ? 1 : -1;
    return groups.slice().sort((a, b) => {
      const aUnavail = !a.lowest.p.isAvailable;
      const bUnavail = !b.lowest.p.isAvailable;
      if (aUnavail !== bUnavail) return aUnavail ? 1 : -1;
      const az = a.lowest.p.price === 0;
      const bz = b.lowest.p.price === 0;
      if (az !== bz) return az ? 1 : -1;
      return (a.lowest.p.price - b.lowest.p.price) * dir;
    });
  }, [productRows, sortDir]);

  // What is exported when tapping "تصدير النتائج الحالية": what you see now in either view
  const resultPairs = useMemo(
    () => view === "products"
      ? productRows
      : filtered.flatMap((s) => (matchedMap.get(s._id) ?? s.products ?? []).map((p) => ({ p, s }))),
    [view, productRows, filtered, matchedMap]
  );

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s._id === selectedSupplierId) ?? null,
    [suppliers, selectedSupplierId]
  );

  const handleExportAll = async (format: "json" | "csv") => {
    if (format === "csv") {
      downloadUrl("/api/suppliers/export?format=csv");
    } else {
      const res = await fetch("/api/suppliers/export?format=json");
      if (!res.ok) { show("فشل التصدير.", "error"); return; }
      const data = await res.json();
      downloadText(JSON.stringify(data, null, 2), `suppliers-export-${Date.now()}.json`, "application/json");
    }
  };

  const handleExportSuppliersCsv = () => downloadUrl("/api/suppliers/export?format=suppliers");

  const handleExportResults = () => {
    if (resultPairs.length === 0) { show("لا توجد نتائج للتصدير.", "info"); return; }
    const header = ["كود المورد", "اسم المورد", "اسم المنتج", "التصنيف", "CPU", "RAM", "تخزين", "شاشة", "GPU", "الحالة", "السعر", "متوفر", "ملاحظات", "هاتف المورد", "آخر تحديث للسعر"];
    const rows = resultPairs.map(({ p, s }) => [
      s.code, s.name, p.name,
      p.category ? (CATEGORY_LABELS[p.category] ?? p.category) : "",
      p.cpu ?? "", p.ram ?? "", p.storage ?? "", p.screenSize ?? "", p.gpu ?? "",
      p.condition ? (CONDITION_LABELS[p.condition] ?? p.condition) : "",
      p.price, p.isAvailable ? "نعم" : "لا", p.notes ?? "",
      s.phones[0] ?? "",
      (() => { const d = priceUpdatedAt(p); return d ? new Date(d).toLocaleDateString("en-CA") : ""; })(),
    ]);
    const tag = search.trim() ? `-${safeFilename(search.trim(), "")}` : "";
    downloadText(toCsv(header, rows), `suppliers-results${tag}-${new Date().toISOString().slice(0, 10)}.csv`);
    show(`تم تصدير ${rows.length} منتج.`, "success");
  };

  const handleDownloadSupplierTemplate = () => {
    const header = ["اسم المورد", "الكود", "الهواتف", "العنوان", "الموقع", "فيسبوك", "ملاحظات"];
    const sample = ["مثال: شركة التقنية", "", "01000000000، 01111111111", "القاهرة - مدينة نصر", "www.example.com", "www.facebook.com/example", "خصم 5% على الكمية"];
    downloadText(toCsv(header, [sample]), "suppliers-template.csv");
  };

  const handleImportSuppliers = async (file: File) => {
    setImportingSuppliers(true);
    try {
      const { items, errors } = parseSuppliersCsv(await file.text());
      if (items.length === 0) {
        show(errors.length ? errors.join("\n") : "لا توجد صفوف صالحة للاستيراد.", "error");
        return;
      }
      const res = await fetch("/api/suppliers/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(items),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الاستيراد.");

      const messages = [`تم استيراد الموردين:\n• جديد: ${data.created}\n• محدَّث: ${data.updated}`];
      const allErrors: string[] = [...errors, ...((data.errors as string[] | undefined) ?? [])];
      if (allErrors.length) messages.push(`\nتنبيهات (${allErrors.length}):\n${allErrors.slice(0, 15).join("\n")}`);
      show(messages.join("\n"), allErrors.length ? "info" : "success");

      invalidate();
    } catch (err) {
      show(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setImportingSuppliers(false);
    }
  };

  // ── Auth gates ─────────────────────────────────────────────
  if (authStatus === "checking") {
    return (
      <AppShell>
        <div className="flex items-center justify-center min-h-[60vh]">
          <p className="text-sm text-text-muted animate-pulse">جاري التحقق...</p>
        </div>
      </AppShell>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <AppShell>
        <LoginModal onSuccess={() => {
            sessionKnownAuthed = true;
            try { sessionStorage.setItem(AUTH_FLAG_KEY, "1"); } catch { /* ignore */ }
            setAuthStatus("authenticated");
          }} />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-text flex items-center gap-2">
              🏪 <span>الموردون</span>
            </h1>
            {!loading && (
              <p className="text-xs text-text-muted mt-0.5">
                {suppliers.length} مورد · {suppliers.reduce((acc, s) => acc + s.productsCount, 0)} منتج
                {activeFilterCount > 0 && <span className="text-primary font-bold"> · النتائج: {matchedCount} منتج</span>}
                {refreshing && <span className="mr-2 text-primary animate-pulse">يتحدث...</span>}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* لصق رسالة مورد (الأساسي) */}
            <button
              type="button"
              onClick={() => setIsPasteOpen(true)}
              title="لصق رسالة مورد وتحليلها إلى منتجات"
              className="flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform"
            >
              <span className="text-base leading-none">📋</span>
              <span>لصق</span>
            </button>
            {/* إضافة مورد (ثانوي) */}
            <button
              onClick={() => { setEditingSupplier(null); setIsFormOpen(true); }}
              className="flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] bg-bg border border-border text-text text-xs font-bold rounded-xl active:scale-95 transition-colors hover:text-primary hover:border-primary"
            >
              <span className="text-base leading-none">+</span>
              <span className="hidden min-[380px]:inline">مورد</span>
            </button>
            {/* قائمة إضافية: منتج / استيراد / قالب / تصدير */}
            <div className="relative" ref={overflowRef}>
              <button
                type="button"
                onClick={() => setOverflowOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={overflowOpen}
                disabled={importingSuppliers}
                title="منتج / استيراد / قالب / تصدير"
                className={`flex items-center justify-center w-11 h-11 rounded-xl bg-bg border text-xl leading-none transition-colors disabled:opacity-60 ${overflowOpen
                  ? "border-primary text-primary"
                  : "border-border text-text-muted hover:text-primary hover:border-primary"
                  }`}
              >
                {importingSuppliers ? "⏳" : "⋯"}
              </button>
              <div
                role="menu"
                className={`absolute left-0 top-full mt-1.5 min-w-[210px] bg-surface border border-border rounded-xl shadow-lg overflow-hidden z-40 origin-top-left transition duration-150 ease-out ${overflowOpen ? "opacity-100 scale-100 pointer-events-auto" : "opacity-0 scale-95 pointer-events-none"
                  }`}
              >
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); setIsProductModalOpen(true); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">📦 إضافة منتج</button>
                <div className="h-px bg-border" />
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); supplierImportRef.current?.click(); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">⬆️ استيراد موردين (CSV)</button>
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); handleDownloadSupplierTemplate(); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">📄 قالب موردين</button>
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); handleExportSuppliersCsv(); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">📥 تصدير موردين (CSV)</button>
                <div className="h-px bg-border" />
                <button type="button" role="menuitem" disabled={resultPairs.length === 0}
                  onClick={() => { setOverflowOpen(false); handleExportResults(); }}
                  className="w-full text-right px-3 py-3 text-xs font-bold text-primary hover:bg-bg active:bg-bg transition-colors disabled:opacity-40">
                  📥 تصدير النتائج الحالية ({resultPairs.length})
                </button>
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); handleExportAll("csv"); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">📄 تصدير منتجات (CSV)</button>
                <button type="button" role="menuitem" onClick={() => { setOverflowOpen(false); handleExportAll("json"); }} className="w-full text-right px-3 py-3 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors">📦 تصدير منتجات (JSON)</button>
              </div>
            </div>
            <input
              ref={supplierImportRef} type="file" accept=".csv,text/csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportSuppliers(f); e.target.value = ""; }}
            />
          </div>
        </div>

        {/* شريط بحث ثابت + زر تبديل الفلاتر */}
        <div className="sticky top-0 z-30 -mx-4 px-4 py-2 bg-surface border-b border-border">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                enterKeyHint="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالمورد، المنتج، المواصفات، السعر..."
                className="w-full bg-bg border border-border rounded-2xl px-4 py-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pr-10 pl-11"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted text-base">🔍</span>
              {search && (
                <button onClick={() => setSearch("")} aria-label="مسح البحث" className="absolute left-0.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-text-muted text-sm hover:text-text active:bg-bg">✕</button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`shrink-0 flex items-center gap-1.5 h-11 px-3 rounded-xl border text-xs font-bold transition-colors ${showFilters || activeFilterCount > 0 ? "border-primary text-primary bg-primary/5" : "border-border text-text-muted hover:text-text"}`}
            >
              <span>فلاتر</span>
              {activeFilterCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-primary text-white text-[10px]">{activeFilterCount}</span>
              )}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="flex flex-1 rounded-xl bg-bg border border-border p-0.5" role="tablist">
              {([["suppliers", "🏪 الموردون", filtered.length], ["products", "📦 المنتجات", productGroups.length]] as const).map(([key, label, n]) => (
                <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}
                  className={`flex-1 min-h-[40px] rounded-lg text-xs font-bold transition-colors ${view === key ? "bg-primary text-white" : "text-text-muted"}`}>
                  {label} <span className="opacity-80">({n})</span>
                </button>
              ))}
            </div>
            {view === "products" && (
              <button type="button" onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                className="shrink-0 h-11 px-3 rounded-xl border border-border bg-bg text-xs font-bold text-text">
                السعر {sortDir === "asc" ? "↑ الأقل" : "↓ الأعلى"}
              </button>
            )}
          </div>
        </div>

        {/* الفلاتر: نوع/حالة المنتج + السعر + المعالج (قابلة للطي) */}
        {showFilters && (
          <div className="bg-surface border border-border rounded-2xl p-3 space-y-3">
            {/* رأس اللوحة: العنوان + مسح الكل */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-text">الفلاتر</span>
              {activeFilterCount > 0 && (
                <button type="button" onClick={clearFilters}
                  className="text-[11px] font-bold text-primary rounded-lg px-2 py-1 -my-1 active:bg-primary/10 transition-colors">
                  مسح الكل ({activeFilterCount})
                </button>
              )}
            </div>

            {/* نوع المنتج */}
            {categoryOptions.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-text-muted">نوع المنتج</p>
                <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                  {categoryOptions.map(([cat, n]) => {
                    const on = catFilter.includes(cat);
                    return (
                      <button key={cat} type="button" aria-pressed={on}
                        onClick={() => toggleIn(catFilter, cat, setCatFilter)}
                        className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-bold transition-colors ${on ? "bg-primary text-white border-primary" : "bg-bg text-text-muted border-border"}`}>
                        {CATEGORY_ICONS[cat]} {CATEGORY_LABELS[cat]} <span className="opacity-70">({n})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* حالة المنتج */}
            {conditionOptions.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-text-muted">حالة المنتج</p>
                <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                  {conditionOptions.map(([cond, n]) => {
                    const on = condFilter.includes(cond);
                    return (
                      <button key={cond} type="button" aria-pressed={on}
                        onClick={() => toggleIn(condFilter, cond, setCondFilter)}
                        className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-bold transition-colors ${on ? "bg-primary text-white border-primary" : "bg-bg text-text-muted border-border"}`}>
                        {CONDITION_LABELS[cond]} <span className="opacity-70">({n})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* السعر */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-text-muted">السعر (ج.م)</p>
              <div className="flex items-center gap-2">
                <div className="flex items-center bg-bg border border-border rounded-xl p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPriceOp("lt")}
                    title="سعر أقل من أو يساوي"
                    className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors ${priceOp === "lt" ? "bg-primary text-white" : "text-text-muted hover:text-text"}`}
                  >
                    <span className="font-mono">≤</span> أقل من
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriceOp("gt")}
                    title="سعر أعلى من أو يساوي"
                    className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors ${priceOp === "gt" ? "bg-primary text-white" : "text-text-muted hover:text-text"}`}
                  >
                    <span className="font-mono">≥</span> أعلى من
                  </button>
                </div>
                <div className="relative flex-1 min-w-[120px]">
                  <input
                    type="text"
                    inputMode="decimal"
                    enterKeyHint="search"
                    value={priceValue}
                    onChange={(e) => setPriceValue(e.target.value)}
                    placeholder="اكتب مبلغاً..."
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pl-11"
                  />
                  {priceValue && (
                    <button
                      onClick={() => setPriceValue("")}
                      aria-label="مسح فلتر السعر"
                      className="absolute left-0.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-text-muted text-sm hover:text-text active:bg-bg"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* المعالج */}
            {cpuFamilyOptions.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-text-muted">المعالج والجيل</p>
                <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                  {cpuFamilyOptions.map(([fam, n]) => (
                    <button key={fam} type="button" aria-pressed={cpuFilter === fam}
                      onClick={() => setCpuFilter(cpuFilter === fam ? "" : fam)}
                      className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-bold transition-colors ${cpuFilter === fam ? "bg-primary text-white border-primary" : "bg-bg text-text-muted border-border"}`}>
                      {fam} <span className="opacity-70">({n})</span>
                    </button>
                  ))}
                </div>
                <select value={minGen} onChange={(e) => setMinGen(Number(e.target.value))}
                  className={`w-full appearance-none bg-bg border rounded-xl py-2 px-3 text-sm focus:outline-none ${minGen ? "border-primary text-primary font-bold" : "border-border text-text-muted"}`}>
                  <option value={0}>كل الأجيال</option>
                  {[6, 8, 10, 11, 12, 13].map((g) => <option key={g} value={g}>الجيل {g} فأحدث</option>)}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Loading skeleton */}
        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 bg-bg border border-border rounded-2xl animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && suppliers.length === 0 && (
          <div className="text-center py-16">
            <p className="text-5xl mb-4">🏪</p>
            <h2 className="text-base font-bold text-text mb-1">لا يوجد موردون بعد</h2>
            <p className="text-sm text-text-muted mb-4">ابدأ بإضافة أول مورد</p>
            <button
              onClick={() => { setEditingSupplier(null); setIsFormOpen(true); }}
              className="px-4 py-2 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform"
            >
              إضافة مورد
            </button>
          </div>
        )}

        {/* No results */}
        {!loading && suppliers.length > 0 && (view === "suppliers" ? filtered.length === 0 : productRows.length === 0) && (
          <div className="text-center py-12">
            <p className="text-4xl mb-3">🔍</p>
            <p className="text-sm text-text-muted">
              لا توجد نتائج مطابقة
              {search && ` لـ "${search}"`}
              {catFilter.length > 0 && ` (النوع: ${catFilter.map((c) => CATEGORY_LABELS[c]).join("، ")})`}
              {condFilter.length > 0 && ` (الحالة: ${condFilter.map((c) => CONDITION_LABELS[c]).join("، ")})`}
              {activePrice !== null && ` (سعر ${priceOp === "lt" ? "أقل من أو يساوي" : "أعلى من أو يساوي"} ${activePrice.toLocaleString("ar-EG")})`}
              {cpuActive && ` (معالج: ${[cpuFilter, minGen ? `جيل ${minGen}+` : ""].filter(Boolean).join(" ")})`}
            </p>
            {activeFilterCount > 0 && (
              <button type="button" onClick={clearFilters}
                className="mt-4 px-4 py-2.5 min-h-[44px] bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform">
                مسح كل الفلاتر
              </button>
            )}
          </div>
        )}

        {/* Suppliers list */}
        {!loading && view === "suppliers" && filtered.length > 0 && (
          <div className="space-y-3">
            {filtered.slice(0, visible).map((supplier) => {
              const matched = matchedMap.get(supplier._id) ?? [];
              return (
                <div
                  key={supplier._id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedSupplierId(supplier._id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedSupplierId(supplier._id);
                    }
                  }}
                  className="w-full text-right bg-bg border border-border rounded-2xl p-4 hover:border-primary/50 active:scale-[0.99] transition-all space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-text truncate">{supplier.name}</span>
                        {/* <span className="text-[10px] font-mono text-text-muted bg-border rounded px-1.5 py-0.5 shrink-0">{supplier.code}</span> */}
                        {!supplier.isActive && (
                          <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 rounded px-1.5 py-0.5 shrink-0">موقوف</span>
                        )}
                      </div>
                      {supplier.phones.length > 0 && (
                        <div className="flex items-center flex-wrap gap-1.5 mt-1">
                          {supplier.phones.slice(0, 2).map((phone) => (
                            <span key={phone} className="inline-flex items-center gap-1 text-xs text-text-muted">
                              <a
                                href={telHref(phone)}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg bg-border/60 active:scale-95 transition-transform"
                              >
                                <span>📞</span>
                                <span className="font-mono">{phone}</span>
                              </a>
                              {whatsappHref(phone) && (
                                <a
                                  href={whatsappHref(phone)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center min-h-[36px] px-2 rounded-lg bg-emerald-500/10 text-emerald-600 font-bold active:scale-95 transition-transform"
                                >
                                  واتساب
                                </a>
                              )}
                            </span>
                          ))}
                          {supplier.phones.length > 2 && (
                            <span className="text-xs text-text-muted">+{supplier.phones.length - 2}</span>
                          )}
                        </div>
                      )}
                      {supplier.address && (
                        <p className="text-xs text-text-muted flex items-center gap-1">
                          <span>📍</span><span className="truncate">{supplier.address}</span>
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-lg font-bold text-primary">{supplier.productsCount}</span>
                      <span className="block text-[10px] text-text-muted">منتج</span>
                    </div>
                  </div>

                  {/* نتائج مطابقة داخل منتجات المورد */}
                  {matched.length > 0 && (
                    <div className="pt-2 border-t border-border/70 space-y-1.5">
                      <p className="text-[10px] font-bold text-text-muted">
                        {search ? "نتائج داخل المنتجات" : "منتجات مطابقة"} ({matched.length})
                      </p>
                      {matched.slice(0, 3).map((p) => {
                        const specs = specsLine(p);
                        return (
                          <div key={p._id} className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13px] text-text truncate">
                                {p.category ? `${CATEGORY_ICONS[p.category]} ` : ""}{p.name}
                                {!p.isAvailable && <span className="text-text-muted"> · غير متوفر</span>}
                              </p>
                              {specs && <p className="text-[12px] text-text-muted truncate">{specs}</p>}
                            </div>
                            <span className="text-[11px] font-bold text-primary shrink-0">{p.price === 0 ? "—" : p.price.toLocaleString("ar-EG")}</span>
                          </div>
                        );
                      })}
                      {matched.length > 3 && (
                        <p className="text-[11px] font-bold text-primary">+{matched.length - 3} منتجات أخرى، افتح المورد لعرضها</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length > visible && (
              <button
                onClick={() => setVisible((v) => v + PAGE)}
                className="w-full py-3 text-sm font-bold text-primary bg-bg border border-border rounded-2xl active:scale-[0.99] transition-transform"
              >
                عرض المزيد ({filtered.length - visible})
              </button>
            )}
          </div>
        )}

        {/* Products grouped list */}
        {!loading && view === "products" && productGroups.length > 0 && (
          <div className="space-y-2">
            {productGroups.slice(0, visible).map((group) => {
              const p = group.lowest.p;
              const s = group.lowest.s;
              const days = priceAgeDays(p);
              const stale = days !== null && days >= STALE_DAYS;
              const phone = s.phones[0];
              const fields = diffFields(group.variants);
              // Shared specs = those that do not differ between options
              const sharedSpecFields = (["cpu", "ram", "storage", "screenSize", "gpu"] as const).filter(
                (f) => !(fields as string[]).includes(f)
              );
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
                        {p.price === 0 ? (
                          "—"
                        ) : (
                          <>
                            {hasMultiplePrices && (
                              <span className="text-[10px] font-normal ml-0.5">من </span>
                            )}
                            {p.price.toLocaleString("ar-EG")}
                          </>
                        )}
                      </span>
                      {p.price !== 0 && (
                        <span className="block text-[10px] text-text-muted">ج.م</span>
                      )}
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
      </div>

      {/* Supplier Form Modal (add or edit) */}
      <SupplierFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setEditingSupplier(null); }}
        onSuccess={invalidate}
        supplier={editingSupplier}
      />

      {/* Direct product add (linked to a chosen supplier) */}
      <ProductFormModal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        onSuccess={invalidate}
        suppliers={suppliers}
        specSuggestions={specSuggestions}
      />

      {/* Paste products from Excel/CSV */}
      <PasteProductsModal
        isOpen={isPasteOpen}
        onClose={() => setIsPasteOpen(false)}
        onSuccess={invalidate}
        suppliers={suppliers}
      />

      {/* Supplier detail drawer */}
      <SupplierDrawer
        supplierId={selectedSupplierId}
        initialData={selectedSupplier ?? undefined}
        onClose={() => setSelectedSupplierId(null)}
        onMutated={invalidate}
        onEditSupplier={() => {
          if (selectedSupplier) {
            setEditingSupplier(selectedSupplier);
            setIsFormOpen(true);
          }
        }}
      />

      {/* Product detail modal (opens from the products tab without opening the supplier) */}
      <ProductDetailModal
        isOpen={!!detailProduct}
        onClose={() => setDetailProduct(null)}
        product={detailProduct?.p ?? null}
        supplier={detailProduct?.s ?? null}
        variants={detailProduct?.variants}
      />

      <ToastViewport toasts={toasts} dismiss={dismiss} />
    </AppShell>
  );
}

