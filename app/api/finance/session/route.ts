// app/api/finance/session/route.ts
// GET → lightweight session check for the finance page.
//
// Validates the auth cookie only (no DB round-trip), so the page can gate its
// UI instantly instead of paying for the full /summary computation just to
// learn whether the user is authenticated.

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    requireAdmin(req);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
