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

      // Website/Facebook link: invalid → warn and continue without it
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
        // ── Matching: code first, then name (after normalization) ─────────────
        let existing = code ? await Supplier.findOne({ code }) : null;
        if (!existing) existing = await Supplier.findOne({ nameKey: makeNameKey(name) });

        if (existing) {
          // Update without touching fields not mentioned in the file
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
          // An archived supplier appearing in the file is reactivated, otherwise it would stay hidden after the update
          if (!existing.isActive) existing.isActive = true;
          await existing.save();
          results.updated++;
          continue;
        }

        // ── Create new (code is generated automatically) ──────────────────────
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
            if (d.code === 11000 && d.keyPattern?.code) continue; // Code race, regenerate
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
