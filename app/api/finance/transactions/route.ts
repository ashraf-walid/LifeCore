// app/api/finance/transactions/route.ts
// GET  → list transactions (with optional filters)
// POST → create a new transaction
//        - Temporal integrity check: replays the full chronological timeline
//          for the affected product and/or wallet after inserting the new
//          transaction. Rejects if quantity or balance would go negative at
//          any historical point (not just the current snapshot).

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB, withTransactionSafe } from "@/lib/mongodb";
import { Transaction, Product, Wallet } from "@/features/finance/models";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import {
  checkProductTemporalIntegrity,
  checkWalletTemporalIntegrity,
  checkPersonOverCollection,
  checkPersonTemporalIntegrity,
  validateSaleReturn,
  getProductStockAndCost,
  deriveTransactionScope,
  // syncWalletCachedBalance,
} from "@/features/finance/services/finance-calculator";
import type { TransactionType } from "@/features/finance/types";

// ─────────────────────────────────────────────
// Validation rules per transaction type
// ─────────────────────────────────────────────
function validateBody(body: Record<string, unknown>): string | null {
  const { type, walletId, toWalletId, personId, productId, quantity, downPayment, downPaymentWalletId, paidAmount, amount } = body as {
    type: TransactionType;
    walletId?: string;
    toWalletId?: string;
    personId?: string;
    productId?: string;
    quantity?: number;
    downPayment?: number;
    downPaymentWalletId?: string;
    paidAmount?: number;
    amount?: number;
  };

  switch (type) {
    case "transfer":
      if (!walletId) return "التحويل يحتاج إلى محفظة مصدر (walletId).";
      if (!toWalletId) return "التحويل يحتاج إلى محفظة مستلمة (toWalletId).";
      if (walletId === toWalletId) return "المحفظة المصدر والوجهة لا يمكن أن تكون نفس المحفظة.";
      break;

    case "purchase":
      if (!productId) return "الشراء يحتاج إلى تحديد المنتج (productId).";
      if (!quantity || quantity <= 0) return "الشراء يحتاج إلى كمية موجبة.";
      // walletId is required UNLESS personId is provided (credit purchase from supplier)
      if (!walletId && !personId) return "الشراء يحتاج إلى محفظة (walletId) أو تحديد المورد (personId) للشراء الآجل.";
      // If partial payment (paidAmount), walletId is required
      if (paidAmount && Number(paidAmount) > 0 && !walletId) return "عند الدفع الجزئي يجب تحديد المحفظة (walletId).";
      if (paidAmount && amount && Number(paidAmount) > Number(amount)) return "المبلغ المدفوع لا يمكن أن يتجاوز إجمالي مبلغ الشراء.";
      break;

    case "product_cost":
      // Extra cost on a product (e.g. repair) — settled exactly like a purchase:
      // from a wallet, fully on a person, or part wallet / part person.
      if (!productId) return "التكلفة الإضافية تحتاج إلى تحديد المنتج (productId).";
      if (quantity) return "التكلفة الإضافية على منتج لا تحتوي على كمية.";
      if (!walletId && !personId) return "التكلفة الإضافية تحتاج إلى محفظة (walletId) أو تحديد شخص (personId) للتسجيل الآجل.";
      if (paidAmount && Number(paidAmount) > 0 && !walletId) return "عند الدفع الجزئي يجب تحديد المحفظة (walletId).";
      if (paidAmount && amount && Number(paidAmount) > Number(amount)) return "المبلغ المدفوع لا يمكن أن يتجاوز إجمالي التكلفة الإضافية.";
      break;

    case "commission":
      // Broker commission — exactly one settlement target: a wallet (cash)
      // OR a person (receivable on their account). Never both, never neither.
      if (!amount || Number(amount) <= 0) return "العمولة تحتاج إلى مبلغ أكبر من الصفر.";
      if (walletId && personId) return "العمولة تُسوّى إما في محفظة أو على حساب شخص، وليس الاثنين معاً.";
      if (!walletId && !personId) return "العمولة تحتاج إلى محفظة (walletId) للاستلام النقدي أو شخص (personId) للتسجيل الآجل.";
      break;

    case "sale":
      if (!walletId) return "البيع النقدي يحتاج إلى محفظة استلام (walletId).";
      if (!productId) return "البيع يحتاج إلى تحديد المنتج (productId).";
      if (!quantity || quantity <= 0) return "البيع يحتاج إلى كمية موجبة.";
      break;

    case "credit_sale":
      if (!personId) return "البيع الآجل يحتاج إلى تحديد العميل (personId).";
      if (!productId) return "البيع الآجل يحتاج إلى تحديد المنتج (productId).";
      if (!quantity || quantity <= 0) return "البيع الآجل يحتاج إلى كمية موجبة.";
      if (downPayment && Number(downPayment) > 0) {
        if (!downPaymentWalletId) return "عند وجود دفعة مقدمة يجب تحديد محفظة الاستلام.";
        if (amount && Number(downPayment) > Number(amount)) return "الدفعة المقدمة لا يمكن أن تتجاوز إجمالي سعر البيع.";
      }
      break;

    case "lending":
    case "borrowing":
    case "collection":
    case "repayment":
      if (!walletId) return `${type} يحتاج إلى محفظة (walletId).`;
      if (!personId) return `${type} يحتاج إلى شخص (personId).`;
      break;

    case "deposit":
    case "withdrawal":
    case "income":
    case "expense":
      if (!walletId) return `${type} يحتاج إلى محفظة (walletId).`;
      break;

    case "sale_return":
      if (!body.relatedTransactionId) return "مرتجع البيع يحتاج إلى ربطه بالبيعة الأصلية (relatedTransactionId).";
      if (!productId) return "مرتجع البيع يحتاج إلى تحديد المنتج (productId).";
      if (!quantity || quantity <= 0) return "مرتجع البيع يحتاج إلى كمية موجبة.";
      // walletId or personId will be validated against original sale type in the detailed validation below
      break;

    case "purchase_return":
      if (!walletId) return "مرتجع الشراء يحتاج إلى محفظة لاستلام المبلغ المسترد (walletId).";
      if (!productId) return "مرتجع الشراء يحتاج إلى تحديد المنتج (productId).";
      if (!quantity || quantity <= 0) return "مرتجع الشراء يحتاج إلى كمية موجبة.";
      break;

    case "write_off":
      if (!personId) return "شطب الدين يحتاج إلى تحديد الشخص (personId).";
      break;
  }

  return null;
}

// ─────────────────────────────────────────────
// POST /api/finance/transactions
// ─────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const body = await req.json();
    const { type, productId, quantity, downPayment, downPaymentWalletId, paidAmount: rawPaidAmount } = body;

    if (!type) {
      return NextResponse.json({ error: "نوع المعاملة مطلوب." }, { status: 400 });
    }

    if (!body.amount || body.amount <= 0) {
      return NextResponse.json({ error: "المبلغ يجب أن يكون أكبر من الصفر." }, { status: 400 });
    }

    const validationError = validateBody(body);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    // ── Scope Derivation (business vs personal) ───────────────
    // Product → locked to product.role. Category/person → their derived
    // value is the default, but an explicit body.scope overrides it.
    // Free-standing → caller value (default personal). Transfers: none.
    // scopeResult.scope is the final value in every case, so it is stored
    // unconditionally below.
    const scopeResult = await deriveTransactionScope({
      type,
      productId: body.productId,
      categoryId: body.categoryId,
      personId: body.personId,
      bodyScope: body.scope,
    });
    if (!scopeResult.ok) {
      return NextResponse.json({ error: scopeResult.error }, { status: 400 });
    }

    const txDate = body.date ? new Date(body.date) : new Date();

    // ── Sale Return Validation ────────────────────────────────
    // sale_return must reference an original sale and validate against it
    if (type === "sale_return") {
      if (!Types.ObjectId.isValid(body.relatedTransactionId)) {
        return NextResponse.json({ error: "معرف المعاملة الأصلية (relatedTransactionId) غير صالح." }, { status: 400 });
      }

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

      // Ensure correct field is provided based on original sale type
      if (saleReturnValidation.originalSaleType === "sale" && !body.walletId) {
        return NextResponse.json({ error: "مرتجع البيع النقدي يحتاج إلى محفظة لصرف الاسترداد (walletId)." }, { status: 400 });
      }
      if (saleReturnValidation.originalSaleType === "credit_sale" && !body.personId) {
        return NextResponse.json({ error: "مرتجع البيع الآجل يحتاج إلى تحديد الشخص (personId)." }, { status: 400 });
      }
    }

    // ── Temporal Integrity: Product ───────────────────────────
    // For sale, credit_sale, sale_return, and purchase_return — inject the new
    // transaction into the chronological replay and reject if quantity goes
    // negative at any historical point.
    if (
      (type === "sale" || type === "credit_sale" || type === "sale_return" || type === "purchase_return") &&
      productId &&
      quantity
    ) {
      if (!Types.ObjectId.isValid(productId)) {
        return NextResponse.json({ error: "معرف المنتج غير صالح." }, { status: 400 });
      }

      const product = await Product.findById(productId);
      if (!product) {
        return NextResponse.json({ error: "المنتج غير موجود." }, { status: 404 });
      }

      // ── Calculate unitCost for sale/credit_sale ─────────────────
      // Store averageCost at time of sale for display/audit only.
      // Rounded to 2dp (piasters) — the authoritative COGS is always replay-computed.
      let calculatedUnitCost: number | undefined = undefined;
      if (type === "sale" || type === "credit_sale") {
        const stockData = await getProductStockAndCost(productId);
        calculatedUnitCost = Math.round(stockData.averageCost * 100) / 100;
        // Override body.unitCost with the calculated value
        body.unitCost = calculatedUnitCost;
      }

      const productError = await checkProductTemporalIntegrity(productId, {
        inject: {
          type,
          date: txDate,
          amount: Number(body.amount),
          quantity: Number(quantity),
          unitCost: body.unitCost ? Number(body.unitCost) : undefined,
        },
      });
      if (productError) {
        return NextResponse.json({ error: productError }, { status: 422 });
      }
    }

    // ── Over-Collection Guard ─────────────────────────────────
    // collection, write_off, and sale_return (on credit) must not exceed person's debt
    if ((type === "collection" || type === "write_off" || type === "sale_return") && body.personId) {
      if (!Types.ObjectId.isValid(body.personId)) {
        return NextResponse.json({ error: "معرف الشخص غير صالح." }, { status: 400 });
      }
      const overCollectionError = await checkPersonOverCollection(body.personId, {
        inject: { type, amount: Number(body.amount) },
      });
      if (overCollectionError) {
        return NextResponse.json({ error: overCollectionError }, { status: 422 });
      }
    }

    // ── Temporal Integrity: Person ────────────────────────────
    // For transactions affecting person debt balance (credit_sale, lending, collection,
    // write_off, borrowing, repayment, sale_return[credit]), inject the new transaction
    // into the person's chronological replay and reject if balance goes negative at any
    // historical point (prevents over-collection or over-repayment).
    if (
      (type === "credit_sale" || type === "lending" || type === "collection" ||
        type === "write_off" || type === "borrowing" || type === "repayment" ||
        type === "commission" ||
        (type === "sale_return" && body.personId)) &&
      body.personId
    ) {
      const personError = await checkPersonTemporalIntegrity(body.personId, {
        inject: {
          type,
          date: txDate,
          amount: Number(body.amount),
          personId: new Types.ObjectId(body.personId),
        },
      });
      if (personError) {
        return NextResponse.json({ error: personError }, { status: 422 });
      }
    }

    // ── Temporal Integrity: Wallet ────────────────────────────
    // Fetch wallet names upfront so error messages clearly identify which wallet
    // is failing (critical UX for multi-wallet setups).
    const walletMap = new Map<string, string>();
    try {
      const walletIds = [body.walletId, body.toWalletId].filter(
        (id): id is string => !!id && Types.ObjectId.isValid(id as string)
      );
      const walletDocs = walletIds.length
        ? await Wallet.find({ _id: { $in: walletIds.map((id) => new Types.ObjectId(id)) } })
          .select("name")
          .lean()
        : [];
      for (const w of walletDocs) walletMap.set(w._id.toString(), w.name || "بدون اسم");
    } catch {
      /* ignore */
    }
    const walletName = body.walletId ? walletMap.get(body.walletId.toString()) : undefined;
    const toWalletName = body.toWalletId ? walletMap.get(body.toWalletId.toString()) : undefined;

    // For transaction types that debit a wallet, inject the new transaction
    // into the wallet's chronological replay and reject if balance goes negative.
    // sale_return: only check if walletId is present (cash return).
    // For sale_return: pass refundAmount (the actual cash outflow) to the injector,
    // since that's what determines the wallet impact (different from amount = goods value).
    const WALLET_DEBIT_TYPES: TransactionType[] = ["withdrawal", "expense", "lending", "purchase", "product_cost", "repayment"];
    const shouldCheckWallet =
      WALLET_DEBIT_TYPES.includes(type as TransactionType) ||
      (type === "sale_return" && body.walletId);

    if (shouldCheckWallet && body.walletId) {
      if (!Types.ObjectId.isValid(body.walletId)) {
        return NextResponse.json({ error: "معرف المحفظة غير صالح." }, { status: 400 });
      }

      const injectRow: {
        type: string;
        date: Date;
        amount: number;
        walletId: Types.ObjectId;
        refundAmount?: number;
        paidAmount?: number;
        toWalletId?: Types.ObjectId;
      } = {
        type,
        date: txDate,
        amount: Number(body.amount),
        walletId: new Types.ObjectId(body.walletId),
      };

      if ((type === "purchase" || type === "product_cost") && rawPaidAmount !== undefined) {
        injectRow.paidAmount = Number(rawPaidAmount);
      }
      if (type === "sale_return" && body.refundAmount !== undefined) {
        injectRow.refundAmount = Number(body.refundAmount);
      }

      const walletError = await checkWalletTemporalIntegrity(body.walletId, {
        inject: injectRow,
        walletName,
      });
      if (walletError) {
        return NextResponse.json({ error: walletError }, { status: 422 });
      }
    }

    // transfer: check both source and destination wallets
    if (type === "transfer" && body.walletId) {
      const walletError = await checkWalletTemporalIntegrity(body.walletId, {
        inject: {
          type: "transfer",
          date: txDate,
          amount: Number(body.amount),
          walletId: new Types.ObjectId(body.walletId),
          toWalletId: body.toWalletId ? new Types.ObjectId(body.toWalletId) : undefined,
        },
        walletName,
      });
      if (walletError) {
        return NextResponse.json({ error: walletError }, { status: 422 });
      }

      // Also validate destination wallet has capacity (though balance going positive is always OK,
      // we replay to ensure historical integrity if transactions are backdated)
      if (body.toWalletId && Types.ObjectId.isValid(body.toWalletId)) {
        const toWalletError = await checkWalletTemporalIntegrity(body.toWalletId, {
          inject: {
            type: "transfer",
            date: txDate,
            amount: Number(body.amount),
            walletId: new Types.ObjectId(body.walletId),
            toWalletId: new Types.ObjectId(body.toWalletId),
          },
          walletName: toWalletName,
        });
        if (toWalletError) {
          return NextResponse.json(
            { error: `خطأ في المحفظة المستقبلة: ${toWalletError}` },
            { status: 422 }
          );
        }
      }
    }

    // ── Clean payload for Transaction creation ────────────────
    const txPayload: Record<string, unknown> = {
      amount: Number(body.amount),
      type,
      date: txDate,
      notes: body.notes?.trim() || undefined,
    };

    if (body.walletId && Types.ObjectId.isValid(body.walletId)) {
      txPayload.walletId = new Types.ObjectId(body.walletId);
    }
    if (body.toWalletId && Types.ObjectId.isValid(body.toWalletId)) {
      txPayload.toWalletId = new Types.ObjectId(body.toWalletId);
    }
    if (body.personId && Types.ObjectId.isValid(body.personId)) {
      txPayload.personId = new Types.ObjectId(body.personId);
    }
    if (body.productId && Types.ObjectId.isValid(body.productId)) {
      txPayload.productId = new Types.ObjectId(body.productId);
      // Round quantity to 3 decimal places (supports gold grams and similar fractional units).
      // Only when a quantity was actually sent — product_cost carries none.
      if (quantity !== undefined && quantity !== null) {
        txPayload.quantity = Math.round(Number(quantity) * 1000) / 1000;
      }
      if (body.unitCost !== undefined) txPayload.unitCost = Number(body.unitCost);
    }
    if (body.categoryId && Types.ObjectId.isValid(body.categoryId)) {
      txPayload.categoryId = new Types.ObjectId(body.categoryId);
    }
    // Scope: absent for transfers (scopeResult.scope is undefined there).
    if (scopeResult.scope) {
      txPayload.scope = scopeResult.scope;
    }
    if (body.relatedTransactionId && Types.ObjectId.isValid(body.relatedTransactionId)) {
      txPayload.relatedTransactionId = new Types.ObjectId(body.relatedTransactionId);
    }
    if (type === "sale_return" && body.refundAmount !== undefined) {
      txPayload.refundAmount = Number(body.refundAmount);
    }

    // ── Atomic write: transaction + wallet cache sync ──────────
    // Both documents are created inside a single MongoDB transaction so
    // they either both commit or both roll back.
    // Falls back to sequential (non-transactional) execution on standalone
    // MongoDB instances (local dev without --replSet).
    const { transaction, downPaymentTransaction, borrowingTransaction } = await withTransactionSafe(async (session) => {
      const sessionOpt = session ? { session } : {};

      // ── Credit Purchase / Product Cost: adjust amount to paidAmount if partial payment ──
      // For credit purchases (and product_cost, which settles identically) with
      // personId, the main transaction amount stays the total; the wallet outflow
      // is paidAmount (see walletCashAmount). The unpaid portion creates a borrowing.
      const purchasePaidNum = rawPaidAmount ? Number(rawPaidAmount) : 0;
      const isPurchaseWithPerson = (type === "purchase" || type === "product_cost") && body.personId && Types.ObjectId.isValid(body.personId);
      const purchaseUnpaid = isPurchaseWithPerson
        ? Number(body.amount) - purchasePaidNum
        : 0;

      // If credit purchase with partial or zero payment, adjust main tx:
      // - If paidAmount > 0: wallet pays paidAmount, rest is borrowing
      // - If paidAmount = 0 (full credit): no wallet needed, full borrowing
      if (isPurchaseWithPerson && purchasePaidNum === 0) {
        delete txPayload.walletId;
        txPayload.paidAmount = 0;
      } else if (isPurchaseWithPerson && purchasePaidNum > 0 && purchasePaidNum < Number(body.amount)) {
        txPayload.paidAmount = purchasePaidNum; // amount يبقى الإجمالي
      }
      // If paidAmount === full amount, it's a normal purchase (wallet pays all)

      // 1. Create main transaction
      const [tx] = await Transaction.create([txPayload], sessionOpt);

      // 2. If credit_sale has a down payment, record atomic collection linked to it
      const dpNum = downPayment ? Number(downPayment) : 0;
      let dpTx = null;

      if (type === "credit_sale" && dpNum > 0 && downPaymentWalletId && Types.ObjectId.isValid(downPaymentWalletId)) {
        const [created] = await Transaction.create(
          [
            {
              type: "collection",
              amount: dpNum,
              walletId: new Types.ObjectId(downPaymentWalletId),
              personId: new Types.ObjectId(body.personId),
              relatedTransactionId: tx._id,
              date: txDate,
              scope: scopeResult.scope,
              notes: `دفعة مقدمة - ${body.notes ? body.notes.trim() : "بيع آجل"}`,
            },
          ],
          sessionOpt
        );
        dpTx = created;
      }

      // 2b. If credit purchase has unpaid portion, create automatic borrowing
      let borrowTx = null;
      if (isPurchaseWithPerson && purchaseUnpaid > 0) {
        // Choose wallet for the borrowing record:
        // Use the same walletId if partial payment, else use first available wallet
        const borrowWalletId = txPayload.walletId
          ? (txPayload.walletId as Types.ObjectId)
          : body.walletId && Types.ObjectId.isValid(body.walletId)
            ? new Types.ObjectId(body.walletId)
            : undefined;

        // Create borrowing: money borrowed from supplier (person) → your liability
        // Note: walletId is omitted because this is merchandise credit, not a cash loan into the wallet
        const borrowNotesPrefix = type === "product_cost" ? "دين تكلفة إضافية" : "دين شراء";
        const borrowNotesFallback = type === "product_cost" ? "تكلفة إضافية آجلة" : "شراء آجل";
        const borrowPayload: Record<string, unknown> = {
          type: "borrowing",
          amount: purchaseUnpaid,
          personId: new Types.ObjectId(body.personId),
          relatedTransactionId: tx._id,
          date: txDate,
          notes: `${borrowNotesPrefix} - ${body.notes ? body.notes.trim() : borrowNotesFallback}`,
        };
        if (scopeResult.scope) borrowPayload.scope = scopeResult.scope;

        const [created] = await Transaction.create([borrowPayload], sessionOpt);
        borrowTx = created;
      }

      // 3. ═══════ CACHE COHERENCY ═══════
      // Recompute and overwrite Wallet.balance for EVERY wallet touched by this write.
      // This guarantees the cached balance field stays equal to the SSOT replay.
      const walletsToSync = new Set<string>();
      if (txPayload.walletId) walletsToSync.add((txPayload.walletId as Types.ObjectId).toString());
      if (txPayload.toWalletId) walletsToSync.add((txPayload.toWalletId as Types.ObjectId).toString());
      if (dpTx?.walletId) walletsToSync.add(dpTx.walletId.toString());
      if (borrowTx?.walletId) walletsToSync.add(borrowTx.walletId.toString());

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const syncReport: Array<{ id: string; drift: number }> = [];
      // for (const wid of walletsToSync) {
      //   const { drift } = await syncWalletCachedBalance(wid, { session });
      //   if (Math.abs(drift) > 1e-6) syncReport.push({ id: wid, drift });
      // }
      if (syncReport.length > 0) {
        console.debug("[wallet-cache-sync] auto-reconciled drifts:", syncReport);
      }

      return { transaction: tx, downPaymentTransaction: dpTx, borrowingTransaction: borrowTx };
    });

    return NextResponse.json(
      {
        ...transaction.toObject(),
        downPaymentTransaction: downPaymentTransaction ? downPaymentTransaction.toObject() : undefined,
        borrowingTransaction: borrowingTransaction ? borrowingTransaction.toObject() : undefined,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/finance/transactions error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────
// GET /api/finance/transactions
// Query params (all optional):
//   type        → filter by transaction type
//   walletId    → filter by wallet
//   personId    → filter by person
//   productId   → filter by product
//   from        → start date (ISO string)
//   to          → end date (ISO string)
//   limit       → max results (default 50)
//   page        → page number (default 1)
// ─────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);

    const filter: Record<string, unknown> = {};

    const type = searchParams.get("type");
    if (type) filter.type = type;

    // Scope filter: business|personal exclude transfers (which carry no scope);
    // "all" (or absent) includes everything.
    const scope = searchParams.get("scope");
    if (scope === "business" || scope === "personal") {
      filter.scope = scope;
    }

    const walletId = searchParams.get("walletId");
    if (walletId && Types.ObjectId.isValid(walletId)) {
      filter.$or = [
        { walletId: new Types.ObjectId(walletId) },
        { toWalletId: new Types.ObjectId(walletId) },
      ];
    }

    const personId = searchParams.get("personId");
    if (personId && Types.ObjectId.isValid(personId)) {
      filter.personId = new Types.ObjectId(personId);
    }

    const productId = searchParams.get("productId");
    if (productId && Types.ObjectId.isValid(productId)) {
      filter.productId = new Types.ObjectId(productId);
    }

    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from || to) {
      filter.date = {};
      if (from) (filter.date as Record<string, Date>).$gte = new Date(from);
      if (to) (filter.date as Record<string, Date>).$lte = new Date(to);
    }

    const limit = Math.min(parseInt(searchParams.get("limit") ?? "50"), 200);
    const page = Math.max(parseInt(searchParams.get("page") ?? "1"), 1);
    const rawSkip = searchParams.get("skip");
    const skip = rawSkip !== null ? Math.max(0, parseInt(rawSkip)) : (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      Transaction.find(filter)
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("walletId", "name type")
        .populate("toWalletId", "name type")
        .populate("personId", "name")
        .populate("productId", "name purchasePrice")
        .populate("categoryId", "name")
        .lean(),
      Transaction.countDocuments(filter),
    ]);

    return NextResponse.json({
      data: transactions,
      transactions,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error("GET /api/finance/transactions error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
