// app/api/push/send/route.ts
// ─────────────────────────────────────────────────────────────────────────────
// Server-side endpoint that sends a Web Push notification.
//
// POST body: {
//   subscription: PushSubscriptionJSON,   ← الاشتراك المُرسَل من الـ client
//   title: string,
//   body: string,
//   url?: string,           ← الصفحة التي تُفتح عند الضغط على الإشعار
//   icon?: string,
// }
//
// Usage from client:
//   const sub = await getPushSubscription();  // من IndexedDB
//   await fetch('/api/push/send', {
//     method: 'POST',
//     headers: { 'Content-Type': 'application/json' },
//     body: JSON.stringify({ subscription: sub, title: '...', body: '...' }),
//   });
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from "next/server";
import webpush from "web-push";

export async function POST(req: NextRequest) {
  try {
    webpush.setVapidDetails(
      "mailto:ashrafelgezery2014@gmail.com",
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!
    );

    const { subscription, title, body, url = "/", icon } = await req.json();

    if (!subscription?.endpoint) {
      return NextResponse.json(
        { error: "بيانات الاشتراك غير صالحة أو مفقودة." },
        { status: 400 }
      );
    }

    const payload = JSON.stringify({
      title: title || "إشعار جديد",
      body: body || "",
      url,
      icon: icon || "/icons/icon-192x192.png",
      badge: "/icons/icon-192x192.png",
    });

    await webpush.sendNotification(subscription, payload);

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error("push/send error:", err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
