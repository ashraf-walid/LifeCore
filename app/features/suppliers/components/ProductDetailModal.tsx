// app/features/suppliers/components/ProductDetailModal.tsx
// Modal showing product details clearly (from the products tab) without opening the supplier.
"use client";

import { useEffect, useState } from "react";
import Portal from "@/features/finance/components/Portal";
import {
  CATEGORY_LABELS,
  CATEGORY_ICONS,
  CONDITION_LABELS,
  CONDITION_COLORS,
  CATEGORY_SPEC_CONFIG,
  type ClientSupplier,
  type ClientSupplierProduct,
} from "../client-types";
import { priceAgeDays, ageLabel, priceUpdatedAt, STALE_DAYS } from "../product-display";
import { telHref, whatsappHref } from "../phone";
import { diffFields, variantLabel, type ProductRow } from "../product-groups";

interface ProductDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ClientSupplierProduct | null;
  /** The supplier owning the product — to show its name and contact buttons. */
  supplier?: ClientSupplier | null;
  /** All options in the group; initially selected = product */
  variants?: ClientSupplierProduct[];
}

type SpecKey = "cpu" | "ram" | "storage" | "screenSize" | "gpu";

const SPEC_ROWS: { key: SpecKey; fallback: string }[] = [
  { key: "cpu", fallback: "المعالج (CPU)" },
  { key: "ram", fallback: "الرام (RAM)" },
  { key: "storage", fallback: "التخزين" },
  { key: "screenSize", fallback: "حجم الشاشة" },
  { key: "gpu", fallback: "كارت الشاشة" },
];

export default function ProductDetailModal({ isOpen, onClose, product, supplier, variants }: ProductDetailModalProps) {
  // useState must come before any conditional return
  const [selectedProduct, setSelectedProduct] = useState<ClientSupplierProduct | null>(null);
  // Track the base product to reset the selection when it changes (React pattern of adjusting state during render instead of an effect)
  const [prevProduct, setPrevProduct] = useState<ClientSupplierProduct | null>(product);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  // Reset the selection when the base product changes
  if (product !== prevProduct) {
    setPrevProduct(product);
    setSelectedProduct(null);
  }

  if (!isOpen || !product) return null;

  // Displayed product = selected or base
  const p = selectedProduct ?? product;

  // Build synthetic rows for use with diffFields/variantLabel
  const supplierStub: ClientSupplier = supplier ?? {
    _id: "",
    code: "",
    name: "",
    phones: [],
    isActive: true,
    productsCount: 0,
    createdAt: "",
    updatedAt: "",
  };
  const variantRows: ProductRow[] = (variants ?? [product]).map((v) => ({ p: v, s: supplierStub }));

  const cfg = p.category ? CATEGORY_SPEC_CONFIG[p.category] : undefined;
  const specs = SPEC_ROWS.filter((r) => (p[r.key] ?? "").trim());
  const days = priceAgeDays(p);
  const stale = days !== null && days >= STALE_DAYS;
  const updatedIso = priceUpdatedAt(p) ?? p.updatedAt;
  const phone = supplier?.phones[0];

  // Builds neat, organized text of all product specs and copies it to the clipboard.
  const handleCopySpecs = async () => {
    const lines: string[] = [p.name, ""];
    const meta: string[] = [];
    if (p.category) meta.push(`التصنيف: ${CATEGORY_LABELS[p.category]}`);
    if (p.condition) meta.push(`الحالة: ${CONDITION_LABELS[p.condition]}`);
    meta.push(`التوفر: ${p.isAvailable ? "متوفر" : "غير متوفر"}`);
    lines.push(meta.join(" · "), "");

    const specLines: string[] = [];
    for (const r of SPEC_ROWS) {
      const val = (p[r.key] ?? "").trim();
      if (val) {
        const label = cfg?.[r.key] ?? r.fallback;
        specLines.push(`• ${label}: ${val}`);
      }
    }
    if (specLines.length) {
      lines.push("المواصفات:");
      lines.push(...specLines);
      lines.push("");
    }

    if ((p.specs ?? "").trim()) {
      lines.push("مواصفات إضافية:");
      lines.push((p.specs as string).trim(), "");
    }
    if ((p.notes ?? "").trim()) {
      lines.push("ملاحظات:");
      lines.push((p.notes as string).trim(), "");
    }

    lines.push(p.price === 0 ? "السعر: غير مُحدَّد" : `السعر: ${p.price.toLocaleString("ar-EG")} ج.م`);
    if (updatedIso) lines.push(`آخر تحديث: ${new Date(updatedIso).toLocaleDateString("ar-EG")}`);
    if (supplier) {
      lines.push("");
      lines.push(`المورد: ${supplier.name}`);
      if (supplier.phones.length) lines.push(`هاتف: ${supplier.phones.join(" · ")}`);
    }
    if ((p.rawText ?? "").trim()) {
      lines.push("");
      lines.push("النص الأصلي:");
      lines.push((p.rawText as string).trim());
    }

    const text = lines.join("\n").trim();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-border shrink-0">
            <div className="flex items-start gap-2 min-w-0">
              <span className="text-xl leading-6 shrink-0">{p.category ? CATEGORY_ICONS[p.category] : "📦"}</span>
              <h2 className="text-base font-bold text-text leading-6">{p.name}</h2>
            </div>
            <button
              onClick={onClose}
              className="shrink-0 flex h-11 w-11 -mt-1 -ml-1 items-center justify-center rounded-xl text-text-muted hover:text-text active:bg-bg transition-colors text-lg"
              aria-label="إغلاق"
            >✕</button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {/* صف الخيارات — يظهر فقط عند وجود أكثر من خيار */}
            {variants && variants.length > 1 && (() => {
              const fields = diffFields(variantRows);
              return (
                <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" style={{ minHeight: 44 }}>
                  {variants.map((v, i) => {
                    const label = variantLabel({ p: v, s: supplierStub }, i, fields);
                    const isInferred = (v.notes ?? "").includes("مستنتج");
                    const isSelected = v._id === p._id;
                    return (
                      <button
                        key={v._id}
                        type="button"
                        onClick={() => setSelectedProduct(v)}
                        className={`shrink-0 flex flex-col items-center justify-center min-w-[72px] min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                          isSelected
                            ? "bg-primary text-white border-primary"
                            : "bg-bg text-text-muted border-border"
                        }`}
                      >
                        <span>{label}{isInferred ? " ⚠️" : ""}</span>
                        {v.price > 0 && (
                          <span className={`text-[10px] font-normal mt-0.5 ${isSelected ? "text-white/80" : "text-text-muted"}`}>
                            {v.price.toLocaleString("ar-EG")}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {/* الشارات */}
            <div className="flex flex-wrap items-center gap-1.5">
              {p.category && (
                <span className="text-[11px] font-bold px-2 py-1 rounded-lg text-text-muted bg-border">{CATEGORY_LABELS[p.category]}</span>
              )}
              {p.condition && (
                <span className={`text-[11px] font-bold px-2 py-1 rounded-lg ${CONDITION_COLORS[p.condition] ?? "text-text-muted bg-border"}`}>
                  {CONDITION_LABELS[p.condition]}
                </span>
              )}
              <span className={`text-[11px] font-bold px-2 py-1 rounded-lg ${p.isAvailable ? "text-emerald-600 bg-emerald-500/10" : "text-rose-500 bg-rose-500/10"}`}>
                {p.isAvailable ? "متوفر" : "غير متوفر"}
              </span>
            </div>

            {/* السعر */}
            <div className="bg-bg border border-border rounded-2xl p-4">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <span className="block text-[11px] font-bold text-text-muted mb-1">السعر</span>
                  {p.price === 0 ? (
                    <span className="text-lg font-bold text-text-muted">غير مُحدَّد</span>
                  ) : (
                    <span className="text-2xl font-bold text-primary">
                      {p.price.toLocaleString("ar-EG")} <span className="text-sm font-normal text-text-muted">ج.م</span>
                    </span>
                  )}
                </div>
                {days !== null && (
                  <span className={`text-[11px] font-bold px-2 py-1 rounded-lg ${stale ? "text-amber-600 bg-amber-500/10" : "text-text-muted bg-border/60"}`}>
                    {stale ? "⚠️ " : ""}{ageLabel(days)}
                  </span>
                )}
              </div>
              {updatedIso && (
                <p className="mt-2 text-[11px] text-text-muted">
                  آخر تحديث: {new Date(updatedIso).toLocaleDateString("ar-EG")}
                </p>
              )}
            </div>

            {/* المواصفات */}
            <div>
              <p className="text-xs font-bold text-text-muted mb-2">المواصفات</p>
              {specs.length > 0 ? (
                <dl className="bg-bg border border-border rounded-2xl divide-y divide-border overflow-hidden">
                  {specs.map((r) => {
                    const label = cfg?.[r.key] ?? r.fallback;
                    return (
                      <div key={r.key} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
                        <dt className="text-xs text-text-muted shrink-0">{label}</dt>
                        <dd className="text-sm font-bold text-text text-left break-words">{p[r.key]}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="text-sm text-text-muted bg-bg border border-border rounded-2xl px-3 py-3">لا توجد مواصفات مسجّلة</p>
              )}
            </div>

            {/* مواصفات إضافية */}
            {(p.specs ?? "").trim() && (
              <div>
                <p className="text-xs font-bold text-text-muted mb-2">مواصفات إضافية</p>
                <p className="text-sm text-text bg-bg border border-border rounded-2xl px-3 py-3 whitespace-pre-wrap">{p.specs}</p>
              </div>
            )}

            {/* ملاحظات */}
            {(p.notes ?? "").trim() && (
              <div>
                <p className="text-xs font-bold text-text-muted mb-2">ملاحظات</p>
                <p className="text-sm text-text bg-bg border border-border rounded-2xl px-3 py-3 whitespace-pre-wrap">{p.notes}</p>
              </div>
            )}

            {/* النص الأصلي */}
            {(p.rawText ?? "").trim() && (
              <div>
                <p className="text-xs font-bold text-text-muted mb-2">النص الأصلي</p>
                <p className="text-sm text-text bg-bg border border-border rounded-2xl px-3 py-3 whitespace-pre-wrap break-words max-h-48 overflow-y-auto" dir="auto">{p.rawText}</p>
              </div>
            )}

            {/* سجل الأسعار */}
            {(p.priceHistory?.length ?? 0) > 1 && (
              <div>
                <p className="text-xs font-bold text-text-muted mb-2">سجل الأسعار</p>
                <div className="bg-bg border border-border rounded-2xl divide-y divide-border overflow-hidden">
                  {[...(p.priceHistory ?? [])].reverse().slice(0, 5).map((entry, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <span className="text-xs text-text-muted">{new Date(entry.date).toLocaleDateString("ar-EG")}</span>
                      <span className="text-sm font-bold text-text">{entry.price.toLocaleString("ar-EG")} ج.م</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* المورد */}
            {supplier && (
              <div className="bg-bg border border-border rounded-2xl p-3 space-y-2">
                <p className="text-xs font-bold text-text-muted">المورد</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-text truncate">🏪 {supplier.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {phone && (
                      <a href={telHref(phone)} aria-label={`اتصال بـ ${supplier.name}`}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-primary/10 text-primary">📞</a>
                    )}
                    {phone && whatsappHref(phone) && (
                      <a href={whatsappHref(phone)} target="_blank" rel="noopener noreferrer" aria-label={`واتساب ${supplier.name}`}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">💬</a>
                    )}
                  </span>
                </div>
                {phone && <p className="text-xs text-text-muted font-mono" dir="ltr">{supplier.phones.join(" · ")}</p>}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 border-t border-border shrink-0 flex gap-2">
            <button
              onClick={handleCopySpecs}
              className="flex-1 min-h-[48px] bg-bg border border-border text-text text-sm font-bold rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-1.5"
            >
              {copied ? "✓ تم النسخ" : "📋 نسخ المواصفات"}
            </button>
            <button
              onClick={onClose}
              className="flex-1 min-h-[48px] bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform"
            >إغلاق</button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
