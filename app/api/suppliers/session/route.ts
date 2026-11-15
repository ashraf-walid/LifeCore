import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleError } from "@/features/suppliers/utils";

/** فحص دخول خفيف: يتحقق من الجلسة دون جلب الموردين أو منتجاتهم. */
export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    return NextResponse.json({ ok: true });
  } catch (err) { return handleError("GET /api/suppliers/session error:", err); }
}
