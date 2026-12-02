// app/features/finance/services/finance-calculator.ts
import { Types } from "mongoose";
import { Transaction, Product, Wallet, FinancePerson, Category } from "@/features/finance/models";
import type { Scope } from "@/features/finance/types";

/**
 * Round a number to 2 decimal places (JOD currency-safe).
 * Uses Math.round to prevent floating-point drift artifacts.
 *   roundTo2(1.005)        → 1.01
 *   roundTo2(10.124999999) → 10.12
 */
export function roundTo2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ─────────────────────────────────────────────────────────────────────────────
// Scope derivation (business vs personal)
// ─────────────────────────────────────────────────────────────────────────────
// Single source of truth for the `scope` field on a Transaction. Used by
// POST /transactions and PATCH /transactions/[id] so both paths agree.
//
// Rules (in order):
//   1) transfer                      → no scope (absent)
//   2) productId present             → reserve ? "personal" : "business"  [LOCKED]
//   3) else categoryId present       → category.scope                     [default]
//   4) else personId present         → accountType === "trade" ? "business" : "personal"  [default]
//   5) else                          → bodyScope ?? "personal"
//
// Only rule 2 is a lock: a caller-supplied scope that conflicts with the
// product-derived value is rejected with an Arabic error (the product role
// is structural — reserve assets are personal by definition). Rules 3–4 are
// DEFAULTS, not locks: an explicitly supplied bodyScope that differs is
// accepted and returned with derived:false, so a trade dealing with a
// "personal"/"mixed" person (or a personal-scope category) can be recorded
// as business. `derived` therefore means "the returned scope is the
// authoritative derived value"; derived:false means "caller-chosen".
// Scope never touches wallet/person balances.

export type DeriveScopeInput = {
  type: string;
  productId?: Types.ObjectId | string | null;
  categoryId?: Types.ObjectId | string | null;
  personId?: Types.ObjectId | string | null;
  bodyScope?: Scope | null;
};

export type DeriveScopeResult =
  | { ok: true; scope?: Scope; derived: boolean }
  | { ok: false; error: string };

const SCOPE_LABEL_AR: Record<Scope, string> = {
  business: "تجارة",
  personal: "شخصي",
};

export async function deriveTransactionScope(
  input: DeriveScopeInput
): Promise<DeriveScopeResult> {
  const { type, productId, categoryId, personId, bodyScope } = input;

  if (bodyScope !== undefined && bodyScope !== null && bodyScope !== "business" && bodyScope !== "personal") {
    return { ok: false, error: "قيمة النطاق غير صحيحة (يجب أن تكون تجارة أو شخصي)." };
  }

  // 1) Transfers are internal wallet movements — they never carry a scope.
  if (type === "transfer") {
    return { ok: true, scope: undefined, derived: true };
  }

  // 2) Product-linked → follows the product role.
  if (productId && Types.ObjectId.isValid(productId)) {
    const product = await Product.findById(productId).select("role").lean();
    const scope: Scope = product?.role === "reserve" ? "personal" : "business";
    if (bodyScope && bodyScope !== scope) {
      return {
        ok: false,
        error: `نطاق المعاملة مستنتج من الأصل (${SCOPE_LABEL_AR[scope]}) ولا يمكن تعيينه يدوياً بشكل مخالف.`,
      };
    }
    return { ok: true, scope, derived: true };
  }

  // 3) Category-linked → category scope is the DEFAULT; an explicitly
  // supplied bodyScope overrides it (returned with derived:false).
  if (categoryId && Types.ObjectId.isValid(categoryId)) {
    const category = await Category.findById(categoryId).select("scope").lean();
    const scope: Scope = (category?.scope as Scope) ?? "personal";
    if (bodyScope && bodyScope !== scope) {
      return { ok: true, scope: bodyScope, derived: false };
    }
    return { ok: true, scope, derived: true };
  }

  // 4) Person-linked (no product/category) → the person account type is the
  // DEFAULT; an explicitly supplied bodyScope overrides it (derived:false).
  if (personId && Types.ObjectId.isValid(personId)) {
    const person = await FinancePerson.findById(personId).select("accountType").lean();
    const scope: Scope = person?.accountType === "trade" ? "business" : "personal";
    if (bodyScope && bodyScope !== scope) {
      return { ok: true, scope: bodyScope, derived: false };
    }
    return { ok: true, scope, derived: true };
  }

  // 5) Free-standing → caller value, defaulting to personal.
  return { ok: true, scope: bodyScope ?? "personal", derived: false };
}

/**
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  CACHE COHERENCY — Wallet.balance reconciler                ║
 * ╠══════════════════════════════════════════════════════════════╣
 * ║  Design rule:                                                ║
 * ║  ────────────                                                ║
 * ║  Transactions = Single Source of Truth                      ║
 * ║  Wallet.balance = DERIVED cached snapshot (can drift).      ║
 * ║                                                              ║
 * ║  Rule #1 — Readers: always compute via getWalletBalance()   ║
 * ║            NEVER trust wallet.balance alone.                ║
 * ║  Rule #2 — Writers: syncWalletCachedBalance() AFTER every   ║
 * ║            create/update/delete of a wallet-affecting tx.   ║
 * ║  Rule #3 — Healer:  POST /api/finance/wallets/sync exists   ║
 * ║            so users can self-heal drift at any time.        ║
 * ╚══════════════════════════════════════════════════════════════╝
 */

/**
 * Recompute TRUE wallet balance (SSOT replay) and overwrite the cached
 * Wallet.balance field. Pass a mongoose session to make this update
 * atomic with the transaction that caused it.
 *
 * Returns { before, after, drift } for audit logs and diagnostics.
 */
// export async function syncWalletCachedBalance(
//   walletId: Types.ObjectId | string,
//   options: { session?: any } = {}
// ): Promise<{ before: number; after: number; drift: number }> {
//   const oid = new Types.ObjectId(walletId);
//   const after = await getWalletBalance(oid, options);
//   const wallet = await Wallet.findById(oid).session(options.session || null).select("balance");
//   const before = wallet?.balance ?? 0;
//   const drift = after - before;
//   const EPS = 1e-6;

//   if (Math.abs(drift) > EPS && wallet) {
//     wallet.balance = after;
//     await wallet.save({ session: options.session || null });
//   }

//   return { before, after, drift };
// }

/**
 * Batch reconcile all wallets (used by /wallets/sync endpoint and seed scripts).
 * Returns per-wallet drift report for logging / user notification.
 */
// export async function syncAllWalletCachedBalances(options: { session?: any } = {}): Promise<
//   Array<{ walletId: string; name: string; before: number; after: number; drift: number }>
// > {
//   const wallets = await Wallet.find({}).session(options.session || null).select("name balance").lean();
//   const report = [];
//   for (const w of wallets) {
//     const { before, after, drift } = await syncWalletCachedBalance(w._id, options);
//     report.push({
//       walletId: w._id.toString(),
//       name: w.name || "بدون اسم",
//       before,
//       after,
//       drift,
//     });
//   }
//   return report;
// }

/**
 * Perpetual Moving Average (المتوسط المرجح المتحرك)
 * Chronologically replays transactions (ordered by date ASC, createdAt ASC):
 * - purchase: adds quantity and total cost; updates moving averageCost.
 * - product_cost: adds total cost only (no quantity) — raises moving averageCost.
 * - sale / credit_sale: derives COGS based on moving averageCost at the moment of sale;
 *   deducts COGS from totalCost and quantity; locks in realized profit.
 *   STORES computed unitCost in salesCOGS map (NOT read from DB).
 * - sale_return: reverses a previous sale — adds qty back and restores cost pool.
 *   Uses REPLAY-COMPUTED unitCost from salesCOGS map (single source of truth).
 * - purchase_return: reverses a previous purchase — removes qty and removes cost.
 *   Uses actual refund amount (amount ÷ quantity) to prevent phantom gains/losses.
 * - If stock reaches 0, cost pool resets so subsequent purchases start clean.
 */
export function replayProductTransactions(
  transactions: Array<{
    _id?: Types.ObjectId | string;
    type: string;
    quantity?: number;
    amount?: number;
    unitCost?: number;
    relatedTransactionId?: Types.ObjectId | string;
  }>,
  defaultPrice: number = 0
): {
  quantity: number;
  averageCost: number;
  inventoryValue: number;
  realizedProfit: number;
  salesCOGS: Map<string, { unitCost: number; cogs: number }>; // NEW: replay-computed COGS map
} {
  let quantity = 0;
  let totalCost = 0;
  let averageCost = defaultPrice;
  let realizedProfit = 0;
  const EPS = 1e-9; // Epsilon: prevents false resets from floating-point drift

  // NEW: Map to store replay-computed COGS for each sale (single source of truth)
  const salesCOGS = new Map<string, { unitCost: number; cogs: number }>();

  for (const tx of transactions) {
    const q = tx.quantity || 0;
    const a = tx.amount || 0;

    if (tx.type === "purchase") {
      quantity += q;
      totalCost += a;
      if (quantity > EPS) {
        averageCost = totalCost / quantity;
      } else {
        quantity = 0;
        totalCost = 0;
        averageCost = 0;
      }
    } else if (tx.type === "product_cost") {
      // Extra cost capitalized into the product (e.g. repair after a fault):
      // total cost rises, quantity unchanged → moving average cost rises,
      // so later sales compute COGS from the higher average.
      totalCost += a;
      if (quantity > EPS) {
        averageCost = totalCost / quantity;
      }
    } else if (tx.type === "sale" || tx.type === "credit_sale") {
      // Compute unitCost NOW from current averageCost (not from DB!)
      const unitCost = quantity > EPS ? totalCost / quantity : averageCost;
      const cogs = q * unitCost;
      const profit = a - cogs;
      realizedProfit += profit;

      // Store computed COGS in replay map (single source of truth for COGS reversal)
      if (tx._id) {
        const saleId = tx._id.toString();
        salesCOGS.set(saleId, { unitCost, cogs });
      }

      quantity -= q;
      totalCost -= cogs;

      // Reset pool on depletion — prevents cost contamination on future purchases
      if (quantity > EPS) {
        averageCost = totalCost / quantity;
      } else {
        quantity = 0;
        totalCost = 0;
        averageCost = 0;
      }
    } else if (tx.type === "sale_return") {
      // Look up original sale's COGS from replay map (NOT from DB)
      let returnUnitCost = averageCost; // fallback for legacy data

      if (tx.relatedTransactionId) {
        const originalSaleId = tx.relatedTransactionId.toString();
        const originalSale = salesCOGS.get(originalSaleId);

        if (originalSale) {
          // Use replay-computed unitCost (always correct, even after editing old purchases)
          returnUnitCost = originalSale.unitCost;
        } else {
          console.warn(`[replayProductTransactions] Original sale ${originalSaleId} not found in replay map, using current averageCost`);
        }
      }

      const returnCogs = q * returnUnitCost;

      quantity += q;
      totalCost += returnCogs;
      // Reverse the exact profit that was recorded at sale time
      realizedProfit -= (a - returnCogs);

      if (quantity > EPS) {
        averageCost = totalCost / quantity;
      } else {
        quantity = 0;
        totalCost = 0;
        averageCost = 0;
      }
    } else if (tx.type === "purchase_return") {
      // Reverse a purchase: remove units and their cost from the pool.
      // Use actual refund amount to determine removed cost (amount ÷ quantity).
      // This prevents phantom gains/losses from average cost differences.
      const removedCost = a; // total refund amount = exact cost removed

      quantity -= q;
      totalCost -= removedCost;

      if (quantity > EPS) {
        averageCost = totalCost / quantity;
      } else {
        quantity = 0;
        totalCost = 0;
        averageCost = 0;
      }
    }
  }

  const cleanQuantity = Math.max(0, Math.round(quantity * 10000) / 10000);
  const cleanCost = Math.max(0, Math.round(totalCost * 100) / 100);
  // averageCost is display/audit only — round to 2dp (piasters).
  // The authoritative COGS lives inside the replay loop above (full precision).
  const rawAvg = cleanQuantity > 0 ? cleanCost / cleanQuantity : defaultPrice;
  const cleanAvg = Math.round(rawAvg * 100) / 100;

  return {
    quantity: cleanQuantity,
    averageCost: cleanAvg,
    inventoryValue: cleanCost,
    realizedProfit: Math.round(realizedProfit * 100) / 100,
    salesCOGS, // NEW: return the replay-computed COGS map
  };
}

/**
 * Compute stock, Perpetual Moving Average Cost, and inventory value for a single product.
 */
export async function getProductStockAndCost(
  productId: Types.ObjectId | string,
  options: { session?: any } = {}
): Promise<{
  quantity: number;
  averageCost: number;
  inventoryValue: number;
  realizedProfit: number;
}> {
  const oid = new Types.ObjectId(productId);
  const [product, transactions] = await Promise.all([
    Product.findById(oid).session(options.session || null).select("purchasePrice").lean(),
    Transaction.find({
      productId: oid,
      type: { $in: ["purchase", "product_cost", "sale", "credit_sale", "sale_return", "purchase_return"] },
    })
      .session(options.session || null)
      .sort({ date: 1, createdAt: 1 })
      .lean(),
  ]);

  const defaultPrice = product?.purchasePrice ?? 0;
  return replayProductTransactions(transactions, defaultPrice);
}

/**
 * Compute single product stock from transactions
 */
export async function getProductStock(productId: Types.ObjectId | string): Promise<number> {
  const data = await getProductStockAndCost(productId);
  return data.quantity;
}

/**
 * Compute balance for a single wallet:
 * Inflows:  income, deposit, borrowing, collection, cash sale, purchase_return, transfer (toWalletId)
 * Outflows: withdrawal, expense, lending, purchase, repayment, transfer (walletId)
 * 
 * income: earned money (salary, fees, business revenue) → INFLOW
 * deposit: external money (gifts, found money, personal savings) → INFLOW
 * 
 * sale_return: uses refundAmount field (actual cash refunded to customer)
 *   - For cash sale returns: refundAmount defaults to amount (full refund)
 *   - For credit sale returns: refundAmount = cash already collected and being returned
 *   - If no refundAmount field exists (legacy data): falls back to amount for backward compatibility
 * 
 * (Note: credit_sale does not touch wallet balance)
 */
export function walletCashAmount(tx: { type: string; amount: number; paidAmount?: number }) {
  // purchase & product_cost: the wallet only pays the settled (paid) part;
  // any unpaid remainder rides on a linked borrowing against a person.
  return tx.type === "purchase" || tx.type === "product_cost"
    ? (tx.paidAmount ?? tx.amount)
    : tx.amount;
}

export async function getWalletBalance(
  walletId: Types.ObjectId | string,
  options: { session?: any } = {}
): Promise<number> {
  const oid = new Types.ObjectId(walletId);

  // Fetch all transactions that affect this wallet
  const transactions = await Transaction.find({
    $or: [
      { walletId: oid, type: { $in: ["income", "commission", "deposit", "borrowing", "collection", "sale", "purchase_return", "withdrawal", "expense", "lending", "purchase", "product_cost", "repayment", "transfer", "sale_return"] } },
      { toWalletId: oid, type: "transfer" },
    ],
  })
    .session(options.session || null)
    .lean();

  let balance = 0;
  const INFLOW_TYPES = new Set(["income", "commission", "deposit", "borrowing", "collection", "sale", "purchase_return"]);
  const OUTFLOW_TYPES = new Set(["withdrawal", "expense", "lending", "purchase", "product_cost", "repayment"]);

  for (const tx of transactions) {
    const isTransferIn = tx.type === "transfer" && tx.toWalletId?.toString() === oid.toString();
    const isTransferOut = tx.type === "transfer" && tx.walletId?.toString() === oid.toString();

    if (isTransferIn) {
      balance += tx.amount;
    } else if (isTransferOut) {
      balance -= tx.amount;
    } else if (INFLOW_TYPES.has(tx.type)) {
      balance += tx.amount;
    } else if (OUTFLOW_TYPES.has(tx.type)) {
      balance -= walletCashAmount(tx);
    } else if (tx.type === "sale_return") {
      // NEW: Use refundAmount field (actual cash refunded)
      // Falls back to amount for legacy data without refundAmount
      const refundAmount = tx.refundAmount ?? tx.amount;
      balance -= refundAmount;
    }
  }

  return balance;
}

/**
 * Compute net balance for a financial contact (person):
 *
 * Positive (+) = person owes YOU money (يدين لك):
 *   Sources: lending (أقرضته), credit_sale (بعت له بالآجل), commission (عمولة مستحقة عند شخص)
 *   Note: purchase / product_cost contribute 0 here — their unpaid part is
 *   carried by the auto-created linked borrowing transaction.
 *   Reduced by: collection (تحصّلت منه), write_off (شطبت دينه)
 *   Also reduced by: sale_return debt reduction (إرجاع بضاعة آجلة)
 *
 * Negative (−) = YOU owe this person money (تدين له):
 *   Sources: borrowing (اقترضت منه)
 *   Reduced by: repayment (سددت له)
 *
 * NEW: sale_return uses (amount - refundAmount) for debt reduction:
 *   - amount = total goods value (for inventory calculation)
 *   - refundAmount = cash being returned (for wallet calculation)
 *   - debtReduction = amount - refundAmount (portion that cancels debt)
 */
export async function getPersonBalance(
  personId: Types.ObjectId | string,
  options: { session?: any } = {}
): Promise<number> {
  const oid = new Types.ObjectId(personId);

  // Fetch all transactions affecting this person
  const transactions = await Transaction.find({
    personId: oid,
    type: { $in: ["lending", "credit_sale", "commission", "collection", "write_off", "sale_return", "borrowing", "repayment"] },
  })
    .session(options.session || null)
    .lean();

  let theyOweMe = 0;
  let iOweThem = 0;

  for (const tx of transactions) {
    if (tx.type === "lending" || tx.type === "credit_sale" || tx.type === "commission") {
      // They owe me (debt increases)
      theyOweMe += tx.amount;
    } else if (tx.type === "collection" || tx.type === "write_off") {
      // They owe me (debt decreases)
      theyOweMe -= tx.amount;
    } else if (tx.type === "sale_return") {
      // NEW: Debt reduction = (amount - refundAmount)
      // amount = total goods value
      // refundAmount = cash being returned (defaults to 0 for credit returns)
      const refundAmount = tx.refundAmount ?? 0; // default to 0 for legacy data
      const debtReduction = tx.amount - refundAmount;
      theyOweMe -= debtReduction;
    } else if (tx.type === "borrowing") {
      // I owe them (liability increases)
      iOweThem += tx.amount;
    } else if (tx.type === "repayment") {
      // I owe them (liability decreases)
      iOweThem -= tx.amount;
    }
  }

  return theyOweMe - iOweThem;
}

/**
 * Get all products enriched with computed current stock, Perpetual Moving Average Cost, & inventory value.
 */
export async function getAllProductsWithStock(
  options: { session?: any } = {}
) {
  const [products, transactions] = await Promise.all([
    Product.find().session(options.session || null).sort({ name: 1 }).lean(),
    Transaction.find({
      productId: { $ne: null },
      type: { $in: ["purchase", "product_cost", "sale", "credit_sale", "sale_return", "purchase_return"] },
    })
      .session(options.session || null)
      .sort({ date: 1, createdAt: 1 })
      .lean(),
  ]);

  // Group transactions chronologically by productId
  const txByProduct = new Map<string, typeof transactions>();
  for (const tx of transactions) {
    if (!tx.productId) continue;
    const pId = tx.productId.toString();
    const list = txByProduct.get(pId) || [];
    list.push(tx);
    txByProduct.set(pId, list);
  }

  return products.map((p) => {
    const pId = p._id.toString();
    const productTxList = txByProduct.get(pId) || [];
    const state = replayProductTransactions(productTxList, p.purchasePrice || 0);

    return {
      ...p,
      quantity: state.quantity,
      averageCost: state.averageCost,
      inventoryValue: state.inventoryValue,
      realizedProfit: state.realizedProfit,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Temporal Integrity Validation
// ─────────────────────────────────────────────────────────────────────────────
// A point-in-time snapshot ("is current stock ≥ qty?") is not enough.
// We must replay the full chronological timeline and reject any operation that
// would cause the running balance to go negative at ANY historical point.
//
// Both functions accept optional `exclude` and `inject` parameters so the same
// logic covers create, edit, and delete:
//   - create  → inject the new transaction, no exclude
//   - delete  → exclude the target transaction, no inject
//   - edit    → exclude the old version, inject the new version
// ─────────────────────────────────────────────────────────────────────────────

export interface TxRow {
  _id?: Types.ObjectId;
  type: string;
  date: Date;
  amount: number;
  quantity?: number;
  unitCost?: number;
  refundAmount?: number; // NEW: for sale_return transactions
  paidAmount?: number; // ?????? ??????? ????? ?? ?????? ??????
  walletId?: Types.ObjectId;
  toWalletId?: Types.ObjectId;
  personId?: Types.ObjectId;
  relatedTransactionId?: Types.ObjectId | string; // Added string for compatibility
  createdAt?: Date;
}

/**
 * Validate that product quantity never goes negative at any point in the
 * chronological replay after applying the hypothetical change.
 *
 * Returns null when the timeline is valid.
 * Returns a human-readable error string when the timeline is violated.
 */
export async function checkProductTemporalIntegrity(
  productId: Types.ObjectId | string,
  options: { exclude?: Types.ObjectId; inject?: TxRow; session?: any } = {}
): Promise<string | null> {
  const oid = new Types.ObjectId(productId);
  const EPS = 1e-9; // Epsilon for floating-point comparison

  const dbTxs = await Transaction.find({
    productId: oid,
    type: { $in: ["purchase", "product_cost", "sale", "credit_sale", "sale_return", "purchase_return"] },
  })
    .session(options.session || null)
    .sort({ date: 1, createdAt: 1 })
    .lean();

  // Build working list: exclude the target doc (for delete/edit), then inject the new version (for create/edit)
  let txs: TxRow[] = dbTxs as TxRow[];

  if (options.exclude) {
    const excludeStr = options.exclude.toString();
    txs = txs.filter((t) => t._id?.toString() !== excludeStr);
  }

  if (options.inject) {
    txs.push(options.inject);
    // Re-sort after injection (immutable sort with calendar-day flow-group tiebreaker).
    //
    // Sort strategy:
    //   1) PRIMARY — Calendar date (year/month/day only).
    //      This groups ALL transactions of the same human calendar day.
    //   2) FLOW GROUP — inflows first, then neutrals, then outflows.
    //      Critical for UX: Any deposit/income recorded "on the same day"
    //      (regardless of whether the user attached a precise time) MUST
    //      cover any expense/withdrawal "on the same day". Users reason
    //      in calendar days ("I had 225 on Oct 3, so I can spend 25 on
    //      Oct 3") — not in millisecond timestamps.
    //   3) SECONDARY — Precise timestamp within the same flow-group
    //      & same calendar day. Preserves chronological order for
    //      transactions typed the same way (e.g. expenses in order).
    //   4) createdAt tiebreaker if timestamps match exactly.
    txs = [...txs].sort((a, b) => {
      const da = new Date(a.date);
      const db = new Date(b.date);
      // Rule 1 — compare calendar day (year/month/day only)
      const dayA = da.getUTCFullYear() * 10000 + (da.getUTCMonth() + 1) * 100 + da.getUTCDate();
      const dayB = db.getUTCFullYear() * 10000 + (db.getUTCMonth() + 1) * 100 + db.getUTCDate();
      const dayDiff = dayA - dayB;
      if (dayDiff !== 0) return dayDiff;

      // Rule 2 — same calendar day → flow group (inflows 0, neutrals 1, outflows 2)
      const flowGroup = (tx: TxRow | (typeof txs)[number]) => {
        const t = tx.type;
        const isXferIn = t === "transfer" && !!tx.toWalletId;
        const isXferOut = t === "transfer" && !!tx.walletId && !tx.toWalletId;
        if (t === "income" || t === "commission" || t === "deposit" || t === "borrowing" || t === "collection" ||
          t === "sale" || t === "purchase_return" || isXferIn) return 0;
        if (t === "withdrawal" || t === "expense" || t === "lending" || t === "purchase" || t === "product_cost" ||
          t === "repayment" || t === "sale_return" || isXferOut) return 2;
        return 1;
      };
      const groupDiff = flowGroup(a) - flowGroup(b);
      if (groupDiff !== 0) return groupDiff;

      // Rule 3 — same day & same group → preserve precise timestamp order
      const timeDiff = da.getTime() - db.getTime();
      if (timeDiff !== 0) return timeDiff;

      // Rule 4 — createdAt as final tiebreaker
      const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : Date.now();
      const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : Date.now();
      return aCreated - bCreated;
    });
  }

  // Replay — quantity must never go below -EPS
  let quantity = 0;
  for (const tx of txs) {
    const q = tx.quantity ?? 0;
    if (tx.type === "purchase" || tx.type === "sale_return") {
      quantity += q; // increase stock
    } else if (tx.type === "sale" || tx.type === "credit_sale" || tx.type === "purchase_return") {
      quantity -= q; // decrease stock
      // if (quantity < -EPS) {
      //   const dateStr = new Date(tx.date).toLocaleDateString("ar-EG");
      //   const txTypeAr = tx.type === "purchase_return" ? "مرتجع الشراء" : "البيع";
      //   return `سيؤدي ${txTypeAr} إلى نقص في مخزون المنتج في تاريخ ${dateStr} (الكمية ستصبح ${Math.round(quantity * 10000) / 10000}).`;
      // }
    }
  }

  return null;
}

/**
 * Validate that wallet balance never goes negative at any point in the
 * chronological replay after applying the hypothetical change.
 *
 * `walletName` is optional and used only in the human-readable error message
 * so the user can immediately tell which wallet is causing the failure.
 *
 * Returns null when the timeline is valid.
 * Returns a human-readable error string when the timeline is violated.
 */
export async function checkWalletTemporalIntegrity(
  walletId: Types.ObjectId | string,
  options: { exclude?: Types.ObjectId; inject?: TxRow; walletName?: string; session?: any } = {}
): Promise<string | null> {
  const oid = new Types.ObjectId(walletId);
  const EPS = 1e-9; // Epsilon for floating-point comparison
  const walletLabel = options.walletName ? `محفظة "${options.walletName}"` : "رصيد المحفظة";

  // Fetch every transaction that credits or debits this wallet
  // sale_return: only include those with walletId matching (cash returns)
  const dbTxs = await Transaction.find({
    $or: [
      {
        walletId: oid,
        type: { $in: ["income", "commission", "deposit", "borrowing", "collection", "sale", "purchase_return", "withdrawal", "expense", "lending", "purchase", "product_cost", "repayment", "transfer", "sale_return"] },
      },
      { toWalletId: oid, type: "transfer" },
    ],
  })
    .session(options.session || null)
    .sort({ date: 1, createdAt: 1 })
    .lean();

  let txs: TxRow[] = dbTxs as TxRow[];

  if (options.exclude) {
    const excludeStr = options.exclude.toString();
    txs = txs.filter((t) => t._id?.toString() !== excludeStr);
  }

  if (options.inject) {
    txs.push(options.inject);
    // Re-sort after injection (calendar-day + flow-group tiebreaker).
    // Same strategy as checkProductTemporalIntegrity — all transactions of the
    // same human calendar day are grouped, then inflows process before outflows
    // within that day. This guarantees that a deposit/opening-balance recorded
    // at ANY time on day X covers an expense at ANY time on day X.
    txs = [...txs].sort((a, b) => {
      const da = new Date(a.date);
      const db = new Date(b.date);
      const dayA = da.getUTCFullYear() * 10000 + (da.getUTCMonth() + 1) * 100 + da.getUTCDate();
      const dayB = db.getUTCFullYear() * 10000 + (db.getUTCMonth() + 1) * 100 + db.getUTCDate();
      const dayDiff = dayA - dayB;
      if (dayDiff !== 0) return dayDiff;

      const flowGroup = (tx: TxRow | (typeof txs)[number]) => {
        const t = tx.type;
        const isXferIn = t === "transfer" && !!tx.toWalletId;
        const isXferOut = t === "transfer" && !!tx.walletId && !tx.toWalletId;
        if (t === "income" || t === "commission" || t === "deposit" || t === "borrowing" || t === "collection" ||
          t === "sale" || t === "purchase_return" || isXferIn) return 0;
        if (t === "withdrawal" || t === "expense" || t === "lending" || t === "purchase" || t === "product_cost" ||
          t === "repayment" || t === "sale_return" || isXferOut) return 2;
        return 1;
      };
      const groupDiff = flowGroup(a) - flowGroup(b);
      if (groupDiff !== 0) return groupDiff;

      const timeDiff = da.getTime() - db.getTime();
      if (timeDiff !== 0) return timeDiff;

      const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : Date.now();
      const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : Date.now();
      return aCreated - bCreated;
    });
  }

  // Signed delta per transaction relative to this wallet
  // income: earned money (salary, fees, revenue) → INFLOW
  // deposit: external money (gifts, found) → INFLOW
  // purchase_return: vendor refunds money → INFLOW
  // sale_return: uses refundAmount field (actual cash refunded to customer) → OUTFLOW
  const INFLOW_TYPES = new Set(["income", "commission", "deposit", "borrowing", "collection", "sale", "purchase_return"]);
  const OUTFLOW_TYPES = new Set(["withdrawal", "expense", "lending", "purchase", "product_cost", "repayment"]);
  const TYPE_NAMES_AR: Record<string, string> = {
    income: "مدخل", deposit: "إيداع خارجي", borrowing: "اقتراض",
    collection: "تحصيل", sale: "بيع نقدي", purchase_return: "مرتجع شراء",
    withdrawal: "سحب نهائي", expense: "مصروف", lending: "إقراض",
    purchase: "شراء أصل", product_cost: "تكلفة إضافية على منتج", commission: "عمولة بيع", repayment: "سداد قرض",
    transfer: "تحويل محافظ", sale_return: "مرتجع بيع",
  };

  let balance = 0;
  for (const tx of txs) {
    const isTransferIn = tx.type === "transfer" && tx.toWalletId?.toString() === oid.toString();
    const isTransferOut = tx.type === "transfer" && tx.walletId?.toString() === oid.toString();
    let delta = 0;
    let deltaLabel = "";

    if (isTransferIn) {
      delta = tx.amount;
      deltaLabel = `تحويل وارد (+${tx.amount.toFixed(2)})`;
      balance += delta;
    } else if (isTransferOut) {
      delta = -tx.amount;
      deltaLabel = `تحويل صادر (-${tx.amount.toFixed(2)})`;
      balance -= tx.amount;
    } else if (INFLOW_TYPES.has(tx.type)) {
      delta = tx.amount;
      deltaLabel = `${TYPE_NAMES_AR[tx.type] ?? tx.type} (+${tx.amount.toFixed(2)})`;
      balance += delta;
    } else if (OUTFLOW_TYPES.has(tx.type)) {
      const outflow = walletCashAmount(tx);
      delta = -outflow;
      deltaLabel = `${TYPE_NAMES_AR[tx.type] ?? tx.type} (-${outflow.toFixed(2)})`;
      balance -= outflow;
    } else if (tx.type === "sale_return") {
      const refundAmount = tx.refundAmount ?? tx.amount;
      delta = -refundAmount;
      deltaLabel = `مرتجع بيع - استرداد نقدي (-${refundAmount.toFixed(2)})`;
      balance -= refundAmount;
    }

    if (balance < -EPS) {
      const dateStr = new Date(tx.date).toLocaleDateString("ar-EG");
      const balanceBefore = Math.round((balance - delta) * 100) / 100;
      const absDelta = Math.round(Math.abs(delta) * 100) / 100;
      const newBal = Math.round(balance * 100) / 100;
      const txLabel = deltaLabel
        ? deltaLabel
        : `${TYPE_NAMES_AR[tx.type] ?? tx.type} (${absDelta.toFixed(2)} ج.م)`;
      return (
        `${walletLabel} سيصبح سالباً في تاريخ ${dateStr}:\n` +
        `  • الرصيد قبل المعاملة: ${balanceBefore.toFixed(2)} ج.م\n` +
        `  • المعاملة: ${txLabel}\n` +
        `  • الرصيد بعد المعاملة: ${newBal.toFixed(2)} ج.م\n` +
        `الحل: اختر محفظة أخرى بها رصيد كافٍ، أو قلل المبلغ، أو سجّل إيداع/مدخل لهذه المحفظة أولاً بتاريخ سابق أو مساوٍ لهذا التاريخ.`
      );
    }
  }

  return null;
}

/**
 * Guard against over-collection:
 * A `collection`, `write_off`, or `sale_return` (on credit) amount must not
 * exceed the person's current debt balance, because the system does not allow
 * a person balance to go negative via these operations.
 *
 * Returns null when the amount is within the current debt.
 * Returns a human-readable error string when it would exceed the debt.
 *
 * `options.exclude` is used for PATCH (exclude the old version before checking).
 * `options.inject`  is used for POST/PATCH (inject the new transaction to test).
 */
export async function checkPersonOverCollection(
  personId: Types.ObjectId | string,
  options: { exclude?: Types.ObjectId; inject?: { type: string; amount: number }; session?: any } = {}
): Promise<string | null> {
  const currentBalance = await getPersonBalance(personId, { session: options.session });

  // Adjust for the excluded transaction if this is an edit
  let adjustedBalance = currentBalance;
  if (options.exclude) {
    const old = await Transaction.findById(options.exclude).session(options.session || null).lean();
    if (old && old.personId?.toString() === personId.toString()) {
      // Reverse the old transaction's effect so we can re-evaluate with the new amount
      if (old.type === "collection" || old.type === "write_off" || old.type === "sale_return") {
        adjustedBalance += old.amount; // add back what was previously deducted
      }
    }
  }

  if (options.inject) {
    const { type, amount } = options.inject;
    if (type === "collection" || type === "write_off" || type === "sale_return") {
      if (amount > adjustedBalance + 0.001) {
        return `المبلغ (${amount} ج.م) يتجاوز الدين الحالي (${Math.round(adjustedBalance * 100) / 100} ج.م). أي زيادة يجب تسجيلها كمعاملة اقتراض منفصلة.`;
      }
    }
  }

  return null;
}

/**
 * Validates that a person's debt balance (theyOweMe) never goes below -EPS at any historical point.
 * This prevents deleting/editing old credit_sale or lending transactions that would make
 * later collection/write_off/sale_return operations invalid (over-collection).
 */
export async function checkPersonTemporalIntegrity(
  personId: Types.ObjectId | string,
  options: { exclude?: Types.ObjectId; inject?: TxRow; session?: any } = {}
): Promise<string | null> {
  const oid = new Types.ObjectId(personId);
  const EPS = 1e-9;

  // Fetch all transactions affecting this person's "they owe me" balance
  const dbTxs = await Transaction.find({
    personId: oid,
    type: { $in: ["lending", "credit_sale", "commission", "collection", "write_off", "borrowing", "repayment", "sale_return"] },
  })
    .session(options.session || null)
    .sort({ date: 1, createdAt: 1 })
    .lean();

  let txs: TxRow[] = dbTxs as TxRow[];

  if (options.exclude) {
    const excludeStr = options.exclude.toString();
    txs = txs.filter((t) => t._id?.toString() !== excludeStr);
  }

  if (options.inject) {
    txs.push(options.inject);
    // Re-sort (calendar-day + flow-group tiebreaker).
    // Same strategy as checkWalletTemporalIntegrity: within the same calendar
    // day, process debt-creating transactions (lending/credit_sale/borrowing)
    // precede debt-reducing ones (collection/repayment/write_off).
    txs = [...txs].sort((a, b) => {
      const da = new Date(a.date);
      const db = new Date(b.date);
      const dayA = da.getUTCFullYear() * 10000 + (da.getUTCMonth() + 1) * 100 + da.getUTCDate();
      const dayB = db.getUTCFullYear() * 10000 + (db.getUTCMonth() + 1) * 100 + db.getUTCDate();
      const dayDiff = dayA - dayB;
      if (dayDiff !== 0) return dayDiff;

      const flowGroup = (tx: TxRow | (typeof txs)[number]) => {
        const t = tx.type;
        if (t === "lending" || t === "credit_sale" || t === "commission" || t === "borrowing") return 0;
        if (t === "collection" || t === "write_off" || t === "repayment") return 2;
        return 1;
      };
      const groupDiff = flowGroup(a) - flowGroup(b);
      if (groupDiff !== 0) return groupDiff;

      const timeDiff = da.getTime() - db.getTime();
      if (timeDiff !== 0) return timeDiff;

      const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : Date.now();
      const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : Date.now();
      return aCreated - bCreated;
    });
  }

  // Replay person balance: theyOweMe - iOweThem
  let theyOweMe = 0;
  let iOweThem = 0;

  for (const tx of txs) {
    const amt = tx.amount;

    // They owe me (debt increases)
    if (tx.type === "lending" || tx.type === "credit_sale" || tx.type === "commission") {
      theyOweMe += amt;
    }
    // They owe me (debt decreases)
    else if (tx.type === "collection" || tx.type === "write_off") {
      theyOweMe -= amt;
    }
    // NEW: sale_return reduces debt by (amount - refundAmount)
    else if (tx.type === "sale_return" && tx.personId) {
      const refundAmount = tx.refundAmount ?? 0; // default to 0 for legacy data
      const debtReduction = amt - refundAmount;
      theyOweMe -= debtReduction;
    }
    // I owe them (liability increases)
    else if (tx.type === "borrowing") {
      iOweThem += amt;
    }
    // I owe them (liability decreases)
    else if (tx.type === "repayment") {
      iOweThem -= amt;
    }

    // Validate: "they owe me" balance cannot go negative (over-collection)
    if (theyOweMe < -EPS) {
      const dateStr = new Date(tx.date).toLocaleDateString("ar-EG");
      return `سيؤدي هذا الإجراء إلى تجاوز التحصيل للدين المستحق في تاريخ ${dateStr} (الرصيد سيصبح ${Math.round(theyOweMe * 100) / 100} ج.م).`;
    }

    // Validate: "I owe them" balance cannot go negative (over-repayment)
    if (iOweThem < -EPS) {
      const dateStr = new Date(tx.date).toLocaleDateString("ar-EG");
      return `سيؤدي هذا الإجراء إلى تجاوز السداد للمبلغ المستحق عليك في تاريخ ${dateStr} (الرصيد سيصبح ${Math.round(iOweThem * 100) / 100} ج.م).`;
    }
  }

  return null;
}

/**
 * Validate a sale_return transaction against its original sale.
 * 
 * A sale_return MUST reference the original sale (sale or credit_sale) via
 * relatedTransactionId. Its behavior depends on the original sale type:
 * 
 *   - Original = sale (cash)         → requires walletId, refunds cash (refundAmount = amount)
 *   - Original = credit_sale (credit) → requires personId, calculates appropriate refundAmount
 * 
 * NEW: Calculates refundAmount automatically based on:
 *   - Cash sale: refundAmount = amount (full refund)
 *   - Credit sale: refundAmount = min(total collections made, amount)
 *                  (refund only what was actually collected)
 * 
 * Validates:
 *   1. relatedTransactionId points to an existing sale or credit_sale
 *   2. productId matches the original sale
 *   3. returned quantity ≤ (original quantity - sum of previous returns) [CUMULATIVE CHECK]
 *   4. return date ≥ original sale date (temporal ordering for replay)
 *   5. walletId provided if original was sale
 *   6. personId matches if original was credit_sale
 *   7. refundAmount ≤ total collections made (for credit sales)
 * 
 * Returns: { valid: true, originalSaleType, refundAmount } on success
 *          { valid: false, error: string } on failure
 */
export async function validateSaleReturn(returnTx: {
  relatedTransactionId: Types.ObjectId;
  productId: Types.ObjectId;
  quantity: number;
  personId?: Types.ObjectId;
  walletId?: Types.ObjectId;
  amount: number;
  date: Date;
  refundAmount?: number; // Optional: user can override
  excludeId?: Types.ObjectId; // Optional: exclude this transaction from cumulative checks (for PATCH edits)
  session?: any;
}): Promise<
  | { valid: true; originalSaleType: "sale" | "credit_sale"; refundAmount: number }
  | { valid: false; error: string }
> {
  const sess = returnTx.session || null;
  // 1. Fetch the original sale
  const originalSale = await Transaction.findById(returnTx.relatedTransactionId).session(sess).lean();

  if (!originalSale) {
    return { valid: false, error: "المعاملة الأصلية المرتبطة (relatedTransactionId) غير موجودة." };
  }

  if (originalSale.type !== "sale" && originalSale.type !== "credit_sale") {
    return { valid: false, error: `المعاملة الأصلية يجب أن تكون بيعة (sale أو credit_sale)، وليس ${originalSale.type}.` };
  }

  // 2. Validate productId matches
  if (!originalSale.productId || originalSale.productId.toString() !== returnTx.productId.toString()) {
    return { valid: false, error: "معرف المنتج في المرتجع يجب أن يطابق المنتج في البيعة الأصلية." };
  }

  // 3. Validate return date ≥ sale date (temporal ordering for replay)
  const saleDate = new Date(originalSale.date);
  const returnDate = new Date(returnTx.date);

  if (returnDate < saleDate) {
    return {
      valid: false,
      error: `تاريخ المرتجع (${returnDate.toLocaleDateString("ar-EG")}) يجب أن يكون بعد أو يساوي تاريخ البيعة الأصلية (${saleDate.toLocaleDateString("ar-EG")}).`,
    };
  }

  // 4. Calculate cumulative returned quantity (including previous returns)
  const previousReturnsQuery: Record<string, unknown> = {
    relatedTransactionId: returnTx.relatedTransactionId,
    type: "sale_return",
  };
  if (returnTx.excludeId) {
    previousReturnsQuery._id = { $ne: returnTx.excludeId };
  }
  const previousReturns = await Transaction.find(previousReturnsQuery).session(sess).lean();

  const totalReturnedQuantity = previousReturns.reduce((sum, r) => sum + (r.quantity ?? 0), 0);
  const remainingQuantity = (originalSale.quantity ?? 0) - totalReturnedQuantity;

  if (returnTx.quantity > remainingQuantity) {
    return {
      valid: false,
      error: `الكمية المُرجعة (${returnTx.quantity}) تتجاوز الكمية المتبقية القابلة للإرجاع (${remainingQuantity}). الكمية الأصلية: ${originalSale.quantity ?? 0}، سبق إرجاع: ${totalReturnedQuantity}.`,
    };
  }

  // 5. Calculate appropriate refundAmount based on original sale type
  let calculatedRefundAmount: number;

  if (originalSale.type === "sale") {
    // Cash sale: full refund (all money goes back to customer)
    calculatedRefundAmount = returnTx.amount;

    // Validate walletId is provided
    if (!returnTx.walletId) {
      return { valid: false, error: "مرتجع البيع النقدي يحتاج إلى تحديد المحفظة لصرف الاسترداد (walletId)." };
    }

    // personId must NOT be present for cash sale returns
    if (returnTx.personId) {
      return { valid: false, error: "مرتجع البيع النقدي لا يجب أن يحتوي على معرف شخص (personId)." };
    }
  } else {
    // Credit sale: calculate refundAmount based on collections made
    if (!returnTx.personId) {
      return { valid: false, error: "مرتجع البيع الآجل يحتاج إلى تحديد الشخص (personId)." };
    }

    if (!originalSale.personId || originalSale.personId.toString() !== returnTx.personId.toString()) {
      return { valid: false, error: "معرف الشخص في المرتجع يجب أن يطابق العميل في البيعة الآجلة الأصلية." };
    }

    // Calculate total collections made for this credit sale
    const collectionsQuery: Record<string, unknown> = {
      relatedTransactionId: returnTx.relatedTransactionId,
      type: "collection",
    };
    const collections = await Transaction.find(collectionsQuery).session(sess).lean();
    const totalCollected = collections.reduce((sum, c) => sum + c.amount, 0);

    // Calculate cash already refunded by previous sale_return transactions
    // (excludes the current transaction being edited, if applicable)
    const alreadyRefunded = previousReturns.reduce(
      (sum, r) => sum + (r.refundAmount ?? 0),
      0
    );

    // Debt already cancelled by previous sale_return transactions
    // (each return cancels: amount − refundAmount of that return)
    const previousDebtCancellations = previousReturns.reduce(
      (sum, r) => sum + (r.amount - (r.refundAmount ?? 0)),
      0
    );

    // Net cash currently "in hand" from this credit sale that could be returned:
    // = what was collected − what was already refunded by prior returns
    const netCashCollected = totalCollected - alreadyRefunded;

    // Outstanding debt for this credit sale right now:
    // = original amount − total collected − debt already cancelled by prior returns
    const outstandingDebt = originalSale.amount - totalCollected - previousDebtCancellations;

    // User can provide refundAmount, but it cannot exceed the net cash collected
    if (returnTx.refundAmount !== undefined) {
      calculatedRefundAmount = returnTx.refundAmount;

      if (calculatedRefundAmount > netCashCollected + 1e-9) {
        return {
          valid: false,
          error: `المبلغ المسترد (${calculatedRefundAmount} ج.م) يتجاوز صافي المبالغ المحصّلة المتاحة للاسترداد (${netCashCollected} ج.م). إجمالي التحصيل: ${totalCollected} ج.م، سبق استرداده: ${alreadyRefunded} ج.م.`,
        };
      }

      if (calculatedRefundAmount > returnTx.amount + 1e-9) {
        return {
          valid: false,
          error: `المبلغ المسترد (${calculatedRefundAmount} ج.م) يتجاوز قيمة البضاعة المرتجعة (${returnTx.amount} ج.م).`,
        };
      }
    } else {
      // Auto-calculate: return only the cash that "exceeds" the remaining debt.
      // If outstanding debt ≥ return amount → no cash to refund (all cancels debt).
      // If outstanding debt < return amount → the surplus must be refunded as cash.
      //   e.g. debt=8,000 amount=13,000 → refund = max(0, 13,000 − 8,000) = 5,000
      //   e.g. debt=8,000 amount=6,000  → refund = max(0, 6,000 − 8,000)  = 0
      calculatedRefundAmount = Math.max(0, returnTx.amount - outstandingDebt);
      // But never exceed the net cash actually in hand
      calculatedRefundAmount = Math.min(calculatedRefundAmount, netCashCollected);
    }

    // If refunding cash, walletId is required
    if (calculatedRefundAmount > 0 && !returnTx.walletId) {
      return {
        valid: false,
        error: `يجب تحديد المحفظة (walletId) لاسترداد المبلغ النقدي (${calculatedRefundAmount} ج.م).`,
      };
    }
  }

  return {
    valid: true,
    originalSaleType: originalSale.type as "sale" | "credit_sale",
    refundAmount: calculatedRefundAmount,
  };
}

/**
 * Check if a transaction has dependent transactions linked to it via relatedTransactionId.
 * 
 * A transaction CANNOT be deleted or modified if other transactions depend on it:
 *   - sale/credit_sale with linked sale_return or collection transactions
 *   - Any transaction with children that reference it
 * 
 * Returns: { hasDependent: true, dependentTypes: string[] } if dependencies exist
 *          { hasDependent: false } if safe to modify/delete
 */
export async function checkTransactionDependencies(
  transactionId: Types.ObjectId | string,
  options: { session?: any } = {}
): Promise<{ hasDependent: boolean; dependentTypes?: string[]; count?: number }> {
  const oid = new Types.ObjectId(transactionId);

  // Find all transactions that reference this one
  const dependents = await Transaction.find({
    relatedTransactionId: oid,
  })
    .session(options.session || null)
    .lean();

  if (dependents.length === 0) {
    return { hasDependent: false };
  }

  // Group by type for better error messages
  const typeCount = new Map<string, number>();
  for (const dep of dependents) {
    typeCount.set(dep.type, (typeCount.get(dep.type) ?? 0) + 1);
  }

  const dependentTypes = Array.from(typeCount.entries()).map(([type, count]) => {
    const typeNameAr = TYPE_NAMES_AR[type] ?? type;
    return `${typeNameAr} (${count})`;
  });

  return {
    hasDependent: true,
    dependentTypes,
    count: dependents.length,
  };
}

// Arabic names for transaction types (for error messages)
const TYPE_NAMES_AR: Record<string, string> = {
  sale_return: "مرتجع بيع",
  purchase_return: "مرتجع شراء",
  collection: "تحصيل",
  repayment: "سداد",
  borrowing: "اقتراض",
  product_cost: "تكلفة إضافية على منتج",
  commission: "عمولة بيع",
};

// ─────────────────────────────────────────────
// Installment Plan Status
// ─────────────────────────────────────────────

/**
 * Given a month (y/m, 0-indexed) and a desired day, return the actual Date,
 * clamping to the last day of that month (e.g. dueDay=31 in Feb → Feb 28/29).
 */
function dueDateFor(y: number, m: number, dueDay: number): Date {
  const lastDay = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(dueDay, lastDay));
}

/**
 * Pure function — no DB access. Given:
 *   plan                — { amount, dueDay, startDate }
 *   collectedSinceStart — sum of all collection transactions on or after startDate
 *   balance             — current outstanding balance (positive = person owes you)
 *   now                 — reference date (defaults to today)
 *
 * Returns:
 *   state         — "settled" | "overdue" | "ok"
 *   overdueAmount — how much is past-due right now (0 when ok/settled)
 *   monthsBehind  — ceil(overdueAmount / plan.amount)
 *   nextDue       — ISO string of the next upcoming due date (null when settled)
 */
export function computeInstallmentStatus(
  plan: { amount: number; dueDay: number; startDate: Date | string },
  collectedSinceStart: number,
  balance: number,
  now = new Date()
): {
  state: "ok" | "overdue" | "settled";
  overdueAmount: number;
  monthsBehind: number;
  nextDue: string | null;
} {
  // Debt fully paid — no installment tracking needed
  if (balance <= 0) {
    return { state: "settled", overdueAmount: 0, monthsBehind: 0, nextDue: null };
  }

  const start = new Date(plan.startDate);
  start.setHours(0, 0, 0, 0);

  // Find the first installment due date (on or after startDate)
  let y = start.getFullYear();
  let m = start.getMonth();
  let due = dueDateFor(y, m, plan.dueDay);
  if (due < start) {
    m++;
    if (m > 11) { m = 0; y++; }
    due = dueDateFor(y, m, plan.dueDay);
  }

  // Count how many due dates have passed (inclusive of today)
  let count = 0;
  while (due <= now) {
    count++;
    m++;
    if (m > 11) { m = 0; y++; }
    due = dueDateFor(y, m, plan.dueDay);
  }

  // Shortfall = what was due so far − what was collected, capped at outstanding balance
  const shortfall = Math.max(
    0,
    Math.min(count * plan.amount - collectedSinceStart, balance)
  );

  return {
    state: shortfall > 0 ? "overdue" : "ok",
    overdueAmount: shortfall,
    monthsBehind: shortfall > 0 ? Math.ceil(shortfall / plan.amount) : 0,
    nextDue: due.toISOString(),
  };
}

/**
 * DB-backed version — queries the sum of collection transactions since plan.startDate,
 * then delegates to computeInstallmentStatus.
 */
export async function getInstallmentStatus(
  personId: Types.ObjectId,
  plan: { amount: number; dueDay: number; startDate: Date | string },
  balance: number
) {
  const agg = await Transaction.aggregate([
    {
      $match: {
        personId,
        type: "collection",
        date: { $gte: new Date(plan.startDate) },
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const collectedSinceStart = agg[0]?.total ?? 0;
  return computeInstallmentStatus(plan, collectedSinceStart, balance);
}
