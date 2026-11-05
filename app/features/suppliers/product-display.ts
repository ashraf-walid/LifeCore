// app/features/suppliers/product-display.ts
// حسابات عرض المنتج المشتركة بين صفحة الموردين ودرج التفاصيل.
import type { ClientSupplierProduct } from "./client-types";

/** بعد هذه المدة يُعتبر السعر قديماً ويُنبَّه عليه. */
export const STALE_DAYS = 30;

type SpecsSource = Pick<ClientSupplierProduct, "cpu" | "ram" | "storage" | "screenSize" | "gpu" | "specs">;
type PriceSource = Pick<ClientSupplierProduct, "priceHistory">;

/** سطر المواصفات الموحّد: المواصفات الهيكلية، وإلا الحقل النصي `specs`. */
export const specsLine = (p: SpecsSource): string =>
    [p.cpu, p.ram, p.storage, p.screenSize, p.gpu]
        .map((v) => (v ?? "").trim())
        .filter(Boolean)
        .join(" · ") || (p.specs ?? "").trim();

/**
 * تاريخ آخر تغيير سعر (ISO) من آخر عنصر في `priceHistory`، أو null إن لم يوجد سجل.
 * ملاحظة: قائمة /api/suppliers تُرسل آخر عنصر فقط لتوفير الحجم.
 */
export const priceUpdatedAt = (p: PriceSource): string | null => {
    const last = p.priceHistory?.[p.priceHistory.length - 1];
    if (!last?.date) return null;
    const d = new Date(last.date);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** عمر السعر بالأيام (0 = اليوم)، أو null إن تعذّر تحديده. */
export const priceAgeDays = (p: PriceSource): number | null => {
    const d = priceUpdatedAt(p);
    if (!d) return null;
    return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000));
};

/** صياغة عربية لعمر السعر: «اليوم»، «منذ يومين»، «منذ 11 يوماً»، «منذ شهرين»... */
export const ageLabel = (days: number): string => {
    const d = Math.max(0, Math.floor(days));
    if (d === 0) return "اليوم";
    if (d === 1) return "منذ يوم";
    if (d === 2) return "منذ يومين";
    if (d < 30) return d <= 10 ? `منذ ${d} أيام` : `منذ ${d} يوماً`;

    if (d < 365) {
        const m = Math.floor(d / 30);
        if (m === 1) return "منذ شهر";
        if (m === 2) return "منذ شهرين";
        return m <= 10 ? `منذ ${m} أشهر` : `منذ ${m} شهراً`;
    }

    const y = Math.floor(d / 365);
    if (y === 1) return "منذ سنة";
    if (y === 2) return "منذ سنتين";
    return y <= 10 ? `منذ ${y} سنوات` : `منذ ${y} سنة`;
};
