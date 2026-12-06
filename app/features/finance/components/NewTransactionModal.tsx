// features/finance/components/NewTransactionModal.tsx
"use client";

import { useState, useEffect, useMemo } from "react";
import {
  TransactionType,
  ClientWallet,
  ClientFinancePerson,
  ClientProduct,
  ClientCategory,
  ClientTransaction,
  Scope,
} from "../client-types";
import { TRANSACTION_TYPE_CONFIG } from "../utils";
import Portal from "./Portal";

interface NewTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  wallets: ClientWallet[];
  persons: ClientFinancePerson[];
  products: ClientProduct[];
  categories: ClientCategory[];
  onRefreshData?: () => void;
  /** When provided, the modal opens in edit mode pre-filled with this transaction */
  editTransaction?: ClientTransaction;
  /** Edit-mode only: delete this transaction (returns true when deleted). */
  onDeleteTransaction?: (id: string) => Promise<boolean>;
}

const PRIMARY_TYPES: TransactionType[] = [
  "income",
  "expense",
  "transfer",
  "purchase",
  "product_cost",
  "commission",
  "sale",
  "credit_sale",
  "collection",
  "lending",
  "borrowing",
];

/**
 * Today's date as YYYY-MM-DD in the user's LOCAL timezone.
 * (toISOString() returns the UTC date, which is "yesterday" for a few hours
 * after local midnight in timezones ahead of UTC, such as Egypt.)
 */
function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function NewTransactionModal({
  isOpen,
  onClose,
  onDeleteTransaction,
  onSuccess,
  wallets,
  persons,
  products,
  categories,
  onRefreshData,
  editTransaction,
}: NewTransactionModalProps) {
  const isEditMode = Boolean(editTransaction);

  const [type, setType] = useState<TransactionType>("expense");
  const [amount, setAmount] = useState<string>("");
  const [walletId, setWalletId] = useState<string>(wallets[0]?._id || "");
  const [toWalletId, setToWalletId] = useState<string>("");
  const [personId, setPersonId] = useState<string>("");
  const [productId, setProductId] = useState<string>("");
  const [quantity, setQuantity] = useState<string>("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [date, setDate] = useState<string>(todayLocal());
  const [notes, setNotes] = useState<string>("");
  /** Trade vs personal. Preselected to the person/category derived default
   *  (user may flip it); ignored when a locked scope applies (product role
   *  or cash commission). */
  const [scope, setScope] = useState<Scope>("personal");

  // Down payment state for credit_sale
  const [hasDownPayment, setHasDownPayment] = useState<boolean>(false);
  const [downPayment, setDownPayment] = useState<string>("");
  const [downPaymentWalletId, setDownPaymentWalletId] = useState<string>(
    wallets[0]?._id || ""
  );

  // Credit purchase state (purchase with supplier/person)
  // Shared by purchase and product_cost — both settle identically.
  const [purchasePaymentMode, setPurchasePaymentMode] = useState<"full" | "partial" | "credit">("full");
  const [paidAmount, setPaidAmount] = useState<string>("");

  // Commission settlement: cash into a wallet OR receivable on a person
  const [commissionMode, setCommissionMode] = useState<"wallet" | "person">("wallet");

  // Inline category creation & search
  const [showAddCategory, setShowAddCategory] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>("");
  const [addingCategory, setAddingCategory] = useState<boolean>(false);
  const [localCategories, setLocalCategories] = useState<ClientCategory[]>(categories);
  const [isCategoryOpen, setIsCategoryOpen] = useState<boolean>(false);
  const [categorySearch, setCategorySearch] = useState<string>("");

  const selectedCategory = useMemo(() => {
    return localCategories.find((c) => c._id === categoryId);
  }, [localCategories, categoryId]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return localCategories;
    return localCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [localCategories, categorySearch]);

  /**
   * Scope handling — mirrors the server's `deriveTransactionScope`:
   *   LOCKED (lockedScope): product-linked txs follow the product role
   *     (reserve → "personal", otherwise → "business"), and a cash
   *     commission (no person) is locked to "business" (trade by definition).
   *     The segmented control is disabled and this value is sent.
   *   DEFAULT (defaultScope): category scope, else person account type
   *     ("trade" → "business", else "personal"). This only PRESELECTS the
   *     scope state when the user picks a person/category — the buttons
   *     stay enabled and the user may flip it for this transaction; the
   *     flipped `scope` state is what gets sent.
   */
  const lockedScope: Scope | null = useMemo(() => {
    if (type === "transfer") return null; // transfers never carry a scope
    // Cash commission is inherently trade revenue.
    if (type === "commission" && !personId) return "business";
    const product = products.find((p) => p._id === productId);
    if (productId && product) {
      return product.role === "reserve" ? "personal" : "business";
    }
    return null;
  }, [type, productId, products, personId]);

  const defaultScope: Scope | null = useMemo(() => {
    if (type === "transfer") return null;
    if (categoryId && selectedCategory) {
      return selectedCategory.scope;
    }
    const person = persons.find((p) => p._id === personId);
    if (personId && person) {
      return person.accountType === "trade" ? "business" : "personal";
    }
    return null;
  }, [type, categoryId, selectedCategory, personId, persons]);

  /**
   * Selection handlers — the ONLY places the scope default is adopted.
   * Picking a person/category (in create or edit) preselects the scope
   * state to that link's derived default (category wins over person,
   * mirroring the server's rule order); the user may flip it afterwards.
   * Because adoption lives in these event handlers — not in an effect —
   * opening the modal in edit mode (which uses the raw setters) can never
   * reset the transaction's stored scope, and no adoption happens when a
   * product lock governs the transaction.
   */
  const handlePersonSelect = (id: string) => {
    setPersonId(id);
    if (productId) return; // product lock governs
    if (categoryId && selectedCategory) {
      setScope(selectedCategory.scope);
      return;
    }
    const person = persons.find((p) => p._id === id);
    if (person) setScope(person.accountType === "trade" ? "business" : "personal");
  };

  const handleCategorySelect = (id: string) => {
    setCategoryId(id);
    if (productId) return; // product lock governs
    const cat = localCategories.find((c) => c._id === id);
    if (cat) {
      setScope(cat.scope);
      return;
    }
    // Category cleared → fall back to the person's default, if any.
    const person = persons.find((p) => p._id === personId);
    if (person) setScope(person.accountType === "trade" ? "business" : "personal");
  };

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddCategory = async (customName?: string) => {
    const name = (customName !== undefined ? customName : newCategoryName).trim();
    if (!name) return;
    setAddingCategory(true);
    setError(null);
    try {
      const res = await fetch("/api/finance/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل إنشاء التصنيف.");
      const newCat: ClientCategory = data;
      const updated = [...localCategories, newCat].sort((a, b) =>
        a.name.localeCompare(b.name, "ar")
      );
      setLocalCategories(updated);
      setCategoryId(newCat._id);
      // Adopt the new category's scope as the default (same as selecting
      // an existing category), unless a product lock governs.
      if (!productId) setScope(newCat.scope);
      setNewCategoryName("");
      setShowAddCategory(false);
      setCategorySearch("");
      setIsCategoryOpen(false);
      onRefreshData?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingCategory(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setLocalCategories(categories);
      setShowAddCategory(false);
      setNewCategoryName("");
      setIsCategoryOpen(false);
      setCategorySearch("");
      setError(null);

      if (editTransaction) {
        // ── Edit mode: pre-fill from existing transaction ──────
        setType(editTransaction.type);
        setAmount(String(editTransaction.amount));
        setNotes(editTransaction.notes || "");
        setScope(editTransaction.scope ?? "personal");

        // Date: convert ISO string → YYYY-MM-DD local
        const d = new Date(editTransaction.date);
        const pad = (n: number) => String(n).padStart(2, "0");
        setDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);

        // Wallet IDs
        const wId = typeof editTransaction.walletId === "object"
          ? editTransaction.walletId._id
          : (editTransaction.walletId || "");
        setWalletId(wId);

        const twId = typeof editTransaction.toWalletId === "object"
          ? editTransaction.toWalletId._id
          : (editTransaction.toWalletId || "");
        setToWalletId(twId);

        // Person
        const pId = typeof editTransaction.personId === "object"
          ? editTransaction.personId._id
          : (editTransaction.personId || "");
        setPersonId(pId);

        // Product
        const prodId = typeof editTransaction.productId === "object"
          ? editTransaction.productId._id
          : (editTransaction.productId || "");
        setProductId(prodId);
        setQuantity(editTransaction.quantity ? String(editTransaction.quantity) : "");

        // Category
        const catId = typeof editTransaction.categoryId === "object"
          ? editTransaction.categoryId._id
          : (editTransaction.categoryId || "");
        setCategoryId(catId);

        // Commission settlement mode from the stored fields
        setCommissionMode(pId ? "person" : "wallet");

        // Retrieve the payment mode from the stored payAmount (amount = total cost)
        if ((editTransaction.type === "purchase" || editTransaction.type === "product_cost") && pId) {
          const paid = editTransaction.paidAmount;
          if (paid === 0 || (paid === undefined && !wId)) {
            // Fully deferred (or a legacy purchase without a portfolio, accompanied by a supplier)
            setPurchasePaymentMode("credit");
            setPaidAmount("");
          } else if (paid !== undefined && paid > 0 && paid < editTransaction.amount) {
            setPurchasePaymentMode("partial");
            setPaidAmount(String(paid));
          } else {
            setPurchasePaymentMode("full");
            setPaidAmount("");
          }
        } else {
          setPurchasePaymentMode("full");
          setPaidAmount("");
        }

        // credit_sale down payment — not recoverable from ClientTransaction
        setHasDownPayment(false);
        setDownPayment("");
        setDownPaymentWalletId(wallets[0]?._id || "");


      } else {
        // ── Create mode: reset all fields ─────────────────────
        setCategoryId("");
        setWalletId(wallets[0]?._id || "");
        setDownPaymentWalletId(wallets[0]?._id || "");
        setToWalletId("");
        setPersonId("");
        setProductId("");
        setQuantity("");
        setAmount("");
        setNotes("");
        setHasDownPayment(false);
        setDownPayment("");
        setPurchasePaymentMode("full");
        setPaidAmount("");
        setCommissionMode("wallet");
        setDate(todayLocal());
        setType("expense");
        setScope("personal");
      }
    }
  }, [isOpen, categories, wallets, editTransaction]);
  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError("يرجى إدخال مبلغ صحيح أكبر من الصفر.");
      return;
    }

    const payload: Record<string, unknown> = {
      type,
      amount: numAmount,
      date: (() => {
        const now = new Date();
        const d = new Date(date);
        d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
        return d.toISOString();
      })(),
      notes: notes.trim() || undefined,
    };

    if (type === "transfer") {
      if (!walletId) {
        setError("يرجى اختيار المحفظة المصدر.");
        return;
      }
      if (!toWalletId) {
        setError("يرجى اختيار المحفظة المحوّل إليها.");
        return;
      }
      if (walletId === toWalletId) {
        setError("لا يمكن التحويل إلى نفس المحفظة.");
        return;
      }
      payload.walletId = walletId;
      payload.toWalletId = toWalletId;
    } else if (type === "purchase") {
      if (!productId) {
        setError("يرجى اختيار المنتج / الأصل المشترى.");
        return;
      }
      const numQty = parseFloat(quantity);
      if (isNaN(numQty) || numQty <= 0) {
        setError("يرجى إدخال كمية صحيحة (جرام أو عدد).");
        return;
      }
      payload.productId = productId;
      payload.quantity = numQty;

      if (personId && purchasePaymentMode === "credit") {
        // Full credit purchase — no wallet needed
        payload.personId = personId;
        payload.paidAmount = 0;
      } else if (personId && purchasePaymentMode === "partial") {
        // Partial payment
        if (!walletId) {
          setError("يرجى اختيار المحفظة للدفع الجزئي.");
          return;
        }
        const numPaid = parseFloat(paidAmount);
        if (isNaN(numPaid) || numPaid <= 0) {
          setError("يرجى إدخال المبلغ المدفوع.");
          return;
        }
        if (numPaid >= numAmount) {
          setError("المبلغ المدفوع يجب أن يكون أقل من إجمالي مبلغ الشراء. للدفع الكامل اختر \"دفع كامل\".");
          return;
        }
        payload.walletId = walletId;
        payload.personId = personId;
        payload.paidAmount = numPaid;
      } else {
        // Full cash payment (no person or full mode)
        if (!walletId) {
          setError("يرجى اختيار المحفظة التي تم الشراء منها.");
          return;
        }
        payload.walletId = walletId;
        if (personId) payload.personId = personId;
        payload.paidAmount = numAmount;
      }
    } else if (type === "product_cost") {
      // Extra cost on a product — settles exactly like a purchase, minus quantity
      if (!productId) {
        setError("يرجى اختيار المنتج / الأصل.");
        return;
      }
      payload.productId = productId;

      if (personId && purchasePaymentMode === "credit") {
        // Fully on the person's account — no wallet needed
        payload.personId = personId;
        payload.paidAmount = 0;
      } else if (personId && purchasePaymentMode === "partial") {
        if (!walletId) {
          setError("يرجى اختيار المحفظة للدفع الجزئي.");
          return;
        }
        const numPaid = parseFloat(paidAmount);
        if (isNaN(numPaid) || numPaid <= 0) {
          setError("يرجى إدخال المبلغ المدفوع.");
          return;
        }
        if (numPaid >= numAmount) {
          setError("المبلغ المدفوع يجب أن يكون أقل من إجمالي التكلفة. للدفع الكامل اختر \"دفع كامل\".");
          return;
        }
        payload.walletId = walletId;
        payload.personId = personId;
        payload.paidAmount = numPaid;
      } else {
        // Full payment from wallet
        if (!walletId) {
          setError("يرجى اختيار المحفظة التي تم الدفع منها.");
          return;
        }
        payload.walletId = walletId;
        if (personId) payload.personId = personId;
        payload.paidAmount = numAmount;
      }
    } else if (type === "commission") {
      // Broker commission — wallet (cash) XOR person (receivable)
      if (commissionMode === "person") {
        if (!personId) {
          setError("يرجى اختيار الشخص المدين بالعمولة.");
          return;
        }
        payload.personId = personId;
      } else {
        if (!walletId) {
          setError("يرجى اختيار محفظة استلام العمولة.");
          return;
        }
        payload.walletId = walletId;
      }
    } else if (type === "sale") {
      if (!walletId) {
        setError("يرجى اختيار المحفظة المستلمة لمبلغ البيع.");
        return;
      }
      if (!productId) {
        setError("يرجى اختيار المنتج / الأصل المباع.");
        return;
      }
      const numQty = parseFloat(quantity);
      if (isNaN(numQty) || numQty <= 0) {
        setError("يرجى إدخال كمية صحيحة.");
        return;
      }
      payload.walletId = walletId;
      payload.productId = productId;
      payload.quantity = numQty;
    } else if (type === "credit_sale") {
      if (!personId) {
        setError("يرجى اختيار العميل (المدين بكامل القيمة).");
        return;
      }
      if (!productId) {
        setError("يرجى اختيار المنتج / الأصل المباع.");
        return;
      }
      const numQty = parseFloat(quantity);
      if (isNaN(numQty) || numQty <= 0) {
        setError("يرجى إدخال كمية صحيحة.");
        return;
      }
      payload.personId = personId;
      payload.productId = productId;
      payload.quantity = numQty;

      if (hasDownPayment) {
        const dpNum = parseFloat(downPayment);
        if (isNaN(dpNum) || dpNum <= 0) {
          setError("يرجى إدخال مبلغ صحيح للدفعة المقدمة.");
          return;
        }
        if (dpNum > numAmount) {
          setError("الدفعة المقدمة لا يمكن أن تتجاوز إجمالي سعر البيع.");
          return;
        }
        if (!downPaymentWalletId) {
          setError("يرجى اختيار المحفظة المستلمة للدفعة المقدمة.");
          return;
        }
        payload.downPayment = dpNum;
        payload.downPaymentWalletId = downPaymentWalletId;
      }
    } else if (type === "lending" || type === "borrowing" || type === "collection") {
      if (!walletId) {
        setError("يرجى اختيار المحفظة.");
        return;
      }
      if (!personId) {
        setError("يرجى اختيار الشخص المعني.");
        return;
      }
      payload.walletId = walletId;
      payload.personId = personId;
    } else {
      // expense, income, withdrawal, legacy deposit
      if (!walletId) {
        setError("يرجى اختيار المحفظة.");
        return;
      }
      payload.walletId = walletId;
      if (categoryId) payload.categoryId = categoryId;
    }

    // Scope: transfers carry none; a locked scope (product role / cash
    // commission) wins; otherwise the user's choice — which was preselected
    // to the person/category derived default and may have been flipped.
    if (type !== "transfer") {
      payload.scope = lockedScope ?? scope;
    }

    setLoading(true);
    try {
      if (isEditMode && editTransaction) {
        // ── Atomic PUT: update transaction without deleting ──
        const res = await fetch(`/api/finance/transactions/${editTransaction._id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "حدث خطأ أثناء تعديل المعاملة.");
        }
      } else {
        const res = await fetch("/api/finance/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "حدث خطأ أثناء حفظ المعاملة.");
        }
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const activeConfig = TRANSACTION_TYPE_CONFIG[type];

  return (
    <Portal>
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-surface border border-border rounded-2xl shadow-2xl p-5 space-y-4 my-8 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">{activeConfig.icon}</span>
            <h2 className="text-base font-bold">
              {isEditMode ? "تعديل المعاملة" : "تسجيل معاملة جديدة"}
            </h2>
          </div>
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



        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Type Selector (Pills) */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-2">
              نوع المعاملة *
            </label>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {PRIMARY_TYPES.map((t) => {
                const conf = TRANSACTION_TYPE_CONFIG[t];
                const isActive = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setType(t);
                      setError(null);
                    }}
                    className={`py-2 px-1 text-center rounded-xl text-xs font-bold transition-all border ${isActive
                      ? `${conf.bgColor} ${conf.textColor} border-current shadow-xs scale-102`
                      : "bg-bg border-border text-text-muted hover:border-text-muted/40"
                      }`}
                  >
                    <div className="text-sm mb-0.5">{conf.icon}</div>
                    <span className="block truncate">{conf.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                {type === "credit_sale" ? "إجمالي سعر البيع (ج.م) *" : "المبلغ (ج.م) *"}
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text font-bold focus:outline-none focus:border-primary transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                التاريخ *
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
              />
            </div>
          </div>

          {/* Primary Wallet (For types that touch wallet directly) */}
          {type !== "credit_sale" && !((type === "purchase" || type === "product_cost") && personId && purchasePaymentMode === "credit") && !(type === "commission" && commissionMode === "person") && (
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                {type === "transfer"
                  ? "من محفظة (المصدر) *"
                  : type === "deposit" || type === "income" || type === "borrowing" || type === "collection" || type === "sale" || type === "commission"
                    ? "إيداع في محفظة *"
                    : (type === "purchase" || type === "product_cost") && personId && purchasePaymentMode === "partial"
                      ? "محفظة الدفع الجزئي *"
                      : "سحب من محفظة *"}
              </label>
              <select
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
              >
                <option value="">اختر المحفظة...</option>
                {wallets.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name} (رصيد: {w.balance ?? 0} ج.م)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* To Wallet (Transfer only) */}
          {type === "transfer" && (
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                إلى محفظة (الوجهة) *
              </label>
              <select
                value={toWalletId}
                onChange={(e) => setToWalletId(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
              >
                <option value="">اختر المحفظة المستلمة...</option>
                {wallets
                  .filter((w) => w._id !== walletId)
                  .map((w) => (
                    <option key={w._id} value={w._id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Product & Quantity (Purchase, Sale, Credit Sale, Product Cost) */}
          {(type === "purchase" || type === "sale" || type === "credit_sale" || type === "product_cost") && (
            <div className={`grid ${type === "product_cost" ? "grid-cols-1" : "grid-cols-2"} gap-3 p-3 bg-primary/5 border border-primary/15 rounded-xl`}>
              <div>
                <label className="block text-xs font-bold text-text-muted mb-1">
                  المنتج / الأصل *
                </label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full bg-bg border border-border rounded-xl px-2.5 py-2 text-xs text-text focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="">اختر الأصل...</option>
                  {products.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} (المتوفر: {p.quantity})
                    </option>
                  ))}
                </select>
              </div>
              {type !== "product_cost" && (
              <div>
                <label className="block text-xs font-bold text-text-muted mb-1">
                  الكمية (جرام / عدد) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  required
                  placeholder="مثال: 5 أو 10.5"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              )}
            </div>
          )}

          {/* Commission Settlement Mode */}
          {type === "commission" && (
            <div className="p-3 bg-indigo-500/5 border border-indigo-500/20 rounded-xl space-y-3">
              <label className="block text-xs font-bold text-text mb-1.5">طريقة تسوية العمولة</label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCommissionMode("wallet")}
                  className={`py-2 rounded-xl text-xs font-bold transition-all border ${commissionMode === "wallet"
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-border bg-bg text-text-muted"
                    }`}
                >
                  <span className="block text-sm mb-0.5">💵</span>
                  نقدي في محفظة
                </button>
                <button
                  type="button"
                  onClick={() => setCommissionMode("person")}
                  className={`py-2 rounded-xl text-xs font-bold transition-all border ${commissionMode === "person"
                    ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                    : "border-border bg-bg text-text-muted"
                    }`}
                >
                  <span className="block text-sm mb-0.5">📋</span>
                  آجل على شخص
                </button>
              </div>
              {commissionMode === "person" && (
                <p className="text-[11px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 rounded-lg px-3 py-2">
                  ستُسجَّل العمولة كمبلغ مستحق لك عند الشخص، وتُحصَّل لاحقاً بمعاملة تحصيل.
                </p>
              )}
            </div>
          )}

          {/* Person Selector (Lending, Borrowing, Collection, Credit Sale, Purchase, Product Cost, Commission-on-person) */}
          {(type === "lending" ||
            type === "borrowing" ||
            type === "collection" ||
            type === "credit_sale" ||
            type === "purchase" ||
            type === "product_cost" ||
            (type === "commission" && commissionMode === "person")) && (
              <div>
                <label className="block text-xs font-bold text-text-muted mb-1">
                  {type === "credit_sale" ? "العميل المشتري (المدين) *" :
                    type === "purchase" ? "المورد / البائع (اختياري)" :
                      type === "product_cost" ? "الشخص / جهة التصليح (اختياري)" :
                        type === "commission" ? "الشخص المدين بالعمولة *" :
                          "الشخص المعني *"}
                </label>
                <select
                  value={personId}
                  onChange={(e) => {
                    handlePersonSelect(e.target.value);
                    if (!e.target.value && (type === "purchase" || type === "product_cost")) {
                      setPurchasePaymentMode("full");
                    }
                  }}
                  className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="">{type === "purchase" ? "بدون مورد (شراء نقدي)" : type === "product_cost" ? "بدون شخص (دفع من محفظة)" : "اختر الشخص..."}</option>
                  {persons.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} {p.phone ? `(${p.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

          {/* Purchase / Product-Cost Payment Mode (only when a person is selected) */}
          {(type === "purchase" || type === "product_cost") && personId && (
            <div className="p-3 bg-indigo-500/5 border border-indigo-500/20 rounded-xl space-y-3">
              <label className="block text-xs font-bold text-text mb-1.5">طريقة الدفع</label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPurchasePaymentMode("full")}
                  className={`py-2 rounded-xl text-xs font-bold transition-all border ${purchasePaymentMode === "full"
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-border bg-bg text-text-muted"
                    }`}
                >
                  <span className="block text-sm mb-0.5">💰</span>
                  دفع كامل
                </button>
                <button
                  type="button"
                  onClick={() => setPurchasePaymentMode("partial")}
                  className={`py-2 rounded-xl text-xs font-bold transition-all border ${purchasePaymentMode === "partial"
                    ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    : "border-border bg-bg text-text-muted"
                    }`}
                >
                  <span className="block text-sm mb-0.5">💳</span>
                  دفع جزئي
                </button>
                <button
                  type="button"
                  onClick={() => setPurchasePaymentMode("credit")}
                  className={`py-2 rounded-xl text-xs font-bold transition-all border ${purchasePaymentMode === "credit"
                    ? "border-rose-500 bg-rose-500/10 text-rose-500"
                    : "border-border bg-bg text-text-muted"
                    }`}
                >
                  <span className="block text-sm mb-0.5">📋</span>
                  آجل بالكامل
                </button>
              </div>

              {purchasePaymentMode === "partial" && (
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">
                    المبلغ المدفوع الآن (ج.م) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    placeholder="0.00"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full bg-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-text font-bold focus:outline-none focus:border-primary"
                  />
                  {amount && paidAmount && parseFloat(paidAmount) > 0 && parseFloat(paidAmount) < parseFloat(amount) && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">
                      ⚠️ سيتم تسجيل دين {(parseFloat(amount) - parseFloat(paidAmount)).toFixed(2)} ج.م على ذمتك للمورد
                    </p>
                  )}
                </div>
              )}

              {purchasePaymentMode === "credit" && (
                <p className="text-[11px] text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                  ⚠️ سيتم تسجيل كامل المبلغ ({amount || "0"} ج.م) كدين على ذمتك للمورد
                </p>
              )}
            </div>
          )}

          {/* Down Payment Section (Only for credit_sale) */}
          {type === "credit_sale" && (
            <div className="p-3 bg-indigo-500/5 border border-indigo-500/20 rounded-xl space-y-3">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-text">
                <input
                  type="checkbox"
                  checked={hasDownPayment}
                  onChange={(e) => setHasDownPayment(e.target.checked)}
                  className="rounded border-border text-primary focus:ring-primary w-4 h-4"
                />
                <span>توجد دفعة مقدمة نقدية استلمتها الآن</span>
              </label>

              {hasDownPayment && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-text-muted mb-1">
                      مبلغ المقدم (ج.م) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      required={hasDownPayment}
                      placeholder="0.00"
                      value={downPayment}
                      onChange={(e) => setDownPayment(e.target.value)}
                      className="w-full bg-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-muted mb-1">
                      محفظة استلام المقدم *
                    </label>
                    <select
                      value={downPaymentWalletId}
                      onChange={(e) => setDownPaymentWalletId(e.target.value)}
                      className="w-full bg-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                    >
                      <option value="">اختر المحفظة...</option>
                      {wallets.map((w) => (
                        <option key={w._id} value={w._id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Category (Expense, Deposit, or Income) */}
          {(type === "expense" || type === "deposit" || type === "income") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-bold text-text-muted">
                    التصنيف (اختياري)
                  </label>
                  {localCategories.length > 0 && (
                    <span className="text-[10px] text-text-muted bg-border/40 px-1.5 py-0.5 rounded-full">
                      {localCategories.length}
                    </span>
                  )}
                </div>
                {!showAddCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCategory(true);
                      setIsCategoryOpen(false);
                    }}
                    className="text-[11px] font-bold text-primary bg-primary/10 px-2.5 py-1 rounded-lg hover:bg-primary/20 active:scale-95 transition-all shrink-0"
                  >
                    + جديد
                  </button>
                )}
              </div>

              {/* Inline Add Category Form */}
              {showAddCategory ? (
                <div className="p-3 bg-primary/5 border border-primary/20 rounded-2xl space-y-2.5 animate-in fade-in duration-150">
                  <label className="text-[11px] font-bold text-primary block">
                    اسم التصنيف الجديد *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      autoFocus
                      placeholder="مثال: فواتير، طعام، صيانة، علاج..."
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCategory();
                        }
                      }}
                      className="flex-1 bg-surface border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddCategory()}
                      disabled={addingCategory || !newCategoryName.trim()}
                      className="px-3.5 py-2 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50 shrink-0"
                    >
                      {addingCategory ? "..." : "حفظ"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddCategory(false);
                        setNewCategoryName("");
                      }}
                      disabled={addingCategory}
                      className="px-3 py-2 bg-surface border border-border text-text-muted text-xs font-bold rounded-xl active:scale-95 transition-transform shrink-0 hover:bg-border/30"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                /* Searchable Category Selector */
                <div className="space-y-1.5">
                  {!isCategoryOpen ? (
                    /* Collapsed / Selected State */
                    <div>
                      {selectedCategory ? (
                        <div className="flex items-center justify-between p-2.5 bg-bg border border-primary/30 rounded-xl transition-all">
                          <button
                            type="button"
                            onClick={() => setIsCategoryOpen(true)}
                            className="flex items-center gap-2 flex-1 text-right min-w-0"
                          >
                            <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-xs shrink-0">
                              🏷️
                            </span>
                            <span className="text-sm font-bold text-text truncate">
                              {selectedCategory.name}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="إلغاء اختيار التصنيف"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCategorySelect("");
                              }}
                              className="w-7 h-7 rounded-lg hover:bg-border/60 text-text-muted hover:text-rose-500 flex items-center justify-center text-xs transition-colors"
                            >
                              ✕
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsCategoryOpen(true)}
                              className="text-xs text-primary font-bold px-2 py-1 rounded-lg hover:bg-primary/10 transition-colors"
                            >
                              تغيير ▾
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsCategoryOpen(true)}
                          className="w-full flex items-center justify-between p-2.5 bg-bg border border-border hover:border-primary/50 rounded-xl text-text-muted text-sm transition-all text-right"
                        >
                          <span className="flex items-center gap-2">
                            <span className="opacity-60 text-sm">🏷️</span>
                            <span className="text-xs sm:text-sm">اختر أو ابحث عن تصنيف...</span>
                          </span>
                          <span className="text-xs text-primary font-bold">تحديد ▾</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    /* Expanded Searchable Dropdown / Panel */
                    <div className="p-3 bg-bg border border-primary/30 rounded-2xl shadow-sm space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                      {/* Search Bar */}
                      <div className="relative">
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                          🔍
                        </span>
                        <input
                          type="text"
                          autoFocus
                          placeholder="ابحث في التصنيفات..."
                          value={categorySearch}
                          onChange={(e) => setCategorySearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (filteredCategories.length === 1) {
                                handleCategorySelect(filteredCategories[0]._id);
                                setIsCategoryOpen(false);
                                setCategorySearch("");
                              } else if (
                                categorySearch.trim() &&
                                !filteredCategories.some(
                                  (c) =>
                                    c.name.toLowerCase() ===
                                    categorySearch.trim().toLowerCase()
                                )
                              ) {
                                handleAddCategory(categorySearch.trim());
                              }
                            } else if (e.key === "Escape") {
                              setIsCategoryOpen(false);
                            }
                          }}
                          className="w-full bg-surface border border-border rounded-xl pr-8 pl-8 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
                        />
                        {categorySearch && (
                          <button
                            type="button"
                            onClick={() => setCategorySearch("")}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-border/60 text-text-muted flex items-center justify-center text-xs"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      {/* Control Bar: Reset to None / Close */}
                      <div className="flex items-center justify-between text-xs px-1 border-b border-border/50 pb-2">
                        <button
                          type="button"
                          onClick={() => {
                            handleCategorySelect("");
                            setIsCategoryOpen(false);
                          }}
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg transition-colors ${!categoryId
                            ? "bg-text/10 text-text font-black"
                            : "text-text-muted hover:text-text hover:bg-border/40"
                            }`}
                        >
                          بدون تصنيف {!categoryId && "✓"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsCategoryOpen(false)}
                          className="text-[11px] text-primary font-bold hover:underline"
                        >
                          إغلاق القائمة ✕
                        </button>
                      </div>

                      {/* Scrollable Category Options */}
                      <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                        {filteredCategories.length === 0 ? (
                          <div className="py-4 text-center space-y-2.5">
                            <p className="text-xs text-text-muted">
                              لا يوجد تصنيف باسم &quot;{categorySearch}&quot;
                            </p>
                            <button
                              type="button"
                              disabled={addingCategory}
                              onClick={() => handleAddCategory(categorySearch.trim())}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-xl text-xs font-bold active:scale-95 transition-all"
                            >
                              <span>✨</span>
                              <span>
                                {addingCategory
                                  ? "جاري الإضافة..."
                                  : `إضافة "${categorySearch.trim()}" كتصنيف جديد`}
                              </span>
                            </button>
                          </div>
                        ) : (
                          <>
                            {filteredCategories.map((c) => {
                              const isSelected = c._id === categoryId;
                              return (
                                <button
                                  key={c._id}
                                  type="button"
                                  onClick={() => {
                                    handleCategorySelect(c._id);
                                    setIsCategoryOpen(false);
                                    setCategorySearch("");
                                  }}
                                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all text-right ${isSelected
                                    ? "bg-primary text-white shadow-xs"
                                    : "bg-surface hover:bg-primary/10 text-text hover:text-primary"
                                    }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <span>🏷️</span>
                                    <span className="truncate">{c.name}</span>
                                  </span>
                                  {isSelected && <span className="text-xs">✓</span>}
                                </button>
                              );
                            })}

                            {/* Quick Add Prompt if search term doesn't exactly match any existing category */}
                            {categorySearch.trim() &&
                              !filteredCategories.some(
                                (c) =>
                                  c.name.toLowerCase() ===
                                  categorySearch.trim().toLowerCase()
                              ) && (
                                <button
                                  type="button"
                                  disabled={addingCategory}
                                  onClick={() =>
                                    handleAddCategory(categorySearch.trim())
                                  }
                                  className="w-full mt-1.5 flex items-center justify-between p-2 rounded-xl text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 border border-primary/20 transition-all text-right"
                                >
                                  <span className="flex items-center gap-1.5">
                                    <span>✨</span>
                                    <span>
                                      إضافة &quot;{categorySearch.trim()}&quot; كتصنيف جديد
                                    </span>
                                  </span>
                                  <span className="text-[10px] bg-primary text-white px-2 py-0.5 rounded-lg">
                                    {addingCategory ? "..." : "+ حفظ واختيار"}
                                  </span>
                                </button>
                              )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-text-muted mb-1">
              ملاحظات
            </label>
            <input
              type="text"
              placeholder="مثال: فاتورة رقم، سبب المعاملة..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-sm text-text focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          {/* Scope (business vs personal) — hidden for transfers */}
          {type !== "transfer" && (
            <div>
              <label className="block text-xs font-bold text-text-muted mb-1">
                النطاق (نتائج التجارة / شخصي)
              </label>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="نطاق المعاملة">
                {(["business", "personal"] as const).map((s) => {
                  const active = (lockedScope ?? scope) === s;
                  const isLocked = lockedScope !== null;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={isLocked}
                      aria-pressed={active}
                      onClick={() => {
                        if (!isLocked) setScope(s);
                      }}
                      className={`min-h-[44px] w-full rounded-xl border text-sm font-bold transition-all ${active
                        ? "bg-primary/10 border-primary text-primary"
                        : "bg-bg border-border text-text-muted"
                        } ${isLocked ? "opacity-70 cursor-not-allowed" : ""}`}
                    >
                      {s === "business" ? "تجارة" : "شخصي"}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-text-muted mt-1">
                {lockedScope !== null
                  ? `النطاق مستنتج تلقائياً من ${type === "commission" && !personId ? "نوع المعاملة (عمولة تجارية)" : "الأصل"}: ${lockedScope === "business" ? "تجارة" : "شخصي"}.`
                  : defaultScope !== null
                    ? `النطاق مستنتج تلقائيًا من ${categoryId ? "التصنيف" : "نوع حساب الشخص"}: ${defaultScope === "business" ? "تجارة" : "شخصي"} — يمكنك تغييره لهذه المعاملة.`
                    : scope === "business"
                      ? "تجارة — يدخل في نتائج التجارة ورأس المال العامل."
                      : "شخصي — لا يدخل في نتائج التجارة أو رأس المال العامل."}
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col gap-2 pt-2">
            {isEditMode && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-2 text-center">
                تعديل بيانات المعاملة وتحديث أثرها المالي تلقائياً
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={loading}
                className={`flex-1 py-2.5 px-4 font-bold text-sm rounded-xl active:scale-98 transition-transform disabled:opacity-50 ${isEditMode
                  ? "bg-amber-500 text-white"
                  : "bg-primary text-white"
                  }`}
              >
                {loading
                  ? (isEditMode ? "جاري التعديل..." : "جاري الحفظ...")
                  : (isEditMode ? "💾 حفظ التعديلات" : "تسجيل المعاملة")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="py-2.5 px-4 bg-bg border border-border text-text font-bold text-sm rounded-xl active:scale-98 transition-transform"
              >
                إلغاء
              </button>
            </div>
            {isEditMode && editTransaction && onDeleteTransaction && (
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  const deleted = await onDeleteTransaction(editTransaction._id);
                  if (deleted) onClose();
                }}
                className="w-full py-2.5 px-4 text-rose-500 font-bold text-sm rounded-xl active:scale-98 transition-transform disabled:opacity-50"
              >
                🗑 حذف هذه المعاملة
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
    </Portal>
  );
}