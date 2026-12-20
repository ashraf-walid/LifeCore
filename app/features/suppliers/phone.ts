// app/features/suppliers/phone.ts
// Client-safe tools to turn a supplier number into clickable call/WhatsApp links.
// Separated from utils.ts (which imports next/server) so it can be used in components.

/** Converts Arabic-Indic digits (٠-٩) to Latin digits. */
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/** Call link: keeps only digits and the + sign. */
export const telHref = (raw: string): string => `tel:${latin(raw).replace(/[^\d+]/g, "")}`;

/**
 * Converts the number to Egyptian international format for wa.me, or null if impossible.
 * - Local Egyptian mobile (010/011/012/015 + 8 digits) ← adds prefix 2.
 * - International 20 form stays as-is.
 * - International 00 form ← converted to the international prefix.
 * - Number starting with + (other international) with a reasonable length ← used as-is.
 * - Landlines or unknown numbers ← null (no WhatsApp button).
 */
export const waNumber = (raw: string): string | null => {
  const d = latin(raw).replace(/\D/g, "");
  if (/^01[0125]\d{8}$/.test(d)) return "2" + d;      // Local Egyptian mobile
  if (/^201[0125]\d{8}$/.test(d)) return d;           // 20xxxxxxxxxx
  if (/^00\d{10,}$/.test(d)) return d.slice(2);       // International 00 form
  if (raw.trim().startsWith("+") && d.length >= 10 && d.length <= 15) return d; // Other international
  return null;                                        // أرضي أو غير معروف: بلا زر واتساب
};

/** WhatsApp link, or undefined if the number is invalid. */
export const whatsappHref = (raw: string): string | undefined => {
  const n = waNumber(raw);
  return n ? `https://wa.me/${n}` : undefined;
};
