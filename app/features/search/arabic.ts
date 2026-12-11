// features/search/arabic.ts
// ─────────────────────────────────────────────────────────────────────────────
// Arabic-insensitive search matching — pure, dependency-free, shared by the
// server search endpoint and client-side local search (missions/notes/…).
//
// Normalization follows the same rules as Amanat's search-utils
// (أإآ→ا, ى→ي, ة→ه, ؤ→و, tatweel removed), plus diacritics, ئ→ي and
// Arabic-Indic digits. On top of that, token matching tolerates small typos
// (Damerau distance ≤1, ≤2 for long tokens) so «زبداى» still finds «زبادي»
// and a mistyped entry can be found instead of duplicated.
// ─────────────────────────────────────────────────────────────────────────────

export function normalizeArabic(text: string | null | undefined): string {
  if (!text) return "";
  return String(text)
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, "") // diacritics (tashkeel)
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ـ/g, "") // tatweel
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  return normalizeArabic(text).split(" ").filter(Boolean);
}

/** Damerau–Levenshtein distance, early-exiting above `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = new Array(b.length + 1);
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  let curr: number[] = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      // Adjacent transposition («زبداي» ↔ «زبادي») counts as one edit.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        curr[j] = Math.min(curr[j], prev2[j - 2] + 1);
      }
      rowMin = Math.min(rowMin, curr[j]);
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j += 1) prev2[j] = prev[j];
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

function tokenMatches(queryToken: string, haystackTokens: string[], haystack: string): boolean {
  if (haystack.includes(queryToken)) return true;
  if (queryToken.length < 4) return false;
  const max = queryToken.length >= 8 ? 2 : 1;
  return haystackTokens.some(
    (t) => Math.abs(t.length - queryToken.length) <= max && editDistance(queryToken, t, max) <= max
  );
}

/**
 * Every query token must match somewhere in the haystack (any order).
 * Returns a score (higher = better) or 0 for no match: exact substring
 * matches outrank typo-tolerant ones.
 */
export function searchScore(haystack: string, query: string): number {
  const qTokens = tokens(query);
  if (qTokens.length === 0) return 0;
  const h = normalizeArabic(haystack);
  if (!h) return 0;
  const hTokens = h.split(" ").filter(Boolean);

  let score = 0;
  for (const qt of qTokens) {
    if (h.includes(qt)) {
      score += 2;
    } else if (tokenMatches(qt, hTokens, h)) {
      score += 1;
    } else {
      return 0;
    }
  }
  return score;
}

export function matchesSearch(haystack: string, query: string): boolean {
  return searchScore(haystack, query) > 0;
}
