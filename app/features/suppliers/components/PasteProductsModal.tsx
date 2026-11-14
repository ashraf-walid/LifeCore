// app/features/suppliers/components/PasteProductsModal.tsx
// «اللصق الذكي»: لصق رسالة مورد كاملة ← مراجعة ببطاقات ← حفظ وتقرير.
"use client";

import { useState, useEffect, useMemo } from "react";
import Portal from "@/features/finance/components/Portal";
import { parsePrice } from "../csv-import";
import {
  parseSupplierMessage,
  FLAG_LABELS,
  type ParsedMessage,
  type ParsedRow,
  type ParseFlag,
} from "../message-parser";
import { CATEGORY_LABELS, CONDITION_LABELS, type ClientSupplier, type ProductCategory, type ProductCondition } from "../client-types";
import { SUPPLIER_AI_PROMPT } from "../ai-prompt";

interface PasteProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** عند تمريره يُثبَّت المورد (يُستخدم من الدرج) */
  supplierId?: string;
  /** خيارات الموردين للاختيار المباشر (تُستخدم عند غياب supplierId) */
  suppliers?: Pick<ClientSupplier, "_id" | "name" | "code">[];
}

interface SaveResult {
  created: number;
  updated: number;
  errors: string[];
  priceChanges: { name: string; from: number; to: number }[];
}

const FLAG_STYLES: Record<ParseFlag, string> = {
  multiPrice: "text-amber-600 bg-amber-500/10",
  shortPrice: "text-orange-600 bg-orange-500/10",
  noPrice: "text-rose-500 bg-rose-500/10",
  shortName: "text-rose-500 bg-rose-500/10",
  duplicate: "text-purple-600 bg-purple-500/10",
  priceRange: "text-blue-600 bg-blue-500/10",
};

const EMPTY: ParsedMessage = { supplier: { phones: [] }, items: [] };
const nameKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export default function PasteProductsModal({ isOpen, onClose, onSuccess, supplierId, suppliers }: PasteProductsModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [priceDraft, setPriceDraft] = useState<Record<number, string>>({});

  // وجهة الحفظ
  const [supplierMode, setSupplierMode] = useState<"existing" | "new">("existing");
  const [existingId, setExistingId] = useState("");
  const [createdId, setCreatedId] = useState<string | null>(null); // مورد أُنشئ في هذه الجلسة (لمنع التكرار عند إعادة المحاولة)
  const [newSupplier, setNewSupplier] = useState({ name: "", phones: "", address: "", website: "", facebook: "" });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [copyToast, setCopyToast] = useState(false);
  const [phoneMatchBadge, setPhoneMatchBadge] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    // إعادة ضبط الحالة عند كل فتح (نفس نمط مودالات الموردين الأخرى)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStep(1); setText(""); setRows([]); setPriceDraft({});
    setError(null); setResult(null); setSaving(false);
    setCreatedId(null); setExistingId(""); setSupplierMode("existing");
    setNewSupplier({ name: "", phones: "", address: "", website: "", facebook: "" });
    setCopyToast(false); setPhoneMatchBadge(false);
  }, [isOpen]);

  const parsed: ParsedMessage = useMemo(
    () => (text.trim() ? parseSupplierMessage(text) : EMPTY),
    [text],
  );

  const selectedCount = rows.filter((r) => r.selected).length;
  const noPriceCount = parsed.items.filter((r) => r.flags.includes("noPrice")).length;

  if (!isOpen) return null;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(SUPPLIER_AI_PROMPT);
      setCopyToast(true);
      setTimeout(() => setCopyToast(false), 2000);
    } catch {
      // silent — clipboard may be unavailable
    }
  };

  // ── الخطوة 1 → 2 ────────────────────────────────────────────────────────
  const goToReview = () => {
    setError(null);
    if (parsed.items.length === 0) { setError("لم نتعرّف على أي منتج في النص. تأكد من لصق الرسالة كاملة."); return; }
    setRows(parsed.items);
    setPriceDraft({});
    const s = parsed.supplier;
    setNewSupplier({
      name: s.name ?? "",
      phones: s.phones.join(", "),
      address: s.address ?? "",
      website: s.website ?? "",
      facebook: s.facebook ?? "",
    });
    if (!supplierId && !createdId) {
      setPhoneMatchBadge(false);
      // مطابقة بالهاتف أولاً
      let phoneMatched = false;
      if (s.phones.length > 0 && (suppliers ?? []).length > 0) {
        const last9 = (p: string) => p.replace(/\D/g, "").slice(-9);
        for (const extractedPhone of s.phones) {
          const e9 = last9(extractedPhone);
          if (!e9) continue;
          const found = (suppliers ?? []).find((sup) =>
            (sup as Pick<ClientSupplier, "_id" | "name" | "code"> & { phones?: string[] }).phones?.some?.(
              (ph) => last9(ph) === e9,
            ),
          );
          if (found) {
            setSupplierMode("existing");
            setExistingId(found._id);
            setPhoneMatchBadge(true);
            phoneMatched = true;
            break;
          }
        }
      }
      if (!phoneMatched) {
        const match = s.name
          ? (suppliers ?? []).find((x) => nameKey(x.name) === nameKey(s.name!))
          : undefined;
        if (match) { setSupplierMode("existing"); setExistingId(match._id); }
        else if ((suppliers ?? []).length === 0 || s.name) { setSupplierMode("new"); setExistingId(""); }
        else { setSupplierMode("existing"); setExistingId(""); }
      }
    }
    setStep(2);
  };

  const handlePasteClipboard = async () => {
    setError(null);
    try {
      const t = await navigator.clipboard.readText();
      if (t && t.trim()) setText(t);
      else setError("الحافظة فارغة.");
    } catch {
      setError("تعذّر قراءة الحافظة — الصق يدوياً في المربع.");
    }
  };

  // ── تعديل الصفوف ────────────────────────────────────────────────────────
  const patchRow = (i: number, patch: Partial<ParsedRow>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const commitPrice = (i: number) => {
    const raw = priceDraft[i];
    if (raw === undefined) return;
    const v = parsePrice(raw);
    if (Number.isFinite(v) && v >= 0) patchRow(i, { price: v });
    setPriceDraft((d) => { const n = { ...d }; delete n[i]; return n; });
  };

  const setAll = (sel: boolean) => setRows((rs) => rs.map((r) => ({ ...r, selected: sel })));

  // ── حفظ ─────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    setError(null);
    const chosen = rows.filter((r) => r.selected);
    if (chosen.length === 0) { setError("حدّد منتجاً واحداً على الأقل."); return; }

    setSaving(true);
    try {
      let targetId = supplierId ?? createdId ?? "";
      if (!targetId) {
        if (supplierMode === "existing") {
          if (!existingId) throw new Error("اختر المورد أو أنشئ مورداً جديداً.");
          targetId = existingId;
        } else {
          if (!newSupplier.name.trim()) throw new Error("اسم المورد مطلوب لإنشاء مورد جديد.");
          const res = await fetch("/api/suppliers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: newSupplier.name.trim(),
              phones: newSupplier.phones || undefined,
              address: newSupplier.address.trim() || undefined,
              website: newSupplier.website.trim(),
              facebook: newSupplier.facebook.trim(),
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "فشل إنشاء المورد.");
          targetId = data._id;
          setCreatedId(data._id);
        }
      }

      const payload = chosen.map((r) => ({
        name: r.name, price: r.price, category: r.category, condition: r.condition,
        cpu: r.cpu, ram: r.ram, storage: r.storage, screenSize: r.screenSize, gpu: r.gpu,
        specs: r.specs, notes: r.notes, isAvailable: r.isAvailable,
      }));

      const res = await fetch(`/api/suppliers/${targetId}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.errors?.[0] || "فشل الحفظ.");

      setResult({
        created: data.created ?? 0,
        updated: data.updated ?? 0,
        errors: data.errors ?? [],
        priceChanges: data.priceChanges ?? [],
      });
      setStep(3);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const stepTitle = step === 1 ? "لصق رسالة المورد" : step === 2 ? "مراجعة المنتجات" : "تم الحفظ";

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
        onClick={() => { if (!saving) onClose(); }}
      >
        <div
          dir="rtl"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border shrink-0">
            <div className="min-w-0">
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>📋</span><span className="truncate">{stepTitle}</span>
              </h2>
              <div className="flex items-center gap-1.5 mt-1">
                {[1, 2, 3].map((s) => (
                  <span key={s} className={`h-1.5 rounded-full transition-all ${s === step ? "w-6 bg-primary" : s < step ? "w-3 bg-primary/50" : "w-3 bg-border"}`} />
                ))}
              </div>
            </div>
            <button
              onClick={() => { if (!saving) onClose(); }}
              className="shrink-0 flex h-11 w-11 items-center justify-center rounded-xl text-text-muted hover:text-text active:bg-bg transition-colors text-lg"
              aria-label="إغلاق"
            >✕</button>
          </div>

          {error && (
            <div className="mx-4 mt-3 flex items-center gap-2 p-2.5 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl">
              <span>⚠️</span><span>{error}</span>
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {/* ── الخطوة 1: اللصق ── */}
            {step === 1 && (
              <>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-surface border border-border text-text text-sm font-bold rounded-xl active:scale-95 transition-transform"
                >
                  <span className="text-base">📋</span>
                  <span>{copyToast ? "تم النسخ ✓" : "انسخ أمر الذكاء الاصطناعي"}</span>
                </button>
                <p className="text-xs text-text-muted text-center">
                  ١) انسخ الأمر ٢) الصقه في الذكاء الاصطناعي ثم رسالة المورد ٣) انسخ الناتج ٤) الصقه هنا
                </p>
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform"
                >
                  <span className="text-base">📋</span><span>لصق من الحافظة</span>
                </button>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={9}
                  dir="auto"
                  placeholder={"الصق رسالة المورد كما هي من واتساب، مثال:\nليدر تك\n0100xxxxxxx\n◾ Dell Latitude 7490\ni5 8th - 8GB DDR4 - 256GB SSD\nالسعر: 9500"}
                  className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-xs text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors"
                />
                {text.trim() && (
                  <div className="text-xs font-bold text-text-muted">
                    {parsed.items.length > 0
                      ? <span className="text-emerald-600">تم التعرّف على {parsed.items.length} منتج</span>
                      : <span className="text-rose-500">لم نتعرّف على أي منتج بعد</span>}
                    {noPriceCount > 0 && <span className="text-amber-600"> · {noPriceCount} بلا سعر</span>}
                    {parsed.supplier.name && <span className="block text-text mt-1">🏪 {parsed.supplier.name}</span>}
                    {parsed.supplier.phones.length > 0 && <span className="block text-text-muted mt-0.5">📞 {parsed.supplier.phones.join(" · ")}</span>}
                  </div>
                )}
              </>
            )}

            {/* ── الخطوة 2: المراجعة ── */}
            {step === 2 && (
              <>
                {/* وجهة الحفظ */}
                {!supplierId && !createdId && (
                  <div className="bg-bg border border-border rounded-2xl p-3 space-y-2">
                    <div className="flex rounded-xl bg-surface border border-border p-0.5">
                      {(["existing", "new"] as const).map((m) => (
                        <button
                          key={m} type="button" onClick={() => setSupplierMode(m)}
                          className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold transition-colors ${supplierMode === m ? "bg-primary text-white" : "text-text-muted"}`}
                        >
                          {m === "existing" ? "مورد موجود" : "مورد جديد"}
                        </button>
                      ))}
                    </div>
                    {supplierMode === "existing" ? (
                      <div className="space-y-1.5">
                        {phoneMatchBadge && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full text-emerald-600 bg-emerald-500/10 border border-emerald-500/20">
                            مطابقة بالهاتف 📞
                          </span>
                        )}
                        <select
                          value={existingId} onChange={(e) => { setExistingId(e.target.value); setPhoneMatchBadge(false); }}
                          className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary"
                        >
                          <option value="">— اختر المورد —</option>
                          {(suppliers ?? []).map((s) => <option key={s._id} value={s._id}>{s.name} ({s.code})</option>)}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <input value={newSupplier.name} onChange={(e) => setNewSupplier((v) => ({ ...v, name: e.target.value }))}
                          placeholder="اسم المورد *" className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary" />
                        <input value={newSupplier.phones} onChange={(e) => setNewSupplier((v) => ({ ...v, phones: e.target.value }))}
                          placeholder="أرقام الهاتف (افصل بفاصلة)" className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary" />
                        <input value={newSupplier.address} onChange={(e) => setNewSupplier((v) => ({ ...v, address: e.target.value }))}
                          placeholder="العنوان" className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary" />
                        <input value={newSupplier.website} onChange={(e) => setNewSupplier((v) => ({ ...v, website: e.target.value }))}
                          dir="ltr" placeholder="الموقع" className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary text-left" />
                        <input value={newSupplier.facebook} onChange={(e) => setNewSupplier((v) => ({ ...v, facebook: e.target.value }))}
                          dir="ltr" placeholder="فيسبوك" className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary text-left" />
                      </div>
                    )}
                  </div>
                )}

                {/* أدوات التحديد */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-text-muted">المحدَّد: {selectedCount} / {rows.length}</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setAll(true)} className="min-h-[44px] px-3 rounded-lg bg-bg border border-border text-xs font-bold text-text-muted active:bg-border">تحديد الكل</button>
                    <button type="button" onClick={() => setAll(false)} className="min-h-[44px] px-3 rounded-lg bg-bg border border-border text-xs font-bold text-text-muted active:bg-border">إلغاء</button>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const val = e.target.value as ProductCondition;
                        if (!val) return;
                        setRows((rs) => rs.map((r) => (!r.condition ? { ...r, condition: val } : r)));
                        e.target.value = "";
                      }}
                      className="min-h-[44px] px-2 rounded-lg bg-bg border border-border text-xs font-bold text-text-muted focus:outline-none"
                    >
                      <option value="">الحالة للصفوف الفارغة</option>
                      {(Object.entries(CONDITION_LABELS) as [ProductCondition, string][]).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const val = e.target.value as ProductCategory;
                        if (!val) return;
                        setRows((rs) => rs.map((r) => (!r.category ? { ...r, category: val } : r)));
                        e.target.value = "";
                      }}
                      className="min-h-[44px] px-2 rounded-lg bg-bg border border-border text-xs font-bold text-text-muted focus:outline-none"
                    >
                      <option value="">التصنيف للصفوف الفارغة</option>
                      {(Object.entries(CATEGORY_LABELS) as [ProductCategory, string][]).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* بطاقات المنتجات */}
                {rows.map((r, i) => (
                  <div key={i} className={`bg-bg border rounded-2xl p-3 space-y-2 ${r.selected ? "border-primary/40" : "border-border opacity-70"}`}>
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={r.selected}
                        onClick={() => patchRow(i, { selected: !r.selected })}
                        className={`shrink-0 flex h-11 w-11 items-center justify-center rounded-xl border text-base transition-colors ${r.selected ? "bg-primary border-primary text-white" : "border-border text-transparent"}`}
                      >✓</button>
                      <div className="flex-1 min-w-0">
                        <input
                          value={r.name}
                          onChange={(e) => patchRow(i, { name: e.target.value })}
                          className="w-full min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm font-bold text-text focus:outline-none focus:border-primary"
                        />
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {r.category && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-text-muted bg-border">{CATEGORY_LABELS[r.category]}</span>}
                          {r.condition && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md text-text-muted bg-border">{CONDITION_LABELS[r.condition]}</span>}
                          {r.flags.map((f) => (
                            <span key={f} className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${FLAG_STYLES[f]}`}>{FLAG_LABELS[f]}</span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* قائمتا التصنيف والحالة للبطاقة */}
                    <div className="flex gap-2">
                      <select
                        value={r.category ?? ""}
                        onChange={(e) => patchRow(i, { category: (e.target.value as ProductCategory) || undefined })}
                        className="flex-1 min-h-[36px] bg-surface border border-border rounded-lg px-2 text-xs text-text focus:outline-none focus:border-primary"
                      >
                        <option value="">— التصنيف —</option>
                        {(Object.entries(CATEGORY_LABELS) as [ProductCategory, string][]).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                      <select
                        value={r.condition ?? ""}
                        onChange={(e) => patchRow(i, { condition: (e.target.value as ProductCondition) || undefined })}
                        className="flex-1 min-h-[36px] bg-surface border border-border rounded-lg px-2 text-xs text-text focus:outline-none focus:border-primary"
                      >
                        <option value="">— الحالة —</option>
                        {(Object.entries(CONDITION_LABELS) as [ProductCondition, string][]).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                    </div>

                    {/* المواصفات */}
                    {[r.cpu, r.ram, r.storage, r.screenSize, r.gpu].some(Boolean) && (
                      <p className="text-[11px] text-text-muted">{[r.cpu, r.ram, r.storage, r.screenSize, r.gpu].filter(Boolean).join(" · ")}</p>
                    )}

                    {/* السعر + الأسعار البديلة */}
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-bold text-text-muted shrink-0">السعر</label>
                      <input
                        type="text" inputMode="decimal"
                        value={priceDraft[i] ?? String(r.price)}
                        onChange={(e) => setPriceDraft((d) => ({ ...d, [i]: e.target.value }))}
                        onBlur={() => commitPrice(i)}
                        onKeyDown={(e) => { if (e.key === "Enter") commitPrice(i); }}
                        className="flex-1 min-w-0 min-h-[44px] bg-surface border border-border rounded-xl px-3 text-sm text-text focus:outline-none focus:border-primary"
                      />
                      <span className="text-xs text-text-muted shrink-0">ج.م</span>
                    </div>
                    {r.altPrices && r.altPrices.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-1">
                        <span className="text-[10px] text-text-muted">بدائل:</span>
                        {r.altPrices.map((p, k) => (
                          <button
                            key={k} type="button"
                            onClick={() => { patchRow(i, { price: p }); setPriceDraft((d) => { const n = { ...d }; delete n[i]; return n; }); }}
                            className="min-h-[36px] px-2.5 rounded-lg bg-primary/10 text-primary text-[11px] font-bold active:scale-95 transition-transform"
                          >{p.toLocaleString("ar-EG")}</button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}

            {/* ── الخطوة 3: النتيجة ── */}
            {step === 3 && result && (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ["جديد", result.created, "text-emerald-600 bg-emerald-500/10"],
                    ["محدَّث", result.updated, "text-blue-600 bg-blue-500/10"],
                    ["تنبيهات", result.errors.length, "text-amber-600 bg-amber-500/10"],
                  ].map(([label, n, cls]) => (
                    <div key={String(label)} className={`rounded-xl p-3 ${cls as string}`}>
                      <span className="block text-xl font-bold">{n as number}</span>
                      <span className="block text-[11px] font-bold">{label as string}</span>
                    </div>
                  ))}
                </div>

                {result.priceChanges.length > 0 && (
                  <div className="bg-bg border border-border rounded-2xl p-3 space-y-1.5">
                    <p className="text-xs font-bold text-text-muted">تغيّر السعر ({result.priceChanges.length})</p>
                    {result.priceChanges.slice(0, 5).map((c, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-text">{c.name}</span>
                        <span className="shrink-0 font-bold whitespace-nowrap">
                          <span className="text-text-muted">{c.from.toLocaleString("ar-EG")}</span>
                          <span className="text-text-muted"> ← </span>
                          <span className="text-primary">{c.to.toLocaleString("ar-EG")}</span>
                        </span>
                      </div>
                    ))}
                    {result.priceChanges.length > 5 && (
                      <p className="text-[11px] text-text-muted">و{result.priceChanges.length - 5} تغيّر آخر…</p>
                    )}
                  </div>
                )}

                {result.errors.length > 0 && (
                  <ul className="text-[11px] text-rose-500 bg-rose-500/5 border border-rose-500/20 rounded-xl p-2.5 space-y-0.5 max-h-32 overflow-y-auto">
                    {result.errors.slice(0, 10).map((e, i) => <li key={i}>• {e}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 border-t border-border shrink-0 space-y-2">
            {step === 1 && (
              <button
                type="button" onClick={goToReview} disabled={parsed.items.length === 0}
                className="w-full min-h-[48px] bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
              >
                مراجعة ({parsed.items.length})
              </button>
            )}
            {step === 2 && (
              <div className="flex gap-2">
                <button
                  type="button" onClick={() => setStep(1)} disabled={saving}
                  className="shrink-0 min-h-[48px] px-4 rounded-xl bg-bg border border-border text-sm font-bold text-text-muted active:scale-95 transition-transform disabled:opacity-60"
                >رجوع</button>
                <button
                  type="button" onClick={handleSave} disabled={saving || selectedCount === 0}
                  className="flex-1 min-h-[48px] bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-60"
                >
                  {saving ? "جاري الحفظ…" : `حفظ (${selectedCount})`}
                </button>
              </div>
            )}
            {step === 3 && (
              <div className="flex gap-2">
                <button
                  type="button" onClick={() => { setStep(1); setText(""); setRows([]); setResult(null); setCreatedId(null); }}
                  className="shrink-0 min-h-[48px] px-4 rounded-xl bg-bg border border-border text-sm font-bold text-text-muted active:scale-95 transition-transform"
                >لصق المزيد</button>
                <button
                  type="button" onClick={onClose}
                  className="flex-1 min-h-[48px] bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform"
                >تم</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
