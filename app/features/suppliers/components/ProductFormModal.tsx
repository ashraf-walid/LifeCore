// app/features/suppliers/components/ProductFormModal.tsx
"use client";

import { useState, useEffect, useRef } from "react";
import {
  CONDITION_LABELS,
  CATEGORY_LABELS,
  CATEGORY_ICONS,
  CATEGORY_SPEC_CONFIG,
  type CategorySpecConfig,
  type ClientSupplier,
  type ClientSupplierProduct,
  type ProductCategory,
  type ProductCondition,
} from "../client-types";
import { parsePrice } from "../csv-import";

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** When passed, the supplier is fixed and supplier selection is not shown */
  supplierId?: string;
  /** Supplier options for direct adding (used when supplierId is absent) */
  suppliers?: Pick<ClientSupplier, "_id" | "name" | "code">[];
  /** If provided, edits this product */
  product?: ClientSupplierProduct | null;
  /** Previous values to suggest in cpu/ram/storage fields (datalist) */
  specSuggestions?: { cpu: string[]; ram: string[]; storage: string[] };
}

const CONDITIONS: ProductCondition[] = ["new", "imported", "used"];
const CATEGORIES = Object.keys(CATEGORY_LABELS) as ProductCategory[];

/** Fallback spec labels/placeholders used when no category is selected. */
const DEFAULT_SPEC_CONFIG: CategorySpecConfig = {
  cpu: "المعالج (CPU)",
  ram: "الرام (RAM)",
  storage: "التخزين",
  screenSize: "الشاشة",
  gpu: "كارت الشاشة (GPU)",
  cpuPlaceholder: "i7-12th",
  ramPlaceholder: "16GB",
  storagePlaceholder: "512GB SSD",
  screenSizePlaceholder: '13.3"',
  gpuPlaceholder: "RTX 4060 / Intel Iris Xe",
  namePlaceholder: "مثال: لاب توب Dell XPS 13",
};

interface SpecField {
  key: string;
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}

export default function ProductFormModal({ isOpen, onClose, onSuccess, supplierId, suppliers, product, specSuggestions }: ProductFormModalProps) {
  const isEdit = !!product;

  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState<ProductCategory | "">("");
  const [condition, setCondition] = useState<ProductCondition | "">("");
  const [cpu, setCpu] = useState("");
  const [ram, setRam] = useState("");
  const [storage, setStorage] = useState("");
  const [screenSize, setScreenSize] = useState("");
  const [gpu, setGpu] = useState("");
  const [specs, setSpecs] = useState("");
  const [notes, setNotes] = useState("");
  const [isAvailable, setIsAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (product) {
      setName(product.name);
      setPrice(String(product.price));
      setCategory(product.category ?? "");
      setCondition(product.condition ?? "");
      setCpu(product.cpu ?? "");
      setRam(product.ram ?? "");
      setStorage(product.storage ?? "");
      setScreenSize(product.screenSize ?? "");
      setGpu(product.gpu ?? "");
      setSpecs(product.specs ?? "");
      setNotes(product.notes ?? "");
      setIsAvailable(product.isAvailable);
    } else {
      setSelectedSupplierId("");
      setName(""); setPrice(""); setCategory(""); setCondition(""); setCpu(""); setRam("");
      setStorage(""); setScreenSize(""); setGpu(""); setSpecs(""); setNotes("");
      setIsAvailable(true);
    }
    setError(null);
    setFlash(null);
  }, [product, isOpen]);

  if (!isOpen) return null;

  const specConfig = category ? CATEGORY_SPEC_CONFIG[category] : DEFAULT_SPEC_CONFIG;
  const specFields = ([
    { key: "cpu", label: specConfig.cpu, placeholder: specConfig.cpuPlaceholder, value: cpu, onChange: setCpu },
    { key: "ram", label: specConfig.ram, placeholder: specConfig.ramPlaceholder, value: ram, onChange: setRam },
    { key: "storage", label: specConfig.storage, placeholder: specConfig.storagePlaceholder, value: storage, onChange: setStorage },
    { key: "screenSize", label: specConfig.screenSize, placeholder: specConfig.screenSizePlaceholder, value: screenSize, onChange: setScreenSize },
    { key: "gpu", label: specConfig.gpu, placeholder: specConfig.gpuPlaceholder, value: gpu, onChange: setGpu },
  ] as Array<{ key: string; label: string | null; placeholder?: string; value: string; onChange: (v: string) => void }>)
    .filter((f): f is SpecField => f.label !== null);

  const handleSubmit = async (e: React.SyntheticEvent, addAnother = false) => {
    e.preventDefault();
    setError(null); setFlash(null);
    if (!name.trim()) { setError("اسم المنتج مطلوب."); return; }
    const priceNum = parsePrice(price);
    if (!Number.isFinite(priceNum) || priceNum < 0) { setError("السعر غير صالح."); return; }
    const targetSupplierId = supplierId || selectedSupplierId;
    if (!targetSupplierId) { setError("اختر المورد أولاً."); return; }

    setLoading(true);
    try {
      // On edit we send the text as-is (even if empty) so clearing applies on the server;
      // on add we ignore empty fields.
      const opt = (v: string) => (isEdit ? v.trim() : v.trim() || undefined);
      const body = {
        name: name.trim(),
        price: priceNum,
        category: isEdit ? category : category || undefined,
        condition: isEdit ? condition : condition || undefined,
        cpu: opt(cpu),
        ram: opt(ram),
        storage: opt(storage),
        screenSize: opt(screenSize),
        gpu: opt(gpu),
        specs: opt(specs),
        notes: opt(notes),
        isAvailable,
      };

      const url = isEdit
        ? `/api/suppliers/${targetSupplierId}/products/${product!._id}`
        : `/api/suppliers/${targetSupplierId}/products`;
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الحفظ.");

      onSuccess(); // Refresh the list/drawer in the background

      if (addAnother && !isEdit) {
        // Keep supplier, category and status; clear the product-specific fields
        setName(""); setPrice(""); setCpu(""); setRam(""); setStorage("");
        setScreenSize(""); setGpu(""); setSpecs(""); setNotes(""); setIsAvailable(true);
        setFlash(data.deduped ? "تم تحديث منتج مطابق بدل تكراره — أكمل الإضافة." : "تم الحفظ. أضف المنتج التالي.");
        nameRef.current?.focus();
        return; // إبقاء النموذج مفتوحاً
      }
      if (data.deduped) setFlash("تم تحديث منتج مطابق بدل تكراره.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 space-y-2.5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-2.5">
          <h2 className="text-base font-bold flex items-center gap-2">
            <span>📦</span>
            <span>{isEdit ? "تعديل المنتج" : "إضافة منتج"}</span>
          </h2>
          <button onClick={onClose} className="text-text-muted hover:text-text transition-colors text-lg leading-none" aria-label="إغلاق">✕</button>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-2.5 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">
            <span>⚠️</span><span>{error}</span>
          </div>
        )}
        {flash && (
          <div className="flex items-center gap-2 p-2.5 text-xs font-bold text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
            <span>✓</span><span>{flash}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2.5">
          {/* Supplier picker (الإضافة المباشرة بدون مورد محدّد) */}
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

          {/* Name */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">اسم المنتج <span className="text-rose-500">*</span></label>
            <input
              ref={nameRef} autoFocus type="text" required value={name} onChange={(e) => setName(e.target.value)}
              placeholder={specConfig.namePlaceholder ?? "مثال: لاب توب Dell XPS 13"}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">التصنيف</label>
            <select
              value={category} onChange={(e) => setCategory(e.target.value as ProductCategory | "")}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
            >
              <option value="">— بدون تصنيف —</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{CATEGORY_ICONS[c]} {CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </div>

          {/* Price + Condition row */}
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">السعر <span className="text-rose-500">*</span></label>
              <input
                type="text" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">الحالة</label>
              <select
                value={condition} onChange={(e) => setCondition(e.target.value as ProductCondition | "")}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
              >
                <option value="">—</option>
                {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
              </select>
            </div>
          </div>

          {/* Category-driven spec fields */}
          {specFields.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {specFields.map((f) => {
                const suggestKey = f.key === "cpu" || f.key === "ram" || f.key === "storage" ? f.key : null;
                const listId = suggestKey && specSuggestions?.[suggestKey]?.length ? `spec-${suggestKey}` : undefined;
                return (
                  <div key={f.key}>
                    <label className="block text-xs font-bold text-text-muted mb-1">{f.label}</label>
                    <input
                      type="text" value={f.value} onChange={(e) => f.onChange(e.target.value)} placeholder={f.placeholder} list={listId}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
                    />
                    {listId && suggestKey && (
                      <datalist id={listId}>
                        {(specSuggestions?.[suggestKey] ?? []).map((v) => <option key={v} value={v} />)}
                      </datalist>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Specs */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">مواصفات إضافية</label>
            <textarea value={specs} onChange={(e) => setSpecs(e.target.value)} rows={2} placeholder="أي مواصفات أخرى..." className="w-full bg-bg border border-border rounded-xl px-3 py-1.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors resize-none" />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">ملاحظات</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="ملاحظات..." className="w-full bg-bg border border-border rounded-xl px-3 py-1.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors resize-none" />
          </div>

          {/* Availability */}
          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <div className="relative">
              <input type="checkbox" className="sr-only" checked={isAvailable} onChange={(e) => setIsAvailable(e.target.checked)} />
              <div className={`w-10 h-5 rounded-full transition-colors ${isAvailable ? "bg-primary" : "bg-border"}`} />
              <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${isAvailable ? "-translate-x-0.5" : "-translate-x-5"}`} />
            </div>
            <span className="text-sm text-text-muted">{isAvailable ? "متوفر" : "غير متوفر"}</span>
          </label>

          {isEdit ? (
            <button
              type="submit" disabled={loading}
              className="w-full py-2.5 bg-primary text-white font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-60"
            >
              {loading ? "جاري الحفظ..." : "حفظ التعديلات"}
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="submit" disabled={loading}
                className="flex-1 py-2.5 bg-primary text-white font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-60"
              >
                {loading ? "جاري الحفظ..." : "إضافة المنتج"}
              </button>
              <button
                type="button" disabled={loading}
                onClick={(e) => handleSubmit(e, true)}
                className="flex-1 py-2.5 bg-primary/10 text-primary font-bold text-sm rounded-xl active:scale-95 transition-transform disabled:opacity-60"
              >
                حفظ وإضافة آخر
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

