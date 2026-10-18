// app/features/suppliers/components/SupplierDrawer.tsx
"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { CONDITION_LABELS, CONDITION_COLORS, CATEGORY_LABELS, CATEGORY_ICONS, type ClientSupplier, type ClientSupplierDetail, type ClientSupplierProduct } from "../client-types";
import { parseProductsCsv, parsePrice } from "../csv-import";
import { normalizeQuery, matchesProduct } from "../search";
import { telHref, whatsappHref } from "../phone";
import ProductFormModal from "./ProductFormModal";
import PasteProductsModal from "./PasteProductsModal";
import ImportHelpModal from "./ImportHelpModal";
import { useToast, ToastViewport } from "./Toast";

interface SupplierDrawerProps {
  supplierId: string | null;
  onClose: () => void;
  onMutated: () => void;
  onEditSupplier: () => void;
  /** بيانات المورد من القائمة لفتح فوري دون شاشة تحميل */
  initialData?: ClientSupplier;
}

export default function SupplierDrawer({ supplierId, onClose, onMutated, onEditSupplier, initialData }: SupplierDrawerProps) {
  const [supplier, setSupplier] = useState<ClientSupplierDetail | null>(null);
  const [fetching, setFetching] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Product form
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ClientSupplierProduct | null>(null);

  // Delete supplier
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Delete product
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

  // Expand product details
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);

  // Search/filter within products
  const [productSearch, setProductSearch] = useState("");

  // لصق من Excel
  const [isPasteOpen, setIsPasteOpen] = useState(false);

  // تحديث السعر السريع داخل الدرج
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({});
  const [priceSavingId, setPriceSavingId] = useState<string | null>(null);

  // حفظ أحدث بيانات قائمة لفتح فوري دون إعادة تشغيل الأثر عند كل تحديث
  const initialDataRef = useRef<ClientSupplier | undefined>(undefined);
  useEffect(() => { initialDataRef.current = initialData; }, [initialData]);

  // المعرّف المفتوح حالياً: لتجاهل الردود المتأخرة لمورد لم يعد مفتوحاً
  const activeIdRef = useRef<string | null>(null);
  useEffect(() => { activeIdRef.current = supplierId; }, [supplierId]);

  // CSV import
  const [importing, setImporting] = useState(false);
  const [isImportHelpOpen, setIsImportHelpOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const { toasts, show, dismiss } = useToast();

  const refresh = useCallback(async (background = false) => {
    if (!supplierId) return;
    if (background) setSyncing(true); else setFetching(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/suppliers/${supplierId}`);
      const data = await res.json();
      if (activeIdRef.current !== supplierId) return; // ردّ متأخر لمورد لم يعد مفتوحاً
      if (!res.ok) throw new Error(data.error || "فشل تحميل بيانات المورد.");
      setSupplier(data);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetching(false); setSyncing(false);
    }
  }, [supplierId]);

  useEffect(() => {
    if (supplierId) {
      const seed = initialDataRef.current;
      if (seed && String(seed._id) === supplierId) {
        // فتح فوري من بيانات القائمة، ثم مزامنة كاملة (تشمل سجل الأسعار) في الخلفية
        setSupplier({ ...seed, products: seed.products ?? [] } as ClientSupplierDetail);
        refresh(true);
      } else {
        setSupplier(null);
        refresh(false);
      }
      setConfirmDelete(false);
      setDeleteError(null);
      setExpandedProductId(null);
      setProductSearch("");
      setPriceDraft({});
    } else {
      setSupplier(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId, refresh]);

  const handleDeactivate = async () => {
    if (!supplier) return;
    setDeleting(true); setDeleteError(null);
    try {
      const res = await fetch(`/api/suppliers/${supplier._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: false }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "فشل الإلغاء."); }
      onMutated();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false); setConfirmDelete(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!supplier) return;
    setDeletingProductId(productId);
    try {
      const res = await fetch(`/api/suppliers/${supplier._id}/products/${productId}`, { method: "DELETE" });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "فشل الحذف."); }
      setSupplier((s) => s ? { ...s, products: s.products.filter((p) => p._id !== productId) } : s);
      onMutated();
    } catch (err) {
      show(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDeletingProductId(null); setConfirmDeleteProductId(null);
    }
  };

  const handleExportSupplierCSV = () => {
    if (!supplier) return;
    const header = ["اسم المنتج", "التصنيف", "CPU", "RAM", "تخزين", "شاشة", "GPU", "الحالة", "السعر", "متوفر", "ملاحظات"];
    const rows = supplier.products.map((p) => [
      p.name, p.category ? (CATEGORY_LABELS[p.category] ?? p.category) : "", p.cpu ?? "", p.ram ?? "", p.storage ?? "", p.screenSize ?? "",
      p.gpu ?? "", p.condition ? (CONDITION_LABELS[p.condition] ?? p.condition) : "",
      String(p.price), p.isAvailable ? "نعم" : "لا", p.notes ?? "",
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url;
    a.download = `${supplier.name}-products.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTemplate = () => {
    const header = ["اسم المنتج", "السعر", "التصنيف", "CPU", "RAM", "التخزين", "الشاشة", "GPU", "الحالة", "متوفر", "ملاحظات"];
    const sample = ["مثال: Dell XPS 15", "45000", "لاب توب", "i7-12th", "16GB", "512GB SSD", '15.6"', "RTX 4060", "جديد", "نعم", "ضمان سنة"];
    const csv = "\uFEFF" + [header, sample]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url;
    a.download = "supplier-products-template.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    if (!supplier) return;
    setImporting(true);
    try {
      const { items, errors } = parseProductsCsv(await file.text());
      if (items.length === 0) {
        show(errors.length ? errors.join("\n") : "لا توجد صفوف صالحة للاستيراد.", "error");
        return;
      }
      const res = await fetch(`/api/suppliers/${supplier._id}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(items),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الاستيراد.");

      const messages = [`تم الاستيراد:\n• جديد: ${data.created}\n• محدَّث: ${data.updated}`];
      const allErrors: string[] = [...errors, ...((data.errors as string[] | undefined) ?? [])];
      if (allErrors.length) messages.push(`\nتنبيهات (${allErrors.length}):\n${allErrors.slice(0, 15).join("\n")}`);
      show(messages.join("\n"), allErrors.length ? "info" : "success");

      await refresh(true);
      onMutated();
    } catch (err) {
      show(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setImporting(false);
    }
  };

  const specSuggestions = useMemo(() => {
    const uniq = (vals: (string | undefined)[]) =>
      [...new Set(vals.map((v) => (v ?? "").trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
    const prods = supplier?.products ?? [];
    return { cpu: uniq(prods.map((p) => p.cpu)), ram: uniq(prods.map((p) => p.ram)), storage: uniq(prods.map((p) => p.storage)) };
  }, [supplier]);

  const handleQuickPrice = async (product: ClientSupplierProduct) => {
    if (!supplier) return;
    const raw = priceDraft[product._id];
    if (raw === undefined) return;
    const p = parsePrice(raw);
    if (!Number.isFinite(p) || p < 0) { show("السعر غير صالح.", "error"); return; }
    if (p === product.price) { setPriceDraft((d) => { const n = { ...d }; delete n[product._id]; return n; }); return; }
    setPriceSavingId(product._id);
    try {
      const res = await fetch(`/api/suppliers/${supplier._id}/products/${product._id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ price: p }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "فشل تحديث السعر."); }
      setSupplier((s) => s ? { ...s, products: s.products.map((x) => x._id === product._id ? { ...x, price: p, priceHistory: [...(x.priceHistory ?? []), { price: p, date: new Date().toISOString() }] } : x) } : s);
      setPriceDraft((d) => { const n = { ...d }; delete n[product._id]; return n; });
      onMutated();
      show("تم تحديث السعر.", "success");
    } catch (err) {
      show(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPriceSavingId(null);
    }
  };

  if (!supplierId) return null;

  const productQuery = normalizeQuery(productSearch);
  const filteredProducts = supplier?.products.filter((p) => matchesProduct(p, productQuery)) ?? [];

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[50] bg-black/50 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed inset-y-0 right-0 z-[51] w-full max-w-md bg-surface border-l border-border shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <button onClick={onClose} className="p-2 rounded-lg text-text-muted hover:text-text hover:bg-bg transition-colors" aria-label="إغلاق">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
          </button>
          <span className="text-sm font-bold text-text-muted">تفاصيل المورد</span>
          <button
            onClick={() => { onEditSupplier(); }}
            className="p-2 rounded-lg text-text-muted hover:text-primary hover:bg-primary/10 transition-colors text-sm"
            aria-label="تعديل"
          >✏️</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {fetching && !supplier && (
            <div className="flex items-center justify-center py-20">
              <p className="text-sm text-text-muted animate-pulse">جاري التحميل...</p>
            </div>
          )}

          {fetchError && !supplier && (
            <div className="p-4">
              <div className="p-3 text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">{fetchError}</div>
            </div>
          )}

          {supplier && supplier._id === supplierId && (
            <>
              {syncing && (
                <div className="px-4 pt-2">
                  <p className="text-[11px] text-primary animate-pulse">يتم التحديث…</p>
                </div>
              )}
              {/* Supplier info card */}
              <div className="p-4 space-y-3">
                <div className="bg-bg border border-border rounded-2xl p-4 space-y-2">
                  <div className="flex items-start justify-between gap-1">
                    <div className="flex">
                      <h2 className="text-lg font-bold text-text">{supplier.name}</h2>
                      {/* <span className="text-[10px] text-center font-mono text-text-muted bg-bg border border-border rounded-md px-2 py-0.5">{supplier.code}</span> */}
                    </div>
                    <span className={`text-xs font-bold px-2 py-1 rounded-full ${supplier.isActive ? "text-emerald-500 bg-emerald-500/10" : "text-rose-500 bg-rose-500/10"}`}>
                      {supplier.isActive ? "نشط" : "غير نشط"}
                    </span>
                  </div>

                  {supplier.phones.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {supplier.phones.map((phone) => {
                        const wa = whatsappHref(phone);
                        return (
                          <div key={phone} className="flex items-stretch rounded-lg overflow-hidden border border-border">
                            <a href={telHref(phone)} className="text-xs text-primary bg-primary/10 px-2.5 py-1.5 font-mono hover:bg-primary/20 transition-colors">
                              📞 {phone}
                            </a>
                            {wa && (
                              <a href={wa} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-2.5 py-1.5 hover:bg-emerald-500/20 transition-colors flex items-center">
                                واتساب
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {supplier.address && (
                    <p className="text-xs text-text-muted flex items-center gap-1.5">📍 {supplier.address}</p>
                  )}
                  {(supplier.website || supplier.facebook) && (
                    <div className="flex flex-wrap gap-2">
                      {supplier.website && (
                        <a
                          href={supplier.website} target="_blank" rel="noopener noreferrer"
                          title={supplier.website}
                          className="text-xs font-bold text-primary bg-primary/10 px-2 py-1 rounded-lg hover:bg-primary/20 transition-colors flex items-center gap-1"
                        >
                          🔗 الموقع
                        </a>
                      )}
                      {supplier.facebook && (
                        <a
                          href={supplier.facebook} target="_blank" rel="noopener noreferrer"
                          title={supplier.facebook}
                          className="text-xs font-bold text-blue-500 bg-blue-500/10 px-2 py-1 rounded-lg hover:bg-blue-500/20 transition-colors flex items-center gap-1"
                        >
                          📘 فيسبوك
                        </a>
                      )}
                    </div>
                  )}
                  {supplier.notes && (
                    <p className="text-xs text-text-muted bg-amber-500/5 border border-amber-500/20 rounded-xl p-2">💬 {supplier.notes}</p>
                  )}

                  <p className="text-xs text-text-muted">
                    عدد المنتجات: <span className="font-bold text-text">{supplier.products.length}</span>
                  </p>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => { setEditingProduct(null); setIsProductModalOpen(true); }}
                    className="flex-1 py-2 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-1.5"
                  >
                    <span>+</span> إضافة منتج
                  </button>
                  <button
                    onClick={() => importInputRef.current?.click()}
                    disabled={importing}
                    title="أعمدة الملف: اسم المنتج، السعر، التصنيف، CPU، RAM، التخزين، الشاشة، GPU، الحالة، متوفر، ملاحظات"
                    className="shrink-0 py-2 px-3 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center gap-1.5 hover:border-primary hover:text-primary transition-colors disabled:opacity-60"
                  >
                    {importing ? "..." : "⬆️ استيراد"}
                  </button>
                  <input
                    ref={importInputRef} type="file" accept=".csv,text/csv" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportFile(f); e.target.value = ""; }}
                  />
                  <button
                    onClick={handleDownloadTemplate}
                    title="تنزيل ملف قالب فارغ بعناوين الأعمدة الصحيحة"
                    className="shrink-0 py-2 px-3 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center gap-1.5 hover:border-primary hover:text-primary transition-colors"
                  >
                    📄 قالب
                  </button>
                  <button
                    onClick={() => setIsImportHelpOpen(true)}
                    title="دليل أعمدة ملف الاستيراد والقيم المقبولة"
                    aria-label="مساعدة الاستيراد"
                    className="shrink-0 py-2 px-3 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center gap-1.5 hover:border-primary hover:text-primary transition-colors"
                  >
                    📖
                  </button>
                  <button
                    onClick={() => setIsPasteOpen(true)}
                    title="لصق صفوف منسوخة من Excel"
                    className="shrink-0 py-2 px-3 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center gap-1.5 hover:border-primary hover:text-primary transition-colors"
                  >
                    📋 لصق
                  </button>
                  <button
                    onClick={handleExportSupplierCSV}
                    className="shrink-0 py-2 px-3 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform flex items-center gap-1.5 hover:border-primary hover:text-primary transition-colors"
                  >
                    📥 CSV
                  </button>
                </div>
              </div>

              {/* Products list */}
              <div className="px-4 pb-4 space-y-2">
                {/* Search */}
                {supplier.products.length > 3 && (
                  <div className="relative">
                    <input
                      type="text" enterKeyHint="search" value={productSearch} onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="بحث في المنتجات..."
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pr-3 pl-9"
                    />
                    {productSearch && (
                      <button onClick={() => setProductSearch("")} aria-label="مسح البحث" className="absolute left-1 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-text-muted text-sm active:bg-border">✕</button>
                    )}
                  </div>
                )}

                <h3 className="text-xs font-bold text-text-muted uppercase tracking-wider pt-1">
                  المنتجات {filteredProducts.length > 0 ? `(${filteredProducts.length})` : ""}
                </h3>

                {filteredProducts.length === 0 && (
                  <div className="text-center py-8">
                    <p className="text-3xl mb-2">📭</p>
                    <p className="text-sm text-text-muted">
                      {productSearch ? "لا توجد نتائج" : "لا توجد منتجات بعد"}
                    </p>
                  </div>
                )}

                {filteredProducts.map((product) => {
                  const isExpanded = expandedProductId === product._id;
                  const isDeleting = deletingProductId === product._id;
                  const isConfirmingDelete = confirmDeleteProductId === product._id;

                  return (
                    <div key={product._id} className="bg-bg border border-border rounded-2xl overflow-hidden">
                      {/* Product row */}
                      <button
                        className="w-full text-right p-3 flex items-center gap-3 hover:bg-primary/5 transition-colors"
                        onClick={() => setExpandedProductId(isExpanded ? null : product._id)}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-text truncate">{product.name}</span>
                            {product.category && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-text-muted bg-border">
                                {CATEGORY_ICONS[product.category]} {CATEGORY_LABELS[product.category]}
                              </span>
                            )}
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
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {product.cpu && <span className="text-[10px] text-text-muted">{product.cpu}</span>}
                            {product.ram && <span className="text-[10px] text-text-muted">• {product.ram}</span>}
                            {product.storage && <span className="text-[10px] text-text-muted">• {product.storage}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-sm font-bold text-primary">{product.price.toLocaleString("ar-EG")} ج.م</span>
                          <span className="block text-[10px] text-text-muted mt-0.5">{isExpanded ? "▲" : "▼"}</span>
                        </div>
                      </button>

                      {/* Expanded details */}
                      {isExpanded && (
                        <div className="border-t border-border p-3 space-y-2 bg-surface">
                          {/* Specs grid */}
                          {(product.screenSize || product.gpu || product.specs) && (
                            <div className="grid grid-cols-2 gap-1.5 text-xs">
                              {product.screenSize && (
                                <div className="bg-bg rounded-lg p-2">
                                  <span className="text-text-muted block">الشاشة</span>
                                  <span className="font-bold text-text">{product.screenSize}</span>
                                </div>
                              )}
                              {product.gpu && (
                                <div className="bg-bg rounded-lg p-2">
                                  <span className="text-text-muted block">GPU</span>
                                  <span className="font-bold text-text">{product.gpu}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {product.specs && (
                            <p className="text-xs text-text-muted bg-bg rounded-lg p-2">{product.specs}</p>
                          )}
                          {product.notes && (
                            <p className="text-xs text-amber-600 bg-amber-500/10 rounded-lg p-2">💬 {product.notes}</p>
                          )}

                          {/* Price history */}
                          {(product.priceHistory?.length ?? 0) > 1 && (
                            <div>
                              <p className="text-[10px] font-bold text-text-muted mb-1">سجل الأسعار:</p>
                              <div className="space-y-1">
                                {[...(product.priceHistory ?? [])].reverse().slice(0, 5).map((entry, i) => (
                                  <div key={i} className="flex items-center justify-between text-xs text-text-muted">
                                    <span>{new Date(entry.date).toLocaleDateString("ar-EG")}</span>
                                    <span className="font-bold text-text">{entry.price.toLocaleString("ar-EG")} ج.م</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* تحديث السعر السريع */}
                          <div className="flex items-center gap-2 pt-1">
                            <label className="text-[11px] font-bold text-text-muted shrink-0">تحديث السعر:</label>
                            <input
                              type="text" inputMode="decimal"
                              value={priceDraft[product._id] ?? String(product.price)}
                              onChange={(e) => setPriceDraft((d) => ({ ...d, [product._id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === "Enter") handleQuickPrice(product); }}
                              className="flex-1 min-w-0 h-11 bg-surface border border-border rounded-lg px-3 text-sm text-text focus:outline-none focus:border-primary"
                            />
                            <button
                              onClick={() => handleQuickPrice(product)}
                              disabled={priceSavingId === product._id || priceDraft[product._id] === undefined}
                              className="shrink-0 h-11 px-4 bg-primary text-white text-sm font-bold rounded-lg active:scale-95 transition-transform disabled:opacity-40"
                            >
                              {priceSavingId === product._id ? "..." : "تحديث"}
                            </button>
                          </div>

                          {/* Actions */}
                          <div className="flex gap-2 pt-1">
                            <button
                              onClick={() => { setEditingProduct(product); setIsProductModalOpen(true); }}
                              className="flex-1 py-1.5 bg-primary/10 text-primary text-xs font-bold rounded-lg active:scale-95 transition-transform"
                            >
                              ✏️ تعديل
                            </button>
                            {isConfirmingDelete ? (
                              <div className="flex gap-1 flex-1">
                                <button
                                  onClick={() => setConfirmDeleteProductId(null)}
                                  className="flex-1 py-1.5 bg-bg border border-border text-text-muted text-xs font-bold rounded-lg"
                                  disabled={isDeleting}
                                >
                                  إلغاء
                                </button>
                                <button
                                  onClick={() => handleDeleteProduct(product._id)}
                                  disabled={isDeleting}
                                  className="flex-1 py-1.5 bg-rose-500 text-white text-xs font-bold rounded-lg active:scale-95 transition-transform disabled:opacity-60"
                                >
                                  {isDeleting ? "..." : "تأكيد الحذف"}
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteProductId(product._id)}
                                className="flex-1 py-1.5 bg-rose-500/10 text-rose-500 text-xs font-bold rounded-lg active:scale-95 transition-transform"
                              >
                                🗑️ حذف
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Deactivate supplier */}
              {/* <div className="px-4 pb-6">
                <div className="border-t border-border pt-4">
                  {deleteError && (
                    <p className="text-xs text-rose-500 mb-2">{deleteError}</p>
                  )}
                  {confirmDelete ? (
                    <div className="flex gap-2">
                      <button onClick={() => setConfirmDelete(false)} className="flex-1 py-2 bg-bg border border-border text-text-muted text-xs font-bold rounded-xl">إلغاء</button>
                      <button onClick={handleDeactivate} disabled={deleting} className="flex-1 py-2 bg-rose-500 text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-60">
                        {deleting ? "جاري الإلغاء..." : "تأكيد الإيقاف"}
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(true)} className="w-full py-2 bg-rose-500/10 text-rose-500 text-xs font-bold rounded-xl active:scale-95 transition-transform">
                      🚫 إيقاف تفعيل المورد
                    </button>
                  )}
                </div>
              </div> */}
            </>
          )}
        </div>
      </div>

      {/* Import help modal */}
      <ImportHelpModal isOpen={isImportHelpOpen} onClose={() => setIsImportHelpOpen(false)} />

      {/* Product Form Modal */}
      {supplier && (
        <ProductFormModal
          isOpen={isProductModalOpen}
          onClose={() => { setIsProductModalOpen(false); setEditingProduct(null); }}
          onSuccess={() => { refresh(true); onMutated(); }}
          supplierId={supplier._id}
          product={editingProduct}
          specSuggestions={specSuggestions}
        />
      )}

      {supplier && (
        <PasteProductsModal
          isOpen={isPasteOpen}
          onClose={() => setIsPasteOpen(false)}
          onSuccess={() => { refresh(true); onMutated(); }}
          supplierId={supplier._id}
        />
      )}

      <ToastViewport toasts={toasts} dismiss={dismiss} />
    </>
  );
}

