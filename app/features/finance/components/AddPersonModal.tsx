// features/finance/components/AddPersonModal.tsx
"use client";

import { useState } from "react";

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function AddPersonModal({
  isOpen,
  onClose,
  onSuccess,
}: AddPersonModalProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("الاسم مطلوب.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/finance/persons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const person = await res.json();
      if (!res.ok) {
        throw new Error(person.error || "فشل إضافة الشخص.");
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-surface border border-border rounded-2xl shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>👤</span>
            <span>إضافة جهة مالية / شخص</span>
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
              الاسم *
            </label>
            <input
              type="text"
              required
              placeholder="مثال: أحمد محمد، التاجر محمود..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              رقم الهاتف (اختياري)
            </label>
            <input
              type="tel"
              placeholder="010..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              ملاحظات
            </label>
            <input
              type="text"
              placeholder="مثال: عميل بالتقسيط، مورد ذهب..."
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
              {loading ? "جاري الإضافة..." : "إضافة الشخص"}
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
  );
}
