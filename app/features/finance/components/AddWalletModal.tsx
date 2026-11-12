// features/finance/components/AddWalletModal.tsx
"use client";

import { useState } from "react";
import { WalletType } from "../client-types";
import { WALLET_TYPE_CONFIG } from "../utils";
import Portal from "./Portal";

interface AddWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function AddWalletModal({
  isOpen,
  onClose,
  onSuccess,
}: AddWalletModalProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<WalletType>("cash");
  const [initialBalance, setInitialBalance] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("اسم المحفظة مطلوب.");
      return;
    }

    setLoading(true);
    try {
      // 1. Create wallet
      const res = await fetch("/api/finance/wallets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), type }),
      });

      const wallet = await res.json();
      if (!res.ok) {
        throw new Error(wallet.error || "فشل إنشاء المحفظة.");
      }

      // 2. If initial balance provided > 0, create initial income transaction
      const balanceNum = parseFloat(initialBalance);
      if (!isNaN(balanceNum) && balanceNum > 0) {
        await fetch("/api/finance/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            walletId: wallet._id,
            type: "income",
            amount: balanceNum,
            date: new Date().toISOString(),
            notes: "رصيد افتتاحي للمحفظة",
          }),
        });
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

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
            <span>💳</span>
            <span>إضافة محفظة جديدة</span>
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
              اسم المحفظة *
            </label>
            <input
              type="text"
              required
              placeholder="مثال: الخزينة، بنك مصر، فودافون كاش..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              نوع المحفظة
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(WALLET_TYPE_CONFIG) as WalletType[]).map((t) => {
                const cfg = WALLET_TYPE_CONFIG[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`py-2 px-1 text-center rounded-xl border text-xs font-bold transition-all ${
                      type === t
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-bg text-text-muted hover:border-border"
                    }`}
                  >
                    <div className="text-lg mb-0.5">{cfg.icon}</div>
                    <span>{cfg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              الرصيد الافتتاحي الحالي (اختياري)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              placeholder="0.00 ج.م"
              value={initialBalance}
              onChange={(e) => setInitialBalance(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-primary text-white font-bold text-sm rounded-xl active:scale-98 transition-transform disabled:opacity-50"
            >
              {loading ? "جاري الإضافة..." : "إضافة المحفظة"}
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
