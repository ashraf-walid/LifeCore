// app/features/suppliers/cpu.ts
// تصنيف المعالجات للفلترة: عائلة (i3/i5/i7/i9/Ultra/Ryzen/Xeon) + جيل، من نص حر مثل "ci7-4605u" أو "ci5 11th".

/** عائلات المعالج في النص (قد تتعدد: "ci5 / i7 12th Gen" ← ["i5","i7"]). */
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

/** جيل المعالج: من "11th" أو من رقم الموديل (4605u ← 4، 10510u ← 10). null إن تعذّر. */
export function cpuGeneration(cpu?: string): number | null {
    const s = (cpu ?? "").toLowerCase();
    const th = s.match(/(\d{1,2})\s*(?:st|nd|rd|th)\b/);
    if (th) return Number(th[1]);
    const model = s.match(/-(\d{4,5})[a-z]/);
    if (model) return model[1].length === 5 ? Number(model[1].slice(0, 2)) : Number(model[1][0]);
    return null;
}

/** هل يطابق المنتج فلتر العائلة والحد الأدنى للجيل؟ (فلتر فارغ = يطابق الكل) */
export function matchesCpu(cpu: string | undefined, family: string, minGen: number): boolean {
    if (!family && !minGen) return true;
    if (family && !cpuFamilies(cpu).includes(family)) return false;
    if (minGen) {
        const g = cpuGeneration(cpu);
        if (g === null || g < minGen) return false;
    }
    return true;
}
