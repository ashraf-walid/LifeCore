// app/features/suppliers/cpu.ts
// CPU classification for filtering: family (i3/i5/i7/i9/Ultra/Ryzen/Xeon) + generation, from free text like "ci7-4605u" or "ci5 11th".

/** CPU families in the text (may be several: "ci5 / i7 12th Gen" ← ["i5","i7"]). */
export function cpuFamilies(cpu?: string): string[] {
    const s = (cpu ?? "").toLowerCase();
    const out = new Set<string>();
    for (const m of s.matchAll(/ultra\s*([579])|ryzen\s*([3579])|\bc?i\s*([3579])\b/g)) {
        if (m[1]) out.add(`Ultra ${m[1]}`);
        else if (m[2]) out.add(`Ryzen ${m[2]}`);
        else if (m[3]) out.add(`i${m[3]}`);
    }
    if (/\bxeon\b/.test(s)) out.add("Xeon");
    return [...out];
}

/** CPU generation: from "11th" or from the model number (4605u ← 4, 10510u ← 10). null if undetermined. */
export function cpuGeneration(cpu?: string): number | null {
    const s = (cpu ?? "").toLowerCase();
    const th = s.match(/(\d{1,2})\s*(?:st|nd|rd|th)\b/);
    if (th) return Number(th[1]);
    const model = s.match(/-(\d{4,5})[a-z]/);
    if (model) return model[1].length === 5 ? Number(model[1].slice(0, 2)) : Number(model[1][0]);
    return null;
}

/** Does the product match the family filter and minimum generation? (empty filter = matches all) */
export function matchesCpu(cpu: string | undefined, family: string, minGen: number): boolean {
    if (!family && !minGen) return true;
    if (family && !cpuFamilies(cpu).includes(family)) return false;
    if (minGen) {
        const g = cpuGeneration(cpu);
        if (g === null || g < minGen) return false;
    }
    return true;
}
