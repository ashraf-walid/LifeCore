// features/finance/components/AddProductModal.tsx
"use client";

import { useState } from "react";
import { ClientWallet, ProductRole } from "../client-types";
import Portal from "./Portal";

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  wallets?: ClientWallet[];
}

export default function AddProductModal({
  isOpen,
  onClose,
  onSuccess,
  wallets = [],
}: AddProductModalProps) {
  const [name, setName] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [initialQuantity, setInitialQuantity] = useState("");
  const [walletId, setWalletId] = useState("");
  const [role, setRole] = useState<ProductRole>("trading");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("اسم المنتج أو الأصل مطلوب.");
      return;
    }

    const priceNum = parseFloat(purchasePrice);
    if (isNaN(priceNum) || priceNum < 0) {
      setError("سعر الشراء يجب أن يكون رقماً صحيحاً أو صفراً على الأقل.");
      return;
    }

    const qtyNum = initialQuantity ? parseFloat(initialQuantity) : 0;
    if (isNaN(qtyNum) || qtyNum < 0) {
      setError("الكمية لا يمكن أن تكون سالبة.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/finance/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          purchasePrice: priceNum,
          role,
          initialQuantity: qtyNum > 0 ? qtyNum : undefined,
          walletId: walletId || undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const product = await res.json();
      if (!res.ok) {
        throw new Error(product.error || "فشل إضافة المنتج.");
      }

      // Reset form
      setName("");
      setPurchasePrice("");
      setInitialQuantity("");
      setWalletId("");
      setRole("trading");
      setNotes("");

      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const parsedQty = parseFloat(initialQuantity) || 0;

  return (
    <Portal>
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-surface border border-border rounded-2xl shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>📦</span>
            <span>إضافة أصل / منتج جديد</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full text-text-muted hover:bg-border/40"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              اسم المنتج أو الأصل (كالذهب أو بضاعة) *
            </label>
            <input
              type="text"
              required
              placeholder="مثال: ذهب عيار 21، سبيكة BTC، بضاعة..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              دور الأصل
            </label>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="دور الأصل">
              <button
                type="button"
                onClick={() => setRole("trading")}
                aria-pressed={role === "trading"}
                className={`min-h-[44px] w-full rounded-xl border text-sm font-bold transition-all ${role === "trading"
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-bg border-border text-text-muted"
                  }`}
              >
                تجارة
              </button>
              <button
                type="button"
                onClick={() => setRole("reserve")}
                aria-pressed={role === "reserve"}
                className={`min-h-[44px] w-full rounded-xl border text-sm font-bold transition-all ${role === "reserve"
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-bg border-border text-text-muted"
                  }`}
              >
                احتياطي
              </button>
            </div>
            <p className="text-[11px] text-text-muted mt-1">
              {role === "reserve"
                ? "احتياطي (ذهب / مدخرات) — لا يدخل في أرباح التجارة ورأس المال العامل."
                : "تجارة — يدخل في أرباح التجارة ورأس المال العامل."}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                تكلفة الشراء (للوحدة) *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                placeholder="0.00"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                رصيد افتتاحي (اختياري)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="0"
                value={initialQuantity}
                onChange={(e) => setInitialQuantity(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {parsedQty > 0 && (
            <div className="bg-bg/60 p-3 rounded-xl border border-border space-y-2">
              <label className="block text-xs font-bold text-text-muted">
                مصدر تمويل الرصيد الافتتاحي
              </label>
              <select
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="w-full bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
              >
                <option value="">بدون خصم (أصل مملوك مسبقاً قبل التطبيق)</option>
                {wallets.map((w) => (
                  <option key={w._id} value={w._id}>
                    خصم من: {w.name} ({w.balance ?? 0} ج.م)
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-text-muted">
                {walletId
                  ? "سيتم تسجيل معاملة شراء وخصم القيمة من هذه المحفظة."
                  : "سيتم تسجيل كمية الأصل فقط دون التأثير على أرصدة المحافظ الحالية."}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              ملاحظات إضافية
            </label>
            <input
              type="text"
              placeholder="مثال: فاتورة رقم 123، مكان التخزين..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-primary text-white font-bold text-sm rounded-xl active:scale-98 transition-transform disabled:opacity-50"
            >
              {loading ? "جاري الإضافة..." : "إضافة الأصل"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 bg-bg border border-border text-text font-bold text-sm rounded-xl active:scale-98 transition-transform"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
    </Portal>
  );
}
