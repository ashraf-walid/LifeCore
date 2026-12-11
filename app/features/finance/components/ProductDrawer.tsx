// features/finance/components/ProductDrawer.tsx
"use client";

import { useState, useEffect, useCallback } from "react";
import { formatMoney, formatNumber, TRANSACTION_TYPE_CONFIG } from "../utils";
import Portal from "./Portal";
import type { ClientTransaction, ClientProduct } from "../client-types";
import {
  PRODUCT_KEY_PREFIX,
  fetchFinanceVersion,
  readVersionStamp,
} from "../hooks/useFinanceData";

interface ProductDetail extends ClientProduct {
  transactions: ClientTransaction[];
  transactionCount?: number;
}

interface ProductDrawerProps {
  productId: string | null;
  onClose: () => void;
  onMutated: () => void;
  onEditTransaction?: (tx: ClientTransaction) => void;
}

export default function ProductDrawer({
  productId,
  onClose,
  onMutated,
  onEditTransaction,
}: ProductDrawerProps) {
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // ── Edit product ─────────────────────────────────────────
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ── Delete product ───────────────────────────────────────
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // ── Load more transactions ────────────────────────────
  const [txLoadingMore, setTxLoadingMore] = useState(false);

  // ── Delete single transaction ────────────────────────────
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);
  const [txDeleteErrors, setTxDeleteErrors] = useState<Record<string, string>>({});

  const applyProduct = useCallback((data: ProductDetail) => {
    setProduct(data);
    setEditName(data.name || "");
    setEditPrice(String(data.purchasePrice ?? 0));
    setEditNotes(data.notes || "");
  }, []);

  // Persistent, version-gated cache (same pattern as PersonDrawer):
  // instant render from localStorage, refetch only when data changed.
  const refreshProduct = useCallback(async (force = false) => {
    if (!productId) return;
    setFetchError(null);

    let cached: { version: string | null; data: ProductDetail } | null = null;
    if (!force) {
      try {
        const raw = localStorage.getItem(`${PRODUCT_KEY_PREFIX}${productId}`);
        cached = raw ? JSON.parse(raw) : null;
      } catch {
        cached = null;
      }
      if (cached?.data) {
        applyProduct(cached.data);
        setFetching(false);
        const version = await fetchFinanceVersion();
        if (!version || cached.version === version) return;
      }
    }

    if (!cached?.data) setFetching(true);
    try {
      const res = await fetch(`/api/finance/products/${productId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل تحميل بيانات الأصل.");
      applyProduct(data);
      const version = (await fetchFinanceVersion()) ?? readVersionStamp()?.version ?? null;
      try {
        localStorage.setItem(
          `${PRODUCT_KEY_PREFIX}${productId}`,
          JSON.stringify({ version, data })
        );
      } catch {
        // ignore
      }
    } catch (err) {
      if (!cached?.data) {
        setFetchError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setFetching(false);
    }
  }, [productId, applyProduct]);

  // Load next page of transactions and append
  const loadMoreProductTxs = useCallback(async () => {
    if (!product || txLoadingMore) return;
    setTxLoadingMore(true);
    try {
      const res = await fetch(`/api/finance/products/${product._id}?limit=20&skip=${product.transactions.length}`);
      if (!res.ok) return;
      const data = await res.json();
      setProduct((p) => p ? { ...p, transactions: [...p.transactions, ...data.transactions] } : p);
    } catch { /* silent */ }
    finally { setTxLoadingMore(false); }
  }, [product, txLoadingMore]);

  useEffect(() => {
    if (productId) {
      refreshProduct();
      setEditing(false);
      setConfirmDelete(false);
      setDeleteError(null);
      setSaveError(null);
    } else {
      setProduct(null);
    }
  }, [productId, refreshProduct]);

  // ── Save product edits ───────────────────────────────────
  const handleSave = async () => {
    if (!product) return;
    if (!editName.trim()) {
      setSaveError("اسم الأصل مطلوب.");
      return;
    }
    const pNum = parseFloat(editPrice);
    if (isNaN(pNum) || pNum < 0) {
      setSaveError("سعر الشراء يجب أن يكون رقماً موجباً أو صفراً.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/finance/products/${product._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          purchasePrice: pNum,
          notes: editNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل حفظ التعديلات.");
      setProduct((prev) => (prev ? { ...prev, ...data } : prev));
      setEditing(false);
      onMutated();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // ── Delete product ───────────────────────────────────────
  const handleDeleteProduct = async () => {
    if (!product) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/finance/products/${product._id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل حذف الأصل.");
      onMutated();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  // ── Delete a single transaction ──────────────────────────
  const handleDeleteTx = async (txId: string) => {
    setDeletingTxId(txId);
    setTxDeleteErrors((prev) => {
      const n = { ...prev };
      delete n[txId];
      return n;
    });
    try {
      const res = await fetch(`/api/finance/transactions/${txId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل حذف المعاملة.");
      setConfirmDeleteTxId(null);
      await refreshProduct(true);
      onMutated();
    } catch (err) {
      setTxDeleteErrors((prev) => ({
        ...prev,
        [txId]: err instanceof Error ? err.message : String(err),
      }));
      setConfirmDeleteTxId(null);
    } finally {
      setDeletingTxId(null);
    }
  };

  if (!productId) return null;

  const totalValue =
    product?.inventoryValue !== undefined && product.inventoryValue !== null && product.inventoryValue > 0
      ? product.inventoryValue
      : (product?.quantity || 0) * (product?.averageCost || product?.purchasePrice || 0);

  const unitCost =
    product?.averageCost && product.averageCost > 0
      ? product.averageCost
      : product?.purchasePrice || (product && product.quantity > 0 && totalValue > 0 ? totalValue / product.quantity : 0);

  return (
    <Portal>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer */}
      <div
        className="fixed inset-x-0 bottom-0 z-[100] flex flex-col bg-surface border-t border-border rounded-t-3xl shadow-2xl max-h-[90dvh]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-border" />
        </div>

        {/* Loading */}
        {fetching && (
          <div className="flex-1 flex items-center justify-center py-16">
            <p className="text-sm text-text-muted animate-pulse">جاري التحميل...</p>
          </div>
        )}

        {/* Error */}
        {fetchError && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
            <p className="text-sm text-rose-500">{fetchError}</p>
            <button onClick={onClose} className="text-xs text-text-muted underline">
              إغلاق
            </button>
          </div>
        )}

        {/* Loaded */}
        {product && !fetching && (
          <>
            {/* ── Fixed Header ───────────────────────────────── */}
            <div className="px-5 pt-2 pb-3 border-b border-border shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center text-xl shrink-0">
                    🪙
                  </div>
                  <div className="min-w-0">
                    {editing ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="اسم الأصل"
                        className="text-base font-bold bg-bg border border-primary rounded-xl px-2 py-1 w-full focus:outline-none"
                      />
                    ) : (
                      <h2 className="text-base font-bold truncate">{product.name}</h2>
                    )}
                    <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mt-0.5 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      الكمية المتوفرة: {formatNumber(product.quantity)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!editing && (
                    <button
                      onClick={() => {
                        setEditing(true);
                        setSaveError(null);
                      }}
                      className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:text-primary hover:border-primary transition-colors text-sm"
                      title="تعديل بيانات الأصل"
                    >
                      ✏️
                    </button>
                  )}
                  <button
                    onClick={onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:bg-border/40 transition-colors"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Edit Product Fields */}
              {editing && (
                <div className="mt-3 space-y-2">
                  <div>
                    <label className="text-[10px] text-text-muted font-bold block mb-1">
                      سعر الشراء المرجعي (ج.م)
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="سعر الشراء"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-text-muted font-bold block mb-1">
                      ملاحظات
                    </label>
                    <input
                      type="text"
                      placeholder="ملاحظات حول الأصل..."
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
                    />
                  </div>
                  {saveError && (
                    <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                      {saveError}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      onClick={handleSave}
                      disabled={saving}
                      className="flex-1 py-2 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                    >
                      {saving ? "جاري الحفظ..." : "حفظ"}
                    </button>
                    <button
                      onClick={() => {
                        setEditing(false);
                        setSaveError(null);
                      }}
                      className="py-2 px-4 bg-bg border border-border text-text text-sm font-bold rounded-xl active:scale-95 transition-transform"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* ── Scrollable Body ────────────────────────────── */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Financial Snapshot Cards */}
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-bg border border-border rounded-2xl p-3 flex flex-col justify-between">
                  <span className="text-[10px] text-text-muted font-bold">إجمالي القيمة الحالية</span>
                  <p className="text-base font-black text-amber-600 dark:text-amber-400 mt-1">
                    {formatMoney(totalValue)}
                  </p>
                </div>
                <div className="bg-bg border border-border rounded-2xl p-3 flex flex-col justify-between">
                  <span className="text-[10px] text-text-muted font-bold">متوسط تكلفة الشراء</span>
                  <p className="text-base font-black text-text mt-1">
                    {formatMoney(unitCost)}
                  </p>
                </div>
              </div>

              {/* Extra Info Pills */}
              <div className="flex flex-wrap gap-2 text-xs">
                {product.realizedProfit !== undefined && product.realizedProfit !== 0 && (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                    <span>📈</span>
                    <span>أرباح محققة من البيع: {formatMoney(product.realizedProfit)}</span>
                  </div>
                )}
                {product.notes && !editing && (
                  <div className="px-3 py-1.5 rounded-xl bg-bg border border-border text-text-muted text-[11px] w-full">
                    📝 {product.notes}
                  </div>
                )}
              </div>

              {/* ── Transaction History ──────────────────────── */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-text">سجل المعاملات المرتبطة بهذا الأصل</h3>
                  <span className="text-[10px] text-text-muted font-bold">
                    {product.transactions?.length || 0} معاملة
                  </span>
                </div>

                {(!product.transactions || product.transactions.length === 0) ? (
                  <div className="bg-bg border border-border rounded-2xl p-6 text-center text-xs text-text-muted">
                    لا توجد معاملات مسجلة على هذا الأصل حتى الآن.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {product.transactions.map((tx) => {
                      const cfg = TRANSACTION_TYPE_CONFIG[tx.type] || {
                        label: tx.type,
                        icon: "🧾",
                        sign: "",
                        bgColor: "bg-surface",
                      };
                      const walletObj = typeof tx.walletId === "object" ? tx.walletId : null;
                      const personObj = typeof tx.personId === "object" ? tx.personId : null;
                      const txErr = txDeleteErrors[tx._id];

                      return (
                        <div
                          key={tx._id}
                          className="bg-bg border border-border rounded-2xl p-3 flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm shrink-0">{cfg.icon}</span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold">{cfg.label}</span>
                                  {tx.quantity && (
                                    <span className="text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.2 rounded">
                                      × {formatNumber(tx.quantity)}
                                    </span>
                                  )}
                                  {personObj && (
                                    <span className="text-[10px] text-violet-600 dark:text-violet-400 font-bold">
                                      👤 {personObj.name}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-text-muted mt-0.5">
                                  <span>
                                    {new Date(tx.date).toLocaleDateString("ar-EG", {
                                      year: "numeric",
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </span>
                                  {walletObj && <span>💳 {walletObj.name}</span>}
                                  {tx.notes && <span className="truncate max-w-[120px]">({tx.notes})</span>}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-xs font-black text-text">
                                {formatMoney(tx.amount)}
                              </span>
                              {onEditTransaction && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onEditTransaction(tx);
                                  }}
                                  className="w-7 h-7 flex items-center justify-center rounded-lg text-text-muted hover:text-amber-500 hover:bg-amber-500/10 transition-colors text-xs"
                                  title="تعديل المعاملة"
                                >
                                  ✏️
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTxId(tx._id)}
                                className="w-7 h-7 flex items-center justify-center rounded-lg text-text-muted hover:text-rose-500 hover:bg-rose-500/10 transition-colors text-xs"
                                title="حذف المعاملة"
                              >
                                ✕
                              </button>
                            </div>
                          </div>

                          {/* Delete Confirmation for Transaction */}
                          {confirmDeleteTxId === tx._id && (
                            <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5 flex items-center justify-between text-xs">
                              <span className="text-rose-500 font-bold">تأكيد حذف هذه المعاملة؟</span>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTx(tx._id)}
                                  disabled={deletingTxId === tx._id}
                                  className="px-2.5 py-1 bg-rose-500 text-white font-bold rounded-lg active:scale-95 transition-transform text-xs"
                                >
                                  {deletingTxId === tx._id ? "..." : "نعم، احذف"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTxId(null)}
                                  className="px-2.5 py-1 bg-bg border border-border text-text font-bold rounded-lg text-xs"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          )}

                          {txErr && (
                            <p className="text-[11px] text-rose-500 bg-rose-500/10 p-2 rounded-lg font-bold">
                              {txErr}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* ── Load More button ──────────────────────── */}
                {(product.transactionCount ?? 0) > (product.transactions?.length ?? 0) && (
                  <div className="pt-3 pb-1 text-center">
                    <button
                      onClick={loadMoreProductTxs}
                      disabled={txLoadingMore}
                      className="text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-4 py-2 rounded-xl active:scale-95 transition-all disabled:opacity-50"
                    >
                      {txLoadingMore ? "جاري التحميل..." : "عرض معاملات أقدم (+20)"}
                    </button>
                  </div>
                )}
              </div>

              {/* ── Danger Zone: Delete Product ──────────────── */}
              <div className="pt-4 border-t border-border">
                {deleteError && (
                  <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 mb-2">
                    {deleteError}
                  </p>
                )}

                {confirmDelete ? (
                  <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-rose-600 dark:text-rose-400">
                      هل أنت متأكد من حذف هذا الأصل؟
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={handleDeleteProduct}
                        disabled={deleting}
                        className="py-1.5 px-3 bg-rose-500 text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                      >
                        {deleting ? "جاري..." : "نعم، حذف"}
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="py-1.5 px-3 bg-bg border border-border text-text text-xs font-bold rounded-xl"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setConfirmDelete(true);
                      setDeleteError(null);
                    }}
                    className="w-full py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/10 rounded-xl transition-colors"
                  >
                    🗑️ حذف الأصل بالكامل
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Portal>
  );
}
