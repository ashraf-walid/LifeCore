// app/lib/enableNotifications.ts
// ─────────────────────────────────────────────────────────────────────────────
// Notification helpers adapted for Life Core's local-only / IndexedDB stack.
// The subscription is persisted in IndexedDB (no remote server involved).
// ─────────────────────────────────────────────────────────────────────────────

let isOperationInProgress = false;

// Helper: convert the VAPID public key from Base64Url to Uint8Array
function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  if (!base64String) {
    throw new Error("مفتاح VAPID العام مفقود أو غير معرّف.");
  }
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

// ─── Enable ──────────────────────────────────────────────────────────────────

export async function enableNotifications(): Promise<void> {
  if (typeof window === "undefined") return;

  if (isOperationInProgress) {
    console.log("عملية إشعارات قيد التنفيذ بالفعل، يُرجى الانتظار...");
    return;
  }

  if (!("Notification" in window)) {
    alert("⚠️ الإشعارات غير مدعومة في هذا المتصفح.");
    return;
  }

  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    alert("⚠️ نظام إشعارات الدفع (Push) غير مدعوم في هذا المتصفح.");
    return;
  }

  try {
    isOperationInProgress = true;

    // Request permission from the user
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      console.log("Notification permission not granted:", permission);
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    if (!registration?.pushManager) {
      alert("⚠️ خدمة إرسال الإشعارات (PushManager) غير متوفرة.");
      return;
    }

    // Check for an already-active subscription
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidPublicKey) {
        throw new Error("مفتاح VAPID العام غير معرف في متغيرات البيئة.");
      }

      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    // Save the subscription in IndexedDB instead of the server
    const { savePushSubscription } = await import("@/lib/pushSubscription");
    await savePushSubscription(subscription.toJSON() as PushSubscriptionJSON);

    alert("✅ تم تفعيل الإشعارات بنجاح.");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("enableNotifications error:", err);
    alert(`❌ فشل تفعيل الإشعارات: ${message}`);
  } finally {
    isOperationInProgress = false;
  }
}

// ─── Check subscription ───────────────────────────────────────────────────────

export async function checkSubscription(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return false;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return false;
    const subscription = await registration.pushManager.getSubscription();
    return subscription !== null;
  } catch (err) {
    console.error("checkSubscription error:", err);
    return false;
  }
}

// ─── Disable ─────────────────────────────────────────────────────────────────

export async function disableNotifications(): Promise<void> {
  if (typeof window === "undefined") return;

  if (isOperationInProgress) {
    console.log("عملية إشعارات قيد التنفيذ بالفعل، يُرجى الانتظار...");
    return;
  }

  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    alert("⚠️ نظام إشعارات الدفع (Push) غير مدعوم في هذا المتصفح.");
    return;
  }

  try {
    isOperationInProgress = true;

    const registration = await navigator.serviceWorker.ready;
    if (!registration?.pushManager) {
      alert("⚠️ خدمة إرسال الإشعارات (PushManager) غير متوفرة.");
      return;
    }

    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
    }

    // Delete the subscription from IndexedDB
    const { deletePushSubscription } = await import("@/lib/pushSubscription");
    await deletePushSubscription();

    alert("🔕 تم إلغاء تفعيل الإشعارات بنجاح.");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("disableNotifications error:", err);
    alert(`❌ فشل إلغاء تفعيل الإشعارات: ${message}`);
  } finally {
    isOperationInProgress = false;
  }
}
