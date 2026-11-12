// features/finance/components/FinanceSettingsModal.tsx
"use client";

import { useState, useMemo } from "react";
import type { ClientCategory } from "../client-types";
import Portal from "./Portal";

interface FinanceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: ClientCategory[];
  onMutated: () => void;
}

type SettingsTab = "categories" | "other";

export default function FinanceSettingsModal({
  isOpen,
  onClose,
  categories,
  onMutated,
}: FinanceSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("categories");
  const [searchQuery, setSearchQuery] = useState("");

  // Add category state
  const [isAdding, setIsAdding] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [addingLoading, setAddingLoading] = useState(false);

  // Edit category state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  // Delete category state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // General feedback
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filter categories by search
  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, searchQuery]);

  if (!isOpen) return null;

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  // ── 1. Create Category ──────────────────────────────────────
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCatName.trim();
    if (!name) return;

    setAddingLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/finance/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل إنشاء التصنيف.");

      setNewCatName("");
      setIsAdding(false);
      showSuccess(`تمت إضافة التصنيف "${name}" بنجاح.`);
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingLoading(false);
    }
  };

  // ── 2. Rename Category ──────────────────────────────────────
  const handleStartEdit = (cat: ClientCategory) => {
    setEditingId(cat._id);
    setEditingName(cat.name);
    setError(null);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingName("");
  };

  const handleSaveEdit = async (catId: string) => {
    const name = editingName.trim();
    if (!name) {
      setError("اسم التصنيف لا يمكن أن يكون فارغاً.");
      return;
    }

    setSavingId(catId);
    setError(null);
    try {
      const res = await fetch(`/api/finance/categories/${catId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل تعديل اسم التصنيف.");

      setEditingId(null);
      setEditingName("");
      showSuccess("تم تعديل اسم التصنيف بنجاح.");
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  // ── 3. Delete Category ──────────────────────────────────────
  const handleDeleteCategory = async (catId: string) => {
    setDeletingId(catId);
    setError(null);
    try {
      const res = await fetch(`/api/finance/categories/${catId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل حذف التصنيف.");

      setConfirmDeleteId(null);
      showSuccess("تم حذف التصنيف بنجاح.");
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Portal>
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface border border-border rounded-2xl shadow-2xl p-5 space-y-4 my-6 max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Modal Header ── */}
        <div className="flex items-center justify-between border-b border-border pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-lg shrink-0">
              ⚙️
            </div>
            <div>
              <h2 className="text-base font-black leading-tight">إعدادات وبيانات المالية</h2>
              <p className="text-[11px] text-text-muted mt-0.5">
                تعديل التصنيفات وإدارة البيانات المرجعية
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full text-text-muted hover:bg-border/40 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* ── Tabs Navigation ── */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-bg border border-border rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("categories")}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
              activeTab === "categories"
                ? "bg-primary text-white shadow-xs"
                : "text-text-muted hover:text-text"
            }`}
          >
            <span>🏷️</span>
            <span>إدارة التصنيفات</span>
            <span className="text-[10px] opacity-80 bg-black/20 px-1.5 py-0.2 rounded-full">
              {categories.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("other")}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
              activeTab === "other"
                ? "bg-primary text-white shadow-xs"
                : "text-text-muted hover:text-text"
            }`}
          >
            <span>🧩</span>
            <span>بيانات وإعدادات أخرى</span>
          </button>
        </div>

        {/* ── Notification Banners ── */}
        {error && (
          <div className="p-3 text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center justify-between gap-2 shrink-0 animate-in fade-in">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs hover:opacity-70 px-1"
            >
              ✕
            </button>
          </div>
        )}

        {successMsg && (
          <div className="p-3 text-xs font-bold text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-between gap-2 shrink-0 animate-in fade-in">
            <span>✅ {successMsg}</span>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-xs hover:opacity-70 px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* ── Tab 1: Categories Management ── */}
        {activeTab === "categories" && (
          <div className="flex-1 overflow-y-auto space-y-3 min-h-0 pr-0.5">
            {/* Action Bar: Search & Add button */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                  🔍
                </span>
                <input
                  type="text"
                  placeholder="ابحث بالاسم لتعديل التصنيف..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-bg border border-border rounded-xl pr-8 pl-8 py-2 text-xs text-text focus:outline-none focus:border-primary transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full hover:bg-border/60 text-text-muted flex items-center justify-center text-[10px]"
                  >
                    ✕
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAdding((v) => !v);
                  setError(null);
                }}
                className={`flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-xl transition-all shrink-0 ${
                  isAdding
                    ? "bg-border text-text"
                    : "bg-primary text-white shadow-xs active:scale-95"
                }`}
              >
                <span>{isAdding ? "إلغاء" : "+ تصنيف جديد"}</span>
              </button>
            </div>

            {/* Inline Add Category Form */}
            {isAdding && (
              <form
                onSubmit={handleCreateCategory}
                className="p-3 bg-primary/5 border border-primary/20 rounded-2xl space-y-2.5 animate-in fade-in duration-150"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                    <span>✨</span>
                    <span>إضافة تصنيف جديد</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsAdding(false)}
                    className="text-[11px] text-text-muted hover:text-text"
                  >
                    إلغاء
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="اسم التصنيف الجديد (مثال: فواتير، تسوق، وقود...)"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    autoFocus
                    className="flex-1 bg-surface border border-border rounded-xl px-3 py-2 text-xs text-text focus:outline-none focus:border-primary transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={addingLoading || !newCatName.trim()}
                    className="px-4 py-2 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50 shrink-0"
                  >
                    {addingLoading ? "..." : "إضافة وحفظ"}
                  </button>
                </div>
              </form>
            )}

            {/* Categories List */}
            {filteredCategories.length === 0 ? (
              <div className="bg-bg border border-border rounded-2xl p-8 text-center space-y-2">
                <span className="text-3xl block">🏷️</span>
                <p className="text-xs font-bold text-text">
                  {searchQuery ? `لا يوجد تصنيف باسم "${searchQuery}"` : "لا توجد تصنيفات حالياً"}
                </p>
                <p className="text-[11px] text-text-muted">
                  {searchQuery
                    ? "يمكنك إضافته مباشرة بالضغط على + تصنيف جديد أعلاه"
                    : "أضف أول تصنيف لتنظيم مصروفاتك"}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredCategories.map((cat) => {
                  const isEditing = editingId === cat._id;
                  const isSaving = savingId === cat._id;
                  const isDeleting = deletingId === cat._id;
                  const isConfirmingDelete = confirmDeleteId === cat._id;

                  return (
                    <div
                      key={cat._id}
                      className="bg-bg border border-border p-3 rounded-2xl flex flex-col gap-2 transition-all hover:border-primary/30"
                    >
                      {/* Normal / View Mode */}
                      {!isEditing ? (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center text-sm shrink-0">
                              🏷️
                            </span>
                            <div className="min-w-0">
                              <h4 className="text-xs font-black text-text truncate">
                                {cat.name}
                              </h4>
                              <p className="text-[10px] text-text-muted mt-0.5">
                                انقر على زر التعديل لتغيير الاسم
                              </p>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(cat)}
                              className="px-2.5 py-1.5 rounded-xl bg-surface border border-border text-text hover:text-primary hover:border-primary/40 text-xs font-bold flex items-center gap-1 active:scale-95 transition-all"
                              title="تعديل اسم التصنيف"
                            >
                              <span>✏️</span>
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(cat._id)}
                              className="p-1.5 rounded-xl bg-surface border border-border text-text-muted hover:text-rose-500 hover:border-rose-500/40 text-xs active:scale-95 transition-all"
                              title="حذف التصنيف"
                            >
                              🗑️
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Editing Mode */
                        <div className="space-y-2 animate-in fade-in duration-150">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-bold text-primary flex items-center gap-1">
                              <span>✏️</span>
                              <span>تعديل اسم التصنيف:</span>
                            </label>
                            <span className="text-[10px] text-text-muted">
                              سيتم تحديث الاسم في جميع المعاملات المرتبطة به
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleSaveEdit(cat._id);
                                } else if (e.key === "Escape") {
                                  handleCancelEdit();
                                }
                              }}
                              autoFocus
                              className="flex-1 bg-surface border border-primary/50 rounded-xl px-3 py-1.5 text-xs font-bold text-text focus:outline-none focus:border-primary transition-colors"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(cat._id)}
                              disabled={isSaving || !editingName.trim()}
                              className="px-3.5 py-1.5 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50 shrink-0"
                            >
                              {isSaving ? "..." : "حفظ"}
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelEdit}
                              disabled={isSaving}
                              className="px-3 py-1.5 bg-surface border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform shrink-0 hover:bg-border/40"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Delete Confirmation Warning */}
                      {isConfirmingDelete && (
                        <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl space-y-2 animate-in fade-in duration-150">
                          <p className="text-[11px] font-bold text-rose-500">
                            هل أنت متأكد من حذف التصنيف &quot;{cat.name}&quot;؟
                          </p>
                          <p className="text-[10px] text-text-muted">
                            ملاحظة: لا يمكن حذف التصنيف إذا كانت هناك أي معاملات مالية مسجلة به.
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(cat._id)}
                              disabled={isDeleting}
                              className="px-3 py-1 bg-rose-500 text-white text-xs font-bold rounded-lg active:scale-95 transition-transform disabled:opacity-50"
                            >
                              {isDeleting ? "جاري الحذف..." : "تأكيد الحذف"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                              className="px-3 py-1 bg-surface border border-border text-text-muted text-xs font-bold rounded-lg active:scale-95 transition-transform"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Tab 2: Extensible Other Data & Future Settings ── */}
        {activeTab === "other" && (
          <div className="flex-1 overflow-y-auto space-y-3 min-h-0 pr-0.5">
            <div className="p-3.5 bg-primary/5 border border-primary/15 rounded-2xl space-y-1.5">
              <div className="flex items-center gap-2 text-primary font-black text-xs">
                <span>🚀</span>
                <span>مركز إدارة البيانات والإعدادات المخصصة</span>
              </div>
              <p className="text-[11px] text-text-muted leading-relaxed">
                هذا المكان مهيأ ومبني ليكون المركز الموحد لإدارة وتعديل أي بيانات أو تفضيلات أخرى تختارها مستقبلاً في النظام المالي (مثل: المحافظ الافتراضية، وسوم المعاملات، القواعد التلقائية، حدود الصرف، وغيرها).
              </p>
            </div>

            <div className="space-y-2.5">
              {/* Ready Slot 1 */}
              <div className="p-3 bg-bg border border-dashed border-border rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center text-sm">
                    💳
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-text">المحافظ الافتراضية وحسابات الصرف</h4>
                    <p className="text-[10px] text-text-muted">متاح لإضافة إعدادات وتخصيصات الحسابات لاحقاً</p>
                  </div>
                </div>
                <span className="text-[10px] bg-border/40 text-text-muted px-2 py-0.5 rounded-full font-bold">
                  جاهز للربط
                </span>
              </div>

              {/* Ready Slot 2 */}
              <div className="p-3 bg-bg border border-dashed border-border rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center text-sm">
                    🏷️
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-text">الوسوم والتصنيفات الفرعية (Tags)</h4>
                    <p className="text-[10px] text-text-muted">متاح لتوسيع نظام التصنيف بوسوم إضافية</p>
                  </div>
                </div>
                <span className="text-[10px] bg-border/40 text-text-muted px-2 py-0.5 rounded-full font-bold">
                  جاهز للربط
                </span>
              </div>

              {/* Ready Slot 3 */}
              <div className="p-3 bg-bg border border-dashed border-border rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center text-sm">
                    📊
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-text">تفضيلات التقارير والتصدير المالي</h4>
                    <p className="text-[10px] text-text-muted">متاح لتخصيص التنبيهات ونسب الصرف المالي</p>
                  </div>
                </div>
                <span className="text-[10px] bg-border/40 text-text-muted px-2 py-0.5 rounded-full font-bold">
                  جاهز للربط
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── Modal Footer ── */}
        <div className="pt-2 border-t border-border flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-surface border border-border hover:bg-border/30 text-text text-xs font-bold rounded-xl active:scale-95 transition-all"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}
