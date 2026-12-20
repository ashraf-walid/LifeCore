// app/features/suppliers/csv-export.ts
// CSV file building/downloading tools available to both client and server
// (does not import next/server, and touches document only inside functions).

/**
 * Safe CSV cell formatting: escapes quotes and prevents fields starting with
 * =, @ or +/− (non-numeric) from executing as formulas when opened in Excel.
 * Numbers and phones starting with +20 are unaffected.
 */
export const csvCell = (v: unknown): string => {
    let s = String(v ?? "");
    if (/^[=@]|^[+\-](?![\d\s])/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
};

/** Builds full CSV text in UTF-8 with BOM (so Excel supports Arabic). */
export const toCsv = (header: readonly unknown[], rows: readonly (readonly unknown[])[]): string =>
    "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");

const triggerDownload = (href: string, filename?: string) => {
    const a = document.createElement("a");
    a.href = href;
    if (filename !== undefined) a.download = filename;
    else a.setAttribute("download", ""); // File name from the server header
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
};

/** Downloads text as a file (CSV/JSON...) with the requested name. */
export const downloadText = (text: string, filename: string, type = "text/csv;charset=utf-8;"): void => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    triggerDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000); // الإلغاء الفوري قد يقطع التنزيل على الهاتف
};

/** Downloads a file from a URL (e.g. an export API path) instead of opening it in a new tab. */
export const downloadUrl = (url: string, filename?: string): void => triggerDownload(url, filename);

/** Cleans text to be a valid file name on Windows/macOS, returns `fallback` if it becomes empty. */
export const safeFilename = (name: string, fallback = "file"): string =>
    name
        .replace(/[\\/:*?"<>|]/g, "-")   // محارف ممنوعة في أسماء الملفات
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^[.\s]+|[.\s]+$/g, "")
        .slice(0, 60)
        .trim() || fallback;
