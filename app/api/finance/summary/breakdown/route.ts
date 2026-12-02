// app/api/finance/summary/breakdown/route.ts
// GET → "explainable numbers": the itemised breakdown behind a single metric.
//
// Query params:
//   metric → deployable | reserve | inventory | receivables | payables |
//            workingCapital | netProfit | profitThisMonth | income |
//            mutualAccounts | personalLiabilities | netWorth | wallets |
//            assetsAll | owedToMeAll | iOweAll | debtsNet |
//            personalExpenses | personalNet
//   scope  → all | business | personal (accepted; each metric keeps its own
//            semantic scope — this only mirrors the UI's current filter)
//   month  → YYYY-MM (default = current Cairo month) for the month-scoped
//            metrics (profitThisMonth, income).
//
// This endpoint is lazy-loaded when the user taps a card. It NEVER feeds the
// /summary response, and it reuses the exact same calculators so the numbers
// always match the card the user tapped.

import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Wallet, FinancePerson, Transaction } from "@/features/finance/models";
import {
  getWalletBalance,
  getPersonBalance,
  getAllProductsWithStock,
  replayProductTransactions,
  getInstallmentStatus,
  roundTo2,
} from "@/features/finance/services/finance-calculator";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import { resolveMonth } from "@/features/finance/services/cairo-month";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

const METRIC_KEYS = [
  "deployable",
  "reserve",
  "inventory",
  "receivables",
  "payables",
  "workingCapital",
  "netProfit",
  "profitThisMonth",
  "income",
  "mutualAccounts",
  "personalLiabilities",
  "netWorth",
  "wallets",
  "assetsAll",
  "owedToMeAll",
  "iOweAll",
  "debtsNet",
  "personalExpenses",
  "personalNet",
] as const;
type MetricKey = (typeof METRIC_KEYS)[number];

type RefType = "person" | "product" | "transaction" | "wallet";

interface BreakdownRef {
  type: RefType;
  id: string;
}

interface FormulaRow {
  label: string;
  value: number;
  op: "+" | "-" | "=";
}

interface BreakdownItem {
  label: string;
  sublabel?: string;
  value: number;
  ref?: BreakdownRef;
  /** Cross-metric navigation (netWorth rows open their own breakdown). */
  metricKey?: MetricKey;
}

interface Breakdown {
  metric: MetricKey;
  title: string;
  definition: string;
  formula: FormulaRow[];
  items: BreakdownItem[];
  total: number;
  emptyMessage?: string;
}

const fmtQty = (n: number) =>
  new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 3 }).format(n);
const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString("ar-EG");

// ─────────────────────────────────────────────────────────────────────────────
// GET
// ─────────────────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    await connectDB();

    const { searchParams } = new URL(req.url);
    const metricParam = searchParams.get("metric");
    const { start: monthStart, end: monthEnd } = resolveMonth(searchParams.get("month"));

    if (!metricParam || !(METRIC_KEYS as readonly string[]).includes(metricParam)) {
      return NextResponse.json({ error: "مقياس غير معروف." }, { status: 400 });
    }
    const metric = metricParam as MetricKey;

    // ── Base data (same sources as /summary) ────────────────
    const [allWallets, productsWithStock, allPersons, productTxs] = await Promise.all([
      Wallet.find({ status: "active" }).lean(),
      getAllProductsWithStock(),
      FinancePerson.find().lean(),
      Transaction.find({
        productId: { $ne: null },
        type: { $in: ["purchase", "product_cost", "sale", "credit_sale", "sale_return", "purchase_return"] },
      })
        .sort({ date: 1, createdAt: 1 })
        .lean(),
    ]);

    const walletsWithBalance = await Promise.all(
      allWallets.map(async (w) => ({
        _id: String(w._id),
        name: w.name,
        balance: roundTo2(await getWalletBalance(w._id)),
      }))
    );
    const liquidity = roundTo2(walletsWithBalance.reduce((s, w) => s + w.balance, 0));

    const tradingProducts = productsWithStock.filter((p) => p.role !== "reserve");
    const reserveProducts = productsWithStock.filter((p) => p.role === "reserve");

    const businessInventoryValue = roundTo2(
      tradingProducts.filter((p) => p.quantity > 0).reduce((s, p) => s + p.inventoryValue, 0)
    );
    const reserveValue = roundTo2(
      reserveProducts.filter((p) => p.quantity > 0).reduce((s, p) => s + p.inventoryValue, 0)
    );
    const inventoryValue = roundTo2(businessInventoryValue + reserveValue);

    const realizedProfit = roundTo2(
      tradingProducts.reduce((sum, p) => sum + (p.realizedProfit || 0), 0)
    );

    // Transactions grouped by product (chronological) — drives replay, per-sale
    // profit and "days in stock since the last purchase".
    const txByProduct = new Map<string, typeof productTxs>();
    for (const tx of productTxs) {
      if (!tx.productId) continue;
      const key = tx.productId.toString();
      const arr = txByProduct.get(key) ?? [];
      arr.push(tx);
      txByProduct.set(key, arr);
    }

    const personsWithBalance = await Promise.all(
      allPersons.map(async (p) => ({
        _id: String(p._id),
        name: p.name,
        accountType: (p.accountType ?? "personal") as "trade" | "personal" | "mixed",
        installment: p.installment ?? null,
        balance: roundTo2(await getPersonBalance(p._id)),
      }))
    );

    const tradePersons = personsWithBalance.filter((p) => p.accountType === "trade");
    const receivables = roundTo2(
      tradePersons.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0)
    );
    const payables = roundTo2(
      tradePersons.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0)
    );
    const workingCapital = roundTo2(businessInventoryValue + receivables - payables);

    // All-persons debt totals (any accountType) — used by netWorth and the
    // all-scope debt metrics (owedToMeAll / iOweAll / debtsNet).
    const debtsOwedToMe = roundTo2(
      personsWithBalance.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0)
    );
    const debtsIOwe = roundTo2(
      personsWithBalance.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0)
    );

    // ── Build the requested metric ──────────────────────────
    let result: Breakdown;

    switch (metric) {
      // ── deployable ────────────────────────────────────────
      case "deployable": {
        const items: BreakdownItem[] = walletsWithBalance.map((w) => ({
          label: w.name,
          value: w.balance,
          ref: { type: "wallet", id: w._id },
        }));
        items.push({ label: "الاحتياطي", value: reserveValue });
        result = {
          metric,
          title: "قابل للضخ في التجارة",
          definition:
            "مجموع ما في محافظك الآن + قيمة الاحتياطي بسعر الشراء. يشمل أموالك الشخصية أيضاً، وهو أقصى مبلغ يمكنك توفيره للتجارة دون انتظار التحصيل.",
          formula: [
            { label: "مجموع المحافظ", value: liquidity, op: "+" },
            { label: "قيمة الاحتياطي", value: reserveValue, op: "=" },
          ],
          items,
          total: roundTo2(liquidity + reserveValue),
        };
        break;
      }

      // ── wallets (internal — used by netWorth rows) ────────
      case "wallets": {
        result = {
          metric,
          title: "المحافظ",
          definition: "مجموع أرصدة محافظك النشطة الآن، وهو الجزء السائل المتاح فوراً.",
          formula: [{ label: "مجموع المحافظ", value: liquidity, op: "=" }],
          items: walletsWithBalance.map((w) => ({
            label: w.name,
            value: w.balance,
            ref: { type: "wallet", id: w._id },
          })),
          total: liquidity,
          emptyMessage: "لا توجد محافظ نشطة.",
        };
        break;
      }

      // ── reserve ───────────────────────────────────────────
      case "reserve": {
        result = {
          metric,
          title: "الاحتياطي",
          definition:
            "قيمة المنتجات المصنّفة احتياطياً (مثل السبيكة) بسعر الشراء، وليس بسعر السوق.",
          formula: [{ label: "قيمة المنتجات الاحتياطية", value: reserveValue, op: "=" }],
          items: reserveProducts
            .filter((p) => p.quantity > 0)
            .map((p) => ({
              label: p.name,
              sublabel: `الكمية: ${fmtQty(p.quantity)}`,
              value: roundTo2(p.inventoryValue),
              ref: { type: "product", id: String(p._id) },
            })),
          total: reserveValue,
          emptyMessage: "لا توجد منتجات احتياطية.",
        };
        break;
      }

      // ── inventory ─────────────────────────────────────────
      case "inventory": {
        const now = Date.now();
        const rows = tradingProducts
          .filter((p) => p.quantity > 0)
          .map((p) => {
            const list = txByProduct.get(String(p._id)) ?? [];
            // "Days in stock" = days since the last purchase (fallback: created).
            const lastPurchase = [...list].reverse().find((t) => t.type === "purchase");
            const anchor = lastPurchase ? new Date(lastPurchase.date) : new Date(p.createdAt ?? now);
            const days = Math.max(0, Math.floor((now - anchor.getTime()) / 86_400_000));
            const item: BreakdownItem = {
              label: p.name,
              sublabel: `الكمية: ${fmtQty(p.quantity)} · منذ ${days} يوم`,
              value: roundTo2(p.inventoryValue),
              ref: { type: "product", id: String(p._id) },
            };
            return { item, days };
          })
          .sort((a, b) => b.days - a.days)
          .map((r) => r.item);

        result = {
          metric,
          title: "المخزون",
          definition:
            "أجهزة التجارة التي اشتريتها ولم تُبَع بعد، بتكلفة الشراء (متوسط التكلفة × الكمية).",
          formula: [{ label: "تكلفة المخزون", value: businessInventoryValue, op: "=" }],
          items: rows,
          total: businessInventoryValue,
          emptyMessage: "لا يوجد مخزون تجاري حالياً.",
        };
        break;
      }

      // ── receivables ───────────────────────────────────────
      case "receivables": {
        const items = await Promise.all(
          tradePersons
            .filter((p) => p.balance > 0)
            .sort((a, b) => b.balance - a.balance)
            .map(async (p) => {
              let sublabel: string | undefined;
              if (p.installment) {
                const st = await getInstallmentStatus(new Types.ObjectId(p._id), p.installment, p.balance);
                if (st.nextDue) {
                  sublabel = `القسط القادم: ${fmtDate(st.nextDue)} — ${fmtQty(p.installment.amount)} ج.م`;
                }
              }
              return {
                label: p.name,
                sublabel,
                value: p.balance,
                ref: { type: "person" as const, id: p._id },
              };
            })
        );
        result = {
          metric,
          title: "المدينون",
          definition: "ما يستحقه لك عملاء التجارة من بيع آجل أو أقساط.",
          formula: [{ label: "إجمالي المدينين", value: receivables, op: "=" }],
          items,
          total: receivables,
          emptyMessage: "لا توجد مستحقات تجارية.",
        };
        break;
      }

      // ── payables ──────────────────────────────────────────
      case "payables": {
        result = {
          metric,
          title: "الدائنون",
          definition: "ما عليك لأطراف التجارة.",
          formula: [{ label: "إجمالي الدائنين", value: payables, op: "=" }],
          items: tradePersons
            .filter((p) => p.balance < 0)
            .sort((a, b) => a.balance - b.balance)
            .map((p) => ({
              label: p.name,
              value: roundTo2(Math.abs(p.balance)),
              ref: { type: "person", id: p._id },
            })),
          total: payables,
          emptyMessage: "لا توجد التزامات تجارية",
        };
        break;
      }

      // ── workingCapital ────────────────────────────────────
      case "workingCapital": {
        result = {
          metric,
          title: "رأس المال العامل",
          definition:
            "المخزون + المدينون − الدائنون، أي المال المشغَّل فعلاً في التجارة (دون الاحتياطي والحسابات المتبادلة).",
          formula: [
            { label: "المخزون", value: businessInventoryValue, op: "+" },
            { label: "المدينون", value: receivables, op: "+" },
            { label: "الدائنون", value: payables, op: "-" },
            { label: "رأس المال العامل", value: workingCapital, op: "=" },
          ],
          items: [],
          total: workingCapital,
        };
        break;
      }

      // ── netProfit & profitThisMonth ───────────────────────
      case "netProfit":
      case "profitThisMonth": {
        const monthOnly = metric === "profitThisMonth";

        const [bizExpAll, bizExpMonth] = await Promise.all([
          Transaction.find({ type: "expense", scope: "business" })
            .populate("categoryId", "name")
            .lean(),
          Transaction.find({
            type: "expense",
            scope: "business",
            date: { $gte: monthStart, $lt: monthEnd },
          })
            .populate("categoryId", "name")
            .lean(),
        ]);

        const sales: BreakdownItem[] = [];
        let monthProfit = 0;
        for (const p of tradingProducts) {
          const list = txByProduct.get(String(p._id)) ?? [];
          if (list.length === 0) continue;
          const state = replayProductTransactions(list, p.purchasePrice || 0);
          for (const tx of list) {
            if (tx.type !== "sale" && tx.type !== "credit_sale") continue;
            const d = new Date(tx.date);
            const inMonth = d >= monthStart && d < monthEnd;
            if (monthOnly && !inMonth) continue;
            const cogs = state.salesCOGS.get(String(tx._id))?.cogs ?? 0;
            const profit = roundTo2((tx.amount || 0) - cogs);
            if (monthOnly) monthProfit += profit;
            sales.push({
              label: p.name,
              sublabel: fmtDate(d),
              value: profit,
              ref: { type: "transaction", id: String(tx._id) },
            });
          }
        }
        sales.sort((a, b) => b.value - a.value);

        const expenseRows: BreakdownItem[] = (monthOnly ? bizExpMonth : bizExpAll).map((tx) => {
          const cat = typeof tx.categoryId === "object" && tx.categoryId ? (tx.categoryId as { name?: string }).name : undefined;
          return {
            label: cat || "مصروف",
            sublabel: fmtDate(tx.date),
            value: -roundTo2(tx.amount || 0),
            ref: { type: "transaction", id: String(tx._id) },
          };
        });

        // Commission (broker) revenue — mirrors /summary: business-scope
        // commissions only (no COGS), lifetime or month-scoped.
        const commissionTxs = await Transaction.find(
          monthOnly
            ? { type: "commission", scope: "business", date: { $gte: monthStart, $lt: monthEnd } }
            : { type: "commission", scope: "business" }
        )
          .sort({ date: 1 })
          .lean();
        const commissionRows: BreakdownItem[] = commissionTxs.map((tx) => ({
          label: "عمولة بيع",
          sublabel: fmtDate(tx.date),
          value: roundTo2(tx.amount || 0),
          ref: { type: "transaction", id: String(tx._id) },
        }));
        const commissionTotal = roundTo2(
          commissionTxs.reduce((s, t) => s + (t.amount || 0), 0)
        );

        const expensesTotal = roundTo2(
          (monthOnly ? bizExpMonth : bizExpAll).reduce((s, t) => s + (t.amount || 0), 0)
        );
        const profitBase = roundTo2((monthOnly ? roundTo2(monthProfit) : realizedProfit) + commissionTotal);
        const total = roundTo2(profitBase - expensesTotal);

        result = {
          metric,
          title: monthOnly ? "ربح هذا الشهر" : "صافي الربح",
          definition:
            "ربح الصفقات المباعة (سعر البيع − متوسط التكلفة) ناقص مصروفات التجارة.",
          formula: [
            { label: monthOnly ? "أرباح مبيعات وعمولات الشهر" : "أرباح المبيعات والعمولات", value: profitBase, op: "+" },
            { label: "مصروفات التجارة", value: expensesTotal, op: "-" },
            { label: monthOnly ? "ربح الشهر" : "صافي الربح", value: total, op: "=" },
          ],
          items: [...sales, ...commissionRows, ...expenseRows],
          total,
          emptyMessage: "لا توجد مبيعات أو مصروفات في هذه الفترة.",
        };
        break;
      }

      // ── income (personal) ─────────────────────────────────
      case "income": {
        const txs = await Transaction.find({
          scope: "personal",
          date: { $gte: monthStart, $lt: monthEnd },
          $or: [{ type: "income" }, { type: "deposit", categoryId: { $ne: null } }],
        })
          .populate("categoryId", "name")
          .sort({ date: 1 })
          .lean();

        const items: BreakdownItem[] = txs.map((tx) => {
          const cat = typeof tx.categoryId === "object" && tx.categoryId ? (tx.categoryId as { name?: string }).name : undefined;
          return {
            label: cat || (tx.type === "income" ? "دخل" : "إيداع"),
            sublabel: fmtDate(tx.date),
            value: roundTo2(tx.amount || 0),
            ref: { type: "transaction", id: String(tx._id) },
          };
        });
        const total = roundTo2(items.reduce((s, i) => s + i.value, 0));

        result = {
          metric,
          title: "الدخل الشخصي",
          definition:
            "دخلك الشخصي في الشهر المحدد: الراتب وأي دخل مصنّف، دون الإيداعات الافتتاحية.",
          formula: [{ label: "مجموع الدخل", value: total, op: "=" }],
          items,
          total,
          emptyMessage: "لا يوجد دخل مسجّل في هذا الشهر.",
        };
        break;
      }

      // ── mutualAccounts ────────────────────────────────────
      case "mutualAccounts": {
        const mixed = personsWithBalance.filter((p) => p.accountType === "mixed");
        const total = roundTo2(mixed.reduce((s, p) => s + p.balance, 0));
        result = {
          metric,
          title: "حسابات متبادلة",
          definition:
            "صافي حسابك مع من تتعامل معهم تجارياً وشخصياً؛ موجب يعني أنهم مدينون لك.",
          formula: [{ label: "صافي الحسابات المتبادلة", value: total, op: "=" }],
          items: mixed.map((p) => ({
            label: p.name,
            value: p.balance,
            ref: { type: "person", id: p._id },
          })),
          total,
          emptyMessage: "لا توجد حسابات متبادلة.",
        };
        break;
      }

      // ── personalLiabilities ───────────────────────────────
      case "personalLiabilities": {
        const personal = personsWithBalance.filter((p) => p.accountType === "personal");
        const liabilities = roundTo2(
          personal.filter((p) => p.balance < 0).reduce((s, p) => s + Math.abs(p.balance), 0)
        );
        result = {
          metric,
          title: "الالتزامات الشخصية",
          definition: "ما عليك لأطراف شخصية.",
          formula: [{ label: "إجمالي الالتزامات", value: liabilities, op: "=" }],
          items: personal
            .filter((p) => p.balance < 0)
            .sort((a, b) => a.balance - b.balance)
            .map((p) => ({
              label: p.name,
              value: roundTo2(Math.abs(p.balance)),
              ref: { type: "person", id: p._id },
            })),
          total: liabilities,
          emptyMessage: "لا توجد التزامات شخصية.",
        };
        break;
      }

      // ── netWorth (all view) ───────────────────────────────
      case "netWorth": {
        const total = roundTo2(liquidity + inventoryValue + debtsOwedToMe - debtsIOwe);

        result = {
          metric,
          title: "مُتوقع ما أملك",
          definition:
            "صافي ثروتك: ما في محافظك + قيمة المخزون والاحتياطي بسعر الشراء + ما يُستحق لك من الجميع − ما عليك للجميع.",
          formula: [
            { label: "المحافظ", value: liquidity, op: "+" },
            { label: "المخزون", value: inventoryValue, op: "+" },
            { label: "المدينون", value: debtsOwedToMe, op: "+" },
            { label: "الدائنون", value: debtsIOwe, op: "-" },
            { label: "مُتوقع ما أملك", value: total, op: "=" },
          ],
          items: [
            { label: "المحافظ", value: liquidity, metricKey: "wallets" },
            { label: "الأصول", value: inventoryValue, metricKey: "assetsAll" },
            { label: "الاحتياطي", sublabel: "جزء من الأصول", value: reserveValue, metricKey: "reserve" },
            {
              label: "قابل للضخ",
              sublabel: "المحافظ + الاحتياطي",
              value: roundTo2(liquidity + reserveValue),
              metricKey: "deployable",
            },
            { label: "المدينون", value: debtsOwedToMe, metricKey: "owedToMeAll" },
            { label: "الدائنون", value: debtsIOwe, metricKey: "iOweAll" },
          ],
          total,
        };
        break;
      }

      // ── assetsAll (all view) ──────────────────────────────
      case "assetsAll": {
        const rows: BreakdownItem[] = productsWithStock
          .filter((p) => p.quantity > 0)
          .sort((a, b) => b.inventoryValue - a.inventoryValue)
          .map((p) => ({
            label: p.name,
            sublabel: `الكمية: ${fmtQty(p.quantity)}`,
            value: roundTo2(p.inventoryValue),
            ref: { type: "product", id: String(p._id) },
          }));
        result = {
          metric,
          title: "الأصول",
          definition:
            "قيمة كل ما تملكه من منتجات (تجارة واحتياطي) بسعر الشراء (متوسط التكلفة × الكمية) دون بيع.",
          formula: [{ label: "قيمة الأصول", value: inventoryValue, op: "=" }],
          items: rows,
          total: inventoryValue,
          emptyMessage: "لا توجد أصول حالياً.",
        };
        break;
      }

      // ── owedToMeAll (all view) ────────────────────────────
      case "owedToMeAll": {
        result = {
          metric,
          title: "المدينون",
          definition: "ما يُستحق لك من جميع الأشخاص، بغض النظر عن نوع الحساب.",
          formula: [{ label: "إجمالي المستحق لك", value: debtsOwedToMe, op: "=" }],
          items: personsWithBalance
            .filter((p) => p.balance > 0)
            .sort((a, b) => b.balance - a.balance)
            .map((p) => ({
              label: p.name,
              value: p.balance,
              ref: { type: "person", id: p._id },
            })),
          total: debtsOwedToMe,
          emptyMessage: "لا توجد مبالغ مستحقة لك.",
        };
        break;
      }

      // ── iOweAll (all view) ────────────────────────────────
      case "iOweAll": {
        result = {
          metric,
          title: "الدائنون",
          definition: "ما عليك لجميع الأشخاص، بغض النظر عن نوع الحساب.",
          formula: [{ label: "إجمالي ما عليك", value: debtsIOwe, op: "=" }],
          items: personsWithBalance
            .filter((p) => p.balance < 0)
            .sort((a, b) => a.balance - b.balance)
            .map((p) => ({
              label: p.name,
              value: roundTo2(Math.abs(p.balance)),
              ref: { type: "person", id: p._id },
            })),
          total: debtsIOwe,
          emptyMessage: "لا توجد مبالغ عليك.",
        };
        break;
      }

      // ── debtsNet (all view) ───────────────────────────────
      case "debtsNet": {
        const net = roundTo2(debtsOwedToMe - debtsIOwe);
        result = {
          metric,
          title: "الديون",
          definition: "صافي الديون: ما يُستحق لك ناقص ما عليك لجميع الأشخاص.",
          formula: [
            { label: "المدينون", value: debtsOwedToMe, op: "+" },
            { label: "الدائنون", value: debtsIOwe, op: "-" },
            { label: "الصافي", value: net, op: "=" },
          ],
          items: [
            { label: "المدينون", value: debtsOwedToMe, metricKey: "owedToMeAll" },
            { label: "الدائنون", value: debtsIOwe, metricKey: "iOweAll" },
          ],
          total: net,
        };
        break;
      }

      // ── personalExpenses (personal view) ──────────────────
      case "personalExpenses": {
        const txs = await Transaction.find({
          type: "expense",
          scope: "personal",
          date: { $gte: monthStart, $lt: monthEnd },
        })
          .populate("categoryId", "name")
          .sort({ date: 1 })
          .lean();

        const items: BreakdownItem[] = txs.map((tx) => {
          const cat = typeof tx.categoryId === "object" && tx.categoryId ? (tx.categoryId as { name?: string }).name : undefined;
          return {
            label: cat || "مصروف",
            sublabel: fmtDate(tx.date),
            value: roundTo2(tx.amount || 0),
            ref: { type: "transaction", id: String(tx._id) },
          };
        });
        const total = roundTo2(items.reduce((s, i) => s + i.value, 0));

        result = {
          metric,
          title: "المصروفات الشخصية",
          definition: "مصروفاتك الشخصية في الشهر المحدد.",
          formula: [{ label: "مجموع المصروفات", value: total, op: "=" }],
          items,
          total,
          emptyMessage: "لا توجد مصروفات في هذا الشهر.",
        };
        break;
      }

      // ── personalNet (personal view) ───────────────────────
      case "personalNet": {
        const [incomeTxs, expenseTxs] = await Promise.all([
          Transaction.find({
            scope: "personal",
            date: { $gte: monthStart, $lt: monthEnd },
            $or: [{ type: "income" }, { type: "deposit", categoryId: { $ne: null } }],
          }).lean(),
          Transaction.find({
            type: "expense",
            scope: "personal",
            date: { $gte: monthStart, $lt: monthEnd },
          }).lean(),
        ]);
        const incomeTotal = roundTo2(incomeTxs.reduce((s, t) => s + (t.amount || 0), 0));
        const expensesTotal = roundTo2(expenseTxs.reduce((s, t) => s + (t.amount || 0), 0));
        const net = roundTo2(incomeTotal - expensesTotal);

        result = {
          metric,
          title: "صافي الشهر",
          definition: "دخلك الشخصي في الشهر المحدد ناقص مصروفاتك الشخصية.",
          formula: [
            { label: "الدخل", value: incomeTotal, op: "+" },
            { label: "المصروفات", value: expensesTotal, op: "-" },
            { label: "الصافي", value: net, op: "=" },
          ],
          items: [
            { label: "الدخل", value: incomeTotal, metricKey: "income" },
            { label: "المصروفات", value: expensesTotal, metricKey: "personalExpenses" },
          ],
          total: net,
        };
        break;
      }
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error("GET /api/finance/summary/breakdown error:", err);
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
