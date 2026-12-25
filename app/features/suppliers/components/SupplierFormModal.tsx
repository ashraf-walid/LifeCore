// app/features/suppliers/components/SupplierFormModal.tsx
"use client";

import { useState, useEffect } from "react";
import type { ClientSupplier } from "../client-types";

interface SupplierFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** If provided, the modal edits this supplier instead of creating a new one */
  supplier?: ClientSupplier | null;
}

export default function SupplierFormModal({ isOpen, onClose, onSuccess, supplier }: SupplierFormModalProps) {
  const isEdit = !!supplier;

  const [name, setName] = useState("");
  const [phones, setPhones] = useState("");
  const [address, setAddress] = useState("");
  const [website, setWebsite] = useState("");
  const [facebook, setFacebook] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync form when supplier changes (edit mode)
  useEffect(() => {
    if (supplier) {
      setName(supplier.name);
      setPhones(supplier.phones.join(", "));
      setAddress(supplier.address ?? "");
      setWebsite(supplier.website ?? "");
      setFacebook(supplier.facebook ?? "");
      setNotes(supplier.notes ?? "");
    } else {
      setName(""); setPhones(""); setAddress(""); setWebsite(""); setFacebook(""); setNotes("");
    }
    setError(null);
  }, [supplier, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) { setError("اسم المورد مطلوب."); return; }
    setLoading(true);
    try {
      const body = {
        name: name.trim(),
        phones: phones || undefined,
        address: address.trim() || undefined,
        website: website.trim(),
        facebook: facebook.trim(),
        notes: notes.trim() || undefined,
      };
      const res = isEdit
        ? await fetch(`/api/suppliers/${supplier!._id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await fetch("/api/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الحفظ.");
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div className="w-full max-w-sm bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>🏪</span>
            <span>{isEdit ? "تعديل المورد" : "إضافة مورد جديد"}</span>
          </h2>
          <button onClick={onClose} className="text-text-muted hover:text-text transition-colors text-lg leading-none" aria-label="إغلاق">✕</button>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">
            <span>⚠️</span><span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Name */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">اسم المورد <span className="text-rose-500">*</span></label>
            <input
              autoFocus type="text" required value={name} onChange={(e) => setName(e.target.value)}
              placeholder="مثال: شركة الأمل للتقنية"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* Phones */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">أرقام الهاتف</label>
            <input
              type="text" value={phones} onChange={(e) => setPhones(e.target.value)}
              placeholder="01xxxxxxxxx, 01xxxxxxxxx"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
            />
            <p className="text-[10px] text-text-muted mt-1">افصل بين الأرقام بفاصلة أو سطر جديد</p>
          </div>

          {/* Address */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">العنوان</label>
            <input
              type="text" value={address} onChange={(e) => setAddress(e.target.value)}
              placeholder="العنوان"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* Website */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">رابط الموقع</label>
            <input
              type="text" inputMode="url" dir="ltr" value={website} onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://example.com"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors text-left"
            />
            <p className="text-[10px] text-text-muted mt-1">يمكن كتابة الموقع بدون https:// وسيُضاف تلقائياً</p>
          </div>

          {/* Facebook */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">رابط صفحة فيسبوك</label>
            <input
              type="text" inputMode="url" dir="ltr" value={facebook} onChange={(e) => setFacebook(e.target.value)}
              placeholder="https://facebook.com/yourpage"
              className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors text-left"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1.5">ملاحظات</label>
            <textarea
              value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              placeholder="ملاحظات إضافية..."
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors resize-none"
            />
          </div>

          <button
            type="submit" disabled={loading}
            className="w-full py-2.5 bg-primary text-white font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-60 mt-1"
          >
            {loading ? "جاري الحفظ..." : isEdit ? "حفظ التعديلات" : "إضافة المورد"}
          </button>
        </form>
      </div>
    </div>
  );
}

