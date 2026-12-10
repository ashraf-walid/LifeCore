// app/features/finance/services/insights.ts
//
// Pure, dependency-free rule engine that turns already-computed summary figures
// plus two light aggregates into short Arabic observations ("insights").
//
// Every insight is a FACT phrased neutrally — never an order and never
// buying/selling/investing advice. Texts may only use percentages, days and
// names (no monetary amounts).

/** A ≤20% shift in personal spending is not worth surfacing. */
export const PACE_THRESHOLD = 0.2;
/** A receivable with no movement for this many days is considered stale. */
export const STALE_DAYS = 45;
/** Month-to-date rules stay silent until this many days have elapsed. */
export const MIN_ELAPSED_DAYS = 7;
/** At most this many insights are ever shown (the card slices to this). */
export const MAX_SHOWN = 3;
/** A trading product in stock longer than this is tied-up capital. */
export const STALE_STOCK_DAYS = 60;
/** One category taking at least this share of personal spend is worth naming. */
export const CATEGORY_SHARE_THRESHOLD = 0.3;

const DAY_MS = 24 * 60 * 60 * 1000;

export type MetricKey = "personalExpenses" | "owedToMeAll" | "iOweAll";

export interface Insight {
  id: string;
  tone: "warn" | "info";
  scope: "personal" | "business" | "all";
  text: string;
  metric?: MetricKey;
}

export interface InsightsInput {
  /** Personal expenses in the current window (month-to-date). */
  expensesThisMonth: number;
  /** Personal expenses in the equal-length window one month earlier. */
  expensesPrevWindow: number;
  /** Category with the largest increase in the same comparison. */
  topRisingCategory: string | null;
  /** Trade profit for the selected month. */
  profitThisMonth: number;
  /** Total you owe (absolute) and your current liquidity. */
  debtsIOwe: number;
  liquidity: number;
  /** Persons who owe you money, with the ms timestamp of their last movement. */
  owedPersons: Array<{ name: string; lastActivity: number | null }>;
  /** Personal income recorded in the current window (month-to-date). */
  incomeThisMonth: number;
  /** Largest personal-expense category this window and its share (0..1). */
  topCategory: { name: string; share: number } | null;
  /** Trading products still in stock, with whole days since first purchase. */
  stockProducts: Array<{ name: string; daysInStock: number }>;
  /** Names of people who owe you money with no installment plan active. */
  owedWithoutPlan: string[];
  /** Whole days elapsed since the start of the displayed window. */
  elapsedDays: number;
  /** Injected clock (ms) so the function stays pure and testable. */
  now: number;
}

const pct = (ratio: number) => Math.round(ratio * 100);

export function buildInsights(input: InsightsInput): Insight[] {
  const out: Insight[] = [];
  const { expensesThisMonth: cur, expensesPrevWindow: prev } = input;
  // Month-to-date figures are noisy early in the month — hold the pace and
  // no-profit observations until enough of the window has actually elapsed.
  const early = input.elapsedDays < MIN_ELAPSED_DAYS;

  // ── 1. Personal spending pace vs. the same window last month ──
  if (!early && prev > 0 && Math.abs(cur - prev) / prev >= PACE_THRESHOLD) {
    const change = (cur - prev) / prev;
    if (change > 0) {
      out.push({
        id: "pace_up",
        tone: "warn",
        scope: "personal",
        text: `مصروفاتك الشخصية أعلى بـ${pct(change)}% من نفس الفترة الشهر الماضي${
          input.topRisingCategory ? `، وأكبر زيادة في «${input.topRisingCategory}»` : ""
        }`,
        metric: "personalExpenses",
      });
    } else {
      out.push({
        id: "pace_down",
        tone: "info",
        scope: "personal",
        text: `مصروفاتك الشخصية أقل بـ${pct(-change)}% من نفس الفترة الشهر الماضي`,
        metric: "personalExpenses",
      });
    }
  }

  // ── 2. Stale receivables (business) ────────────────────────────
  // A person with no recorded movement is never assumed stale; that would be
  // an absence of data, not evidence of inactivity.
  const stale = input.owedPersons.filter(
    (p): p is { name: string; lastActivity: number } =>
      p.lastActivity !== null && input.now - p.lastActivity > STALE_DAYS * DAY_MS
  );
  if (stale.length > 0) {
    const oldest = [...stale].sort((a, b) => a.lastActivity - b.lastActivity)[0];
    out.push({
      id: "stale",
      tone: "warn",
      scope: "business",
      text: `لك عند ${stale.length} أشخاص مبالغ لم تتحرك منذ أكثر من ${STALE_DAYS} يوماً، والأقدم: «${oldest.name}»`,
      metric: "owedToMeAll",
    });
  }

  // ── 3. Personal draw vs. trade profit ──────────────────────────
  if (input.profitThisMonth > 0) {
    const ratio = cur / input.profitThisMonth;
    // Below half the month's profit the comparison carries no signal.
    if (ratio >= 0.5) {
      out.push({
        id: "draw",
        tone: ratio >= 1 ? "warn" : "info",
        scope: "all",
        text: `مصروفاتك الشخصية تمثل ${pct(ratio)}% من ربح التجارة هذا الشهر`,
        metric: "personalExpenses",
      });
    }
  } else if (!early && cur > 0) {
    out.push({
      id: "draw_none",
      tone: "warn",
      scope: "all",
      text: "لا يوجد ربح تجارة محقق هذا الشهر حتى الآن",
    });
  }

  // ── 4. Obligations vs. liquidity ───────────────────────────────
  if (input.debtsIOwe > input.liquidity) {
    out.push({
      id: "obligations",
      tone: "warn",
      scope: "all",
      text: "ما عليك أكبر من سيولتك الحالية",
      metric: "iOweAll",
    });
  }

  // ── 5. Personal expenses vs. recorded income ───────────────────
  // The app never compared the two before: spending can quietly run at a
  // multiple of recorded income while every other rule stays silent.
  if (!early && input.incomeThisMonth > 0 && cur > input.incomeThisMonth) {
    out.push({
      id: "income_gap",
      tone: "warn",
      scope: "personal",
      text: `مصروفاتك الشخصية أعلى من دخلك المسجل هذا الشهر بـ${pct(cur / input.incomeThisMonth - 1)}%`,
      metric: "personalExpenses",
    });
  }

  // ── 6. One category dominating personal spend ──────────────────
  if (!early && input.topCategory && input.topCategory.share >= CATEGORY_SHARE_THRESHOLD) {
    out.push({
      id: "category_share",
      tone: input.topCategory.share >= 0.5 ? "warn" : "info",
      scope: "personal",
      text: `«${input.topCategory.name}» يمثل ${pct(input.topCategory.share)}% من مصروفاتك الشخصية هذا الشهر`,
      metric: "personalExpenses",
    });
  }

  // ── 7. Trading stock sitting unsold ────────────────────────────
  const staleStock = input.stockProducts
    .filter((p) => p.daysInStock > STALE_STOCK_DAYS)
    .sort((a, b) => b.daysInStock - a.daysInStock);
  if (staleStock.length > 0) {
    const oldest = staleStock[0];
    out.push({
      id: "stale_inventory",
      tone: "warn",
      scope: "business",
      text:
        staleStock.length === 1
          ? `«${oldest.name}» في المخزون منذ ${oldest.daysInStock} يوماً دون بيع`
          : `عندك ${staleStock.length} منتجات في المخزون منذ أكثر من ${STALE_STOCK_DAYS} يوماً، والأقدم: «${oldest.name}» (${oldest.daysInStock} يوماً)`,
    });
  }

  // ── 8. Credit owed with no installment plan ────────────────────
  // Without an active plan the dues section and push reminders can never
  // fire for this person — the debt exists only as a balance.
  if (input.owedWithoutPlan.length > 0) {
    const [first, ...rest] = input.owedWithoutPlan;
    out.push({
      id: "no_plan",
      tone: "warn",
      scope: "business",
      text: `لك عند «${first}»${rest.length > 0 ? ` و${rest.length} غيره` : ""} مبلغ آجل من غير خطة أقساط مفعّلة — تذكيرات الأقساط لن تعمل عليه`,
      metric: "owedToMeAll",
    });
  }

  // warn before info (stable); the card decides how many of these to show.
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "warn" ? -1 : 1));
}
