import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier, SupplierProduct } from "@/features/suppliers/models";
import { handleError } from "@/features/suppliers/utils";

const CONDITION_AR: Record<string, string> = { new: "جديد", imported: "مستورد", used: "مستعمل" };
const CATEGORY_AR: Record<string, string> = {
  laptop: "لاب توب", desktop: "كمبيوتر مكتبي", monitor: "شاشة", accessory: "اكسسوار",
  tablet: "تابلت", printer: "طابعة", networking: "شبكات", storage: "وحدة تخزين", other: "أخرى",
};

/**
 * صياغة خلية CSV آمنة: تهرّب علامات الاقتباس، وتمنع تنفيذ الحقول التي تبدأ
 * بـ = أو @ أو +/− (غير رقمية) كصيغ عند فتح الملف في Excel. الأرقام والهواتف
 * التي تبدأ بـ ‎+20‎ لا تتأثر.
 */
const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=@]|^[+\-](?![\d\s])/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") ?? "json"; // json | csv

    const suppliers = await Supplier.find({}).sort({ code: 1 }).lean();

    // تصدير الموردين فقط — ملف مستقل قابل لإعادة الاستيراد
    if (format === "suppliers" || format === "suppliers-csv") {
      const header = ["كود المورد", "اسم المورد", "الهواتف", "العنوان", "الموقع", "فيسبوك", "ملاحظات", "الحالة"];
      const rows = suppliers.map((s) => [
        s.code, s.name, s.phones.join("، "), s.address ?? "",
        s.website ?? "", s.facebook ?? "", s.notes ?? "", s.isActive ? "نشط" : "موقوف",
      ].map(csvCell).join(","));
      const csv = "\uFEFF" + [header.join(","), ...rows].join("\r\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="suppliers-list-${Date.now()}.csv"`,
        },
      });
    }

    const products = await SupplierProduct.find({}).sort({ supplierId: 1, name: 1 }).lean();

    if (format === "csv") {
      const supplierMap = new Map(suppliers.map((s) => [String(s._id), s]));
      const header = ["كود المورد", "اسم المورد", "اسم المنتج", "التصنيف", "CPU", "RAM", "تخزين", "شاشة", "GPU", "الحالة", "السعر", "متوفر", "ملاحظات"];
      const rows = products.map((p) => {
        const sup = supplierMap.get(String(p.supplierId));
        return [
          sup?.code ?? "",
          sup?.name ?? "",
          p.name,
          p.category ? (CATEGORY_AR[p.category] ?? p.category) : "",
          p.cpu ?? "",
          p.ram ?? "",
          p.storage ?? "",
          p.screenSize ?? "",
          p.gpu ?? "",
          p.condition ? (CONDITION_AR[p.condition] ?? p.condition) : "",
          String(p.price),
          p.isAvailable ? "نعم" : "لا",
          p.notes ?? "",
        ].map(csvCell).join(",");
      });

      const csv = "\uFEFF" + [header.join(","), ...rows].join("\r\n"); // BOM for Excel Arabic support
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="suppliers-export-${Date.now()}.csv"`,
        },
      });
    }

    // JSON export — full data including price history
    const supplierMap = new Map(suppliers.map((s) => [String(s._id), { ...s, products: [] as typeof products }]));
    for (const p of products) {
      supplierMap.get(String(p.supplierId))?.products.push(p);
    }

    return NextResponse.json({
      exportedAt: new Date().toISOString(),
      totalSuppliers: suppliers.length,
      totalProducts: products.length,
      suppliers: [...supplierMap.values()],
    });
  } catch (err) { return handleError("GET /api/suppliers/export error:", err); }
}

