import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/auth";
import { Supplier } from "@/features/suppliers/models";
import { makeNameKey, parsePhones, normalizeWebsite, nextSupplierCode, handleError, DupError } from "@/features/suppliers/utils";

interface ImportRow {
  name?: unknown; code?: unknown; phones?: unknown;
  address?: unknown; website?: unknown; facebook?: unknown; notes?: unknown;
}

export async function POST(req: NextRequest) {
  try {
    requireAdmin(req); await connectDB();
    const body = await req.json();
    if (!Array.isArray(body))
      return NextResponse.json({ error: "صيغة البيانات غير صحيحة." }, { status: 400 });

    const results: { created: number; updated: number; errors: string[] } = { created: 0, updated: 0, errors: [] };

    for (let i = 0; i < body.length; i++) {
      const rowNo = i + 1;
      const raw = (body[i] ?? {}) as ImportRow;

      const name = String(raw.name ?? "").trim();
      if (!name) { results.errors.push(`صف ${rowNo}: اسم المورد مطلوب`); continue; }

      const code = String(raw.code ?? "").trim();
      const phones = parsePhones(raw.phones);
      const address = String(raw.address ?? "").trim();
      const notes = String(raw.notes ?? "").trim();

      // رابط الموقع / فيسبوك: غير صالح → تنبيه ومتابعة بدونه
      let website: string | undefined;
      const rawSite = String(raw.website ?? "").trim();
      if (rawSite) {
        const site = normalizeWebsite(rawSite);
        if (site === null) results.errors.push(`صف ${rowNo}: رابط الموقع غير صالح (تم تجاهله)`);
        else website = site || undefined;
      }
      let facebook: string | undefined;
      const rawFb = String(raw.facebook ?? "").trim();
      if (rawFb) {
        const fb = normalizeWebsite(rawFb);
        if (fb === null) results.errors.push(`صف ${rowNo}: رابط فيسبوك غير صالح (تم تجاهله)`);
        else facebook = fb || undefined;
      }

      try {
        // ── المطابقة: الكود أولاً ثم الاسم (بعد التطبيع) ──────────────────
        let existing = code ? await Supplier.findOne({ code }) : null;
        if (!existing) existing = await Supplier.findOne({ nameKey: makeNameKey(name) });

        if (existing) {
          // تحديث دون المساس بالحقول التي لم تُذكر في الملف
          if (name !== existing.name) {
            const newKey = makeNameKey(name);
            const clash = await Supplier.findOne({ nameKey: newKey, _id: { $ne: existing._id } });
            if (clash) { results.errors.push(`صف ${rowNo}: يوجد مورد آخر بالاسم "${name}"`); continue; }
            existing.name = name; existing.nameKey = newKey;
          }
          if (phones.length) existing.phones = phones;
          if (address) existing.address = address;
          if (website) existing.website = website;
          if (facebook) existing.facebook = facebook;
          if (notes) existing.notes = notes;
          // المورد المؤرشف الذي يظهر في الملف يُعاد تنشيطه وإلا بقي مخفياً بعد التحديث
          if (!existing.isActive) existing.isActive = true;
          await existing.save();
          results.updated++;
          continue;
        }

        // ── إنشاء جديد (الكود يُولَّد تلقائياً) ─────────────────────────────
        let created = null;
        for (let attempt = 0; attempt < 3 && !created; attempt++) {
          try {
            created = await Supplier.create({
              code: await nextSupplierCode(),
              name, nameKey: makeNameKey(name),
              phones, address: address || undefined,
              website, facebook, notes: notes || undefined,
            });
          } catch (e) {
            const d = e as DupError;
            if (d.code === 11000 && d.keyPattern?.nameKey) {
              results.errors.push(`صف ${rowNo}: يوجد مورد بهذا الاسم بالفعل`);
              break;
            }
            if (d.code === 11000 && d.keyPattern?.code) continue; // سباق على الكود، أعد التوليد
            throw e;
          }
        }
        if (!created) {
          if (!results.errors.some((m) => m.startsWith(`صف ${rowNo}:`)))
            results.errors.push(`صف ${rowNo}: تعذّر إنشاء المورد`);
          continue;
        }
        results.created++;
      } catch (e) {
        results.errors.push(`صف ${rowNo}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return NextResponse.json(results, { status: results.created + results.updated > 0 ? 201 : 400 });
  } catch (err) { return handleError("POST /api/suppliers/import error:", err); }
}
