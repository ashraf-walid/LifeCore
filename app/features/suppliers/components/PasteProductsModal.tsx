// app/features/suppliers/components/PasteProductsModal.tsx
"use client";

import { useState, useEffect, useMemo } from "react";
import { parsePastedProducts } from "../csv-import";
import { CATEGORY_LABELS, CONDITION_LABELS, type ClientSupplier } from "../client-types";

interface PasteProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** عند تمريره يُثبَّت المورد (يُستخدم من الدرج) */
  supplierId?: string;
  /** خيارات الموردين للاختيار المباشر (تُستخدم عند غياب supplierId) */
  suppliers?: Pick<ClientSupplier, "_id" | "name" | "code">[];
}

export default function PasteProductsModal({ isOpen, onClose, onSuccess, supplierId, suppliers }: PasteProductsModalProps) {
  const [text, setText] = useState("");
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) { setText(""); setSelectedSupplierId(""); setError(null); setMsg(null); setSaving(false); }
  }, [isOpen]);

  // تحليل فوري للتلصيق (الفاصل Tab مدعوم) — يعيد صفوف صالحة + رسائل أخطاء
  const { items, errors } = useMemo(
    () => (text.trim() ? parsePastedProducts(text) : { items: [], errors: [] }),
    [text],
  );

  if (!isOpen) return null;
  const targetSupplierId = supplierId || selectedSupplierId;

  const handleSave = async () => {
    setError(null); setMsg(null);
    if (!targetSupplierId) { setError("اختر المورد أولاً."); return; }
    if (items.length === 0) { setError("لا توجد صفوف صالحة. تأكد من نسخ الأعمدة مع رأس الجدول (اسم المنتج، السعر...)."); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/suppliers/${targetSupplierId}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(items),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.errors?.[0] || "فشل الحفظ.");
      const errCount = Array.isArray(data.errors) ? data.errors.length : 0;
      setMsg(`تم الحفظ — جديد: ${data.created} · محدَّث: ${data.updated}${errCount ? ` · تنبيهات: ${errCount}` : ""}`);
      onSuccess();
      if (!errCount) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs" onClick={() => { if (!text.trim()) onClose(); }}>
      <div
        className="w-full max-w-md bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 space-y-2.5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-2.5">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>📋</span><span>لصق منتجات من Excel</span>
          </h2>
          <button onClick={onClose} className="p-2 -m-2 rounded-lg text-text-muted hover:text-text transition-colors text-lg leading-none" aria-label="إغلاق">✕</button>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-2.5 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">
            <span>⚠️</span><span>{error}</span>
          </div>
        )}
        {msg && (
          <div className="flex items-center gap-2 p-2.5 text-xs font-bold text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
            <span>✓</span><span>{msg}</span>
          </div>
        )}

        {/* Supplier picker */}
        {!supplierId && (
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">المورد <span className="text-rose-500">*</span></label>
            <select
              value={selectedSupplierId} onChange={(e) => setSelectedSupplierId(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
            >
              <option value="">— اختر المورد —</option>
              {(suppliers ?? []).map((s) => (
                <option key={s._id} value={s._id}>{s.name} ({s.code})</option>
              ))}
            </select>
            {(suppliers ?? []).length === 0 && (
              <p className="text-[10px] text-text-muted mt-1">لا يوجد موردون بعد — أضف مورداً أولاً.</p>
            )}
          </div>
        )}

        {/* Paste area */}
        <div>
          <label className="block text-xs font-bold text-text-muted mb-1">الصق الصفوف المنسوخة من Excel</label>
          <textarea
            value={text} onChange={(e) => setText(e.target.value)} rows={6} dir="auto"
            placeholder={'انسخ رأس الجدول مع الصفوف من Excel والصقه هنا، مثال:\nاسم المنتج\tالسعر\tالتصنيف\tCPU\tRAM\nDell XPS 15\t45000\tلاب توب\ti7-12th\t16GB'}
            className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors font-mono"
          />
        </div>

        {/* Preview */}
        {text.trim() && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-text-muted">
              معاينة: <span className={items.length ? "text-emerald-600" : "text-rose-500"}>{items.length} صف صالح</span>
              {errors.length > 0 && <span className="text-rose-500"> · {errors.length} تنبيه</span>}
            </p>

            {errors.length > 0 && (
              <ul className="text-[11px] text-rose-500 bg-rose-500/5 border border-rose-500/20 rounded-lg p-2 space-y-0.5 max-h-20 overflow-y-auto">
                {errors.slice(0, 15).map((e, i) => <li key={i}>• {e}</li>)}
              </ul>
            )}

            {items.length > 0 && (
              <div className="border border-border rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-bg text-text-muted sticky top-0">
                    <tr>
                      <th className="text-right font-bold px-2 py-1.5">المنتج</th>
                      <th className="text-right font-bold px-2 py-1.5">السعر</th>
                      <th className="text-right font-bold px-2 py-1.5">مواصفات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => {
                      const specs = [it.cpu, it.ram, it.storage, it.screenSize, it.gpu].filter(Boolean).join(" · ");
                      const tag = [it.category ? CATEGORY_LABELS[it.category] : "", it.condition ? CONDITION_LABELS[it.condition] : ""].filter(Boolean).join(" · ");
                      return (
                        <tr key={i} className="border-t border-border/70">
                          <td className="px-2 py-1.5 text-text align-top">
                            <span className="font-bold">{it.name}</span>
                            {tag && <span className="block text-text-muted">{tag}</span>}
                          </td>
                          <td className="px-2 py-1.5 text-primary font-bold align-top whitespace-nowrap">{it.price.toLocaleString("ar-EG")}</td>
                          <td className="px-2 py-1.5 text-text-muted align-top">{specs || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <button
          onClick={handleSave}
          disabled={saving || items.length === 0 || !targetSupplierId}
          className="w-full py-2.5 bg-primary text-white font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-60"
        >
          {saving ? "جاري الحفظ..." : `حفظ ${items.length > 0 ? `(${items.length})` : ""} المنتجات`}
        </button>
        <p className="text-[10px] text-text-muted text-center">يتم تحديث المنتجات المطابقة تلقائياً بدل تكرارها.</p>
      </div>
    </div>
  );
}
