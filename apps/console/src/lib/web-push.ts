/*
 * Browser push for the console PWA (row 11.17): someone without the mobile app can still get
 * their notifications on this browser. The service worker (public/push-sw.js, imported by the
 * Workbox worker) shows them; the API stores the subscription as a `web` push device.
 *
 *   VITE_WEB_PUSH_PUBLIC_KEY   the VAPID public key (base64url) matching the API's
 *                              WebPushVapidPrivateKey secret. Unset ⇒ the menu entry never shows.
 *
 * The token format is shared with services/platform/notifications/src/modules/notifications/functions/web-push.function.ts.
 */

export const WEB_PUSH_PUBLIC_KEY =
  (import.meta.env?.VITE_WEB_PUSH_PUBLIC_KEY as string | undefined) || null;

export interface SubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** `webpush:<base64url(JSON)>` — what `POST /notifications/push-devices` takes for `web`. */
export function webPushToken(sub: SubscriptionJson): string {
  const json = JSON.stringify({
    endpoint: sub.endpoint,
    keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return `webpush:${b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** The base64url VAPID key as the bytes `PushManager.subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Push is possible here: a service worker, PushManager, Notification, a key, and not refused. */
export function webPushAvailable(): boolean {
  return (
    WEB_PUSH_PUBLIC_KEY !== null &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "Notification" in window &&
    Notification.permission !== "denied"
  );
}

/** This browser's current subscription token, or null when it isn't subscribed. */
export async function currentWebPushToken(): Promise<string | null> {
  if (!webPushAvailable()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? webPushToken(sub.toJSON() as SubscriptionJson) : null;
}

/**
 * Drop this browser's subscription (sign-out): the next person signed in here must not get the
 * previous one's notifications. Returns the token so the caller can revoke it server-side first.
 */
export async function unsubscribeWebPush(
  revoke: (token: string) => Promise<unknown>,
): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  await revoke(webPushToken(sub.toJSON() as SubscriptionJson)).catch(() => undefined);
  await sub.unsubscribe();
}

/** Ask permission and subscribe; null when the person says no or push isn't possible. */
export async function subscribeWebPush(): Promise<string | null> {
  if (!webPushAvailable() || !WEB_PUSH_PUBLIC_KEY) return null;
  if ((await Notification.requestPermission()) !== "granted") return null;
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(WEB_PUSH_PUBLIC_KEY),
    }));
  return webPushToken(sub.toJSON() as SubscriptionJson);
}
