// import { NextRequest, NextResponse } from "next/server";
// import { Types } from "mongoose";
// import { connectDB, withTransactionSafe } from "@/lib/mongodb";
// import { Wallet } from "@/features/finance/models";
// import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
// import {
//   syncAllWalletCachedBalances,
//   syncWalletCachedBalance,
//   roundTo2,
// } from "@/features/finance/services/finance-calculator";

// ─────────────────────────────────────────────
// POST /api/finance/wallets/sync
// Self-heal endpoint: recomputes true wallet balance (SSOT replay) for every
// wallet and overwrites Wallet.balance cached snapshot.
//
// Query params:
//   walletId (optional) → sync only ONE wallet instead of the whole set.
//
// Always returns a human-readable report including drift per wallet.
// ─────────────────────────────────────────────
// export async function POST(req: NextRequest) {
//   try {
//     requireAdmin(req);
//     await connectDB();

//     const { searchParams } = new URL(req.url);
//     const singleWalletId = searchParams.get("walletId");

//     const { report, summary } = await withTransactionSafe(async (session) => {
//       let perWallet: Awaited<ReturnType<typeof syncAllWalletCachedBalances>>;

//       if (singleWalletId && Types.ObjectId.isValid(singleWalletId)) {
//         const { before, after, drift } = await syncWalletCachedBalance(singleWalletId, { session });
//         const walletDoc = await Wallet.findById(singleWalletId).session(session).select("name").lean();
//         perWallet = [{
//           walletId: singleWalletId,
//           name: walletDoc?.name || "محفظة واحدة",
//           before,
//           after,
//           drift,
//         }];
//       } else {
//         perWallet = await syncAllWalletCachedBalances({ session });
//       }

//       const totalDrift = perWallet.reduce((s, r) => s + r.drift, 0);
//       const withDrift = perWallet.filter((r) => Math.abs(r.drift) > 1e-6);

//       return {
//         report: perWallet.map((r) => ({
//           ...r,
//           before: roundTo2(r.before),
//           after: roundTo2(r.after),
//           drift: roundTo2(r.drift),
//           driftAbs: roundTo2(Math.abs(r.drift)),
//           hadDrift: Math.abs(r.drift) > 1e-6,
//         })),
//         summary: {
//           totalWallets: perWallet.length,
//           walletsWithDrift: withDrift.length,
//           totalDrift: roundTo2(totalDrift),
//           totalDriftAbs: roundTo2(Math.abs(totalDrift)),
//           healed: withDrift.length > 0,
//         },
//       };
//     });

//     return NextResponse.json({
//       ok: true,
//       summary,
//       report,
//       message:
//         summary.walletsWithDrift === 0
//           ? "المحافظ متسقة تماماً — لا يوجد انحراف."
//           : `تمت مزامنة ${summary.walletsWithDrift} من أصل ${summary.totalWallets} محفظة وتمت إزالة الانحراف التجميعي ${summary.totalDriftAbs} ج.م.`,
//     });
//   } catch (err) {
//     console.error("POST /api/finance/wallets/sync error:", err);
//     if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
//     if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
//     const message = err instanceof Error ? err.message : String(err);
//     return NextResponse.json({ error: message }, { status: 500 });
//   }
// }
