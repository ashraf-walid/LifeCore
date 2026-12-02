// features/finance/types.ts
// TypeScript interfaces for all Finance entities
// These mirror the Mongoose models and are safe to import on the client side

import { Types } from "mongoose";

// ─────────────────────────────────────────────
// Shared enums
// ─────────────────────────────────────────────

/**
 * Scope separates trade (business) from personal money in the RESULTS /
 * WORKING CAPITAL split. It never affects wallet or person balances.
 */
export type Scope = "business" | "personal";

/**
 * Product role:
 *   trading → normal goods; counts toward trade profit & working capital.
 *   reserve → gold/savings kept aside; excluded from trade profit & working capital.
 */
export type ProductRole = "trading" | "reserve";

/**
 * Person account type — classifies a financial contact's balance so it can be
 * reported in the right bucket (trade receivables/payables, personal
 * liabilities, or mixed accounts shown separately).
 *   trade    → balances count as trade receivables / payables
 *   personal → balances count as personal liabilities
 *   mixed    → shown separately (never inside working capital)
 */
export type AccountType = "trade" | "personal" | "mixed";

// ─────────────────────────────────────────────
// Wallet
// ─────────────────────────────────────────────

export type WalletType = "cash" | "bank" | "digital";
export type WalletStatus = "active" | "archived";

export interface IWallet {
  _id: Types.ObjectId;
  name: string;
  type: WalletType;
  status: WalletStatus;
  /**
   * Cached balance snapshot — DERIVED, not authoritative.
   * Readers MUST use getWalletBalance() (SSOT replay) for business logic.
   * Writers MUST call syncWalletCachedBalance() after any wallet-affecting
   * transaction to keep this field aligned. Default = 0 for new wallets.
   */
  // balance: number;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────
// Category
// ─────────────────────────────────────────────

export interface ICategory {
  _id: Types.ObjectId;
  name: string;
  /** Trade vs personal — drives the scope of transactions that use this category. */
  scope: Scope;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────
// FinancePerson
// A financial contact — holds a debt balance computed from transactions
// ─────────────────────────────────────────────

/** Recurring installment plan attached to a FinancePerson */
export interface IInstallmentPlan {
  /** Fixed installment amount (e.g. 1430 EGP) */
  amount: number;
  /** Day-of-month the installment is due (1–31; clamped to last day of month) */
  dueDay: number;
  /** Start date — first due date is the first dueDay on or after this date */
  startDate: Date;
}

export interface IFinancePerson {
  _id: Types.ObjectId;
  name: string;
  phone?: string;
  notes?: string;
  /** Classifies the person's balance (trade / personal / mixed). Default "personal". */
  accountType: AccountType;
  installment?: IInstallmentPlan;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────
// Product
// Any purchasable/sellable asset: goods, gold, etc.
// Gold is just a product — e.g. name: "ذهب 21 عيار", quantity in grams
// ─────────────────────────────────────────────

export interface IProduct {
  _id: Types.ObjectId;
  name: string;
  purchasePrice: number; // cost per unit (or per gram for gold)
  /** trading (default) = goods; reserve = gold/savings kept aside. */
  role: ProductRole;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────
// Transaction
// Central engine — every financial movement passes through here
// ─────────────────────────────────────────────

export type TransactionType =
  // ─── Cash Movement (Physical Cash In/Out of Tracked System) ───
  | "deposit"          // إيداع نقد فيزيائي — cash that was outside the system now enters a wallet
  // (e.g., cash gift received, personal cash from pocket, found money)
  // Does NOT include business income (salaries, fees, revenue) — use "income" instead
  | "withdrawal"       // سحب نقد فيزيائي — cash leaving the system for personal holding, untracked
  // (e.g., ATM withdrawal to pocket, cash for personal use outside wallets)
  | "expense"          // مصروف — direct spending on consumable goods/services from a wallet
  // (e.g., groceries, bills, fuel — whether by card, transfer, or cash)

  // ─── Income (Revenue, Salary, Fees) ───
  | "income"           // دخل — business revenue, salary, freelance fees, service income
  // (e.g., monthly salary received, client payment for services, consulting fees)
  // Always increases wallet balance; can be categorized

  // ─── Wallet-to-Wallet Movement ───
  | "transfer"         // تحويل بين محافظ — internal movement between two tracked wallets
  // (e.g., bank → cash box, Vodafone Cash → CIB) — net wealth unchanged

  // ─── Product/Asset Transactions ───
  | "purchase"         // شراء — buy inventory/asset: wallet -, product quantity +
  | "sale"             // بيع نقدي — cash sale: product quantity -, wallet +
  | "credit_sale"      // بيع آجل — credit/installment sale: product -, person debt +, wallet unchanged
  | "sale_return"      // مرتجع بيع — customer returns goods: wallet - (refund), product +, COGS reversed
  | "purchase_return"  // مرتجع شراء — return goods to vendor: wallet + (refund), product -
  | "product_cost"     // تكلفة إضافية على منتج — extra cost capitalized into a product (e.g. repair): quantity unchanged, moving average cost rises; settled from wallet and/or on a person's account (unpaid part auto-creates a linked borrowing, like a credit purchase)
  | "commission"       // عمولة بيع — broker commission for selling someone else's goods: no product/stock; cash into a wallet OR receivable on a person (they owe you, settled by collection)

  // ─── Person (Debtor/Creditor) Transactions ───
  | "lending"          // إقراض — lend money to someone: wallet -, person debt + (they owe you)
  | "borrowing"        // اقتراض — borrow money from someone: wallet +, person debt - (you owe them)
  | "collection"       // تحصيل — collect debt payment: wallet +, person debt - (receivable reduced)
  | "repayment"        // سداد — repay your debt: wallet -, person debt + (payable reduced)
  | "write_off";       // شطب دين معدوم — write off bad debt: person debt -, wallet unchanged (loss recorded)

export interface ITransaction {
  _id: Types.ObjectId;
  date: Date;
  amount: number;
  type: TransactionType;

  // Always required: the primary wallet affected
  walletId: Types.ObjectId;

  // Only for transfers (تحويل)
  toWalletId?: Types.ObjectId;

  // For sales, lending, borrowing, collection
  personId?: Types.ObjectId;

  // For sales and purchases (and returns)
  productId?: Types.ObjectId;
  quantity?: number;
  // Optional manual unit cost override — used in sale_return / purchase_return
  // when the user wants to specify the exact cost to reverse rather than using
  // the current moving average at the time of the return.
  unitCost?: number;

  // Actual cash refunded to customer in a sale_return transaction
  // For cash sale returns: defaults to amount (full refund)
  // For credit sale returns: defaults to 0 (no cash, just debt cancellation)
  // Allows proper handling of partial refunds when customer made down payment on credit sale
  refundAmount?: number;

  // المبلغ المدفوع نقداً من المحفظة في الشراء الجزئي/الآجل. amount = إجمالي التكلفة.
  paidAmount?: number;

  // For expenses, deposits, and income (user-defined categories)
  categoryId?: Types.ObjectId;

  // Trade vs personal split (RESULTS / WORKING CAPITAL).
  // Absent for transfers — deriveTransactionScope() owns every write.
  scope?: Scope;

  // Links repayments/installments back to their origin transaction
  relatedTransactionId?: Types.ObjectId;

  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}
