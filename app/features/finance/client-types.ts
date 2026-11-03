// features/finance/client-types.ts
// Frontend client types for the Finance module (without mongoose dependency)

export type WalletType = "cash" | "bank" | "digital";
export type WalletStatus = "active" | "archived";

export interface ClientWallet {
  _id: string;
  name: string;
  type: WalletType;
  status: WalletStatus;
  /** Single Source of Truth — chronologically replayed from Transactions. */
  balance?: number;
  /** Cached snapshot in Wallet.balance doc — can drift. */
  // cachedBalance?: number;
  /** cachedBalance - balance. Non-zero = data is misaligned (sync required). */
  // balanceDrift?: number;
  /** true when |balanceDrift| > 0 (UI can use this for warnings). */
  // hasDrift?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClientCategory {
  _id: string;
  name: string;
  createdAt?: string;
}

export interface ClientFinancePerson {
  _id: string;
  name: string;
  phone?: string;
  notes?: string;
  balance?: number;
  installment?: { amount: number; dueDay: number; startDate: string };
  installmentStatus?: {
    state: "ok" | "overdue" | "settled";
    overdueAmount: number;
    monthsBehind: number;
    nextDue: string | null;
  };
  createdAt?: string;
}

export interface ClientProduct {
  _id: string;
  name: string;
  purchasePrice: number; // Reference/default cost
  averageCost?: number;  // Perpetual moving average cost
  quantity: number;
  notes?: string;
  inventoryValue?: number;
  realizedProfit?: number; // Total net profit realized from historical sales
  createdAt?: string;
}

export type TransactionType =
  | "deposit"
  | "withdrawal"
  | "income"
  | "expense"
  | "transfer"
  | "purchase"
  | "sale"
  | "credit_sale"
  | "lending"
  | "borrowing"
  | "collection"
  | "repayment"
  | "sale_return"
  | "purchase_return"
  | "write_off";

export interface ClientTransaction {
  _id: string;
  date: string;
  amount: number;
  type: TransactionType;
  walletId: string | { _id: string; name: string; type: WalletType };
  toWalletId?: string | { _id: string; name: string; type: WalletType };
  personId?: string | { _id: string; name: string; phone?: string };
  productId?: string | { _id: string; name: string; purchasePrice?: number };
  quantity?: number;
  unitCost?: number;
  refundAmount?: number; // Actual cash refunded in sale_return transactions
  paidAmount?: number;
  categoryId?: string | { _id: string; name: string };
  relatedTransactionId?: string;
  notes?: string;
  createdAt?: string;
}

export interface FinanceSummaryData {
  liquidity: number;
  inventoryValue: number;
  debtsOwedToMe: number;
  debtsIOwe: number;
  netWorth: number;
  wallets: Array<{
    _id: string;
    name: string;
    type: WalletType;
    balance: number;
  }>;
  persons: Array<{
    _id: string;
    name: string;
    phone?: string;
    balance: number;
  }>;
}
