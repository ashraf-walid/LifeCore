// app/api/push/test-send/route.ts
// ─────────────────────────────────────────────────────────────────────────────
// Diagnostic endpoint: tries to send a real test push to ALL stored subscriptions.
// Returns detailed success/failure per subscription.
// REMOVE before production release.
// ─────────────────────────────────────────────────────────────────────────────

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import webpush from "web-push";

export async function GET() {
  try {
    const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const vapidPrivate = process.env.VAPID_PRIVATE_KEY;

    if (!vapidPublic || !vapidPrivate) {
      return NextResponse.json({
        error: "VAPID keys missing from environment!",
        vapidPublicPresent: !!vapidPublic,
        vapidPrivatePresent: !!vapidPrivate,
      }, { status: 500 });
    }

    webpush.setVapidDetails(
      "mailto:ashrafelgezery2014@gmail.com",
      vapidPublic,
      vapidPrivate
    );

    // Fetch all subscriptions with full data
    const { data: subscriptions, error: subErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("*");

    if (subErr) {
      return NextResponse.json({ error: subErr.message }, { status: 500 });
    }

    if (!subscriptions || subscriptions.length === 0) {
      return NextResponse.json({ message: "No subscriptions found in Supabase." });
    }

    const results = [];

    for (const sub of subscriptions) {
      const subscriptionObj = sub.subscription;

      // Check subscription structure
      const hasEndpoint = !!subscriptionObj?.endpoint;
      const hasKeys = !!subscriptionObj?.keys;
      const hasAuth = !!subscriptionObj?.keys?.auth;
      const hasP256dh = !!subscriptionObj?.keys?.p256dh;

      let sendResult = "";
      try {
        const payload = JSON.stringify({
          title: "🔔 اختبار الإشعارات",
          body: "هذا إشعار تجريبي من Life Core",
          url: "/",
          icon: "/icons/icon-192x192.png",
          badge: "/icons/icon-192x192.png",
        });
        await webpush.sendNotification(subscriptionObj, payload);
        sendResult = "✅ SUCCESS";
      } catch (err: any) {
        sendResult = `❌ FAILED: ${err.statusCode ?? "?"} – ${err.message}`;
      }

      results.push({
        id: sub.id,
        client_id: sub.client_id,
        endpoint: subscriptionObj?.endpoint?.substring(0, 60) + "...",
        structure: { hasEndpoint, hasKeys, hasAuth, hasP256dh },
        sendResult,
      });
    }

    return NextResponse.json({
      vapidPublicPresent: true,
      vapidPrivatePresent: true,
      vapidPublicKey: vapidPublic.substring(0, 20) + "...",
      subscriptionsTested: subscriptions.length,
      results,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
