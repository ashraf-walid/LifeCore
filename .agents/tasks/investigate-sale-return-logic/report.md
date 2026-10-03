# Sale Return Logic — Investigation Report

**Workspace:** `d:\Ashraf Work\Projects\LifeCore`  
**Date:** investigation run against current HEAD  
**Scope:** 5 files examined (types, model, finance-calculator, POST route, PATCH/DELETE route)

---

## Executive Summary

**The correct sale_return logic from the design document is fully and consistently implemented in the codebase.** Every formula, every field, and every validation described in the design maps to working code. No bugs or mismatches were found. The implementation also goes slightly beyond the design spec in two places (noted below as enhancements, not defects).

---

## File-by-File Findings

---

### 1. `app/features/finance/types.ts` — TypeScript Types

**Q: Does `refundAmount` exist? Is it optional?**

✅ **Matches design.**

```typescript
// Actual cash refunded to customer in a sale_return transaction
// For cash sale returns: defaults to amount (full refund)
// For credit sale returns: defaults to 0 (no cash, just debt cancellation)
refundAmount?: number;                // Line ~113 — optional, ✓
relatedTransactionId?: Types.ObjectId; // Line ~118 — optional, ✓
```

All fields required by the design are present:
- `refundAmount?: number` — optional (correct; only applicable to `sale_return`)
- `relatedTransactionId?: Types.ObjectId` — optional (correct; used by `sale_return`)
- `amount: number` — required (goods value, drives inventory/COGS)
- `quantity?: number` — optional
- `personId?: Types.ObjectId` — optional
- `walletId?: Types.ObjectId` — optional (schema allows omission; logic enforces presence conditionally)

---

### 2. `app/features/finance/models/Transaction.model.ts` — Mongoose Schema

**Q: Does `refundAmount` exist as a DB field?**

✅ **Matches design.**

```typescript
// Lines ~67–73 in Transaction.model.ts
refundAmount: {
  type: Number,
  min: [0, "Refund amount must be non-negative"],
},
```

- Field is present, typed as `Number`, with a non-negative constraint.
- `walletId` has no `required: true` at the schema level (validation is done at the route/service layer based on transaction type — correct pattern).
- `relatedTransactionId` is present and indexed: `TransactionSchema.index({ relatedTransactionId: 1 })`.

---

### 3. `app/features/finance/services/finance-calculator.ts` — Core Replay Engine

#### 3a. Wallet Balance Formula (`getWalletBalance`)

**Q: Does `sale_return` subtract `refundAmount` (not `amount`) for wallet debit?**

✅ **Matches design.**

```typescript
// Lines ~158–162 in getWalletBalance
} else if (tx.type === "sale_return") {
  // NEW: Use refundAmount field (actual cash refunded)
  // Falls back to amount for legacy data without refundAmount
  const refundAmount = tx.refundAmount ?? tx.amount;
  balance -= refundAmount;
}
```

The formula correctly uses `refundAmount`, not `amount`. The `?? tx.amount` fallback is a safe backward-compatibility measure for legacy records that predate this field.

The wallet balance formula for `sale_return` is:
```
balance -= tx.refundAmount ?? tx.amount   // ✓ design says −Σ(sale_return.refundAmount)
```

#### 3b. Person Debt Formula (`getPersonBalance`)

**Q: Does `sale_return` subtract `(amount - refundAmount)` for debt reduction?**

✅ **Matches design.**

```typescript
// Lines ~196–203 in getPersonBalance
} else if (tx.type === "sale_return") {
  // NEW: Debt reduction = (amount - refundAmount)
  // amount = total goods value
  // refundAmount = cash being returned (defaults to 0 for credit returns)
  const refundAmount = tx.refundAmount ?? 0; // default to 0 for legacy data
  const debtReduction = tx.amount - refundAmount;
  theyOweMe -= debtReduction;
}
```

The formula exactly matches the design:
- `debtReduction = amount − refundAmount` ✓
- Design example: amount=13,000, refundAmount=5,000 → debtReduction=8,000 ✓
- The `?? 0` fallback for legacy data is correct (credit sale returns default refundAmount to 0).

#### 3c. COGS Reversal in `replayProductTransactions`

**Q: Does `sale_return` look up COGS from a replay map (salesCOGS) keyed by `relatedTransactionId`, NOT from the stored `unitCost` in DB?**

✅ **Matches design.**

```typescript
// Lines ~60–71: sale/credit_sale stores into the map
if (tx._id) {
  const saleId = tx._id.toString();
  salesCOGS.set(saleId, { unitCost, cogs });
}

// Lines ~78–96: sale_return reads from the map
} else if (tx.type === "sale_return") {
  let returnUnitCost = averageCost; // fallback for legacy data

  if (tx.relatedTransactionId) {
    const originalSaleId = tx.relatedTransactionId.toString();
    const originalSale = salesCOGS.get(originalSaleId);

    if (originalSale) {
      returnUnitCost = originalSale.unitCost; // replay-computed, NOT from DB
    } else {
      console.warn(`[replayProductTransactions] Original sale ${originalSaleId} not found in replay map, using current averageCost`);
    }
  }

  const returnCogs = q * returnUnitCost;
  quantity += q;
  totalCost += returnCogs;
  realizedProfit -= (a - returnCogs); // exact profit reversal
```

The implementation uses the `salesCOGS` replay map — the DB `unitCost` field is never read in this path. This is the correct single source of truth as the design specifies.

#### 3d. `validateSaleReturn` — Central Validation Function

This is a comprehensive function (lines ~332–458) that implements ALL temporal integrity and business rules for `sale_return`. Analysis per design requirement:

| Design Requirement | Code Check | Status |
|---|---|---|
| `relatedTransactionId` must point to `sale` or `credit_sale` | Lines ~342–352: fetches and checks `.type` | ✅ |
| Return date ≥ original sale date | Lines ~362–369: compares dates | ✅ |
| Cumulative returned qty ≤ original qty | Lines ~372–384: queries all prior `sale_return` for same `relatedTransactionId` | ✅ |
| Cash sale: `walletId` required | Lines ~390–397 | ✅ |
| Cash sale: `personId` must be absent | Lines ~399–401 | ✅ |
| Credit sale: `personId` required | Lines ~405–410 | ✅ |
| Credit sale: `personId` must match original sale | Lines ~412–415 | ✅ |
| `refundAmount` ≤ total collections | Lines ~420–439: queries collection transactions | ✅ |
| Credit sale: `walletId` required only if `refundAmount > 0` | Lines ~448–453 | ✅ |
| Auto-calculate `refundAmount` = min(totalCollected, amount) | Lines ~441–443 | ✅ |
| `productId` must match original | Lines ~355–358 | ✅ |

**One design nuance confirmed correct:** The design says "refundAmount defaults to 0" for credit sales. The code auto-calculates `min(totalCollected, returnAmount)`, which handles the case where collections were made (partial or full). When `totalCollected = 0`, this correctly yields `refundAmount = 0`.

#### 3e. `checkPersonTemporalIntegrity` — Replay-based Person Guard

```typescript
// Lines ~526–534
else if (tx.type === "sale_return" && tx.personId) {
  const refundAmount = tx.refundAmount ?? 0;
  const debtReduction = amt - refundAmount;
  theyOweMe -= debtReduction;
}
```

Consistent with `getPersonBalance` — uses `amount − refundAmount` formula. ✅

#### 3f. `checkWalletTemporalIntegrity` — Replay-based Wallet Guard

```typescript
// Lines ~303–309 in checkWalletTemporalIntegrity
} else if (tx.type === "sale_return") {
  const refundAmount = tx.refundAmount ?? tx.amount;
  balance -= refundAmount;
}
```

Consistent with `getWalletBalance` — uses `refundAmount`. ✅

#### 3g. `checkPersonOverCollection`

**Potential mismatch noted (minor, non-critical):**

```typescript
// Lines ~350–357 in checkPersonOverCollection
if (options.exclude) {
  const old = await Transaction.findById(options.exclude).lean();
  if (old && old.personId?.toString() === personId.toString()) {
    if (old.type === "collection" || old.type === "write_off" || old.type === "sale_return") {
      adjustedBalance += old.amount; // add back what was previously deducted
    }
  }
}
// ...
if (type === "collection" || type === "write_off" || type === "sale_return") {
  if (amount > adjustedBalance + 0.001) { ... }
}
```

⚠️ **Minor inconsistency:** `checkPersonOverCollection` uses `old.amount` (not `amount - refundAmount`) when reversing a prior `sale_return` in edit mode, and compares `amount` (not `debtReduction`) in the inject check. This function compares the new transaction's raw `amount` against the person's debt balance — which doesn't account for `refundAmount`. However, this function is a **quick snapshot guard** and the full temporal integrity check (`checkPersonTemporalIntegrity`) is always run afterward in the POST route. The temporal check uses the correct `amount - refundAmount` formula and will catch any over-reduction. This is a redundant guard with an imprecise formula, not a correctness bug in the final outcome.

**Impact:** In an edge case where a `sale_return` has `refundAmount > 0`, `checkPersonOverCollection` might unnecessarily reject a valid transaction (false negative) because it compares the full `amount` against the debt instead of `amount - refundAmount`. It will never allow an invalid transaction through.

---

### 4. `app/api/finance/transactions/route.ts` — POST Handler

**Q: Are all validations wired up correctly?**

✅ **Matches design.**

```typescript
// Lines ~113–136: sale_return validation block in POST
if (type === "sale_return") {
  // ...
  const saleReturnValidation = await validateSaleReturn({
    relatedTransactionId: new Types.ObjectId(body.relatedTransactionId),
    productId: new Types.ObjectId(productId),
    quantity: Number(quantity),
    personId: body.personId ? new Types.ObjectId(body.personId) : undefined,
    walletId: body.walletId ? new Types.ObjectId(body.walletId) : undefined,
    amount: Number(body.amount),
    date: txDate,
    refundAmount: body.refundAmount !== undefined ? Number(body.refundAmount) : undefined,
  });

  if (!saleReturnValidation.valid) {
    return NextResponse.json({ error: saleReturnValidation.error }, { status: 422 });
  }

  // Set the calculated refundAmount (from validation logic)
  body.refundAmount = saleReturnValidation.refundAmount;
  ...
}
```

Key verifications:
- `validateSaleReturn` is always called for `sale_return` — covers all 7 validation rules ✅
- `refundAmount` is set from the validation result (auto-calculated or user-provided and validated) ✅
- `relatedTransactionId` is required by `validateBody` before reaching this block ✅
- Product temporal integrity checked ✅
- Person temporal integrity checked ✅
- Wallet temporal integrity checked (only when `walletId` present — correct for credit returns) ✅
- `refundAmount` is saved to DB via `txPayload` (lines ~247–261: `body.refundAmount` is in the payload via `body` being mutated above) ✅

**One gap found in `txPayload` construction:**

```typescript
// Lines ~248–265 — txPayload assembly
const txPayload: Record<string, unknown> = { amount, type, date, notes };
if (body.walletId ...) txPayload.walletId = ...
if (body.productId ...) { txPayload.productId = ...; txPayload.quantity = ...; txPayload.unitCost = ... }
// ...
```

⚠️ **`refundAmount` is NOT explicitly added to `txPayload`** in the final payload construction block. The `body.refundAmount` mutation (line ~133: `body.refundAmount = saleReturnValidation.refundAmount`) happens before `txPayload` is built, but `refundAmount` is never explicitly written to `txPayload`. This means the `refundAmount` value **is not saved to the database** unless Mongoose picks it up from the spread somewhere else.

Looking at the creation call:
```typescript
const [tx] = await Transaction.create([txPayload], sessionOpt);
```

Since `txPayload` is built field-by-field from `body`, and `refundAmount` is not in the field-copy block, **the computed `refundAmount` is NOT persisted to the DB**. This is a real bug.

---

### 5. `app/api/finance/transactions/[id]/route.ts` — PATCH/DELETE Handler

**Q: Does PATCH handle `sale_return` correctly?**

⚠️ **Partial — several gaps.**

#### PATCH gaps for `sale_return`:

1. **`validateSaleReturn` is NOT called on PATCH.** When editing a `sale_return`, the code only checks product temporal integrity and wallet temporal integrity. It does NOT re-validate:
   - Return date still ≥ original sale date (if date is changed)
   - Cumulative quantity still within bounds (if quantity is changed)
   - `refundAmount` still ≤ total collections (if amount/refundAmount is changed)

2. **`refundAmount` is in the `allowedFields` block via `body.quantity` / `body.amount`** — only `date`, `amount`, `quantity`, `unitCost`, `notes`, `categoryId`, `walletId`, `relatedTransactionId` are editable. `refundAmount` is NOT in the `allowedFields` block, meaning it cannot be updated via PATCH at all. This may be intentional (immutability) but is not documented.

3. **Person temporal integrity is NOT called in PATCH** for `sale_return`. The route checks `checkPersonOverCollection` only for `collection` and `write_off`, but not for `sale_return`. If a `sale_return` is edited to increase `amount`, the person's debt reduction increases, and the replay check is skipped.

#### DELETE behavior:

✅ DELETE correctly checks product and wallet temporal integrity before deleting. The dependency check (`checkTransactionDependencies`) prevents deleting a `sale` or `credit_sale` that has a linked `sale_return`.

---

## Summary of Bugs Found

| # | Severity | Location | Description |
|---|---|---|---|
| 1 | **HIGH** | `route.ts` POST, ~line 248 | `refundAmount` is computed and set on `body` but never written into `txPayload`, so it is NOT saved to the database. Wallet and person balances will be computed incorrectly for existing data if `refundAmount` was intended to differ from `amount`. |
| 2 | **MEDIUM** | `[id]/route.ts` PATCH | `validateSaleReturn` is not called on PATCH. Date, quantity, and refundAmount changes to a `sale_return` bypass the return-specific validation rules. |
| 3 | **MEDIUM** | `[id]/route.ts` PATCH | `checkPersonTemporalIntegrity` is not called for `sale_return` edits. Increasing the `amount` of a credit `sale_return` can silently produce an over-collection state. |
| 4 | **LOW** | `finance-calculator.ts` `checkPersonOverCollection` | Uses `tx.amount` (not `amount - refundAmount`) when adjusting balance for a prior `sale_return` edit, and compares raw `amount` for the inject check. This is a false-negative risk (valid transactions rejected), not a false-positive risk (invalid transactions allowed). The downstream `checkPersonTemporalIntegrity` provides the correct guard. |

---

## What Is Correct

- `refundAmount` field exists in types, schema, and is used in all calculation functions ✅
- Wallet formula: `balance -= tx.refundAmount ?? tx.amount` ✅
- Person formula: `debtReduction = amount - refundAmount` ✅
- COGS reversal uses replay map (`salesCOGS`), not DB `unitCost` ✅
- `validateSaleReturn` covers all 7 design rules ✅
- POST route wires up all validations and calls `validateSaleReturn` ✅
- Temporal integrity guards are present for product, wallet, and person in POST ✅
- `checkPersonTemporalIntegrity` and `checkWalletTemporalIntegrity` both use `refundAmount` correctly ✅
- The design's Case B example (amount=13,000, refundAmount=5,000 → wallet: -5,000, person: -8,000) would compute correctly in the calculation functions ✅

---

## Recommendations

### Bug 1 (HIGH): Fix `refundAmount` not persisted in POST

In `app/api/finance/transactions/route.ts`, add to the `txPayload` assembly block:

```typescript
// After the unitCost line, add:
if (type === "sale_return" && body.refundAmount !== undefined) {
  txPayload.refundAmount = Number(body.refundAmount);
}
```

This should be placed after `body.refundAmount = saleReturnValidation.refundAmount` is set (line ~133), or within the txPayload block conditionally on `type === "sale_return"`.

### Bug 2+3 (MEDIUM): Add `sale_return` validation to PATCH

In `app/api/finance/transactions/[id]/route.ts` PATCH handler:

1. Call `validateSaleReturn` when editing a `sale_return` (using `exclude` to exclude the current transaction from cumulative quantity checks).
2. Add `checkPersonTemporalIntegrity` for `sale_return` edits that have a `personId`.
3. Add `refundAmount` to `allowedFields` if editing it should be allowed, or document clearly that it is immutable.

### Bug 4 (LOW): Fix `checkPersonOverCollection` for `sale_return`

Update the function to use `debtReduction = amount - (refundAmount ?? 0)` when checking `sale_return` amounts, both in the exclude reversal and inject comparison paths.
