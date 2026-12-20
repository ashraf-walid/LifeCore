// features/finance/models/Transaction.model.ts
// The central engine of the finance module.
// Every financial movement is a Transaction — it drives all balance calculations.

import mongoose, { Schema, Model } from "mongoose";
import { ITransaction } from "../types";

const TransactionSchema = new Schema<ITransaction>(
  {
    date: {
      type: Date,
      required: [true, "Transaction date is required"],
      default: Date.now,
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount must be positive"],
    },
    type: {
      type: String,
      enum: [
        "deposit",         // Physical cash deposit (from outside the system) — gifts, found money
        "withdrawal",      // Physical cash withdrawal (outside the system) — personal pocket money
        "income",          // Income — salary, fees, business revenue
        "expense",         // Direct consumable expense — bills, groceries
        "transfer",        // Transfer between wallets — internal wallet movement
        "purchase",        // Purchase of a product/asset — inventory acquisition
        "sale",            // Cash sale — immediate cash sale
        "credit_sale",     // Credit sale — deferred payment sale
        "lending",         // Lending to a person — loan given
        "borrowing",       // Borrowing from a person — loan received
        "collection",      // Debt collection — debt payment collected
        "repayment",       // Debt repayment — debt payment made
        "sale_return",     // Sale return — customer return
        "purchase_return", // Purchase return — supplier return
        "product_cost",    // Extra cost on a product — extra cost (e.g. repair) capitalized into product cost, no quantity change
        "commission",      // Sale commission — broker commission: wallet inflow OR receivable on a person
        "write_off",       // شطب دين معدوم — bad debt write-off
      ],
      required: [true, "Transaction type is required"],
    },

    // Primary wallet — required for most types, optional for credit sales
    walletId: {
      type: Schema.Types.ObjectId,
      ref: "Wallet",
    },

    // Secondary wallet — only for transfers
    toWalletId: {
      type: Schema.Types.ObjectId,
      ref: "Wallet",
    },

    // Financial contact — for sales, lending, borrowing, collection
    personId: {
      type: Schema.Types.ObjectId,
      ref: "FinancePerson",
    },

    // Product reference — for sales and purchases
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
    },

    // Quantity of product — for sales, purchases, and returns
    quantity: {
      type: Number,
      min: [0, "Quantity must be positive"],
    },

    // Optional unit cost override for sale_return / purchase_return.
    // When provided, used instead of the current moving average to reverse COGS exactly.
    unitCost: {
      type: Number,
      min: [0, "Unit cost must be non-negative"],
    },

    // Actual cash refunded to customer in a sale_return transaction.
    // For cash sale returns: defaults to amount (full refund)
    // For credit sale returns: defaults to 0 (no cash refund, just debt cancellation)
    // Allows proper handling of partial refunds when customer made down payment on credit sale.
    refundAmount: {
      type: Number,
      min: [0, "Refund amount must be non-negative"],
    },

    // Cash amount paid from the wallet in a partial/credit purchase. amount = total cost.
    paidAmount: {
      type: Number,
      min: [0, "Paid amount must be non-negative"],
    },

    // Category — for expenses, deposits, and income
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
    },

    // Trade vs personal split (RESULTS / WORKING CAPITAL).
    // Absent for transfers. Always written via deriveTransactionScope().
    scope: {
      type: String,
      enum: ["business", "personal"],
    },

    // Links repayment transactions back to their origin (e.g. a loan repayment → original loan)
    relatedTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
    },

    notes: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

// ─────────────────────────────────────────────────────────────
// Indexes — designed for every query pattern in finance-calculator.ts
// and the API routes.
// ─────────────────────────────────────────────────────────────

// Wallet balance calculation:
//   getWalletBalance  → { walletId, type:$in }  + sorted by date
//   checkWalletTemporalIntegrity → same pattern
TransactionSchema.index({ walletId: 1, type: 1, date: 1 });

// Transfer-in queries (toWalletId):
//   getWalletBalance  → { toWalletId, type:"transfer" }
//   checkWalletTemporalIntegrity → same
TransactionSchema.index({ toWalletId: 1, type: 1, date: 1 });

// Person balance + temporal integrity:
//   getPersonBalance  → { personId, type:$in }
//   checkPersonTemporalIntegrity → same + sorted by date
TransactionSchema.index({ personId: 1, type: 1, date: 1 });

// Product stock + temporal integrity:
//   getProductStockAndCost → { productId, type:$in } sorted by date
//   checkProductTemporalIntegrity → same
//   getAllProductsWithStock → { productId:$ne null, type:$in } sorted by date
TransactionSchema.index({ productId: 1, type: 1, date: 1, createdAt: 1 });

// Linked transactions (returns, installments):
//   validateSaleReturn → { relatedTransactionId, type:"sale_return" }
//   checkTransactionDependencies → { relatedTransactionId }
TransactionSchema.index({ relatedTransactionId: 1, type: 1 });

// Dashboard transaction list:
//   GET /transactions → sorted by date desc, optionally filtered by type
TransactionSchema.index({ date: -1, createdAt: -1 });

// Category-filtered transactions:
//   DELETE /categories/[id] → countDocuments({ categoryId })
TransactionSchema.index({ categoryId: 1 });

// Scope-filtered reporting (business vs personal):
//   RESULTS / WORKING CAPITAL splits filter by { scope }
TransactionSchema.index({ scope: 1 });

const Transaction: Model<ITransaction> =
  mongoose.models.Transaction ??
  mongoose.model<ITransaction>("Transaction", TransactionSchema);

export default Transaction;
