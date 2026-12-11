// features/finance/components/PersonDrawer.tsx
"use client";

import { useState, useEffect, useCallback } from "react";
import { formatMoney, formatNumber, TRANSACTION_TYPE_CONFIG } from "../utils";
import Portal from "./Portal";
import type { ClientTransaction, ClientWallet, AccountType } from "../client-types";
import {
  PERSON_KEY_PREFIX,
  fetchFinanceVersion,
  readVersionStamp,
} from "../hooks/useFinanceData";

interface PersonDetail {
  _id: string;
  name: string;
  phone?: string;
  notes?: string;
  accountType?: AccountType;
  balance: number;
  installment?: { amount: number; dueDay: number; startDate: string };
  installmentStatus?: {
    state: "ok" | "overdue" | "settled";
    overdueAmount: number;
    monthsBehind: number;
    nextDue: string | null;
  };
  transactions: ClientTransaction[];
  transactionCount: number;
}

interface PersonDrawerProps {
  personId: string | null;
  onClose: () => void;
  onMutated: () => void;
  wallets: ClientWallet[];
}

type DrawerTab = "transactions" | "init";
type BalanceDir = "lending" | "borrowing";

// ── Person-perspective effects ─────────────────────────────────────────────
// A transaction's effect on THIS person's balance, mirroring
// getPersonBalance() in finance-calculator.ts (delta to theyOweMe − iOweThem).
// purchase / product_cost contribute 0: their unpaid part rides on the
// auto-created linked borrowing row.
export function personTxDelta(tx: ClientTransaction): number {
  switch (tx.type) {
    case "lending":
    case "credit_sale":
    case "commission":
      return tx.amount;
    case "collection":
    case "write_off":
      return -tx.amount;
    case "sale_return":
      return -(tx.amount - (tx.refundAmount ?? 0));
    case "borrowing":
      return -tx.amount;
    case "repayment":
      return tx.amount;
    default:
      return 0;
  }
}

type PersonEffectKind = "receivable_up" | "receivable_down" | "payable_up" | "payable_down" | "none";

/** Plain-language effect of a tx on this person's account + its color kind. */
export function personTxEffect(tx: ClientTransaction): { kind: PersonEffectKind; phrase: string } {
  switch (tx.type) {
    case "lending":
    case "credit_sale":
    case "commission":
      return { kind: "receivable_up", phrase: "زاد اللي لك عنده" };
    case "collection":
      return { kind: "receivable_down", phrase: "قلّ اللي لك عنده — حصّلت منه" };
    case "write_off":
      return { kind: "receivable_down", phrase: "قلّ اللي لك عنده — شطبت الدين" };
    case "sale_return":
      return { kind: "receivable_down", phrase: "قلّ اللي لك عنده — مرتجع بيع" };
    case "borrowing":
      return { kind: "payable_up", phrase: "زاد اللي عليك له" };
    case "repayment":
      return { kind: "payable_down", phrase: "قلّ اللي عليك له — سددت له" };
    case "purchase":
    case "product_cost":
      if (tx.paidAmount !== undefined && tx.paidAmount < tx.amount) {
        return { kind: "none", phrase: "جزء مدفوع والباقي آجل — أثره في حركة الاقتراض المرتبطة" };
      }
      return { kind: "none", phrase: "لا أثر مباشر على حسابه" };
    default:
      return { kind: "none", phrase: "لا أثر مباشر على حسابه" };
  }
}

const PERSON_EFFECT_COLORS: Record<PersonEffectKind, string> = {
  receivable_up: "text-emerald-500",
  receivable_down: "text-sky-500",
  payable_up: "text-rose-500",
  payable_down: "text-emerald-500",
  none: "text-text-primary",
};

/** "رصيده بعد الحركة" wording — same owesMe/iOwe language as the header. */
function formatBalanceAfter(balance: number): string {
  if (balance > 0) return `لك ${formatMoney(balance)}`;
  if (balance < 0) return `عليك ${formatMoney(Math.abs(balance))}`;
  return "مسوّى";
}

export default function PersonDrawer({ personId, onClose, onMutated, wallets }: PersonDrawerProps) {
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("transactions");

  // ── Edit person ─────────────────────────────────────────
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editAccountType, setEditAccountType] = useState<AccountType>("personal");
  const [hasInstallment, setHasInstallment] = useState(false);
  const [instAmount, setInstAmount] = useState("");
  const [instDueDay, setInstDueDay] = useState("1");
  const [instStartDate, setInstStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ── Delete person ─────────────────────────────────────────────
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // ── Init-balance form ─────────────────────────────────
  const [initDir, setInitDir] = useState<BalanceDir>("lending");
  const [initAmount, setInitAmount] = useState("");
  const [initDate, setInitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initNotes, setInitNotes] = useState("");
  const [initSaving, setInitSaving] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  // ── Per-transaction delete ─────────────────────────────
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);
  const [txDeleteErrors, setTxDeleteErrors] = useState<Record<string, string>>({});

  // ── Load more transactions ────────────────────────────
  const [txLoadingMore, setTxLoadingMore] = useState(false);

  // ── Per-transaction edit ───────────────────────────────
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txEditAmount, setTxEditAmount] = useState("");
  const [txEditDate, setTxEditDate] = useState("");
  const [txEditWalletId, setTxEditWalletId] = useState("");
  const [txEditNotes, setTxEditNotes] = useState("");
  const [txEditSaving, setTxEditSaving] = useState(false);
  const [txEditError, setTxEditError] = useState<string | null>(null);

  // ── Fetch (persistent, version-gated cache) ────────────
  // The statement renders instantly from localStorage; the tiny version
  // check decides whether a refetch is needed at all. "جاري التحميل..."
  // shows only on the first-ever open of this person.
  const applyPerson = useCallback((data: PersonDetail) => {
    setPerson(data);
    setEditName(data.name);
    setEditPhone(data.phone ?? "");
    setEditNotes(data.notes ?? "");
    setEditAccountType(data.accountType ?? "personal");
    if (data.installment) {
      setHasInstallment(true);
      setInstAmount(String(data.installment.amount));
      setInstDueDay(String(data.installment.dueDay));
      setInstStartDate(new Date(data.installment.startDate).toISOString().slice(0, 10));
    } else {
      setHasInstallment(false);
      setInstAmount("");
      setInstDueDay("1");
      setInstStartDate(new Date().toISOString().slice(0, 10));
    }
  }, []);

  const writePersonCache = useCallback(async (data: PersonDetail) => {
    const version = (await fetchFinanceVersion()) ?? readVersionStamp()?.version ?? null;
    try {
      localStorage.setItem(
        `${PERSON_KEY_PREFIX}${data._id}`,
        JSON.stringify({ version, data })
      );
    } catch {
      // ignore
    }
  }, []);

  const fetchPerson = useCallback(async (id: string) => {
    setFetchError(null);
    setEditing(false);
    setConfirmDelete(false);
    setDeleteError(null);
    setEditingTxId(null);
    setConfirmDeleteTxId(null);
    setTxDeleteErrors({});
    setDrawerTab("transactions");

    let cached: { version: string | null; data: PersonDetail } | null = null;
    try {
      const raw = localStorage.getItem(`${PERSON_KEY_PREFIX}${id}`);
      cached = raw ? JSON.parse(raw) : null;
    } catch {
      cached = null;
    }

    if (cached?.data) {
      applyPerson(cached.data);
      setFetching(false);
      const version = await fetchFinanceVersion();
      if (version && cached.version === version) return; // unchanged — no download
      if (!version) return; // offline — cached statement stays
    } else {
      setFetching(true);
      setPerson(null);
    }

    try {
      const res = await fetch(`/api/finance/persons/${id}`);
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "فشل تحميل بيانات الشخص.");
      }
      const data = await res.json();
      applyPerson(data);
      void writePersonCache(data);
    } catch (err) {
      if (!cached?.data) {
        setFetchError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setFetching(false);
    }
  }, [applyPerson, writePersonCache]);

  // Refresh transactions list without closing the drawer
  const refreshPerson = useCallback(async () => {
    if (!personId) return;
    try {
      const res = await fetch(`/api/finance/persons/${personId}`);
      if (!res.ok) return;
      const data = await res.json();
      setPerson((p) =>
        p ? {
          ...p,
          transactions: data.transactions,
          transactionCount: data.transactionCount,
          balance: data.balance,
          installment: data.installment,
          installmentStatus: data.installmentStatus,
        } : p
      );
      void writePersonCache(data);
    } catch {/* silent */ }
  }, [personId, writePersonCache]);

  // Load next page of transactions and append
  const loadMorePersonTxs = useCallback(async () => {
    if (!person || txLoadingMore) return;
    setTxLoadingMore(true);
    try {
      const res = await fetch(`/api/finance/persons/${person._id}?limit=20&skip=${person.transactions.length}`);
      if (!res.ok) return;
      const data = await res.json();
      setPerson((p) => p ? { ...p, transactions: [...p.transactions, ...data.transactions] } : p);
    } catch { /* silent */ }
    finally { setTxLoadingMore(false); }
  }, [person, txLoadingMore]);

  useEffect(() => {
    if (personId) fetchPerson(personId);
  }, [personId, fetchPerson]);

  // ── Save person edit ──────────────────────────────────    
  const handleSave = async () => {
    if (!person) return;
    if (!editName.trim()) { setSaveError("الاسم لا يمكن أن يكون فارغاً."); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const payload: Record<string, unknown> = {
        name: editName.trim(),
        phone: editPhone.trim(),
        notes: editNotes.trim(),
        accountType: editAccountType,
      };

      if (hasInstallment) {
        const amt = parseFloat(instAmount);
        const day = parseInt(instDueDay);
        if (!amt || amt <= 0) {
          setSaveError("أدخل قيمة قسط صحيحة أكبر من صفر.");
          setSaving(false);
          return;
        }
        if (!day || day < 1 || day > 31) {
          setSaveError("يوم الاستحقاق يجب أن يكون بين 1 و 31.");
          setSaving(false);
          return;
        }
        const parsedDate = new Date(instStartDate);
        if (!instStartDate || isNaN(parsedDate.getTime())) {
          setSaveError("يرجى إدخال تاريخ بدء صالح للخطة.");
          setSaving(false);
          return;
        }
        payload.installment = {
          amount: amt,
          dueDay: day,
          startDate: parsedDate.toISOString(),
        };
      } else if (person.installment) {
        payload.installment = null;
      }

      const res = await fetch(`/api/finance/persons/${person._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل التحديث.");
      setPerson((p) => p ? { ...p, ...data } : p);
      await refreshPerson();
      setEditing(false);
      onMutated();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // ── Delete person ─────────────────────────────────────────────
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

  // ── Delete a single transaction ────────────────────────
  const handleDeleteTx = async (txId: string) => {
    setDeletingTxId(txId);
    setTxDeleteErrors((prev) => { const n = { ...prev }; delete n[txId]; return n; });
    try {
      const res = await fetch(`/api/finance/transactions/${txId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل حذف المعاملة.");
      setConfirmDeleteTxId(null);
      await refreshPerson();
      onMutated();
    } catch (err) {
      setTxDeleteErrors((prev) => ({
        ...prev,
        [txId]: err instanceof Error ? err.message : String(err),
      }));
      setConfirmDeleteTxId(null);
    } finally {
      setDeletingTxId(null);
    }
  };

  // ── Open edit form for a transaction ──────────────────
  const openTxEdit = (tx: ClientTransaction) => {
    setEditingTxId(tx._id);
    setTxEditAmount(String(tx.amount));
    setTxEditDate(tx.date.slice(0, 10));
    const walletObj = typeof tx.walletId === "object" ? tx.walletId?._id : tx.walletId;
    setTxEditWalletId(walletObj ?? "");
    setTxEditNotes(tx.notes ?? "");
    setTxEditError(null);
    setConfirmDeleteTxId(null);
  };

  // ── Save transaction edit ──────────────────────────────
  const handleSaveTxEdit = async (tx: ClientTransaction) => {
    setTxEditSaving(true);
    setTxEditError(null);

    const newAmount = parseFloat(txEditAmount);
    if (isNaN(newAmount) || newAmount <= 0) {
      setTxEditError("أدخل مبلغاً صحيحاً أكبر من الصفر.");
      setTxEditSaving(false);
      return;
    }

    const origWalletId = typeof tx.walletId === "object" ? tx.walletId?._id : tx.walletId;
    const origDate = tx.date.slice(0, 10);

    const amountChanged = newAmount !== tx.amount;
    const dateChanged = txEditDate !== origDate;
    const walletChanged = txEditWalletId !== (origWalletId ?? "");
    const notesChanged = txEditNotes !== (tx.notes ?? "");

    const structuralChange = amountChanged || dateChanged || walletChanged;

    try {
      if (!structuralChange) {
        // ── Notes-only PATCH ──
        if (!notesChanged) {
          setEditingTxId(null);
          setTxEditSaving(false);
          return;
        }
        const res = await fetch(`/api/finance/transactions/${tx._id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: txEditNotes.trim() || undefined }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "فشل التحديث.");
        // Update locally
        setPerson((p) =>
          p
            ? {
              ...p,
              transactions: p.transactions.map((t) =>
                t._id === tx._id ? { ...t, notes: txEditNotes.trim() || undefined } : t
              ),
            }
            : p
        );
        setEditingTxId(null);
        onMutated();
      } else {
        // ── Structural edit: DELETE + POST ──
        // 1. Delete old
        const delRes = await fetch(`/api/finance/transactions/${tx._id}`, { method: "DELETE" });
        const delData = await delRes.json();
        if (!delRes.ok) throw new Error(delData.error || "فشل حذف المعاملة القديمة.");

        // 2. Build new payload reusing all immutable fields
        const txDate = (() => {
          const now = new Date();
          const d = new Date(txEditDate);
          d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
          return d.toISOString();
        })();

        const payload: Record<string, unknown> = {
          type: tx.type,
          amount: newAmount,
          date: txDate,
          notes: txEditNotes.trim() || undefined,
        };

        // Preserve personId
        if (tx.personId) {
          payload.personId = typeof tx.personId === "object" ? tx.personId._id : tx.personId;
        }
        // Preserve productId & quantity
        if (tx.productId) {
          payload.productId = typeof tx.productId === "object" ? tx.productId._id : tx.productId;
          if (tx.quantity) payload.quantity = tx.quantity;
          if (tx.unitCost !== undefined) payload.unitCost = tx.unitCost;
        }
        // Preserve paidAmount for product_cost so its wallet/person split
        // survives the DELETE+POST edit (without it the server would treat
        // the whole amount as unpaid and rebuild the full borrowing).
        // NOTE: purchase edits through this same flow do NOT preserve
        // paidAmount today — pre-existing behavior, left unchanged.
        if (tx.type === "product_cost" && tx.paidAmount !== undefined) {
          payload.paidAmount = tx.paidAmount;
        }
        // Wallet — skipped for a commission settled on a person: its POST
        // validation requires exactly one of walletId / personId.
        if (!(tx.type === "commission" && tx.personId)) {
          if (txEditWalletId) {
            payload.walletId = txEditWalletId;
          } else if (origWalletId) {
            payload.walletId = origWalletId;
          }
        }
        // toWalletId (if transfer)
        if (tx.toWalletId) {
          payload.toWalletId = typeof tx.toWalletId === "object" ? tx.toWalletId._id : tx.toWalletId;
        }
        // categoryId
        if (tx.categoryId) {
          payload.categoryId = typeof tx.categoryId === "object" ? tx.categoryId._id : tx.categoryId;
        }
        // relatedTransactionId
        if (tx.relatedTransactionId) {
          payload.relatedTransactionId = tx.relatedTransactionId;
        }

        const postRes = await fetch("/api/finance/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const postData = await postRes.json();
        if (!postRes.ok) throw new Error(postData.error || "فشل إنشاء المعاملة المعدَّلة.");

        setEditingTxId(null);
        await refreshPerson();
        onMutated();
      }
    } catch (err) {
      setTxEditError(err instanceof Error ? err.message : String(err));
    } finally {
      setTxEditSaving(false);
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
      setInitAmount("");
      setInitNotes("");
      setInitDate(new Date().toISOString().slice(0, 10));
      await refreshPerson();
      onMutated();
    } catch (err) {
      setInitError(err instanceof Error ? err.message : String(err));
    } finally {
      setInitSaving(false);
    }
  };

  if (!personId) return null;

  const bal = person?.balance ?? 0;
  const owesMe = bal > 0;
  const iOwe = bal < 0;

  // Running balance after each displayed tx (list is newest-first):
  // balanceAfter(tx_i) = current balance − sum of deltas of all newer txs.
  // Computed over the full loaded array, so load-more pages continue the walk.
  const runningBalances: number[] = [];
  if (person) {
    let acc = person.balance;
    for (const tx of person.transactions) {
      runningBalances.push(Math.round(acc * 100) / 100);
      acc -= personTxDelta(tx);
    }
  }

  // Whether a tx type typically has a wallet field
  const txHasWallet = (type: ClientTransaction["type"]) =>
    !["credit_sale", "purchase", "product_cost", "write_off"].includes(type);

  return (
    <Portal>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed inset-x-0 bottom-0 z-[100] flex flex-col bg-surface border-t border-border rounded-t-3xl shadow-2xl max-h-[90dvh]">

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
                    <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mt-0.5 ${owesMe ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" :
                      iOwe ? "bg-rose-500/10 text-rose-500" :
                        "bg-border/60 text-text-muted"
                      }`}>
                      {owesMe ? `يدين لك ${formatMoney(bal)}` :
                        iOwe ? `تدين له ${formatMoney(Math.abs(bal))}` :
                          "مسوَّى الحساب"}
                    </span>
                    {!editing && (
                      <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mt-0.5 mr-1.5 bg-border/60 text-text-muted">
                        {person.accountType === "trade" ? "تجارة" : person.accountType === "mixed" ? "مختلط" : "شخصي"}
                      </span>
                    )}
                    {person.installmentStatus?.state === "overdue" && (
                      <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg mt-0.5 mr-1.5 bg-rose-500/10 text-rose-500">
                        متأخر {formatMoney(person.installmentStatus.overdueAmount)}
                      </span>
                    )}
                    {person.installmentStatus?.state === "ok" && person.installmentStatus.nextDue && (
                      <span className="inline-block text-[11px] px-2 py-0.5 rounded-lg mt-0.5 mr-1.5 bg-border/60 text-text-muted">
                        القسط القادم {new Date(person.installmentStatus.nextDue).toLocaleDateString("ar-EG")}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!editing && (
                    <button
                      onClick={() => { setEditing(true); setSaveError(null); }}
                      className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:text-primary hover:border-primary transition-colors text-sm"
                      title="تعديل بيانات الشخص"
                    >✏️</button>
                  )}
                  <button
                    onClick={onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-xl bg-bg border border-border text-text-muted hover:bg-border/40 transition-colors"
                  >✕</button>
                </div>
              </div>

              {/* Edit person fields */}
              {editing && (
                <div className="mt-3 space-y-2">
                  <input type="tel" placeholder="رقم الهاتف" value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary" />
                  <input type="text" placeholder="ملاحظات" value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary" />

                  <div>
                    <label className="block text-[10px] text-text-muted mb-1 font-bold">نوع الحساب</label>
                    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="نوع الحساب">
                      {([
                        { id: "trade", label: "تجارة" },
                        { id: "personal", label: "شخصي" },
                        { id: "mixed", label: "مختلط" },
                      ] as const).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={editAccountType === opt.id}
                          onClick={() => setEditAccountType(opt.id)}
                          className={`min-h-[44px] w-full rounded-xl border text-sm font-bold transition-all ${editAccountType === opt.id
                            ? "bg-primary/10 border-primary text-primary"
                            : "bg-bg border-border text-text-muted"
                            }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-border/60">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hasInstallment}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setHasInstallment(checked);
                          if (checked && !instStartDate) {
                            setInstStartDate(new Date().toISOString().slice(0, 10));
                          }
                        }}
                        className="rounded accent-primary w-4 h-4"
                      />
                      <span className="text-xs font-bold text-text">تفعيل خطة أقساط شهرية</span>
                    </label>

                    {hasInstallment && (
                      <div className="grid grid-cols-3 gap-2 mt-2">
                        <div>
                          <label className="block text-[10px] text-text-muted mb-1">قيمة القسط</label>
                          <input
                            type="number"
                            min="1"
                            placeholder="مبلغ القسط"
                            value={instAmount}
                            onChange={(e) => setInstAmount(e.target.value)}
                            className="w-full bg-bg border border-border rounded-xl px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-text-muted mb-1">يوم الاستحقاق</label>
                          <input
                            type="number"
                            min="1"
                            max="31"
                            placeholder="1-31"
                            value={instDueDay}
                            onChange={(e) => setInstDueDay(e.target.value)}
                            className="w-full bg-bg border border-border rounded-xl px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-text-muted mb-1">تاريخ البدء</label>
                          <input
                            type="date"
                            value={instStartDate}
                            onChange={(e) => setInstStartDate(e.target.value)}
                            className="w-full bg-bg border border-border rounded-xl px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                          />
                        </div>
                      </div>
                    )}
                  </div>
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

              {/* Installment Plan Summary Info */}
              {!editing && person.installment && (
                <div className="mt-2 p-2.5 rounded-xl bg-bg border border-border text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">📅</span>
                    <div>
                      <span className="font-bold text-text">خطة أقساط: </span>
                      <span className="text-text-muted">{formatMoney(person.installment.amount)} شهرياً (يوم {person.installment.dueDay})</span>
                    </div>
                  </div>
                  {person.installmentStatus?.state === "overdue" && (
                    <span className="font-bold text-rose-500 text-[11px] bg-rose-500/10 px-2 py-0.5 rounded-lg">
                      متأخر {person.installmentStatus.monthsBehind} {person.installmentStatus.monthsBehind > 1 ? "أشهر" : "شهر"}
                    </span>
                  )}
                  {person.installmentStatus?.state === "ok" && (
                    <span className="text-emerald-500 font-bold text-[11px] bg-emerald-500/10 px-2 py-0.5 rounded-lg">
                      منتظم
                    </span>
                  )}
                </div>
              )}

              {/* ── Tab bar ── */}
              {!editing && (
                <div className="grid grid-cols-2 gap-1 mt-3 bg-bg border border-border p-1 rounded-2xl">
                  <button
                    onClick={() => setDrawerTab("transactions")}
                    className={`py-1.5 rounded-xl text-xs font-bold transition-all ${drawerTab === "transactions" ? "bg-primary text-white shadow-xs" : "text-text-muted"
                      }`}
                  >
                    🧾 المعاملات ({person.transactionCount})
                  </button>
                  <button
                    onClick={() => setDrawerTab("init")}
                    className={`py-1.5 rounded-xl text-xs font-bold transition-all ${drawerTab === "init" ? "bg-primary text-white shadow-xs" : "text-text-muted"
                      }`}
                  >
                    ⚙️ تهيئة الرصيد
                  </button>
                </div>
              )}
            </div>

            {/* ── TAB: Transactions ────────────────────────────── */}
            {drawerTab === "transactions" && (
              <>
                <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 overscroll-contain">
                  {person.transactions.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <span className="text-4xl block">🧾</span>
                      <p className="text-sm font-bold">لا توجد معاملات</p>
                      <p className="text-xs text-text-muted">
                        يمكنك إضافة رصيد افتتاحي من تبويب &quot;تهيئة الرصيد&quot;
                      </p>
                    </div>
                  ) : (
                    <>
                    <p className="text-[10px] text-text-muted px-1 pb-1">
                      من الأحدث للأقدم — تحت كل حركة رصيد حسابه بعدها.
                    </p>
                    {person.transactions.map((tx, idx) => {
                      const cfg = TRANSACTION_TYPE_CONFIG[tx.type];
                      const walletObj = typeof tx.walletId === "object" ? tx.walletId : null;
                      const productObj = typeof tx.productId === "object" ? tx.productId : null;
                      const effect = personTxEffect(tx);
                      const amountColor = PERSON_EFFECT_COLORS[effect.kind];
                      const balanceAfter = runningBalances[idx] ?? person.balance;
                      const isLinked = Boolean(tx.relatedTransactionId);
                      const displayLabel =
                        tx.type === "borrowing" && isLinked
                          ? tx.notes?.startsWith("دين تكلفة إضافية")
                            ? "دين تكلفة إضافية"
                            : tx.notes?.startsWith("دين شراء")
                              ? "دين شراء آجل"
                              : cfg.label
                          : cfg.label;
                      const unpaidPart =
                        (tx.type === "purchase" || tx.type === "product_cost") &&
                        tx.paidAmount !== undefined && tx.paidAmount < tx.amount
                          ? tx.amount - tx.paidAmount
                          : null;
                      const isInit = !walletObj && (tx.type === "lending" || tx.type === "borrowing");
                      const isEditingThis = editingTxId === tx._id;
                      const isConfirmingDelete = confirmDeleteTxId === tx._id;
                      const isDeletingThis = deletingTxId === tx._id;
                      const txError = txDeleteErrors[tx._id];

                      return (
                        <div key={tx._id} className="bg-bg border border-border rounded-2xl overflow-hidden">
                          {/* Transaction row */}
                          <div className="p-3 flex items-center gap-3">
                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${cfg.bgColor}`}>
                              {cfg.icon}
                            </div>
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold">{displayLabel}</span>
                                {isInit && (
                                  <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                    تهيئة
                                  </span>
                                )}
                                {isLinked && (
                                  <span className="text-[10px] bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                    مرتبطة تلقائيًا
                                  </span>
                                )}
                                {unpaidPart !== null && (
                                  <span className="text-[10px] bg-rose-500/10 text-rose-500 border border-rose-500/20 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                    باقي آجل: {formatMoney(unpaidPart)}
                                  </span>
                                )}
                                {productObj && (
                                  <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-md font-bold shrink-0">
                                    {productObj.name}
                                    {tx.quantity ? ` ×${formatNumber(tx.quantity)}` : ""}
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
                              </div>
                              {/* Plain-language effect on THIS person's account */}
                              <p className={`text-[11px] font-bold leading-relaxed ${PERSON_EFFECT_COLORS[effect.kind]}`}>
                                {effect.phrase}
                              </p>
                              <p className="text-[10px] text-text-muted">
                                رصيده بعد الحركة: {formatBalanceAfter(balanceAfter)}
                              </p>
                              {tx.notes && (
                                <p className="text-[11px] text-text-muted leading-relaxed break-words">
                                  {tx.notes}
                                </p>
                              )}
                            </div>

                            {/* Amount + action buttons */}
                            <div className="flex flex-col items-end gap-1.5 shrink-0">

                              <p className={`text-sm font-black leading-none ${amountColor}`}>
                                {formatMoney(tx.amount)}
                              </p>

                              <div className="flex items-center gap-1">
                                {/* Edit button */}
                                <button
                                  onClick={() => isEditingThis ? setEditingTxId(null) : openTxEdit(tx)}
                                  disabled={!!deletingTxId}
                                  className={`text-[10px] px-1.5 py-0.5 rounded-lg leading-none transition-colors ${isEditingThis
                                    ? "bg-primary/15 text-primary"
                                    : "text-text-muted hover:text-primary hover:bg-primary/10"
                                    }`}
                                  title="تعديل"
                                >
                                  ✏️
                                </button>
                                {/* Delete button */}
                                <button
                                  onClick={() =>
                                    isConfirmingDelete
                                      ? setConfirmDeleteTxId(null)
                                      : setConfirmDeleteTxId(tx._id)
                                  }
                                  disabled={isDeletingThis || !!deletingTxId}
                                  className={`text-[10px] px-1.5 py-0.5 rounded-lg leading-none transition-colors ${isConfirmingDelete
                                    ? "bg-rose-500/15 text-rose-500"
                                    : "text-text-muted hover:text-rose-500 hover:bg-rose-500/10"
                                    }`}
                                  title="حذف"
                                >
                                  {isDeletingThis ? "..." : "🗑️"}
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* ── Delete confirm panel ── */}
                          {isConfirmingDelete && (
                            <div className="px-3 pb-3 pt-0">
                              {txError && (
                                <p className="text-[11px] text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 mb-2">
                                  {txError}
                                </p>
                              )}
                              <div className="flex items-center gap-2 bg-rose-500/8 border border-rose-500/20 rounded-xl px-3 py-2">
                                <p className="flex-1 text-[11px] text-rose-500 font-bold">
                                  حذف هذه المعاملة وعكس أثرها المحاسبي؟
                                </p>
                                <button
                                  onClick={() => handleDeleteTx(tx._id)}
                                  disabled={isDeletingThis}
                                  className="py-1 px-3 bg-rose-500 text-white text-[11px] font-bold rounded-lg active:scale-95 transition-transform disabled:opacity-50 shrink-0"
                                >
                                  {isDeletingThis ? "..." : "تأكيد الحذف"}
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteTxId(null)}
                                  className="py-1 px-2 bg-bg border border-border text-[11px] font-bold rounded-lg active:scale-95 transition-transform shrink-0"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          )}

                          {/* ── Edit panel ── */}
                          {isEditingThis && (
                            <div className="px-3 pb-3 pt-0 space-y-2.5">
                              <div className="h-px bg-border/60" />

                              {/* Amount */}
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] font-bold text-text-muted mb-1">المبلغ (ج.م)</label>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0.01"
                                    value={txEditAmount}
                                    onChange={(e) => setTxEditAmount(e.target.value)}
                                    className="w-full bg-surface border border-border rounded-xl px-2.5 py-1.5 text-sm font-bold text-text focus:outline-none focus:border-primary"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-text-muted mb-1">التاريخ</label>
                                  <input
                                    type="date"
                                    value={txEditDate}
                                    onChange={(e) => setTxEditDate(e.target.value)}
                                    className="w-full bg-surface border border-border rounded-xl px-2.5 py-1.5 text-sm text-text focus:outline-none focus:border-primary"
                                  />
                                </div>
                              </div>

                              {/* Wallet (only when applicable) */}
                              {txHasWallet(tx.type) && wallets.length > 0 && (
                                <div>
                                  <label className="block text-[10px] font-bold text-text-muted mb-1">المحفظة</label>
                                  <select
                                    value={txEditWalletId}
                                    onChange={(e) => setTxEditWalletId(e.target.value)}
                                    className="w-full bg-surface border border-border rounded-xl px-2.5 py-1.5 text-sm text-text focus:outline-none focus:border-primary"
                                  >
                                    <option value="">— بدون محفظة —</option>
                                    {wallets.map((w) => (
                                      <option key={w._id} value={w._id}>
                                        {w.name} ({formatMoney(w.balance ?? 0)})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}

                              {/* Notes */}
                              <div>
                                <label className="block text-[10px] font-bold text-text-muted mb-1">ملاحظات</label>
                                <input
                                  type="text"
                                  value={txEditNotes}
                                  onChange={(e) => setTxEditNotes(e.target.value)}
                                  placeholder="ملاحظة اختيارية..."
                                  className="w-full bg-surface border border-border rounded-xl px-2.5 py-1.5 text-sm text-text focus:outline-none focus:border-primary"
                                />
                              </div>

                              {/* Structural change notice */}
                              {(parseFloat(txEditAmount) !== tx.amount ||
                                txEditDate !== tx.date.slice(0, 10) ||
                                txEditWalletId !== (typeof tx.walletId === "object" ? tx.walletId?._id : tx.walletId ?? "")) && (
                                  <p className="text-[10px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 leading-relaxed">
                                    ⚠️ سيتم حذف المعاملة القديمة وإنشاء معاملة جديدة لضمان سلامة الميزانية.
                                  </p>
                                )}

                              {txEditError && (
                                <p className="text-[11px] text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                                  {txEditError}
                                </p>
                              )}

                              <div className="flex gap-2">
                                <button
                                  onClick={() => handleSaveTxEdit(tx)}
                                  disabled={txEditSaving}
                                  className="flex-1 py-1.5 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                                >
                                  {txEditSaving ? "جاري الحفظ..." : "حفظ التعديل"}
                                </button>
                                <button
                                  onClick={() => { setEditingTxId(null); setTxEditError(null); }}
                                  className="py-1.5 px-3 bg-bg border border-border text-xs font-bold rounded-xl active:scale-95 transition-transform"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    </>
                  )}
                </div>
                {/* ── Load More button ──────────────────────── */}
                {person.transactions.length < person.transactionCount && (
                  <div className="pt-3 pb-1 text-center">
                    <button
                      onClick={loadMorePersonTxs}
                      disabled={txLoadingMore}
                      className="text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-4 py-2 rounded-xl active:scale-95 transition-all disabled:opacity-50"
                    >
                      {txLoadingMore ? "جاري التحميل..." : "عرض معاملات أقدم (+20)"}
                    </button>
                  </div>
                )}
              </>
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
                        className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${initDir === "lending"
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "border-border bg-bg text-text-muted"
                          }`}>
                        <span className="block text-lg mb-0.5">📥</span>
                        يدين لك
                      </button>
                      <button type="button" onClick={() => setInitDir("borrowing")}
                        className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${initDir === "borrowing"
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
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 ${isLending ? "bg-emerald-500/10" : "bg-rose-500/10"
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

            {/* ── Fixed footer — delete person ──────────────────────────── */}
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
    </Portal>
  );
}
