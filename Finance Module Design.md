# LifeCore — Finance Module Design

> Final design and documentation for the Finance Module
> Updated according to the Pure Ledger accounting model, Perpetual Moving Average (weighted), and the Single Source of Truth principle
> Last updated: October 2026

---

## Core Principles

### 1. Liquidity ≠ Net Worth

```
Cash Liquidity    = Sum of all active wallet balances (bank + cash box + digital wallet + ...)
Inventory Value   = Sum of the real-time book value of each product (via Perpetual Moving Average)
Total Assets      = Cash Liquidity + Inventory Value
Net Worth         = Total Assets + Money owed to you (receivables) − Money you owe others (liabilities)
```

### 2. Wallet Transfers Are Internal Movements, Not Expenses

```
Withdraw 5,000 EGP from bank → cash box:
  Bank     −5,000
  Cash box +5,000
  Net Worth and total liquidity = unchanged ✅
```

### 3. The Transaction Is the Only Driver and Absolute Source of Truth

- **No balance or cost is pre-stored in the database**:
  - Wallet balance ← derived entirely from aggregating transactions.
  - Product quantity ← derived entirely from purchase and sale movements.
  - Unit average cost, COGS, and profits ← calculated by chronological replay of purchase/sale transactions.
  - Person debt balance ← derived entirely from lending, borrowing, credit sales, collection, repayment, write-off, and credit returns movements.
- Any edit or deletion of a transaction automatically corrects all calculations with no manual intervention (Self-Correcting Ledger).

### 4. Explicit Separation of Cash Sales and Credit Sales (Pure Ledger Model)

- **Cash sale (`sale`)**:
  - Decreases product stock and immediately increases the wallet balance.
- **Credit sale / installment (`credit_sale`)**:
  - Decreases product stock and records the full debt on the customer's (financial person's) account.
  - Does not touch wallet balances at all at the moment of sale.
- **Down payment and installments**:
  - Every incoming payment tied to a credit sale is recorded as an independent atomic collection transaction (`collection`) linked to the original sale via `relatedTransactionId`.
  - The `credit_sale` document and its down-payment `collection` document are written inside a single **`session.withTransaction()`** call, guaranteeing both commit or both roll back (ACID atomicity). On standalone MongoDB (local dev without `--replSet`), the helper falls back to sequential execution automatically.

---

## Inventory Valuation and Cost of Sales (Perpetual Moving Average)

### Why Does the Simple Cumulative Average ($\Sigma amount \div \Sigma qty$) Fail?

If you calculate the average by dividing total historical purchase cost by total historical quantity:

- **Failure scenario**:
  1. You buy 5 devices at 5,000 EGP each, then sell all 5 (stock reaches zero).
  2. You then buy 5 new devices at 6,000 EGP each.
- **Wrong result with cumulative average**: gives 5,500 EGP average, showing current inventory value as 27,500 EGP instead of the true 30,000 EGP!
- Also: every new purchase would retroactively change the profit of past sales!

---

### The Approved Accounting Solution: Perpetual Chronological Replay

All product transactions are sorted in ascending chronological order (`date ASC, createdAt ASC`), then processed sequentially:

```ts
let quantity = 0;       // current quantity balance
let totalCost = 0;      // total cost of remaining current stock
let averageCost = 0;    // real-time unit average cost
let realizedProfit = 0; // total realized profit (replay-computed, changes with historical edits)
```

#### 1. On each purchase (`purchase`):
$$\text{quantity} \leftarrow \text{quantity} + \text{tx.quantity}$$
$$\text{totalCost} \leftarrow \text{totalCost} + \text{tx.amount}$$
$$\text{averageCost} \leftarrow \frac{\text{totalCost}}{\text{quantity}}$$

#### 2. On each cash or credit sale (`sale` / `credit_sale`):
- COGS is calculated based on the average cost at the time of that sale:
  $$\text{unitCost} = \text{averageCost}$$
  $$\text{COGS} = \text{tx.quantity} \times \text{unitCost}$$
  $$\text{profit} = \text{tx.amount} - \text{COGS}$$
  $$\text{realizedProfit} \leftarrow \text{realizedProfit} + \text{profit}$$
- The sold quantity and its cost are deducted from the inventory pool:
  $$\text{quantity} \leftarrow \text{quantity} - \text{tx.quantity}$$
  $$\text{totalCost} \leftarrow \text{totalCost} - \text{COGS}$$
- **If stock is fully depleted ($\text{quantity} = 0$)**:
  $$\text{totalCost} \leftarrow 0$$
  *(so past costs don't contaminate future purchases).*

---

### Practical Examples

#### Example 1: Stock Depletion and Restocking at New Prices (Solving Cost Contamination)
```
1. Purchase: 5 devices × 5,000 EGP = 25,000 EGP
   ← Qty: 5 | Total Cost: 25,000 | Unit Avg: 5,000 EGP

2. Sale: 5 devices at 7,000 EGP each = 35,000 EGP
   ← COGS = 5 × 5,000 = 25,000 EGP
   ← Sale Profit = 35,000 − 25,000 = +10,000 EGP (recorded in this transaction)
   ← **Note**: Profit is replay-computed; editing/adding historical purchases changes this retroactively
   ← Remaining Qty: 0 | Remaining Cost: 0 EGP

3. New Purchase: 5 devices × 6,000 EGP = 30,000 EGP
   ← Qty: 5 | Total Cost: 30,000 EGP
   ← Current Avg Cost: 6,000 EGP (no distortion!)
   ← Current Inventory Value: 30,000 EGP ✅
```

#### Example 2: Partial Sale with Changing Prices
```
1. First purchase:  5 devices × 5,000 EGP (5 units at avg 5,000)
2. Second purchase: 5 devices × 6,000 EGP (10 units total at avg 5,500 EGP)
3. Partial sale: 4 devices at 7,000 EGP each
   ← COGS = 4 × 5,500 = 22,000 EGP
   ← Sale Profit = 28,000 − 22,000 = +6,000 EGP
   ← Remaining stock: 6 devices worth 33,000 EGP (unit avg stays 5,500 EGP)
```

---

## Entities — 5 Pure Entities

### 1. Wallet

| Field    | Type                         | Description           |
|----------|------------------------------|-----------------------|
| `name`   | string                       | Wallet name           |
| `type`   | `cash` / `bank` / `digital`  | Cash / Bank / Digital |
| `status` | `active` / `archived`        | Active / Archived     |

**Notes:**
- Single currency only: Egyptian Pound (EGP).
- Balance is not stored; it's calculated dynamically from transactions.
- Examples: CIB bank, Vodafone Cash, home safe, petty cash.
- **Safe archiving rule**: A wallet can only be archived if its balance is exactly zero.
  - If balance ≠ 0 → request is rejected (`HTTP 422`) with the current balance returned.
  - The balance must first be transferred to another wallet (via `transfer`), then archived.
  - Reason: Total liquidity = Σ **active** wallets only — archiving a wallet with a balance hides real wealth.

---

### 2. Category

| Field  | Type   | Description                  |
|--------|--------|------------------------------|
| `name` | string | Category name (user-defined) |

**Notes:**
- Used for expenses, deposits, and income; users create them freely and they're saved for future use.

---

### 3. FinancePerson — Financial Contact (Customers & Debtors)

| Field   | Type   | Description      |
|---------|--------|------------------|
| `name`  | string | Name (required)  |
| `phone` | string | Phone (optional) |
| `notes` | string | Notes (optional) |

**Notes:**
- Balance is calculated dynamically:
  - **Positive**: they owe you (bought on credit or you lent them money).
  - **Negative**: you owe them (you borrowed money and haven't repaid yet).
- Separate from the general contacts table in the system.

---

### 4. Product — Asset / Inventory Item

| Field           | Type   | Description                                      |
|-----------------|--------|--------------------------------------------------|
| `name`          | string | Product or asset name                            |
| `purchasePrice` | number | Reference purchase price / default cost estimate |
| `notes`         | string | Notes (optional)                                 |

**Critical architectural notes:**
- **Real quantity and cost are NOT stored here**; `Product` only holds the asset definition and an initial reference cost.
- **Actual cost, inventory value, and profits** are calculated dynamically via Perpetual Moving Average from chronologically sorted ledger transactions.
- **Gold = a regular Product** (e.g., `name: "21K Gold"`, reference price per gram).
- **Opening balance**: if a product has an initial stock on entry, it's recorded automatically as an opening purchase transaction:
  - If a wallet is specified: its value is deducted from that wallet.
  - If no wallet is specified: recorded as a pre-existing asset with no impact on current wallet liquidity.
- Selling price is not stored in the model; the user sets it at transaction time.

---

### 5. Transaction — The Ledger Engine

| Field                  | Type            | Required                                             | Description                                            |
|------------------------|-----------------|------------------------------------------------------|--------------------------------------------------------|
| `date`                 | Date            | Required                                             | Transaction date and time                              |
| `amount`               | number          | Required ($> 0$)                                     | Total transaction amount (goods value)                 |
| `type`                 | TransactionType | Required                                             | Transaction type (15 types)                            |
| `walletId`             | ObjectId        | Required for most types (optional for `credit_sale`) | The wallet involved in the movement                    |
| `toWalletId`           | ObjectId?       | Required for `transfer` only                         | Destination wallet for transfers                       |
| `personId`             | ObjectId?       | Required for `credit_sale`, `lending`, `borrowing`, `collection`, `repayment`, `write_off`, and `sale_return` (credit) | The financial person (customer, lender, borrower)      |
| `productId`            | ObjectId?       | Required for `purchase`, `sale`, `credit_sale`, `sale_return`, `purchase_return` | The asset being bought or sold                         |
| `quantity`             | number?         | Required for `purchase`, `sale`, `credit_sale`, `sale_return`, `purchase_return` | Quantity (supports decimals for gold grams, etc.)      |
| `unitCost`             | number?         | Auto-calculated and stored for `sale`/`credit_sale` for display/audit only; replay computes actual COGS | Unit cost at time of sale (display/audit only)         |
| `refundAmount`         | number?         | Optional for `sale_return` only; actual cash refunded to customer (defaults to `amount` for cash sales, 0 for credit sales) | Cash refund amount (for partial refunds on credit sales with down payments) |
| `categoryId`           | ObjectId?       | Optional for `expense`, `deposit`, and `income`      | Expense, revenue, or income category                   |
| `relatedTransactionId` | ObjectId?       | Optional                                             | Link to original transaction (e.g. installment → credit sale) |
| `notes`                | string?         | Optional                                             | Transaction notes and details                          |

---

## Transaction Types Matrix and Financial Effects

| Type (`type`)  | Name                    | Wallet Effect                               | Product Effect                             | Person Effect                         |
|:---------------|:------------------------|:--------------------------------------------|:-------------------------------------------|:--------------------------------------|
| `deposit`      | External deposit        | $+amount$                                   | —                                          | —                                     |
| `withdrawal`   | Cash withdrawal         | $-amount$                                   | —                                          | —                                     |
| `income`       | Income (salary/revenue) | $+amount$                                   | —                                          | —                                     |
| `expense`      | Expense                 | $-amount$                                   | —                                          | —                                     |
| `transfer`     | Wallet transfer         | Source: $-amount$ / Destination: $+amount$  | —                                          | —                                     |
| `purchase`     | Asset purchase          | $-amount$ *(if wallet specified)*           | $+quantity$, cost added to cost pool       | —                                     |
| `sale`         | Cash sale               | $+amount$                                   | $-quantity$, COGS deducted, profit recorded | —                                     |
| `credit_sale`  | Credit/installment sale | **No change** ($0$)                         | $-quantity$, COGS deducted, profit recorded | $+amount$ (owes you full value)       |
| `collection`   | Payment collection      | $+amount$                                   | —                                          | $-amount$ (debt repaid)               |
| `lending`      | Lending money           | $-amount$                                   | —                                          | $+amount$ (owes you)                  |
| `borrowing`    | Borrowing money         | $+amount$                                   | —                                          | $-amount$ (you owe them)              |
| `repayment`    | Loan repayment          | $-amount$                                   | —                                          | $+amount$ (reduces your debt to them) |
| `sale_return`  | Sale return             | $-refundAmount$ (cash refunded to customer) | $+quantity$, COGS reversal, profit reduced | $-(amount - refundAmount)$ (debt reduced by non-refunded portion) |
| `purchase_return` | Purchase return      | $+amount$ (vendor refund received)          | $-quantity$, cost removed from pool        | —                                     |
| `write_off`    | Bad debt write-off      | **No change**                               | —                                          | $-amount$ (debt erased, recorded as loss) |

### Semantic Clarifications

**Income vs. External Deposits:**

- **`income`** — Business revenue, salary, freelance fees, service income. This is money **earned** through work or business operations (e.g., monthly salary deposited to bank, client payment for services, consulting fees). Always increases wallet balance; can be categorized by income type.
- **`deposit`** — Money entering from **outside sources** not related to earned income (e.g., gift received, found money, personal savings you're now registering into tracking). Does NOT include business income, salaries, or sales revenue — those have their own transaction types (`income`, `sale`, `collection`).

**Physical Cash vs. Direct Spending:**

- **`withdrawal`** — Money leaving **all tracked wallets** to become completely untracked. Use ONLY when cash exits the entire tracked system (e.g., giving cash to family member, spending pocket money on personal items you won't track individually).
- **`expense`** — Direct spending **from a wallet** on consumable goods or services (e.g., groceries, bills, fuel). The payment happens directly from the wallet (card, transfer, or cash payment).

**Critical Rules to Avoid Double Counting:**

1. **If your cash box is a tracked wallet:**
   - ✅ Bank → Cash box = `transfer` (NOT withdrawal)
   - ✅ Cash box → supplier = `expense` (direct payment from wallet)
   - ❌ NEVER use `withdrawal` from bank + `expense` from bank for the same money
   
2. **Use `withdrawal` ONLY when money leaves ALL tracking:**
   ```
   Example: You take 500 EGP from cash box for personal pocket money (untracked).
   → Record: withdrawal 500 from cashBox wallet
   → The 500 EGP is now completely outside the system
   → If you spend any of it later, DON'T record anything (it's already withdrawn)
   
   Alternative approach (recommended for better tracking):
   → Create a "Pocket Money" wallet and use transfer instead of withdrawal
   → Then you can track all spending from that wallet as normal expenses
   → Only use withdrawal when money truly exits tracking forever (gifts given away, donations)
   ```

3. **`income` vs. `deposit` vs. business revenue:**
   - `income` = earned money (salary, fees, service revenue) → **Always use this for work/business income**
   - `deposit` = personal/external money entering tracking (gift, found, personal savings) → **NOT for earned income**
   - Business product sales = `sale`, `collection` (already have specific types)

**Why keep `withdrawal` separate from `expense`?**

`withdrawal` tracks the boundary between tracked and untracked funds. This lets you:
- Know how much money left your tracking system completely
- Reconcile: if you withdrew 5,000 but accounts show 0 spent, you know 5,000 is in untracked holding

**Net Untracked Cash Flow** = $\Sigma \text{deposit} - \Sigma \text{withdrawal}$

This metric tells you the net amount of personal/external cash that has entered vs. exited your tracked system. **Does NOT include business revenue/expenses** — those are already tracked via their specific transaction types.

**Common Mistakes to Avoid:**

❌ **Double counting**: withdrawal 5,000 from bank + expense 3,000 from bank = 8,000 recorded but only 5,000 real  
✅ **Correct**: transfer 5,000 bank→cashBox, then expense 3,000 from cashBox

❌ **Salary as deposit**: Recording monthly salary as deposit  
✅ **Correct**: Salary is `income` (earned money), not deposit (external/gift money)

❌ **Service payment as deposit**: Client pays 10,000 EGP for consulting work, recorded as deposit  
✅ **Correct**: This is `income` (earned through work), not deposit

---

## Credit Sale Lifecycle (Credit Sale Workflow)

```
[Step 1: Credit Sale]
Total price: 13,000 EGP — Laptop (qty: 1)
  └─ Records: Transaction (type: "credit_sale", amount: 13000, quantity: 1, personId: X, productId: Y)
  Effect: Stock decreases (-1), COGS deducted and profit calculated,
          customer account debited (+13,000 EGP), wallets unchanged (0).

[Step 2: Down Payment — auto-linked if provided]
Down payment: 3,000 EGP to cash box
  └─ Records: Transaction (type: "collection", amount: 3000, walletId: cashBox, personId: X, relatedTransactionId: Step 1)
  Effect: Cash box increases (+3,000 EGP), customer debt decreases (-3,000 EGP) ──▶ net balance: 10,000 EGP.

[Step 3: Subsequent Installments]
Each installment: 1,000 EGP
  └─ Records: Transaction (type: "collection", amount: 1000, walletId: wallet, personId: X, relatedTransactionId: Step 1)
  Effect: Wallet increases (+1,000 EGP), customer debt decreases (-1,000 EGP) until fully cleared.
```

---

## Approved Math Formulas (Finance Calculator)

```
Wallet W balance:
  = Σ (income + deposit + borrowing + collection + sale + purchase_return + transfer_in)
  − Σ (withdrawal + expense + lending + purchase + repayment + transfer_out + sale_return.refundAmount)
  
  Note: sale_return uses refundAmount field (actual cash refunded to customer)
        - Cash sale return: refundAmount defaults to amount (full refund)
        - Credit sale return: refundAmount = cash already collected and being returned
  
  Note: income = earned money (salary, fees, business revenue)
        deposit = external money (gifts, found, personal savings entering tracking)

Product P quantity:
  = Σ (purchase + sale_return) − Σ (sale + credit_sale + purchase_return)

Inventory value, average cost, and profits:
  = Computed via Perpetual Chronological Replay of all product transactions sorted by date:
    - Purchase: increases quantity and total cost, updates average cost.
    - Sale / Credit Sale: computes unitCost = averageCost, stores in replay map, deducts COGS, records profit.
    - Sale Return: looks up original sale's COGS from replay map (not DB), adds quantity back,
                   restores cost using replay-computed unitCost (perfect reversal even after editing old purchases).
    - Purchase Return: removes quantity and cost using actual refund amount (amount ÷ quantity).
    - Stock depletion: resets cost pool to 0.
    
    Important: unitCost stored in DB is for display/audit only. Replay always recomputes COGS.

Person P debt balance:
  = Σ (lending + credit_sale) − Σ (collection + write_off + sale_return.debtReduction)
  
  Where: sale_return.debtReduction = (amount - refundAmount)
         - amount = total goods value
         - refundAmount = cash being returned (auto-calculated: max(0, amount − outstandingDebt),
                          capped at netCashCollected = totalCollected − alreadyRefundedByPriorReturns)
         - debtReduction = portion that cancels debt (not refunded as cash)
  
  Note: borrowing and repayment computed separately:
        iOweThem = Σ(borrowing) − Σ(repayment)
        Final = (they owe you) − (you owe them)
  
  [Positive = they owe you | Negative = you owe them]

Total liquidity:
  = Σ balances of all wallets with status: active

Net worth:
  = Liquidity + Total real-time inventory book value + Total receivables − Total payables
```

---

## Full Implemented Architecture

```
app/
  lib/
    mongodb.ts                          ← Safe singleton database connection
  features/
    finance/
      types.ts                          ← Backend interfaces (Mongoose Types)
      client-types.ts                   ← Frontend interfaces (client-safe, includes realizedProfit & averageCost)
      utils.ts                          ← Formatting, color, and display helpers
      services/
        finance-calculator.ts           ← Central calculation engine (Perpetual Moving Average Replay)
      models/
        Wallet.model.ts
        Category.model.ts
        FinancePerson.model.ts
        Product.model.ts
        Transaction.model.ts
        index.ts                        ← Unified model exports
      components/
        NewTransactionModal.tsx         ← Transaction entry form (supports credit sales and payments)
        AddWalletModal.tsx              ← Wallet creation form
        AddProductModal.tsx             ← Asset/gold definition with opening balances
        AddPersonModal.tsx              ← Financial contact form
  api/
    finance/
      summary/route.ts                  ← GET: liquidity, real-time inventory, debts, and net worth summary
      wallets/route.ts & [id]/route.ts  ← Full wallet CRUD with archiving
      transactions/route.ts & [id]/     ← Transaction recording with stock validation and down payments
      persons/route.ts & [id]/route.ts  ← Contact management with debt calculations
      products/route.ts & [id]/route.ts ← Product management with moving average and realized profits
      categories/route.ts & [id]/       ← Category management
  finance/
    page.tsx                            ← Full interactive Finance Module UI
```

---

## Temporal Integrity Validation

A point-in-time snapshot check ("is current stock enough?") is insufficient. Three cases break it:

1. **Deleting or editing an old purchase** — stock may go negative at a later sale point in history.
2. **Inserting a backdated sale** — stock may have been insufficient at that historical moment even if current stock is fine.
3. **Deleting an old credit_sale** — later collection or write_off transactions may exceed the new debt balance.

### Rule

After any **create**, **edit**, or **delete** of a transaction, replay all affected transactions chronologically and reject the operation if **the running balance dips below -ε (epsilon) at any point in time**.

**Epsilon tolerance (ε = 1×10⁻⁹)**: Prevents spurious rejections due to floating-point arithmetic precision errors, especially important for fractional quantities (e.g., gold grams: 0.1 + 0.2 = 0.30000000000000004).

This applies to:
- **Product quantity** — for any operation that touches `productId` (purchase, sale, credit_sale, sale_return, purchase_return).
- **Wallet balance** — for any operation that debits a wallet (withdrawal, expense, lending, purchase, repayment, transfer out, sale_return with `refundAmount > 0`).
- **Person debt balance** — for any operation affecting person receivables/payables (lending, credit_sale, collection, write_off, borrowing, repayment, sale_return with `personId`).

### Algorithm: `checkTemporalIntegrity(transactions)`

```ts
const EPS = 1e-9;  // Epsilon tolerance for floating-point comparison

// Sort all transactions for the entity chronologically (date ASC, createdAt ASC tiebreaker).
// Use immutable sort to avoid mutating original array.
// Walk through them accumulating a running balance.
// If balance < -EPS at any step → reject with the offending transaction's date and balance.

function checkTemporalIntegrity(
  transactions: { date: Date; createdAt?: Date; delta: number }[]
): { valid: boolean; violationDate?: Date; balanceAtViolation?: number } {
  const sorted = [...transactions].sort((a, b) => {
    const dateDiff = a.date.getTime() - b.date.getTime();
    if (dateDiff !== 0) return dateDiff;
    // Tiebreaker: use createdAt if available
    if (a.createdAt && b.createdAt) {
      return a.createdAt.getTime() - b.createdAt.getTime();
    }
    return 0;
  });

  let balance = 0;
  for (const tx of sorted) {
    balance += tx.delta;
    if (balance < -EPS) {
      return { valid: false, violationDate: tx.date, balanceAtViolation: balance };
    }
  }
  return { valid: true };
}
```

### How Each Operation Uses This

| Operation | What to check before committing |
|:---|:---|
| `POST /transactions` (new transaction) | Replay all affected transactions **including the new one** inserted at its `date`. Reject if quantity, wallet balance, or person balance < -ε anywhere. |
| `DELETE /transactions/[id]` | Replay all remaining transactions **excluding the deleted one**. Reject if any balance < -ε anywhere. |
| `PATCH /transactions/[id]` (edit) | Replay all transactions with the target replaced by the edited version. Reject if any balance < -ε anywhere. |

### Implementation Location

Three async functions in `finance-calculator.ts`:

```ts
// Returns null if valid, or an error description if the timeline is violated.
checkProductTemporalIntegrity(productId, options?: { exclude?: ObjectId; inject?: TxRow }): Promise<string | null>
checkWalletTemporalIntegrity(walletId,  options?: { exclude?: ObjectId; inject?: TxRow }): Promise<string | null>
checkPersonTemporalIntegrity(personId,  options?: { exclude?: ObjectId; inject?: TxRow }): Promise<string | null>
```

All three functions:
- Fetch all relevant transactions from the DB sorted by `date ASC, createdAt ASC`
- Optionally exclude one (for delete/edit) or inject a new one (for create/edit)
- Use immutable sort with createdAt tiebreaker after injection
- Replay chronologically with epsilon tolerance (EPS = 1e-9)
- Return a human-readable error string if balance < -EPS at any point, null otherwise

**Key implementation details:**
1. **Date comparison**: Use `.getTime()` on Date objects (TypeScript strict mode requirement)
2. **Immutable sort**: Use `[...txs].sort()` to avoid mutating the original array
3. **createdAt tiebreaker**: When transactions share the same date, use `createdAt` for deterministic ordering
4. **Epsilon comparison**: Use `balance < -EPS` instead of `balance < 0` for robust floating-point arithmetic

**Person balance validation** tracks two separate sub-balances:
- `theyOweMe` = Σ(lending + credit_sale) − Σ(collection + write_off + sale_return.debtReduction)
- `iOweThem` = Σ(borrowing) − Σ(repayment)

Both sub-balances are validated to never go below -ε, preventing over-collection and over-repayment.

**Transfer validation** checks both source and destination wallets to ensure neither goes negative at any historical point, even with backdated transfers.

---

## Transaction Integrity and Referential Constraints

### Linked Transactions (relatedTransactionId)

Several transaction types create parent-child relationships via `relatedTransactionId`:

| Parent Type | Child Types | Purpose |
|-------------|-------------|---------|
| `sale` / `credit_sale` | `sale_return` | Return goods from a sale |
| `credit_sale` | `collection` | Installment payments for credit sale |
| `lending` | `collection` | Debt repayment from borrower |
| `borrowing` | `repayment` | Loan repayment to lender |
| `purchase` | `purchase_return` | Return goods to supplier |

### Protection Rules

**A transaction with dependent children CANNOT be deleted** until all children are removed first. This prevents orphaned transactions and maintains data integrity.

**Editing is restricted to safe fields only** (`notes`, `categoryId`). All financial fields (`amount`, `quantity`, `date`, `productId`, `personId`, `walletId`, `relatedTransactionId`, `unitCost`, `refundAmount`, `type`) are immutable after creation. To correct a financial error: delete the transaction (and its children first if any) and re-create it.

Example:
```
1. credit_sale: 13,000 EGP (ID: sale_123)
2. collection: 5,000 EGP (relatedTransactionId: sale_123)
3. sale_return: 13,000 EGP (relatedTransactionId: sale_123)

→ Attempting to delete sale_123 → REJECTED
Error: "لا يمكن حذف هذه المعاملة لأنها مرتبطة بمعاملات أخرى: تحصيل (1)، مرتجع بيع (1)"

→ Must delete children first: delete collection & sale_return, then delete sale_123
```

### Cumulative Return Validation

**Multiple partial returns are allowed**, but the total returned quantity cannot exceed the original sale quantity:

```
1. sale: 10 units at 1,500 EGP each
2. sale_return #1: 3 units → Accepted (7 remaining)
3. sale_return #2: 4 units → Accepted (3 remaining)
4. sale_return #3: 5 units → REJECTED (only 3 remaining)

Validation: Σ(returned quantities) ≤ original quantity
```

### Temporal Ordering (Date Constraints)

**Return date must be ≥ original sale date** to ensure the replay can find the COGS:

```
✅ Valid:
   sale date: 2024-10-01
   return date: 2024-10-15 (or any date ≥ 2024-10-01)

❌ Invalid:
   sale date: 2024-10-01
   return date: 2024-09-25 (before sale date)
   
Error: "تاريخ المرتجع يجب أن يكون بعد أو يساوي تاريخ البيعة الأصلية"
```

**Why this matters:** The replay processes transactions chronologically. If a return appears before its sale in the timeline, the replay won't find the sale's COGS to reverse, breaking the calculation.

---

## Returns and Write-Offs

### COGS Reversal Strategy: Replay-Computed COGS (Single Source of Truth)

**The Core Problem:**

Storing `unitCost` at sale time creates a dual-source problem:
- If you edit an old purchase (change its cost), the replay recalculates `averageCost` for all subsequent sales
- But the stored `unitCost` in sale documents remains stale (old value)
- On return, using the stale stored value breaks perfect reversibility

**Problem scenario:**
```
1. Purchase: 10 units × 1,000 = 10,000 EGP  → avgCost = 1,000
2. Sale: 5 units × 1,500 = 7,500 EGP        → COGS = 5,000, profit = +2,500
   (unitCost = 1,000 stored in DB)
3. Edit purchase #1: 10 units × 1,200 = 12,000 EGP
   → Replay recalculates: avgCost = 1,200 for sale #2
   → But stored unitCost in sale #2 document still = 1,000 ❌
4. Return sale #2: uses stored unitCost = 1,000
   → Restores COGS = 5,000
   → But replay sees COGS should be 6,000 (5 × 1,200)
   → Perfect reversibility broken ❌
```

**The Solution: Replay is the Single Source of Truth**

`unitCost` is **stored for display/audit only**, but **COGS is always computed by replay**:

1. **At sale time** (`sale` / `credit_sale`): Calculate and store `unitCost = averageCost` for display/audit
2. **At replay time**: Build a map of `saleId → computedCOGS` for all sales during the chronological pass
3. **At sale return** (`sale_return`): Look up the original sale's COGS from the **replay-computed map** (not from DB)
4. **At purchase return** (`purchase_return`): Use actual refund `amount ÷ quantity` to prevent phantom gains/losses

**Implementation:**

```typescript
function replayProductTransactions(transactions) {
  let quantity = 0, totalCost = 0, averageCost = 0, realizedProfit = 0;
  const salesCOGS = new Map<string, { unitCost: number; cogs: number }>(); // replay-computed

  for (const tx of transactions) {
    if (tx.type === "purchase") {
      quantity += tx.quantity;
      totalCost += tx.amount;
      averageCost = totalCost / quantity;
    }
    else if (tx.type === "sale" || tx.type === "credit_sale") {
      const unitCost = averageCost; // computed now
      const cogs = tx.quantity × unitCost;
      salesCOGS.set(tx._id.toString(), { unitCost, cogs }); // store in replay map
      
      quantity -= tx.quantity;
      totalCost -= cogs;
      realizedProfit += (tx.amount - cogs);
      if (quantity > 0) averageCost = totalCost / quantity;
    }
    else if (tx.type === "sale_return") {
      // Look up COGS from replay map (not DB!)
      const originalSale = salesCOGS.get(tx.relatedTransactionId.toString());
      if (!originalSale) throw new Error("Original sale not found in replay");
      
      const returnUnitCost = originalSale.unitCost; // from replay, always correct
      const returnCogs = tx.quantity × returnUnitCost;
      
      quantity += tx.quantity;
      totalCost += returnCogs;
      realizedProfit -= (tx.amount - returnCogs); // perfect reversal
      if (quantity > 0) averageCost = totalCost / quantity;
    }
  }
  
  return { quantity, averageCost, inventoryValue: totalCost, realizedProfit };
}
```

**Guarantees:**
- ✅ **Perfect Reversibility**: Editing old purchases recalculates COGS for all affected sales + returns
- ✅ **Single Source of Truth**: Replay computes everything; DB `unitCost` is display-only
- ✅ **Conservation of Value**: Net worth cannot change without recorded transactions
- ✅ **Audit Trail**: Stored `unitCost` shows what was computed at recording time
- ✅ **Temporal Integrity**: Chronological replay always produces identical, consistent results

---

### Sale Return (`sale_return`)

Reverses a previous cash or credit sale. **Must be linked to the original sale** via `relatedTransactionId`.

**Key Innovation: `refundAmount` field**

The `refundAmount` field solves the partial payment problem:
- **`amount`**: Total value of returned goods (for inventory/COGS calculation)
- **`refundAmount`**: Actual cash paid back to customer (for wallet calculation)

This separation allows proper handling of credit sales with partial payments.

---

#### A. Cash Sale Return (Original = `sale`)

```typescript
Required fields:
  relatedTransactionId: original sale ID
  walletId: wallet to pay refund from
  amount: total goods value
  refundAmount: defaults to amount (full cash refund)

Effect:
  Wallet:  -refundAmount (cash refunded)
  Product: +quantity (inventory restored)
  COGS:    reversed (from replay-computed map)
  Person:  no effect
```

**Example:**
```
1. sale: 5 units × 1,500 = 7,500 EGP (cash)
2. sale_return: amount=7,500, refundAmount=7,500 (defaults to amount)
   → Wallet:  -7,500 (cash out)
   → Product: +5 units
   → Profit:  reversed
```

---

#### B. Credit Sale Return (Original = `credit_sale`)

**Case 1: No payments yet (full debt cancellation)**
```typescript
Required fields:
  relatedTransactionId: original credit_sale ID
  personId: customer who bought on credit
  amount: total goods value
  refundAmount: auto-calculated → 0 (outstanding debt ≥ amount, no surplus to refund)

Effect:
  Wallet:  no change (0)
  Product: +quantity (inventory restored)
  Person:  -(amount - 0) = -amount (debt fully cancelled)
  COGS:    reversed
```

**Example:**
```
1. credit_sale: 13,000 EGP → person balance: +13,000
2. sale_return: amount=13,000
   → outstandingDebt = 13,000 − 0 collected = 13,000
   → refundAmount = max(0, 13,000 − 13,000) = 0  (auto)
   → Wallet:  no change
   → Person:  -13,000 (debt cancelled)
   → Person balance: 0 ✅
```

---

**Case 2: Partial payment made — full return of goods**
```typescript
Required fields:
  relatedTransactionId: original credit_sale ID
  personId: customer (must match original)
  amount: total goods value
  refundAmount: auto-calculated → max(0, amount − outstandingDebt)

Effect:
  Wallet:  -refundAmount (return cash customer paid)
  Product: +quantity (inventory restored)
  Person:  -(amount - refundAmount) (cancel remaining debt)
  COGS:    reversed
```

**Example:**
```
1. credit_sale: 13,000 EGP           → person balance: +13,000 (they owe you)
2. collection:   5,000 EGP           → person balance:  +8,000 (partial payment)
3. sale_return: amount=13,000
   → outstandingDebt = 13,000 − 5,000 = 8,000
   → refundAmount = max(0, 13,000 − 8,000) = 5,000  (auto)
   → Wallet:  -5,000 (return the cash they paid)
   → Person:  -(13,000 - 5,000) = -8,000 (cancel the remaining debt)
   → Person final balance: +8,000 - 8,000 = 0 ✅

Calculation breakdown:
  - Customer owed:        +13,000
  - Customer paid:         -5,000
  - Balance before return: +8,000
  - Refund cash:          (wallet: -5,000)
  - Cancel debt:          (person: -8,000)
  - Final balance:         0 ✅
```

---

**Case 3: Multiple partial returns (cumulative tracking)**
```typescript
// The system tracks cumulative refunds and debt cancellations across all
// previous sale_return transactions linked to the same credit_sale.

alreadyRefunded        = Σ(previousReturn.refundAmount)
previousDebtCancel     = Σ(previousReturn.amount − previousReturn.refundAmount)
netCashCollected       = totalCollected − alreadyRefunded
outstandingDebt        = originalAmount − totalCollected − previousDebtCancel
refundAmount (default) = max(0, amount − outstandingDebt)
                         capped at netCashCollected
```

**Example:**
```
1. credit_sale: 13,000 EGP            → person balance: +13,000
2. collection:   5,000 EGP            → person balance:  +8,000
3. sale_return #1: amount=6,000        (partial return of goods)
   → outstandingDebt = 13,000 − 5,000 − 0 = 8,000
   → refundAmount = max(0, 6,000 − 8,000) = 0  (debt > return value → no cash out)
   → Person: -(6,000 - 0) = -6,000 → balance: +2,000
4. sale_return #2: amount=7,000        (remaining goods returned)
   → alreadyRefunded     = 0
   → previousDebtCancel  = (6,000 − 0) = 6,000
   → netCashCollected    = 5,000 − 0 = 5,000
   → outstandingDebt     = 13,000 − 5,000 − 6,000 = 2,000
   → refundAmount = max(0, 7,000 − 2,000) = 5,000  (capped at netCashCollected=5,000)
   → Wallet: -5,000 | Person: -(7,000 − 5,000) = -2,000 → balance: +2,000 - 2,000 = 0 ✅
```

---

**Validations:**
1. `relatedTransactionId` must point to an existing `sale` or `credit_sale`
2. `productId` must match the original sale
3. Returned `quantity` ≤ (original quantity − sum of all previous returns) **[CUMULATIVE CHECK]**
4. Return `date` ≥ original sale date (temporal ordering required for replay to find COGS)
5. If original was `sale`:
   - `walletId` required
   - `refundAmount` defaults to `amount` (full cash refund)
   - `personId` must be absent
6. If original was `credit_sale`:
   - `personId` required and must match original
   - `refundAmount` auto-calculated: `max(0, amount − outstandingDebt)`, capped at `netCashCollected`
   - `walletId` required only if `refundAmount > 0`
7. `refundAmount` ≤ `netCashCollected` **[CUMULATIVE CHECK]**
   - `netCashCollected = totalCollected − alreadyRefunded` (by prior returns on this sale)
   - Cannot refund more cash than is currently held from this sale

---

**COGS Reversal (from replay-computed map):**
```
During replay:
  1. Build salesCOGS map for all sales: { saleId → { unitCost, cogs } }
  2. On sale_return: look up original sale's COGS from replay map (not DB)
  3. Use replay-computed unitCost for perfect reversal

Effect on inventory pool:
  quantity    ← quantity + tx.quantity
  totalCost   ← totalCost + (tx.quantity × replayComputedUnitCost)
  averageCost ← totalCost / quantity  (recalculated)

Effect on realizedProfit:
  ← realizedProfit − (tx.amount − replayComputedCOGS)
  (reverses the EXACT profit computed by replay)
```

---

**Reversibility Example:**
```
1. Purchase: 10 × 1,000 = 10,000 EGP
2. Sale: 5 × 1,500 = 7,500 EGP
   → Replay computes: unitCost=1,000, COGS=5,000, profit=+2,500
3. Edit purchase #1: 10 × 1,200 = 12,000 EGP
   → Replay recalculates: unitCost=1,200, COGS=6,000, profit=+1,500
4. Return sale #2: uses replay-computed unitCost=1,200 (not stale DB value)
   → Restores COGS = 6,000
   → Profit reversal = −1,500
   → Net profit = 0 ✅ (perfect reversal even after editing old purchase)
```

---

### Purchase Return (`purchase_return`)

Reverses a previous purchase. Units and their cost are removed from the pool.

**Uses actual refund amount** to determine cost removal, preventing net worth changes without recorded profit/loss.

```
Cost removal unit cost:
  = amount ÷ quantity  (actual refunded unit cost)

Effect on inventory pool:
  quantity    ← quantity − tx.quantity
  totalCost   ← totalCost − amount (exact refund amount)
  averageCost ← recalculated (or reset to 0 if stock depleted — EPS guard)

Wallet: +amount (vendor refund received)
```

**Why use actual refund amount?**

If vendor refunds 5,000 EGP for 5 units but current average cost is 1,200/unit:
- ❌ Removing 5 × 1,200 = 6,000 creates a phantom 1,000 EGP loss
- ✅ Removing exactly 5,000 preserves net worth (no profit/loss recorded unless sale happens)

**Current constraints (intentionally simpler than `sale_return`):**
- `relatedTransactionId` linking to the original purchase is **optional** (no referential enforcement)
- No cumulative quantity check against the original purchase
- No date ordering requirement relative to the original purchase
- Temporal integrity still applies: product quantity cannot go negative at any historical point

> These constraints are simpler by design — purchase returns from suppliers are less common and less complex than customer sale returns. Tighter constraints can be added later if needed.

---

### Bad Debt Write-Off (`write_off`)

Erases an irrecoverable debt from a person's balance without moving any cash.
Treated as a realized loss in the accounting records.

```
Person balance: −amount  (debt reduced / eliminated)
Wallet:          no effect
Product:         no effect
```

**Over-collection guard**: `collection` and `write_off` amounts are validated against
the current person debt at the time of recording. The system rejects any amount
that would exceed the outstanding balance — excess must be recorded separately as
a `borrowing` transaction.

---

---

## Known Limitations & Production Considerations

> **TL;DR**: The current design intentionally uses `Number` type (not `Decimal128`). Transaction amounts are in whole piasters; decimal quantities (gold grams, etc.) are already live and handled by a round-at-persistence rule. Migration to Decimal128 is deferred until sub-piaster *amounts* appear or scale exceeds 10M EGP. Multi-tenancy (`userId`) and production-grade atomic transactions are **deferred** until needed.

---

### 1. Floating-Point Precision (Number Type)

**Current State:**
- All amounts and quantities use JavaScript `number` (IEEE 754 double-precision floating-point)
- Mongoose schema: `type: Number`

**Design Decision:**
This is an **intentional choice** for this small-scale financial application, not an oversight. The current implementation uses standard `number` type because:

✅ **Sufficient for current scale:**
- Target: personal/small business finance (< 1 million EGP transactions)
- IEEE 754 double precision is safe up to ~15 significant digits
- 999,999,999.99 EGP = well within safe range (11 digits)

✅ **Simple integer currency (no fractional piasters in amounts):**
- Egyptian Pound = 100 piasters (قرش)
- Transaction amounts are entered in whole piasters (no sub-piaster inputs)
- Quantities support decimals (gold grams, etc.) — see rounding rule below
- No exotic decimal requirements (unlike crypto: 0.00000001 BTC)

✅ **Performance & simplicity:**
- Native arithmetic: `a + b`, `a * b` (fast, readable)
- No conversion overhead
- TypeScript types match naturally

✅ **Mitigations in place:**
- Epsilon tolerance (`EPS = 1e-9`) in validation prevents false rejections
- Temporal integrity replay catches accumulated drift
- Round to 2 decimal places in UI layer

**Rounding rule:**
- **Quantities** (gold grams, units, etc.) are rounded to **3 decimal places** at the point of persistence (stored `quantity`). This supports sub-gram gold weights (e.g., 1.234g) without accumulating drift across many transactions.
- **COGS values** (averageCost, unitCost, realizedProfit) are kept at full `number` precision during replay. The result is rounded to **2 decimal places** only at the point of persistence (stored `unitCost`) and display. This means:
- `5500 ÷ 3 = 1833.3333…` stays unrounded inside replay, ensuring no drift accumulates across many transactions.
- The stored `unitCost` on a sale document (display/audit only) is rounded to 2dp: `1833.33`.
- The authoritative COGS is always the replay result, never the stored rounded value.

**When Decimal128 becomes necessary:**

🔄 **Trigger conditions for migration:**
1. **Scale growth**: Transaction amounts > 10 million EGP (approaching 15-digit limit)
2. **Sub-piaster amounts**: Support for currencies or assets priced below 1 piaster
   - Crypto: 8+ decimal places (0.00000001 BTC)
   - Foreign exchange with micro-pip precision
3. **Regulatory requirement**: External audit demands exact decimal representation with no floating-point ambiguity
4. **Accumulated drift**: Epsilon violations detected in production logs despite the rounding rule above

**Migration path when needed:**

**Phase 1: Monitoring & Decision** (before any changes)
```typescript
// Add monitoring to production logs
function checkPrecisionHealth() {
  const largeAmounts = await Transaction.countDocuments({ 
    amount: { $gt: 10_000_000 }  // > 10M EGP
  });
  
  if (largeAmounts > 100) {
    logger.warn("Approaching precision limits - consider Decimal128");
  }
}
```

**Phase 2: Choose Strategy Based on Need**

**Option A: Decimal128** (when fractional units needed)
```typescript
// Mongoose schema
amount: { type: mongoose.Types.Decimal128, required: true }

// Usage
const amount = mongoose.Types.Decimal128.fromString("123.45");
const amountNumber = parseFloat(amount.toString());
```
- ✅ Exact decimal representation (34 significant digits)
- ✅ Handles sub-piaster and micro-unit amounts (crypto, FX)
- ❌ Complex migration requiring arithmetic rewrite (`+` → `.plus()`, etc.)
- ❌ Noticeably slower calculations
- ❌ No native TypeScript type; requires wrapper conversions

**Option B: Integer Piasters** (when only EGP scaling needed)
```typescript
// Store in piasters: 1 EGP = 100 piasters
amount: { type: Number, required: true } // integer only

// UI converts
const egp = piasters / 100;
const piasters = Math.round(egp * 100);
```
- ✅ Perfect precision for EGP (no fractional piasters in amounts)
- ✅ Simple migration (UI layer conversion only)
- ✅ Same performance (integer arithmetic)
- ❌ UI layer conversion needed everywhere
- ❌ Cannot represent fractional-unit assets (crypto, FX)

**Phase 3: Execution** (see detailed migration guide below)
1. Add new `Decimal128` fields alongside existing `number` fields
2. Dual-write during transition period
3. Migrate historical data with precision validation
4. Switch reads to new fields
5. Drop old fields after validation

**Summary:**
- **Current choice**: `Number` type is intentional and appropriate for current scale
- **Not a limitation**: It's a pragmatic design decision for small-scale finance
- **Future-proof**: Clear migration path exists when/if scale or requirements change
- **Monitor**: Production logs will signal when migration becomes necessary

**Quick Comparison:**

| Requirement | Number (current) | Decimal128 | Integer Piasters |
|-------------|------------------|------------|------------------|
| **EGP amounts < 10M** | ✅ Sufficient | ⚠️ Overkill | ✅ Perfect |
| **Decimal quantities (gold grams)** | ✅ Already in use | ✅ Exact | ❌ Cannot do |
| **Sub-piaster amounts (crypto/FX)** | ⚠️ Works with epsilon | ✅ Exact | ❌ Cannot do |
| **COGS from non-integer division** | ✅ Full precision, rounded at persistence | ✅ Exact | ✅ Full precision |
| **Migration effort** | N/A | Large | Small |
| **Code complexity** | ✅ Simple | ❌ Complex | ✅ Simple |

**Decision**: Stay with `Number`. Decimal quantities for gold are already live and handled correctly by the rounding rule. Migration to Decimal128 is only warranted if sub-piaster *amounts* appear or if scale exceeds 10M EGP regularly.

---

### 2. Missing Multi-Tenancy (No userId)

**Current State:**
- All entities (Wallet, Product, Person, Transaction, Category) have NO `userId` or `tenantId` field
- **Single-user assumption**: App is designed as a personal life management tool

**Design Decision:**

This is an **intentional choice** for the current use case, not an oversight.

✅ **Valid for personal use:**
- Target user: Individual managing their own finances
- Deployment: Single device or personal cloud account
- No need for user isolation (you own all the data)
- Simpler schema and queries

✅ **Appropriate for:**
- Mobile PWA installed on personal phone
- Desktop app for personal computer
- Self-hosted instance (one person per deployment)
- Family device (everyone shares same financial view)

❌ **Becomes problematic when:**
- Multiple people need separate accounts in same database
- SaaS offering (many customers sharing infrastructure)
- Business with multiple employees/departments
- Data privacy regulations require user-level isolation

**When Multi-Tenancy becomes necessary:**

🔄 **Trigger conditions for adding userId:**

1. **Business pivot**: Transitioning from personal tool → SaaS product
2. **Family sharing**: Multiple family members need separate finance tracking
3. **Freelancer mode**: Separating personal vs business finances
4. **Regulatory requirement**: Data isolation mandated by law (GDPR, etc.)
5. **Scale**: Supporting > 1 user on same database instance

**Impact Assessment:**

**Add `userId` to all entities:**
```typescript
// All schemas
userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }

// Compound indexes for query performance
{ userId: 1, date: -1 }  // for Transaction queries
{ userId: 1, name: 1 }   // for entity lookups
```

**Query filter pattern:**
```typescript
// Always scope queries by userId
const transactions = await Transaction.find({ 
  userId: req.user.id,  // from authentication middleware
  productId,
  type: { $in: ['sale', 'purchase'] }
});
```

**Migration considerations:**
- Existing data needs `userId` backfill (assign to default admin user)
- All API routes need authentication middleware
- All queries need userId filter
- Temporal integrity checks need userId scoping

**Summary:**
- **Current choice**: No userId is intentional for personal use case
- **Not a limitation**: Single-user architecture is simpler and sufficient
- **Alternatives exist**: Multi-database or per-user deployment (no refactoring needed)
- **Only migrate if**: Pivoting to multi-user SaaS product

**Decision Table:**

| Scenario | Recommended Architecture | userId needed? |
|----------|-------------------------|----------------|
| **Personal PWA on phone** | Single database | ❌ No |
| **Self-hosted (Docker)** | Single database | ❌ No |
| **Family (shared device)** | Single database (shared view) | ❌ No |
| **Family (separate accounts)** | Multi-database (one per user) | ❌ No |
| **Freelancer (personal vs business)** | Multi-database (two instances) | ❌ No |
| **SaaS (100+ customers)** | Shared database | ✅ **Yes** |

**Conclusion**: Stay without userId until SaaS pivot. Use deployment-level isolation instead of database-level.

---

### 3. Atomic Transaction Fallback (Development vs Production)

**Current Implementation** (`lib/mongodb.ts`):
```typescript
export async function withTransactionSafe<T>(
  fn: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const session = await conn.connection.startSession();
  try {
    let result: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result!;
  } catch (err) {
    const isStandaloneError =
      err.code === 20 ||
      err.message?.includes("Transaction numbers are only allowed on a replica set");
    if (isStandaloneError) {
      // Replica Set not available — fall back to non-transactional execution
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession(); // always released
  }
}
```

**Key implementation notes:**
- `session.endSession()` is called in `finally` — session is always released regardless of success or failure
- Fallback to sequential execution on standalone MongoDB (code 20) — for local dev without `--replSet`
- Production deployments (Atlas or Replica Set) get full ACID atomicity

**Risk Analysis:**

| Scenario | Standalone (dev) | Replica Set (prod) |
|----------|------------------|-------------------|
| `credit_sale` + down payment | ⚠️ **NOT atomic** (both may commit, or first succeeds + second fails) | ✅ Atomic |
| Network failure mid-write | ⚠️ Partial commit | ✅ All-or-nothing |
| Concurrent conflicting ops | ⚠️ Race conditions | ✅ Isolated |

**Deployment Checklist:**
- [ ] MongoDB configured as replica set (minimum 3 nodes)
- [ ] OR use MongoDB Atlas (transactions enabled by default)
- [ ] Verify `session.withTransaction()` works (integration test)
- [ ] Monitor for transaction failures in logs

---

## Completion Status


- [x] Mongoose Schemas with Single Source of Truth principle
- [x] Product abstraction — quantities fully derived from purchase/sale movements
- [x] Perpetual Moving Average via Chronological Replay
- [x] COGS always replay-computed (single source of truth); stored `unitCost` on sale documents is display/audit only and never used in calculations
- [x] Realized profit is replay-computed (editing historical purchases changes profit retroactively via averageCost recalculation)
- [x] Cost pool reset to zero on stock depletion to prevent cost contamination on future purchases
- [x] `Product.purchasePrice` treated as a reference/default value for the UI only
- [x] `credit_sale` type added and separated from cash `sale`
- [x] Down payments and installments as linked atomic transactions (`collection` with `relatedTransactionId`)
- [x] High-performance central calculation engine (`finance-calculator.ts`)
- [x] Stock availability check before completing any cash or credit sale
- [x] Finance Dashboard UI built with full support for all transaction types and modals
- [x] Full TypeScript type check: 0 errors
- [x] Temporal integrity validation — product quantity replay check on create / edit / delete
- [x] Temporal integrity validation — wallet balance replay check on create / edit / delete
- [x] Atomic `credit_sale` + down-payment `collection` via `session.withTransaction()` (falls back on standalone MongoDB)
- [x] `sale_return` and `purchase_return` transaction types with COGS reversal via Perpetual Moving Average replay
- [x] `refundAmount` field for `sale_return` — auto-calculated as `max(0, amount − outstandingDebt)`, capped at `netCashCollected` (cumulative across prior returns on same sale); user can override within that cap
- [x] Replay-computed COGS (single source of truth) — perfect reversibility even after editing old purchases
- [x] `write_off` transaction type — erases irrecoverable debt, no wallet effect
- [x] `income` transaction type — earned money (salary, fees, business revenue), distinct from `deposit` (external gifts/found money)
- [x] Over-collection guard — `collection` / `write_off` capped at current person debt balance
- [x] Transaction integrity constraints:
  - Cumulative return quantity validation (multiple partial returns)
  - Cumulative refund cap: `refundAmount` ≤ `netCashCollected` across all returns on the same sale
  - Temporal ordering: return date ≥ sale date (ensures replay can find COGS)
  - Referential integrity: prevent delete/edit of transactions with dependent children
- [x] `validateSaleReturn` called on POST only — structural fields are immutable after creation, so PATCH no longer needs re-validation
- [x] Financial fields immutable after creation: delete + re-create required to correct errors; `notes` and `categoryId` editable via PATCH
- [x] `refundAmount` persisted to DB in POST handler (written explicitly to `txPayload`)
- [x] Quantity rounded to 3 decimal places at persistence (supports gold grams and similar fractional units)
- [x] Stock depletion resets `quantity`, `totalCost`, and `averageCost` to 0 using EPS guard (`quantity > 1e-9`) across all replay branches (sale, credit_sale, sale_return, purchase_return, purchase)
- [x] `categoryId` applicable to `expense`, `deposit`, and `income` (not just expense/deposit)
- [x] Semantic clarification for `withdrawal`, `deposit`, `income`, and `expense` to distinguish physical cash flow from earned income from direct spending

**Note**: UI for `sale_return` and `purchase_return` in `NewTransactionModal.tsx` requires additional UX work:
- Search/select original sale transaction
- Display original sale details (product, quantity, customer)
- Auto-calculate and display refundAmount based on collections made
- Validate returned quantity against original
- Current implementation handles backend logic correctly; frontend UI can be enhanced in future iterations.
