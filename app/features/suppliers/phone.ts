// app/features/suppliers/phone.ts
// أدوات آمنة للعميل لتحويل رقم المورد إلى روابط اتصال/واتساب قابلة للنقر.
// مفصولة عن utils.ts (الذي يستورد next/server) لتصلح للاستخدام في المكوّنات.

/** يحوّل الأرقام العربية-الهندية (٠-٩) إلى أرقام لاتينية. */
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/** رابط اتصال: يبقي الأرقام وعلامة + فقط. */
export const telHref = (raw: string): string => `tel:${latin(raw).replace(/[^\d+]/g, "")}`;

/**
 * يحوّل الرقم إلى صيغة دولية مصرية للاستخدام مع wa.me، أو null إن تعذّر.
 * - موبايل مصري محلي (010/011/012/015 + 8 أرقام) ← يضيف بادئة 2.
 * - صيغة 20 الدولية تبقى كما هي.
 * - صيغة 00 الدولية ← تُحوّل إلى البادئة الدولية.
 * - رقم يبدأ بـ + (دولي آخر) وبطول معقول ← يُستخدم كما هو.
 * - الأرقام الأرضية أو غير المعروفة ← null (بلا زر واتساب).
 */
export const waNumber = (raw: string): string | null => {
  const d = latin(raw).replace(/\D/g, "");
  if (/^01[0125]\d{8}$/.test(d)) return "2" + d;      // موبايل مصري محلي
  if (/^201[0125]\d{8}$/.test(d)) return d;           // 20xxxxxxxxxx
  if (/^00\d{10,}$/.test(d)) return d.slice(2);       // صيغة 00 الدولية
  if (raw.trim().startsWith("+") && d.length >= 10 && d.length <= 15) return d; // دولي آخر
  return null;                                        // أرضي أو غير معروف: بلا زر واتساب
};

/** رابط واتساب، أو undefined إن كان الرقم غير صالح. */
export const whatsappHref = (raw: string): string | undefined => {
  const n = waNumber(raw);
  return n ? `https://wa.me/${n}` : undefined;
};
