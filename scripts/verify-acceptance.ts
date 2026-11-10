// scripts/verify-acceptance.ts
/* eslint-disable @typescript-eslint/no-explicit-any */
//
// Acceptance verification for the LifeCore finance module.
//
//   npx tsx scripts/verify-acceptance.ts
//
// Connects to the REAL database (read-only) and prints PASS / FAIL per line.
// Figures are read through the exact same route handlers the UI calls
// (/api/finance/summary and /api/finance/summary/breakdown) so what is checked
// is precisely what the app renders. Exit code 0 = all pass, 1 = any failure.
//
// Nothing here writes to the DB.

import fs from "node:fs";
import path from "node:path";

// ─────────────────────────────────────────────────────────────────────────────
// Env loader — a standalone tsx script does not get .env.local automatically.
// ─────────────────────────────────────────────────────────────────────────────
function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const p = path.join(process.cwd(), file);
    if (!fs.existsSync(p)) continue;
    for (const raw of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  }
}
loadEnv();

// ─────────────────────────────────────────────────────────────────────────────
// Tiny assertion harness
// ─────────────────────────────────────────────────────────────────────────────
const EPS = 1e-6;
const fmt = (v: unknown) =>
  typeof v === "number"
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v)
    : JSON.stringify(v);

function equal(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < EPS;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  }
  return a === b;
}

interface Line {
  label: string;
  ok: boolean;
  detail?: string;
}
const lines: Line[] = [];

function check(label: string, actual: unknown, expected: unknown) {
  const ok = equal(actual, expected);
  lines.push({ label, ok, detail: ok ? undefined : `expected ${fmt(expected)}, got ${fmt(actual)}` });
}

const MONTH_A = "2026-10";
const MONTH_B = "2026-11";

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────
async function main() {
  const jwt = (await import("jsonwebtoken")).default;
  const { NextRequest } = await import("next/server");
  const { connectDB } = await import("../app/lib/mongodb");
  const { Transaction } = await import("../app/features/finance/models");
  const { GET: getSummary } = await import("../app/api/finance/summary/route");
  const { GET: getBreakdown } = await import("../app/api/finance/summary/breakdown/route");

  await connectDB();

  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not defined (checked .env.local / .env).");
  const token = jwt.sign({ role: "owner", sub: "verify-acceptance" }, secret, { expiresIn: "5m" });

  const call = async (handler: any, url: string) => {
    const req = new NextRequest(url, { headers: { cookie: `auth-token=${token}` } });
    const res = await handler(req);
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${url} → ${res.status}: ${json?.error ?? JSON.stringify(json)}`);
    return json;
  };

  const summary = (month?: string) =>
    call(getSummary, `http://localhost/api/finance/summary${month ? `?month=${month}` : ""}`);
  const breakdown = (metric: string, month?: string) =>
    call(
      getBreakdown,
      `http://localhost/api/finance/summary/breakdown?metric=${metric}${month ? `&month=${month}` : ""}`
    );

  // ── Fetch the data once ────────────────────────────────────
  const s = await summary(); // current Cairo month (for month-independent values)
  const sA = await summary(MONTH_A);
  const sB = await summary(MONTH_B);

  // ── 1. Net worth ───────────────────────────────────────────
  check("net worth = 75804", s.netWorth, 75804);

  // ── 2. Wallets ─────────────────────────────────────────────
  const walletBalances = [...s.wallets.map((w: any) => w.balance)].sort((a: number, b: number) => b - a);
  check("wallets balances (sorted desc) = [19000, 1064, 250, 45]", walletBalances, [19000, 1064, 250, 45]);

  // ── 3. Transaction scope counts (straight from the DB) ─────
  const [noScope, bizScope, perScope] = await Promise.all([
    Transaction.countDocuments({ scope: null }),
    Transaction.countDocuments({ scope: "business" }),
    Transaction.countDocuments({ scope: "personal" }),
  ]);
  check("transactions without scope = 24", noScope, 24);
  check("transactions scope=business = 19", bizScope, 19);
  check("transactions scope=personal = 107", perScope, 107);

  // ── 4. Business figures ────────────────────────────────────
  check("business realizedProfit = 4830", s.business.realizedProfit, 4830);
  check("business businessExpensesTotal = 0", s.business.businessExpensesTotal, 0);
  check("business netProfit = 4830", s.business.netProfit, 4830);
  check("business inventoryValue = 23400", s.business.inventoryValue, 23400);
  check("business receivables = 14950", s.business.receivables, 14950);
  check("business payables = 0", s.business.payables, 0);
  check("business workingCapital = 38350", s.business.workingCapital, 38350);

  // ── 5. Mutual accounts — الشحات = +450 ─────────────────────
  const shahat = (s.business.mutualAccounts as any[]).find((m) => String(m.name).includes("الشحات"));
  check("mutualAccounts الشحات net = +450", shahat?.net, 450);

  // ── 6. profitThisMonth per month ───────────────────────────
  check(`business profitThisMonth (${MONTH_A}) = 4830`, sA.business.profitThisMonth, 4830);
  check(`business profitThisMonth (${MONTH_B}) = 0`, sB.business.profitThisMonth, 0);

  // ── 7. Reserve & deployable ────────────────────────────────
  check("reserve value = 23600", s.reserve.value, 23600);
  check("deployable = 43959", s.deployable, 43959);

  // ── 8. Personal liabilities ────────────────────────────────
  check("personal liabilities = 6955", s.personal.liabilities, 6955);

  // ── 9. Personal month figures ──────────────────────────────
  check(`personal income (${MONTH_A}) = 7865`, sA.personal.incomeThisMonth, 7865);
  check(`personal expenses (${MONTH_A}) = 8669`, sA.personal.expensesThisMonth, 8669);
  check(`personal net (${MONTH_A}) = -804`, sA.personal.netThisMonth, -804);
  check(`personal income (${MONTH_B}) = 5035`, sB.personal.incomeThisMonth, 5035);
  check(`personal expenses (${MONTH_B}) = 1976`, sB.personal.expensesThisMonth, 1976);
  check(`personal net (${MONTH_B}) = 3059`, sB.personal.netThisMonth, 3059);

  // ── 10. Every breakdown.total === its matching summary figure ──
  // Month-scoped metrics are compared against MONTH_A on both sides.
  const summaryValue: Record<string, () => number> = {
    deployable: () => sA.deployable,
    reserve: () => sA.reserve.value,
    inventory: () => sA.business.inventoryValue,
    receivables: () => sA.business.receivables,
    payables: () => sA.business.payables,
    workingCapital: () => sA.business.workingCapital,
    netProfit: () => sA.business.netProfit,
    profitThisMonth: () => sA.business.profitThisMonth,
    income: () => sA.personal.incomeThisMonth,
    mutualAccounts: () =>
      (sA.business.mutualAccounts as any[]).reduce((acc, m) => acc + (m.net ?? 0), 0),
    personalLiabilities: () => sA.personal.liabilities,
    netWorth: () => sA.netWorth,
  };

  for (const metric of Object.keys(summaryValue)) {
    const bd = await breakdown(metric, MONTH_A);
    check(`breakdown.${metric}.total === summary (${MONTH_A})`, bd.total, summaryValue[metric]());
  }

  // ── Report ─────────────────────────────────────────────────
  console.log("\n══════════════════════════════════════════════════════════");
  console.log("  LifeCore finance — acceptance verification");
  console.log(`  month A = ${MONTH_A} · month B = ${MONTH_B}`);
  console.log("══════════════════════════════════════════════════════════\n");

  for (const l of lines) {
    console.log(`${l.ok ? "PASS" : "FAIL"}  ${l.label}${l.detail ? `  →  ${l.detail}` : ""}`);
  }

  const failed = lines.filter((l) => !l.ok).length;
  const passed = lines.length - failed;
  console.log("\n──────────────────────────────────────────────────────────");
  console.log(`  ${passed} passed · ${failed} failed · ${lines.length} total`);
  console.log("──────────────────────────────────────────────────────────\n");

  await (await import("mongoose")).default.disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error("\n❌ verify-acceptance crashed:", err);
  try {
    await (await import("mongoose")).default.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
