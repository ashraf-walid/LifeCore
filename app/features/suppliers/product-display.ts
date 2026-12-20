// app/features/suppliers/product-display.ts
// Shared product-display calculations between the suppliers page and the details drawer.
import type { ClientSupplierProduct } from "./client-types";

/** After this duration the price is considered stale and flagged. */
export const STALE_DAYS = 30;

type SpecsSource = Pick<ClientSupplierProduct, "cpu" | "ram" | "storage" | "screenSize" | "gpu" | "specs">;
type PriceSource = Pick<ClientSupplierProduct, "priceHistory">;

/** Unified specs line: structural specs, otherwise the text `specs` field. */
export const specsLine = (p: SpecsSource): string =>
    [p.cpu, p.ram, p.storage, p.screenSize, p.gpu]
        .map((v) => (v ?? "").trim())
        .filter(Boolean)
        .join(" · ") || (p.specs ?? "").trim();

/**
 * Date of the last price change (ISO) from the last `priceHistory` entry, or null if no record.
 * Note: the /api/suppliers list sends only the last entry to save size.
 */
export const priceUpdatedAt = (p: PriceSource): string | null => {
    const last = p.priceHistory?.[p.priceHistory.length - 1];
    if (!last?.date) return null;
    const d = new Date(last.date);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Price age in days (0 = today), or null if undetermined. */
export const priceAgeDays = (p: PriceSource): number | null => {
    const d = priceUpdatedAt(p);
    if (!d) return null;
    return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000));
};

/** Arabic wording for price age: «اليوم», «منذ يومين», «منذ 11 يوماً», «منذ شهرين»... */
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
