// app/suppliers/page.tsx
"use client";

import { useState, useMemo } from "react";
import AppShell from "@/components/layout/AppShell";
import LoginModal from "@/features/finance/components/LoginModal";
import { useSuppliersData } from "@/features/suppliers/hooks/useSuppliersData";
import SupplierFormModal from "@/features/suppliers/components/SupplierFormModal";
import SupplierDrawer from "@/features/suppliers/components/SupplierDrawer";
import ProductFormModal from "@/features/suppliers/components/ProductFormModal";
import { CATEGORY_ICONS, type ClientSupplier, type ClientSupplierProduct } from "@/features/suppliers/client-types";
import { normalizeQuery, matchesProduct, matchesSupplierFields } from "@/features/suppliers/search";
import { parseSuppliersCsv } from "@/features/suppliers/csv-import";
import { useEffect, useRef } from "react";

type AuthStatus = "checking" | "authenticated" | "unauthenticated";
type PriceOp = "lt" | "gt";

/** يحوّل قيمة حقل السعر إلى رقم صالح، أو null إن كانت فارغة/غير صالحة. */
const parsePrice = (v: string): number | null => {
  const t = v.trim();
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

export default function SuppliersPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [priceOp, setPriceOp] = useState<PriceOp>("lt");
  const [priceValue, setPriceValue] = useState("");
  const [debouncedPrice, setDebouncedPrice] = useState("");
  const [cpuFilter, setCpuFilter] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<ClientSupplier | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [isSupplierMenuOpen, setIsSupplierMenuOpen] = useState(false);
  const supplierMenuRef = useRef<HTMLDivElement>(null);
  const supplierImportRef = useRef<HTMLInputElement>(null);
  const [importingSuppliers, setImportingSuppliers] = useState(false);

  // ── Auth check ─────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/suppliers");
        setAuthStatus(res.status === 401 || res.status === 403 ? "unauthenticated" : "authenticated");
      } catch {
        setAuthStatus("unauthenticated");
      }
    })();
  }, []);

  // ── Close menus on outside tap / Escape ────────────────────
  useEffect(() => {
    if (!isExportOpen && !isSupplierMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (exportMenuRef.current && !exportMenuRef.current.contains(t)) setIsExportOpen(false);
      if (supplierMenuRef.current && !supplierMenuRef.current.contains(t)) setIsSupplierMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setIsExportOpen(false); setIsSupplierMenuOpen(false); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isExportOpen, isSupplierMenuOpen]);

  // ── تأخير تطبيق البحث/فلتر السعر حتى يتوقف المستخدم عن الكتابة ──
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedPrice(priceValue);
    }, 300);
    return () => clearTimeout(t);
  }, [search, priceValue]);

  const { suppliers, loading, refreshing, invalidate } = useSuppliersData(authStatus === "authenticated");

  // خيارات المعالج المتاحة فعلاً في المنتجات (قيمة معروضة مبنية على القيمة المطبَّعة)
  const cpuOptions = useMemo(() => {
    const map = new Map<string, string>(); // normalized → display
    for (const s of suppliers) {
      for (const p of s.products ?? []) {
        const raw = (p.cpu ?? "").trim();
        if (raw) {
          const k = normalizeQuery(raw);
          if (!map.has(k)) map.set(k, raw);
        }
      }
    }
    return [...map.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [suppliers]);

  // البحث + فلتر السعر + فلتر المعالج يغطون بيانات المورد وكل حقول منتجاته
  const [matchedMap, filtered] = useMemo(() => {
    const q = normalizeQuery(debouncedSearch);
    const pv = parsePrice(debouncedPrice);
    const cpuKey = normalizeQuery(cpuFilter);
    const productFilterOn = pv !== null || cpuKey !== "";

    if (!q && !productFilterOn) return [new Map<string, ClientSupplierProduct[]>(), suppliers] as const;

    const map = new Map<string, ClientSupplierProduct[]>();
    const list: ClientSupplier[] = [];
    for (const s of suppliers) {
      const matched = (s.products ?? []).filter(
        (p) =>
          (!q || matchesProduct(p, q)) &&
          (pv === null || (priceOp === "lt" ? p.price <= pv : p.price >= pv)) &&
          (cpuKey === "" || normalizeQuery(p.cpu) === cpuKey)
      );
      if (matched.length > 0) map.set(s._id, matched);
      // عند تفعيل فلتر منتجات لا نُظهر موردًا بلا منتجات مطابقة
      if (matched.length > 0 || (!productFilterOn && matchesSupplierFields(s, q))) list.push(s);
    }
    return [map, list] as const;
  }, [suppliers, debouncedSearch, debouncedPrice, priceOp, cpuFilter]);

  const activePrice = parsePrice(debouncedPrice);
  const cpuActive = cpuFilter !== "";
  const matchedCount = useMemo(
    () => filtered.reduce((acc, s) => acc + (matchedMap.get(s._id)?.length ?? 0), 0),
    [filtered, matchedMap]
  );

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s._id === selectedSupplierId) ?? null,
    [suppliers, selectedSupplierId]
  );

  const handleExportAll = async (format: "json" | "csv") => {
    if (format === "csv") {
      window.open("/api/suppliers/export?format=csv", "_blank");
    } else {
      const res = await fetch("/api/suppliers/export?format=json");
      if (!res.ok) { alert("فشل التصدير."); return; }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `suppliers-export-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleExportSuppliersCsv = () => {
    window.open("/api/suppliers/export?format=suppliers", "_blank");
  };

  const handleDownloadSupplierTemplate = () => {
    const header = ["اسم المورد", "الكود", "الهواتف", "العنوان", "الموقع", "فيسبوك", "ملاحظات"];
    const sample = ["مثال: شركة التقنية", "", "01000000000، 01111111111", "القاهرة - مدينة نصر", "www.example.com", "www.facebook.com/example", "خصم 5% على الكمية"];
    const csv = "\uFEFF" + [header, sample]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "suppliers-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSuppliers = async (file: File) => {
    setImportingSuppliers(true);
    try {
      const { items, errors } = parseSuppliersCsv(await file.text());
      if (items.length === 0) {
        alert(errors.length ? errors.join("\n") : "لا توجد صفوف صالحة للاستيراد.");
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
      alert(messages.join("\n"));

      invalidate();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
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
        <LoginModal onSuccess={() => setAuthStatus("authenticated")} />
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
                {(activePrice !== null || cpuActive) && <span className="text-primary font-bold"> · النتائج: {matchedCount} منتج</span>}
                {refreshing && <span className="mr-2 text-primary animate-pulse">يتحدث...</span>}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Supplier import/export menu (tap-friendly) */}
            <div className="relative" ref={supplierMenuRef}>
              <button
                type="button"
                onClick={() => setIsSupplierMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={isSupplierMenuOpen}
                disabled={importingSuppliers}
                title="بيانات الموردين: استيراد / قالب / تصدير"
                className={`p-2.5 rounded-xl bg-bg border text-base leading-none transition-colors disabled:opacity-60 ${isSupplierMenuOpen
                  ? "border-primary text-primary"
                  : "border-border text-text-muted hover:text-primary hover:border-primary"
                  }`}
              >
                {importingSuppliers ? "⏳" : "🏪"}
              </button>
              <div
                role="menu"
                className={`absolute right-0 top-full mt-1.5 min-w-[170px] bg-surface border border-border rounded-xl shadow-lg overflow-hidden z-20 origin-top-right transition duration-150 ease-out ${isSupplierMenuOpen ? "opacity-100 scale-100 pointer-events-auto" : "opacity-0 scale-95 pointer-events-none"
                  }`}
              >
                <button
                  type="button" role="menuitem"
                  onClick={() => { setIsSupplierMenuOpen(false); supplierImportRef.current?.click(); }}
                  className="w-full text-right px-3 py-2.5 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors"
                >
                  ⬆️ استيراد موردين (CSV)
                </button>
                <button
                  type="button" role="menuitem"
                  onClick={() => { setIsSupplierMenuOpen(false); handleDownloadSupplierTemplate(); }}
                  className="w-full text-right px-3 py-2.5 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors"
                >
                  📄 قالب موردين
                </button>
                <button
                  type="button" role="menuitem"
                  onClick={() => { setIsSupplierMenuOpen(false); handleExportSuppliersCsv(); }}
                  className="w-full text-right px-3 py-2.5 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors"
                >
                  📥 تصدير موردين (CSV)
                </button>
              </div>
            </div>
            <input
              ref={supplierImportRef} type="file" accept=".csv,text/csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportSuppliers(f); e.target.value = ""; }}
            />
            {/* Export dropdown (tap-friendly) */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={isExportOpen}
                title="تصدير"
                className={`p-2.5 rounded-xl bg-bg border text-base leading-none transition-colors ${isExportOpen
                  ? "border-primary text-primary"
                  : "border-border text-text-muted hover:text-primary hover:border-primary"
                  }`}
              >
                📥
              </button>
              <div
                role="menu"
                className={`absolute right-0 top-full mt-1.5 min-w-[150px] bg-surface border border-border rounded-xl shadow-lg overflow-hidden z-20 origin-top-right transition duration-150 ease-out ${isExportOpen ? "opacity-100 scale-100 pointer-events-auto" : "opacity-0 scale-95 pointer-events-none"
                  }`}
              >
                <button
                  type="button" role="menuitem"
                  onClick={() => { setIsExportOpen(false); handleExportAll("csv"); }}
                  className="w-full text-right px-3 py-2.5 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors"
                >
                  📄 تصدير CSV
                </button>
                <button
                  type="button" role="menuitem"
                  onClick={() => { setIsExportOpen(false); handleExportAll("json"); }}
                  className="w-full text-right px-3 py-2.5 text-xs font-medium text-text hover:bg-bg active:bg-bg transition-colors"
                >
                  📦 تصدير JSON
                </button>
              </div>
            </div>
            {/* Add product (يُربط بمورد من داخل النموذج) */}
            <button
              type="button"
              onClick={() => setIsProductModalOpen(true)}
              title="إضافة منتج وربطه بمورد"
              className="flex items-center gap-1 px-3 py-2.5 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-colors hover:text-primary hover:border-primary"
            >
              <span className="text-base leading-none">📦</span>
              <span>منتج</span>
            </button>
            {/* Add supplier */}
            <button
              onClick={() => { setEditingSupplier(null); setIsFormOpen(true); }}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform"
            >
              <span className="text-base leading-none">+</span>
              <span>إضافة</span>
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالمورد، المنتج، المواصفات، السعر..."
            className="w-full bg-bg border border-border rounded-2xl px-4 py-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pr-10"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted text-base">🔍</span>
          {search && (
            <button onClick={() => setSearch("")} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-xs hover:text-text">✕</button>
          )}
        </div>

        {/* Filters: price + cpu */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-bg border border-border rounded-xl p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setPriceOp("lt")}
              title="سعر أقل من أو يساوي"
              className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors ${priceOp === "lt" ? "bg-primary text-white" : "text-text-muted hover:text-text"
                }`}
            >
              <span className="font-mono">≤</span> أقل من
            </button>
            <button
              type="button"
              onClick={() => setPriceOp("gt")}
              title="سعر أعلى من أو يساوي"
              className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors ${priceOp === "gt" ? "bg-primary text-white" : "text-text-muted hover:text-text"
                }`}
            >
              <span className="font-mono">≥</span> أعلى من
            </button>
          </div>
          <div className="relative flex-1 min-w-[130px]">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={priceValue}
              onChange={(e) => setPriceValue(e.target.value)}
              placeholder="فلترة بالسعر (ج.م)"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pl-8"
            />
            {priceValue && (
              <button
                onClick={() => setPriceValue("")}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted text-xs hover:text-text"
                aria-label="مسح فلتر السعر"
              >
                ✕
              </button>
            )}
          </div>
          {cpuOptions.length > 0 && (
            <div className="relative flex-1 min-w-[130px]">
              <select
                value={cpuFilter}
                onChange={(e) => setCpuFilter(e.target.value)}
                aria-label="فلترة بالمُعالج"
                title="فلترة بالمُعالج"
                className={`w-full appearance-none bg-bg border rounded-xl py-2 pr-3 pl-8 text-sm focus:outline-none transition-colors ${cpuFilter ? "border-primary text-primary font-bold" : "border-border text-text"
                  }`}
              >
                <option value="">كل المعالجات</option>
                {cpuOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-xs pointer-events-none">▾</span>
            </div>
          )}
        </div>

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
        {!loading && suppliers.length > 0 && filtered.length === 0 && (
          <div className="text-center py-12">
            <p className="text-4xl mb-3">🔍</p>
            <p className="text-sm text-text-muted">
              لا توجد نتائج مطابقة
              {search && ` لـ "${search}"`}
              {activePrice !== null && ` (سعر ${priceOp === "lt" ? "أقل من أو يساوي" : "أعلى من أو يساوي"} ${activePrice.toLocaleString("ar-EG")})`}
              {cpuActive && ` (معالج: ${cpuFilter})`}
            </p>
          </div>
        )}

        {/* Suppliers list */}
        {!loading && filtered.length > 0 && (
          <div className="space-y-3">
            {filtered.map((supplier) => {
              const matched = matchedMap.get(supplier._id) ?? [];
              return (
                <button
                  key={supplier._id}
                  onClick={() => setSelectedSupplierId(supplier._id)}
                  className="w-full text-right bg-bg border border-border rounded-2xl p-4 hover:border-primary/50 active:scale-[0.99] transition-all space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-text truncate">{supplier.name}</span>
                        <span className="text-[10px] font-mono text-text-muted bg-border rounded px-1.5 py-0.5 shrink-0">{supplier.code}</span>
                        {!supplier.isActive && (
                          <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 rounded px-1.5 py-0.5 shrink-0">موقوف</span>
                        )}
                      </div>
                      {supplier.phones.length > 0 && (
                        <p className="text-xs text-text-muted mt-1 flex items-center gap-1">
                          <span>📞</span>
                          <span>{supplier.phones.slice(0, 2).join(" · ")}{supplier.phones.length > 2 ? ` +${supplier.phones.length - 2}` : ""}</span>
                        </p>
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
                      {matched.map((p) => {
                        const specs =
                          [p.cpu, p.ram, p.storage, p.screenSize, p.gpu].filter(Boolean).join(" · ") || p.specs || "";
                        return (
                          <div key={p._id} className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13px] text-text truncate">
                                {p.category ? `${CATEGORY_ICONS[p.category]} ` : ""}{p.name}
                                {!p.isAvailable && <span className="text-text-muted"> · غير متوفر</span>}
                              </p>
                              {specs && <p className="text-[12px] text-text-muted truncate">{specs}</p>}
                            </div>
                            <span className="text-[11px] font-bold text-primary shrink-0">{p.price.toLocaleString("ar-EG")}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </button>
              );
            })}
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
      />

      {/* Supplier detail drawer */}
      <SupplierDrawer
        supplierId={selectedSupplierId}
        onClose={() => setSelectedSupplierId(null)}
        onMutated={invalidate}
        onEditSupplier={() => {
          if (selectedSupplier) {
            setEditingSupplier(selectedSupplier);
            setIsFormOpen(true);
          }
        }}
      />
    </AppShell>
  );
}

