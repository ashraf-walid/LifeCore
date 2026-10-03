// app/api/auth/login/route.ts
// POST → validate credentials from .env.local, set JWT cookie

import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();

    if (!username || !password) {
      return NextResponse.json(
        { error: "اسم المستخدم وكلمة المرور مطلوبان." },
        { status: 400 }
      );
    }

    const validUsername = process.env.ADMIN_USERNAME;
    const validPassword = process.env.ADMIN_PASSWORD;
    const jwtSecret   = process.env.JWT_SECRET;

    if (!validUsername || !validPassword || !jwtSecret) {
      console.error("Missing auth environment variables");
      return NextResponse.json(
        { error: "خطأ في إعداد الخادم." },
        { status: 500 }
      );
    }

    if (username !== validUsername || password !== validPassword) {
      return NextResponse.json(
        { error: "اسم المستخدم أو كلمة المرور غير صحيحة." },
        { status: 401 }
      );
    }

    // Sign a JWT valid for 7 days
    const token = jwt.sign(
      { username, role: "admin" },
      jwtSecret,
      { expiresIn: "14d" }
    );

    const response = NextResponse.json({ success: true });

    // HttpOnly cookie — not accessible from JS, survives page refreshes
    response.cookies.set("auth-token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 14, // 7 days in seconds
      path: "/",
    });

    return response;
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
