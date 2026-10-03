// features/finance/components/PersonDrawer.tsx
"use client";

import { useState, useEffect, useCallback } from "react";
import { formatMoney, TRANSACTION_TYPE_CONFIG } from "../utils";
import type { ClientTransaction } from "../client-types";

interface PersonDetail {
  _id: string;
  name: string;
  phone?: string;
  notes?: string;
  balance: number;
  transactions: ClientTransaction[];
  transactionCount: number;
}

interface PersonDrawerProps {
  personId: string | null;
  onClose: () => void;
  onMutated: () => void;
}

type DrawerTab = "transactions" | "init";
type BalanceDir = "lending" | "borrowing";

export default function PersonDrawer({ personId, onClose, onMutated }: PersonDrawerProps) {
  const [person, setPerson]         = useState<PersonDetail | null>(null);
  const [fetching, setFetching]     = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [drawerTab, setDrawerTab]   = useState<DrawerTab>("transactions");

  // ── Edit mode ──────────────────────────────────────────
  const [editing, setEditing]     = useState(false);
  const [editName, setEditName]   = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [saving, setSaving]       = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ── Delete ─────────────────────────────────────────────
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting]           = useState(false);
  const [deleteError, setDeleteError]     = useState<string | null>(null);

  // ── Init-balance form ─────────────────────────────────
  const [initDir, setInitDir]       = useState<BalanceDir>("lending");
  const [initAmount, setInitAmount] = useState("");
  const [initDate, setInitDate]     = useState(() => new Date().toISOString().slice(0, 10));
  const [initNotes, setInitNotes]   = useState("");
  const [initSaving, setInitSaving] = useState(false);
  const [initError, setInitError]   = useState<string | null>(null);

  // ── Fetch ──────────────────────────────────────────────
  const fetchPerson = useCallback(async (id: string) => {
    setFetching(true);
    setFetchError(null);
    setPerson(null);
    setEditing(false);
    setConfirmDelete(false);
    setDeleteError(null);
    setDrawerTab("transactions");
    try {
      const res = await fetch(`/api/finance/persons/${id}`);
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "فشل تحميل بيانات الشخص.");
      }
      const data = await res.json();
      setPerson(data);
      setEditName(data.name);
      setEditPhone(data.phone ?? "");
      setEditNotes(data.notes ?? "");
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetching(false);
    }
  }, []);

  // Refresh transactions list without closing the drawer
  const refreshPerson = useCallback(async () => {
    if (!personId) return;
    try {
      const res = await fetch(`/api/finance/persons/${personId}`);
      if (!res.ok) return;
      const data = await res.json();
      setPerson((p) =>
        p ? { ...p, transactions: data.transactions, transactionCount: data.transactionCount, balance: data.balance } : p
      );
    } catch {/* silent */ }
  }, [personId]);

  useEffect(() => {
    if (personId) fetchPerson(personId);
  }, [personId, fetchPerson]);

  // ── Save edit ──────────────────────────────────────────
  const handleSave = async () => {
    if (!person) return;
    if (!editName.trim()) { setSaveError("الاسم لا يمكن أن يكون فارغاً."); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/finance/persons/${person._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), phone: editPhone.trim(), notes: editNotes.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل التحديث.");
      setPerson((p) => p ? { ...p, name: data.name, phone: data.phone, notes: data.notes } : p);
      setEditing(false);
      onMutated();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ─────────────────────────────────────────────
  const handleDelete = async () => {
    if (!person) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/finance/persons/${person._id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الحذف.");
      onMutated();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  // ── Add init-balance entry ─────────────────────────────
  const handleAddInit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person) return;
    const amt = parseFloat(initAmount);
    if (!initAmount || isNaN(amt) || amt <= 0) {
      setInitError("أدخل مبلغاً صحيحاً أكبر من الصفر."); return;
    }
    setInitSaving(true);
    setInitError(null);
    try {
      const res = await fetch(`/api/finance/persons/${person._id}/init-balance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: initDir,
          amount: amt,
          date: new Date(initDate).toISOString(),
          notes: initNotes.trim() || "رصيد افتتاحي",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل تسجيل الرصيد الافتتاحي.");
      // Reset form
      setInitAmount("");
      setInitNotes("");
      setInitDate(new Date().toISOString().slice(0, 10));
      // Refresh person data (balance + transactions) without closing drawer
      await refreshPerson();
      onMutated(); // also update parent list
    } catch (err) {
      setInitError(err instanceof Error ? err.message : String(err));
    } finally {
      setInitSaving(false);
    }
  };

  if (!personId) return null;

  const bal    = person?.balance ?? 0;
  const owesMe = bal > 0;
  const iOwe   = bal < 0;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed inset-x-0 bottom-0 z-[60] flex flex-col bg-surface border-t border-border rounded-t-3xl shadow-2xl max-h-[90dvh]">

        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-border" />
        </div>

        {/* Loading */}
        {fetching && (
          <div className="flex-1 flex items-center justify-center py-16">
            <p className="text-sm text-text-muted animate-pulse">جاري التحميل...</p>
          </div>
        )}

        {/* Error */}
        {fetchError && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
            <p className="text-sm text-rose-500">{fetchError}</p>
            <button onClick={onClose} className="text-xs text-text-muted underline">إغلاق</button>
          </div>
        )}

        {/* ── Loaded ── */}
        {person && !fetching && (
          <>
            {/* ── Fixed header ────────────────────────────────── */}
            <div className="px-5 pt-2 pb-3 border-b border-border shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-violet-500/10 border border-violet-500/20 text-violet-500 flex items-center justify-center text-xl shrink-0">
                    👤
                  </div>
                  <div className="min-w-0">
                    {editing ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="text-base font-bold bg-bg border border-primary rounded-xl px-2 py-1 w-full focus:outline-none"
                      />
                    ) : (
                      <h2 className="text-base font-bold truncate">{person.name}</h2>
                    )}
                    <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mt-0.5 ${
                      owesMe ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" :
                      iOwe   ? "bg-rose-500/10 text-rose-500" :
                               "bg-border/60 text-text-muted"
                    }`}>
                      {owesMe ? `يدين لك ${formatMoney(bal)}` :
                       iOwe   ? `تدين له ${formatMoney(Math.abs(bal))}` :
                                "مسوَّى الحساب"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!editing && (
                    <button
                      onClick={() => { setEditing(true); setSaveError(null); }}
                      className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:text-primary hover:border-primary transition-colors text-sm"
                      title="تعديل"
                    >✏️</button>
                  )}
                  <button
                    onClick={onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:bg-border/40 transition-colors"
                  >✕</button>
                </div>
              </div>

              {/* Edit fields */}
              {editing && (
                <div className="mt-3 space-y-2">
                  <input type="tel" placeholder="رقم الهاتف" value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary" />
                  <input type="text" placeholder="ملاحظات" value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary" />
                  {saveError && (
                    <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{saveError}</p>
                  )}
                  <div className="flex gap-2">
                    <button onClick={handleSave} disabled={saving}
                      className="flex-1 py-2 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50">
                      {saving ? "جاري الحفظ..." : "حفظ"}
                    </button>
                    <button onClick={() => { setEditing(false); setSaveError(null); }}
                      className="py-2 px-4 bg-bg border border-border text-sm font-bold rounded-xl active:scale-95 transition-transform">
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {/* Contact info */}
              {!editing && (person.phone || person.notes) && (
                <div className="flex flex-wrap gap-3 mt-1.5 text-xs text-text-muted">
                  {person.phone && <span>📞 {person.phone}</span>}
                  {person.notes && <span>📝 {person.notes}</span>}
                </div>
              )}

              {/* ── Tab bar ── */}
              {!editing && (
                <div className="grid grid-cols-2 gap-1 mt-3 bg-bg border border-border p-1 rounded-2xl">
                  <button
                    onClick={() => setDrawerTab("transactions")}
                    className={`py-1.5 rounded-xl text-xs font-bold transition-all ${
                      drawerTab === "transactions" ? "bg-primary text-white shadow-xs" : "text-text-muted"
                    }`}
                  >
                    🧾 المعاملات ({person.transactionCount})
                  </button>
                  <button
                    onClick={() => setDrawerTab("init")}
                    className={`py-1.5 rounded-xl text-xs font-bold transition-all ${
                      drawerTab === "init" ? "bg-primary text-white shadow-xs" : "text-text-muted"
                    }`}
                  >
                    ⚙️ تهيئة الرصيد
                  </button>
                </div>
              )}
            </div>

            {/* ── TAB: Transactions ────────────────────────────── */}
            {drawerTab === "transactions" && (
              <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 overscroll-contain">
                {person.transactions.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <span className="text-4xl block">🧾</span>
                    <p className="text-sm font-bold">لا توجد معاملات</p>
                    <p className="text-xs text-text-muted">
                      يمكنك إضافة رصيد افتتاحي من تبويب "تهيئة الرصيد"
                    </p>
                  </div>
                ) : (
                  person.transactions.map((tx) => {
                    const cfg        = TRANSACTION_TYPE_CONFIG[tx.type];
                    const walletObj  = typeof tx.walletId  === "object" ? tx.walletId  : null;
                    const productObj = typeof tx.productId === "object" ? tx.productId : null;
                    const amountColor =
                      cfg.sign === "+" ? "text-emerald-500" :
                      cfg.sign === "-" ? "text-rose-500" : "text-sky-500";
                    const isInit = !walletObj && (tx.type === "lending" || tx.type === "borrowing");

                    return (
                      <div key={tx._id} className="bg-bg border border-border rounded-2xl p-3 flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${cfg.bgColor}`}>
                          {cfg.icon}
                        </div>
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold">{cfg.label}</span>
                            {isInit && (
                              <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                تهيئة
                              </span>
                            )}
                            {productObj && (
                              <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                {productObj.name}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-text-muted flex-wrap">
                            {walletObj && <span>💳 {walletObj.name}</span>}
                            <span>
                              {new Date(tx.date).toLocaleDateString("ar-EG", {
                                day: "numeric", month: "short", year: "numeric",
                              })}
                            </span>
                            {tx.notes && <span className="truncate max-w-[120px]">{tx.notes}</span>}
                          </div>
                        </div>
                        <p className={`text-sm font-black shrink-0 ${amountColor}`}>
                          {cfg.sign !== "⚖️" && cfg.sign !== "⇄" ? cfg.sign : ""} {formatMoney(tx.amount)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* ── TAB: Init balance ────────────────────────────── */}
            {drawerTab === "init" && (
              <div className="flex-1 overflow-y-auto px-5 py-3 overscroll-contain">
                {/* Explanation banner */}
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-3 mb-4">
                  <p className="text-xs font-bold text-amber-600 dark:text-amber-400 mb-1">⚙️ تهيئة الرصيد الافتتاحي</p>
                  <p className="text-[11px] text-text-muted leading-relaxed">
                    لتسجيل ديون موجودة قبل استخدام البرنامج. هذه المدخلات تؤثر على رصيد الشخص فقط
                    <strong className="text-text"> ولا تؤثر على أرصدة المحافظ</strong>.
                  </p>
                </div>

                {/* Form */}
                <form onSubmit={handleAddInit} className="space-y-3">
                  {/* Direction */}
                  <div>
                    <label className="block text-xs font-bold text-text-muted mb-1.5">نوع الرصيد</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setInitDir("lending")}
                        className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${
                          initDir === "lending"
                            ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "border-border bg-bg text-text-muted"
                        }`}>
                        <span className="block text-lg mb-0.5">📥</span>
                        يدين لك
                      </button>
                      <button type="button" onClick={() => setInitDir("borrowing")}
                        className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${
                          initDir === "borrowing"
                            ? "border-rose-500 bg-rose-500/10 text-rose-500"
                            : "border-border bg-bg text-text-muted"
                        }`}>
                        <span className="block text-lg mb-0.5">📤</span>
                        تدين له
                      </button>
                    </div>
                  </div>

                  {/* Amount */}
                  <div>
                    <label className="block text-xs font-bold text-text-muted mb-1.5">المبلغ (ج.م)</label>
                    <input
                      type="number" min="0.01" step="any" required
                      placeholder="0.00"
                      value={initAmount}
                      onChange={(e) => setInitAmount(e.target.value)}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text focus:outline-none focus:border-primary"
                    />
                  </div>

                  {/* Date */}
                  <div>
                    <label className="block text-xs font-bold text-text-muted mb-1.5">التاريخ</label>
                    <input
                      type="date" required
                      value={initDate}
                      onChange={(e) => setInitDate(e.target.value)}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text focus:outline-none focus:border-primary"
                    />
                  </div>

                  {/* Notes */}
                  <div>
                    <label className="block text-xs font-bold text-text-muted mb-1.5">ملاحظات (اختياري)</label>
                    <input
                      type="text"
                      placeholder="مثال: دين قديم، أقساط سابقة..."
                      value={initNotes}
                      onChange={(e) => setInitNotes(e.target.value)}
                      className="w-full bg-bg border border-border rounded-xl px-3 py-2.5 text-sm text-text focus:outline-none focus:border-primary"
                    />
                  </div>

                  {initError && (
                    <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                      {initError}
                    </p>
                  )}

                  <button
                    type="submit" disabled={initSaving}
                    className="w-full py-2.5 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                  >
                    {initSaving ? "جاري التسجيل..." : "تسجيل الرصيد الافتتاحي"}
                  </button>
                </form>

                {/* Recent init entries */}
                {person.transactions.some((tx) =>
                  (tx.type === "lending" || tx.type === "borrowing") &&
                  typeof tx.walletId !== "object" && !tx.walletId
                ) && (
                  <div className="mt-5 space-y-2">
                    <p className="text-xs font-bold text-text-muted">مدخلات التهيئة المسجّلة</p>
                    {person.transactions
                      .filter((tx) =>
                        (tx.type === "lending" || tx.type === "borrowing") &&
                        typeof tx.walletId !== "object" && !tx.walletId
                      )
                      .map((tx) => {
                        const isLending = tx.type === "lending";
                        return (
                          <div key={tx._id} className="bg-bg border border-border rounded-2xl p-3 flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 ${
                              isLending ? "bg-emerald-500/10" : "bg-rose-500/10"
                            }`}>
                              {isLending ? "📥" : "📤"}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className={`text-xs font-bold ${isLending ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                                {isLending ? "يدين لك" : "تدين له"}
                              </p>
                              <div className="flex gap-2 text-[10px] text-text-muted mt-0.5">
                                <span>{new Date(tx.date).toLocaleDateString("ar-EG", { day: "numeric", month: "short", year: "numeric" })}</span>
                                {tx.notes && <span>· {tx.notes}</span>}
                              </div>
                            </div>
                            <p className={`text-sm font-black shrink-0 ${isLending ? "text-emerald-500" : "text-rose-500"}`}>
                              {formatMoney(tx.amount)}
                            </p>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* ── Fixed footer — delete ──────────────────────────── */}
            <div className="px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-border shrink-0">
              {deleteError && (
                <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 mb-2">
                  {deleteError}
                </p>
              )}
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-xs text-rose-500 font-bold">تأكيد حذف الشخص؟</p>
                  <button onClick={handleDelete} disabled={deleting}
                    className="py-2 px-4 bg-rose-500 text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50">
                    {deleting ? "جاري الحذف..." : "تأكيد"}
                  </button>
                  <button onClick={() => setConfirmDelete(false)}
                    className="py-2 px-4 bg-bg border border-border text-xs font-bold rounded-xl active:scale-95 transition-transform">
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmDelete(true)}
                  disabled={person.transactionCount > 0}
                  className="w-full py-2.5 text-xs font-bold rounded-xl border transition-all
                    disabled:opacity-40 disabled:cursor-not-allowed
                    enabled:border-rose-500/40 enabled:text-rose-500 enabled:hover:bg-rose-500/10 enabled:active:scale-95"
                  title={person.transactionCount > 0 ? "لا يمكن حذف شخص له معاملات" : "حذف الشخص"}
                >
                  🗑️{" "}
                  {person.transactionCount > 0
                    ? `لا يمكن الحذف — ${person.transactionCount} معاملة مرتبطة`
                    : "حذف الشخص"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
