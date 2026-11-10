// scripts/backfill-scope.ts
/* eslint-disable @typescript-eslint/no-explicit-any */
//
// One-time backfill of the business/personal scope split.
//
//   npx tsx scripts/backfill-scope.ts            → DRY RUN (prints counts only)
//   npx tsx scripts/backfill-scope.ts --apply    → writes the changes
//
// Idempotent — safe to re-run. This script does NOT create a backup:
// take a backup from the app first (BackupButton → download) before --apply.
//
// What it does:
//   • Product.role   → "reserve" for the gold bar, "trading" for everything else.
//   • Category.scope → "personal" for every category.
//   • Person.accountType → assigned by name (trade / personal / mixed).
//   • Transaction.scope  → mirrors deriveTransactionScope() against the TARGET
//     state (product role → category scope → person accountType). Person-only
//     transactions are OVERWRITTEN to match the person's account type.
//
// Scope never touches wallet balances, person balances, or any temporal
// integrity validator — it only classifies RESULTS / WORKING CAPITAL.

import fs from "node:fs";
import path from "node:path";

// ─────────────────────────────────────────────────────────────────────────────
// Env loader — Next.js loads .env.local automatically; a standalone tsx script
// does not. Load it BEFORE connecting.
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

const RESERVE_PRODUCT_NAME = "سبيكة 4 جرام عيار 21";

type Scope = "business" | "personal";
type ProductRole = "trading" | "reserve";
type AccountType = "trade" | "personal" | "mixed";

// Person account types assigned by exact name (trimmed). Anything not listed
// keeps/gets "personal".
const PERSON_ACCOUNT_TYPES: Record<string, AccountType> = {
  "محمد يونس": "trade",
  "محمد زاهر": "trade",
  "هشام عبدالعزيز": "trade",
  "خالي ياسر": "trade",
  "محمد غانم": "personal",
  "ام فاروق": "personal",
  "اسراء": "personal",
  "رد نقوط سبوع عُمر": "personal",
  "محمد الشحات": "mixed",
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

async function main() {
  const apply = process.argv.includes("--apply");

  const mongoose = (await import("mongoose")).default;
  const { Transaction, Product, Category, Wallet, FinancePerson } =
    await import("../app/features/finance/models");
  const { getWalletBalance, getAllProductsWithStock, getPersonBalance } =
    await import("../app/features/finance/services/finance-calculator");

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined (checked .env.local / .env).");

  await mongoose.connect(uri, { dbName: "lifecore", bufferCommands: false });
  console.log(`\nConnected (db=lifecore). Mode: ${apply ? "APPLY" : "DRY RUN"}`);

  // ── Persons → plan account types by name ──────────────────────────────────
  const persons = await FinancePerson.find().lean();
  const plannedAccountType = new Map<string, AccountType>(); // personId → accountType
  let atTrade = 0, atPersonal = 0, atMixed = 0, atChange = 0;
  const personOps: any[] = [];
  for (const p of persons) {
    const name = (p.name ?? "").trim();
    const accountType: AccountType = PERSON_ACCOUNT_TYPES[name] ?? "personal";
    plannedAccountType.set(p._id.toString(), accountType);
    if (accountType === "trade") atTrade++;
    else if (accountType === "mixed") atMixed++;
    else atPersonal++;
    if (p.accountType !== accountType) atChange++;
    if (apply) {
      personOps.push({ updateOne: { filter: { _id: p._id }, update: { $set: { accountType } } } });
    }
  }

  // ── Products → plan roles ─────────────────────────────────────────────────
  const products = await Product.find().lean();
  const plannedRole = new Map<string, ProductRole>(); // productId → planned role
  let prodReserve = 0, prodTrading = 0, prodReserveChange = 0, prodTradingChange = 0;
  const productOps: any[] = [];
  for (const p of products) {
    const role: ProductRole = p.name === RESERVE_PRODUCT_NAME ? "reserve" : "trading";
    plannedRole.set(p._id.toString(), role);
    if (role === "reserve") {
      prodReserve++;
      if (p.role !== "reserve") prodReserveChange++;
    } else {
      prodTrading++;
      if (p.role !== "trading") prodTradingChange++;
    }
    if (apply) {
      productOps.push({ updateOne: { filter: { _id: p._id }, update: { $set: { role } } } });
    }
  }

  // ── Categories → all personal ─────────────────────────────────────────────
  const categories = await Category.find().lean();
  const plannedCategoryScope = new Map<string, Scope>();
  let catChange = 0;
  for (const c of categories) {
    plannedCategoryScope.set(c._id.toString(), "personal");
    if (c.scope !== "personal") catChange++;
  }

  // ── Transactions → plan scope ─────────────────────────────────────────────
  // Mirrors deriveTransactionScope() exactly, but reads the PLANNED product
  // roles / category scopes / person account types (the live helper reads the
  // DB, which still holds pre-backfill values during a dry run — so we plan
  // against the target state).
  //   transfer   → none
  //   productId  → role === "reserve" ? personal : business
  //   categoryId → category scope (all personal)
  //   personId   → accountType === "trade" ? business : personal
  //   else       → personal
  const transactions = await Transaction.find().lean();
  let txBusiness = 0, txPersonal = 0, txNone = 0, txChange = 0;
  const txOps: any[] = [];

  for (const tx of transactions) {
    let scope: Scope | null;

    if (tx.type === "transfer") {
      scope = null;
    } else if (tx.productId) {
      const role = plannedRole.get(tx.productId.toString());
      scope = role === "reserve" ? "personal" : "business";
    } else if (tx.categoryId) {
      scope = plannedCategoryScope.get(tx.categoryId.toString()) ?? "personal";
    } else if (tx.personId) {
      const accountType = plannedAccountType.get(tx.personId.toString()) ?? "personal";
      scope = accountType === "trade" ? "business" : "personal";
    } else {
      scope = "personal";
    }

    if (scope === "business") txBusiness++;
    else if (scope === "personal") txPersonal++;
    else txNone++;

    const current = (tx.scope ?? null) as Scope | null;
    if (current !== scope) txChange++;

    if (apply) {
      txOps.push(
        scope
          ? { updateOne: { filter: { _id: tx._id }, update: { $set: { scope } } } }
          : { updateOne: { filter: { _id: tx._id }, update: { $unset: { scope: "" } } } }
      );
    }
  }

  const transferCount = transactions.filter((t) => t.type === "transfer").length;

  // ── Plan summary ──────────────────────────────────────────────────────────
  console.log("\n── Plan ────────────────────────────────────────────");
  console.log(
    `Persons:    total ${persons.length} → trade ${atTrade}, personal ${atPersonal}, mixed ${atMixed} (change ${atChange})`
  );
  console.log(
    `Products:   total ${products.length} → reserve ${prodReserve} (change ${prodReserveChange}), trading ${prodTrading} (change ${prodTradingChange})`
  );
  console.log(`Categories: total ${categories.length} → personal ${categories.length} (change ${catChange})`);
  console.log(
    `Transactions: total ${transactions.length} → business ${txBusiness}, personal ${txPersonal}, none ${txNone}  (change ${txChange}, transfers ${transferCount})`
  );

  if (!apply) {
    console.log("\nDRY RUN — nothing written.");
    console.log("Take a backup from the app first (BackupButton), then run:");
    console.log("  npx tsx scripts/backfill-scope.ts --apply\n");
    await mongoose.disconnect();
    return;
  }

  // ── Apply ─────────────────────────────────────────────────────────────────
  console.log("\nApplying…");
  if (personOps.length) await FinancePerson.bulkWrite(personOps);
  if (productOps.length) await Product.bulkWrite(productOps);
  await Category.updateMany({}, { $set: { scope: "personal" } });
  if (txOps.length) await Transaction.bulkWrite(txOps);
  console.log("Applied.");

  // ── Post-apply report ───────────────────────────────────────────────────────
  const allWallets = await Wallet.find({ status: "active" }).lean();
  console.log("\n── Wallet balances ─────────────────────────────────");
  let liquidity = 0;
  for (const w of allWallets) {
    const bal = await getWalletBalance(w._id);
    liquidity += bal;
    console.log(`  ${w.name}: ${fmt(bal)}`);
  }

  const productsWithStock = await getAllProductsWithStock();
  const activeInventory = productsWithStock.filter((p) => p.quantity > 0);
  const inventoryValue = activeInventory.reduce((s, p) => s + p.inventoryValue, 0);

  const tradingProducts = productsWithStock.filter((p) => p.role !== "reserve");
  const reserveProducts = productsWithStock.filter((p) => p.role === "reserve");
  const businessInventoryValue = tradingProducts
    .filter((p) => p.quantity > 0)
    .reduce((s, p) => s + p.inventoryValue, 0);
  const reserveValue = reserveProducts
    .filter((p) => p.quantity > 0)
    .reduce((s, p) => s + p.inventoryValue, 0);
  const realizedProfit = tradingProducts.reduce((s, p) => s + (p.realizedProfit || 0), 0);

  const allPersons = await FinancePerson.find().lean();
  let debtsOwedToMe = 0, debtsIOwe = 0, receivables = 0, payables = 0, liabilities = 0;
  const mutualAccounts: Array<{ name: string; net: number }> = [];
  for (const p of allPersons) {
    const bal = await getPersonBalance(p._id);
    if (bal > 0) debtsOwedToMe += bal;
    else if (bal < 0) debtsIOwe += Math.abs(bal);

    const accountType = (p.accountType as AccountType) ?? "personal";
    if (accountType === "trade") {
      if (bal > 0) receivables += bal;
      else if (bal < 0) payables += Math.abs(bal);
    } else if (accountType === "personal") {
      if (bal < 0) liabilities += Math.abs(bal);
    } else if (accountType === "mixed") {
      mutualAccounts.push({ name: p.name, net: bal });
    }
  }

  const netWorth = liquidity + inventoryValue + debtsOwedToMe - debtsIOwe;
  const workingCapital = businessInventoryValue + receivables - payables;
  const deployable = liquidity + reserveValue;

  const noScope = await Transaction.countDocuments({
    $or: [{ scope: { $exists: false } }, { scope: null }],
  });
  const cBusiness = await Transaction.countDocuments({ scope: "business" });
  const cPersonal = await Transaction.countDocuments({ scope: "personal" });
  const cTrade = await FinancePerson.countDocuments({ accountType: "trade" });
  const cPersonalPersons = await FinancePerson.countDocuments({ accountType: "personal" });
  const cMixed = await FinancePerson.countDocuments({ accountType: "mixed" });

  console.log("\n── Post-apply report ─────────────────────────────────");
  console.log(`  Net worth:               ${fmt(netWorth)}   (liquidity ${fmt(liquidity)}, inventory ${fmt(inventoryValue)})`);
  console.log(`  Business realizedProfit: ${fmt(realizedProfit)}`);
  console.log(`  Business inventory:      ${fmt(businessInventoryValue)}`);
  console.log(`  Business receivables:    ${fmt(receivables)}   payables ${fmt(payables)}`);
  console.log(`  Working capital:         ${fmt(workingCapital)}`);
  console.log(`  Reserve value:           ${fmt(reserveValue)}`);
  console.log(`  Deployable:              ${fmt(deployable)}`);
  console.log(`  Personal liabilities:    ${fmt(liabilities)}`);
  console.log(
    `  Mutual accounts:         ${mutualAccounts.length ? mutualAccounts.map((m) => `${m.name} ${m.net >= 0 ? "+" : ""}${fmt(m.net)}`).join(", ") : "none"}`
  );
  console.log(
    `  Persons by type:         trade ${cTrade}, personal ${cPersonalPersons}, mixed ${cMixed}`
  );
  console.log(`  Transactions without scope: ${noScope}  (expected = transfers = ${transferCount})`);
  console.log(`  Count by scope: business ${cBusiness}, personal ${cPersonal}, none ${noScope}\n`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("\nBackfill failed:", err);
  process.exit(1);
});
