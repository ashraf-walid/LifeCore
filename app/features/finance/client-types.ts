// features/finance/client-types.ts
// Frontend client types for the Finance module (without mongoose dependency)

export type WalletType = "cash" | "bank" | "digital";
export type WalletStatus = "active" | "archived";

/** Trade vs personal split (RESULTS / WORKING CAPITAL). */
export type Scope = "business" | "personal";

/** trading (default) = goods; reserve = gold/savings kept aside. */
export type ProductRole = "trading" | "reserve";

/** Classifies a person's balance: trade / personal / mixed. */
export type AccountType = "trade" | "personal" | "mixed";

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
  /** Trade vs personal — drives the scope of transactions using this category. */
  scope: Scope;
  createdAt?: string;
}

export interface ClientFinancePerson {
  _id: string;
  name: string;
  phone?: string;
  notes?: string;
  /** Classifies the person's balance: trade / personal / mixed. */
  accountType?: AccountType;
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
  role: ProductRole;     // trading (default) | reserve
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
  | "product_cost"
  | "commission"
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
  /** Trade vs personal. Absent for transfers. */
  scope?: Scope;
  relatedTransactionId?: string;
  notes?: string;
  createdAt?: string;
}

/** A short observation built on the server (facts only, no monetary amounts). */
export interface ClientInsight {
  id: string;
  tone: "warn" | "info";
  scope: "personal" | "business" | "all";
  text: string;
  /** Metric key to open the explainable-number sheet; absent when not tappable. */
  metric?: string;
}

export interface FinanceSummaryData {
  /** Short, scope-filtered observations (facts only). Optional for cached data. */
  insights?: ClientInsight[];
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
    accountType?: AccountType;
    balance: number;
  }>;
  /** Always computed — the client shows the block matching the selected scope. */
  business: ScopeBusinessBlock;
  reserve: ScopeReserveBlock;
  personal: ScopePersonalBlock;
  /** All wallet balances + reserve.value. */
  deployable: number;
  /** The month the monthly figures were computed for (YYYY-MM). */
  month: string;
}

export interface ScopeBusinessBlock {
  /** Sum of replay realizedProfit over trading products (lifetime). */
  realizedProfit: number;
  /** sale/credit_sale profit in the selected month (amount − replay COGS). */
  profitThisMonth: number;
  /** Sum of "expense" transactions with scope "business" (lifetime). */
  businessExpensesTotal: number;
  businessExpensesThisMonth: number;
  netProfit: number;
  netProfitThisMonth: number;
  /** Inventory at cost (replay) of trading products with stock > 0. */
  inventoryValue: number;
  /** Positive trade-person balances. */
  receivables: number;
  /** Absolute negative trade-person balances. */
  payables: number;
  workingCapital: number;
  /** Mixed-account persons — shown separately, NOT inside working capital. */
  mutualAccounts: Array<{ personId: string; name: string; net: number }>;
}

export interface ScopeReserveBlock {
  /** Inventory at cost (replay) of reserve products with stock > 0. */
  value: number;
}

export interface ScopePersonalBlock {
  incomeThisMonth: number;
  expensesThisMonth: number;
  netThisMonth: number;
  /** Absolute negative personal-person balances. */
  liabilities: number;
}
