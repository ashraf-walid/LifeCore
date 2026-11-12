// features/finance/components/AddPersonModal.tsx
"use client";

import { useState } from "react";
import type { ClientWallet, AccountType } from "../client-types";
import Portal from "./Portal";

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  wallets: ClientWallet[];
}

type BalanceDirection = "none" | "lending" | "borrowing";

export default function AddPersonModal({
  isOpen,
  onClose,
  onSuccess,
  wallets,
}: AddPersonModalProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("personal");
  const [balanceDir, setBalanceDir] = useState<BalanceDirection>("none");
  const [balanceAmount, setBalanceAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const reset = () => {
    setName(""); setPhone(""); setNotes("");
    setAccountType("personal");
    setBalanceDir("none"); setBalanceAmount("");
    setError(null);
  };

  const handleClose = () => { reset(); onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) { setError("الاسم مطلوب."); return; }

    const amt = parseFloat(balanceAmount);
    if (balanceDir !== "none") {
      if (!balanceAmount || isNaN(amt) || amt <= 0) {
        setError("أدخل مبلغاً صحيحاً أكبر من الصفر."); return;
      }
      // لا يشترط محفظة — التهيئة تؤثر على رصيد الشخص فقط
    }

    setLoading(true);
    try {
      // 1. Create person
      const personRes = await fetch("/api/finance/persons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || undefined,
          notes: notes.trim() || undefined,
          accountType,
        }),
      });
      const person = await personRes.json();
      if (!personRes.ok) throw new Error(person.error || "فشل إضافة الشخص.");

      // 2. If opening balance requested — use init-balance endpoint (no wallet effect)
      if (balanceDir !== "none" && amt > 0) {
        const txRes = await fetch(`/api/finance/persons/${person._id}/init-balance`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            direction: balanceDir,
            amount: amt,
            date: new Date().toISOString(),
            notes: "رصيد افتتاحي",
          }),
        });
        const txData = await txRes.json();
        if (!txRes.ok) throw new Error(txData.error || "تم إنشاء الشخص لكن فشل تسجيل الرصيد الافتتاحي.");
      }

      onSuccess();
      handleClose();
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
      onClick={handleClose}
    >
      <div
        className="w-full max-w-sm bg-surface border border-border rounded-2xl shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>👤</span>
            <span>إضافة جهة مالية</span>
          </h2>
          <button
            type="button"
            onClick={handleClose}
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
          {/* Name */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">الاسم *</label>
            <input
              type="text"
              required
              autoFocus
              placeholder="مثال: أحمد محمد، التاجر محمود..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          {/* Phone */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">رقم الهاتف (اختياري)</label>
            <input
              type="tel"
              placeholder="010..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">ملاحظات (اختياري)</label>
            <input
              type="text"
              placeholder="مثال: عميل بالتقسيط، مورد..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          {/* ── Account Type ── */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">نوع الحساب</label>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="نوع الحساب">
              {([
                { id: "trade", label: "تجارة" },
                { id: "personal", label: "شخصي" },
                { id: "mixed", label: "مختلط" },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={accountType === opt.id}
                  onClick={() => setAccountType(opt.id)}
                  className={`min-h-[44px] w-full rounded-xl border text-sm font-bold transition-all ${accountType === opt.id
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-bg border-border text-text-muted"
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-text-muted mt-1 leading-relaxed">
              {accountType === "trade"
                ? "تجارة — يدخل في مديونيات ودائنيات التجارة."
                : accountType === "mixed"
                  ? "مختلط — يظهر في حساب مستقل ولا يدخل في رأس المال العامل."
                  : "شخصي — يدخل في الالتزامات الشخصية."}
            </p>
          </div>

          {/* ── Opening Balance ── */}
          <div className="border-t border-border/60 pt-3.5 space-y-3">
            <p className="text-xs font-bold text-text-muted">
              رصيد افتتاحي (اختياري)
              <span className="font-normal mr-1">— لتهيئة البرنامج بأرصدة موجودة مسبقاً</span>
            </p>

            {/* Direction selector */}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: "none", label: "لا يوجد", icon: "—", desc: "" },
                { id: "lending", label: "يدين لك", icon: "📥", desc: "أقرضته أو باعه بالآجل" },
                { id: "borrowing", label: "تدين له", icon: "📤", desc: "اقترضت منه" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBalanceDir(opt.id as BalanceDirection)}
                  className={`py-2 px-1 rounded-xl border text-center transition-all ${balanceDir === opt.id
                    ? opt.id === "lending"
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : opt.id === "borrowing"
                        ? "border-rose-500 bg-rose-500/10 text-rose-500"
                        : "border-primary bg-primary/10 text-primary"
                    : "border-border bg-bg text-text-muted hover:border-border"
                    }`}
                >
                  <div className="text-base mb-0.5">{opt.icon}</div>
                  <div className="text-[10px] font-bold leading-tight">{opt.label}</div>
                </button>
              ))}
            </div>

            {/* Amount — only when a direction is selected */}
            {balanceDir !== "none" && (
              <div className="space-y-2.5 animate-in fade-in duration-150">
                <div>
                  <label className="block text-xs font-bold text-text-muted mb-1">
                    المبلغ (ج.م) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    placeholder="0.00"
                    value={balanceAmount}
                    onChange={(e) => setBalanceAmount(e.target.value)}
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
                  />
                </div>

                <p className="text-[10px] text-text-muted bg-bg border border-border/50 rounded-xl px-3 py-2 leading-relaxed">
                  {balanceDir === "lending"
                    ? "📥 يدين لك — يؤثر على رصيد الشخص فقط، لا يُنقص من أي محفظة"
                    : "📤 تدين له — يؤثر على رصيد الشخص فقط، لا يُضاف لأي محفظة"}
                </p>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-primary text-white font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-50"
            >
              {loading ? "جاري الإضافة..." : "إضافة"}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="py-2.5 px-4 bg-bg border border-border text-text font-bold text-sm rounded-xl active:scale-95 transition-transform"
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
