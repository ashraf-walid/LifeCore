// app/features/suppliers/csv-export.ts
// أدوات بناء وتنزيل ملفات CSV متاحة للعميل والخادم معاً
// (لا تستورد next/server، ولا تلمس document إلا داخل الدوال).

/**
 * صياغة خلية CSV آمنة: تهرّب علامات الاقتباس، وتمنع تنفيذ الحقول التي تبدأ
 * بـ = أو @ أو +/− (غير رقمية) كصيغ عند فتح الملف في Excel. الأرقام والهواتف
 * التي تبدأ بـ ‎+20‎ لا تتأثر.
 */
export const csvCell = (v: unknown): string => {
    let s = String(v ?? "");
    if (/^[=@]|^[+\-](?![\d\s])/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
};

/** يبني نص CSV كامل بترميز UTF-8 مع BOM (ليدعم Excel اللغة العربية). */
export const toCsv = (header: readonly unknown[], rows: readonly (readonly unknown[])[]): string =>
    "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");

const triggerDownload = (href: string, filename?: string) => {
    const a = document.createElement("a");
    a.href = href;
    if (filename !== undefined) a.download = filename;
    else a.setAttribute("download", ""); // اسم الملف من ترويسة الخادم
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
};

/** ينزّل نصاً كملف (CSV/JSON...) بالاسم المطلوب. */
export const downloadText = (text: string, filename: string, type = "text/csv;charset=utf-8;"): void => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    triggerDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000); // الإلغاء الفوري قد يقطع التنزيل على الهاتف
};

/** ينزّل ملفاً من رابط (مثل مسار API للتصدير) بدل فتحه في تبويب جديد. */
export const downloadUrl = (url: string, filename?: string): void => triggerDownload(url, filename);

/** ينظّف نصاً ليصلح اسم ملف على Windows/macOS، ويعيد `fallback` إن صار فارغاً. */
export const safeFilename = (name: string, fallback = "file"): string =>
    name
        .replace(/[\\/:*?"<>|]/g, "-")   // محارف ممنوعة في أسماء الملفات
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^[.\s]+|[.\s]+$/g, "")
        .slice(0, 60)
        .trim() || fallback;
