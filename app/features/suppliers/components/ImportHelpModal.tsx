// app/features/suppliers/components/ImportHelpModal.tsx
"use client";

import {
  CATEGORY_LABELS,
  CATEGORY_ICONS,
  CONDITION_LABELS,
  type ProductCategory,
  type ProductCondition,
} from "../client-types";

interface ImportHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Import file columns: suggested label, required, internal field, and alternative names */
const COLUMNS: { label: string; required: boolean; field: string; aliases: string }[] = [
  { label: "اسم المنتج", required: true, field: "name", aliases: "المنتج · اسم الصنف · product · name" },
  { label: "السعر", required: true, field: "price", aliases: "سعر · price" },
  { label: "التصنيف", required: false, field: "category", aliases: "النوع · category · type" },
  { label: "الحالة", required: false, field: "condition", aliases: "condition · state" },
  { label: "المعالج", required: false, field: "cpu", aliases: "cpu" },
  { label: "الرام", required: false, field: "ram", aliases: "الذاكرة" },
  { label: "التخزين", required: false, field: "storage", aliases: "تخزين · السعة" },
  { label: "الشاشة", required: false, field: "screenSize", aliases: "شاشة · screen · حجم الشاشة" },
  { label: "GPU", required: false, field: "gpu", aliases: "كارت الشاشة · كرت الشاشة" },
  { label: "المواصفات", required: false, field: "specs", aliases: "مواصفات · specs" },
  { label: "ملاحظات", required: false, field: "notes", aliases: "note · notes" },
  { label: "متوفر", required: false, field: "isAvailable", aliases: "التوفر · available · availability" },
];

const CATEGORIES = Object.keys(CATEGORY_LABELS) as ProductCategory[];
const CONDITIONS = Object.keys(CONDITION_LABELS) as ProductCondition[];

const AVAILABILITY = [
  { value: "نعم · متوفر · yes · true · 1 · y", result: "true", label: "متوفر" },
  { value: "لا · غير متوفر · no · false · 0 · n", result: "false", label: "غير متوفر" },
];

export default function ImportHelpModal({ isOpen, onClose }: ImportHelpModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-surface border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <h2 className="text-sm font-bold text-text flex items-center gap-2">📖 <span>دليل أعمدة ملف الاستيراد</span></h2>
          <button onClick={onClose} className="p-1 text-text-muted hover:text-text transition-colors text-lg leading-none" aria-label="إغلاق">✕</button>
        </div>

        <div className="overflow-y-auto px-4 py-4 space-y-5 text-xs">
          <p className="text-text-muted bg-primary/5 border border-primary/20 rounded-xl p-3 leading-relaxed">
            الملف يجب أن يكون <b className="text-text">CSV</b>، وصف العناوين هو أول صف غير فارغ.
            العمودان الإلزاميان فقط هما <b className="text-text">اسم المنتج</b> و<b className="text-text">السعر</b>، والباقي اختياري.
          </p>

          {/* 1) الأعمدة */}
          <section className="space-y-2">
            <h3 className="font-bold text-text">1. رؤوس الأعمدة</h3>
            <div className="border border-border rounded-xl overflow-hidden">
              <table className="w-full text-right">
                <thead className="bg-bg text-[10px] text-text-muted">
                  <tr>
                    <th className="px-2 py-2 font-bold">العمود (والأسماء البديلة)</th>
                    <th className="px-2 py-2 font-bold text-center w-12">إلزامي</th>
                    <th className="px-2 py-2 font-bold w-24">الحقل الداخلي</th>
                  </tr>
                </thead>
                <tbody>
                  {COLUMNS.map((c) => (
                    <tr key={c.field} className="border-t border-border">
                      <td className="px-2 py-1.5">
                        <span className="font-bold text-text">{c.label}</span>
                        <span className="block text-[10px] text-text-muted mt-0.5">{c.aliases}</span>
                      </td>
                      <td className="px-2 py-1.5 text-center">{c.required ? "✅" : "—"}</td>
                      <td className="px-2 py-1.5 font-mono text-[10px] text-text-muted break-all">{c.field}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-text-muted">
              المطابقة تتجاهل حالة الأحرف والمسافات الزائدة. أي عمود آخر يُهمل تماماً.
              تنبيه: عمود <b className="text-text">الشاشة</b> يعني حجم الشاشة، وليس التصنيف.
            </p>
          </section>

          {/* 2) التصنيف */}
          <section className="space-y-2">
            <h3 className="font-bold text-text">2. القيم الداخلية للتصنيف</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {CATEGORIES.map((key) => (
                <div key={key} className="flex items-center gap-2 bg-bg border border-border rounded-lg px-2 py-1.5">
                  <span className="text-sm">{CATEGORY_ICONS[key]}</span>
                  <span className="font-bold text-text flex-1">{CATEGORY_LABELS[key]}</span>
                  <span className="font-mono text-[9px] text-text-muted">{key}</span>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-rose-500">
              أي تصنيف غير مذكور أعلاه (مثل «لابتوب» أو «كاميرات») يُهمل بصمت ← يُستورد المنتج بدون تصنيف.
            </p>
          </section>

          {/* 3) الحالة */}
          <section className="space-y-2">
            <h3 className="font-bold text-text">3. القيم الداخلية للحالة</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {CONDITIONS.map((key) => (
                <div key={key} className="text-center bg-bg border border-border rounded-lg px-2 py-2">
                  <span className="block font-bold text-text">{CONDITION_LABELS[key]}</span>
                  <span className="block font-mono text-[9px] text-text-muted mt-0.5">{key}</span>
                </div>
              ))}
            </div>
          </section>

          {/* 4) متوفر */}
          <section className="space-y-2">
            <h3 className="font-bold text-text">4. القيم الداخلية للتوفّر</h3>
            <div className="border border-border rounded-xl overflow-hidden">
              <table className="w-full text-right">
                <thead className="bg-bg text-[10px] text-text-muted">
                  <tr>
                    <th className="px-2 py-2 font-bold">ما يُكتب في الملف</th>
                    <th className="px-2 py-2 font-bold w-28">النتيجة المُخزَّنة</th>
                  </tr>
                </thead>
                <tbody>
                  {AVAILABILITY.map((a) => (
                    <tr key={a.result} className="border-t border-border">
                      <td className="px-2 py-1.5 text-text-muted">{a.value}</td>
                      <td className="px-2 py-1.5">
                        <span className="font-mono text-[10px] text-text-muted">{a.result}</span>
                        <span className="block text-[10px] text-text">{a.label}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-text-muted">الخانة الفارغة تُترك للافتراضي (متوفر).</p>
          </section>

          {/* 5) قواعد الاستيراد */}
          <section className="space-y-2">
            <h3 className="font-bold text-text">5. قواعد الاستيراد</h3>
            <ul className="space-y-1.5 text-text-muted leading-relaxed">
              <li>• المطابقة تكون بـ<b className="text-text">اسم المنتج + المواصفات الهيكلية</b> (التصنيف · المعالج · الرام · التخزين · الشاشة · GPU · الحالة): المطابق تمامًا يُحدَّث، والمختلف في المواصفات يُنشأ كمنتج جديد حتى لو تشابه الاسم.</li>
              <li>• السعر ليس جزءًا من المطابقة: تغيّر السعر لنفس المنتج يُضاف كسجل جديد في سجل الأسعار، ولا يُنشئ منتجًا جديدًا.</li>
              <li>• صف بلا اسم أو بسعر غير صالح يُتخطّى ويظهر رقمه في التنبيهات.</li>
              <li>• الحقول المحسوبة تلقائياً (لا تضعها): المورد، سجل الأسعار، تواريخ الإنشاء والتعديل.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
