// app/api/auth/verify-password/route.ts
// POST → verify the admin password to reveal sensitive financial metrics

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    requireAdmin(req);
    const body = await req.json();
    const { password } = body;

    if (!password) {
      return NextResponse.json(
        { error: "كلمة المرور مطلوبة." },
        { status: 400 }
      );
    }

    const validPassword = process.env.ADMIN_PASSWORD;
    if (!validPassword) {
      console.error("Missing ADMIN_PASSWORD environment variable");
      return NextResponse.json(
        { error: "خطأ في إعدادات الخادم." },
        { status: 500 }
      );
    }

    if (password !== validPassword) {
      return NextResponse.json(
        { error: "كلمة المرور غير صحيحة." },
        { status: 401 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
