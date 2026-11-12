// features/finance/components/SensitiveDataUnlockModal.tsx
"use client";

import { useState } from "react";
import Portal from "./Portal";

interface SensitiveDataUnlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function SensitiveDataUnlockModal({
  isOpen,
  onClose,
  onSuccess,
}: SensitiveDataUnlockModalProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "كلمة المرور غير صحيحة.");
      }

      setPassword("");
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setPassword("");
    setError(null);
    onClose();
  };

  return (
    <Portal>
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-sm bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="text-center space-y-1">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center text-2xl mx-auto mb-2">
            🔒
          </div>
          <h3 className="text-base font-black text-text">فك قفل البيانات الحساسة</h3>
          <p className="text-xs text-text-muted leading-relaxed">
            أدخل كلمة مرور المالية لعرض الأرقام المالية
          </p>
        </div>

        {/* Error */}
        {error && (
          <div className="p-2.5 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl text-center animate-in fade-in">
            ⚠️ {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              placeholder="كلمة المرور..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors text-center font-bold tracking-wider"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text text-sm p-1"
              title={showPassword ? "إخفاء" : "إظهار"}
            >
              {showPassword ? "🙈" : "👁️"}
            </button>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={loading || !password.trim()}
              className="flex-1 py-2 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
            >
              {loading ? "جاري التحقق..." : "تأكيد وكشف الأرقام"}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="py-2 px-3 bg-surface border border-border text-text-muted hover:text-text text-xs font-bold rounded-xl active:scale-95 transition-transform"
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
