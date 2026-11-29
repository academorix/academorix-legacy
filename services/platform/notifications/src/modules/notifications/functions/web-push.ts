import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto";

/*
 * Web Push for the console PWA (row 11.17): a browser that isn't running the mobile app gets the
 * same push a phone does. No SDK — RFC 8291 (aes128gcm payload encryption) and RFC 8292 (VAPID)
 * with node:crypto only.
 *
 * A web device is stored in `push_devices` like an Expo one: platform `web`, token
 * `webpush:<base64url(JSON {endpoint, keys: {p256dh, auth}})>` — the browser's PushSubscription.
 * The endpoint is a URL the client chose, so it must be https on a known push service (no SSRF).
 *
 * Secret (name only — a human sets it): WebPushVapidPrivateKey, the raw P-256 private key as
 * base64url (`npx web-push generate-vapid-keys` prints it). The public half is derived from it;
 * the console build gets the same public key as VITE_WEB_PUSH_PUBLIC_KEY.
 */

export const WEB_PUSH_PREFIX = "webpush:";

/** Push services the major browsers use; anything else is refused at registration. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge (Chromium), Opera
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^web\.push\.apple\.com$/, // Safari 16+ / iOS home-screen apps
  /^[a-z0-9-]+\.notify\.windows\.com$/, // legacy Edge
];

export interface WebSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const unb64u = (s: string) => Buffer.from(s, "base64url");

export function isWebPushToken(token: string): boolean {
  return token.startsWith(WEB_PUSH_PREFIX);
}

/** Encode a browser PushSubscription as a device token. */
export function webPushToken(sub: WebSubscription): string {
  return WEB_PUSH_PREFIX + b64u(Buffer.from(JSON.stringify(sub)));
}

/** The subscription inside a token, or null when it is malformed or points at an unknown host. */
export function parseWebPushToken(token: string): WebSubscription | null {
  if (!isWebPushToken(token) || token.length > 2048) return null;
  try {
    const raw = JSON.parse(unb64u(token.slice(WEB_PUSH_PREFIX.length)).toString("utf8")) as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    if (typeof raw.endpoint !== "string") return null;
    const { p256dh, auth } = raw.keys ?? {};
    if (typeof p256dh !== "string" || typeof auth !== "string") return null;
    const url = new URL(raw.endpoint);
    if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return null;
    if (!PUSH_HOSTS.some((h) => h.test(url.hostname))) return null;
    const pub = unb64u(p256dh);
    if (pub.length !== 65 || pub[0] !== 0x04 || unb64u(auth).length !== 16) return null;
    return { endpoint: raw.endpoint, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

/** The VAPID public key (uncompressed point, base64url) for a raw base64url private key. */
export function vapidPublicKey(privateKey: string): string {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(unb64u(privateKey));
  return b64u(ecdh.getPublicKey());
}

/** RFC 8291 aes128gcm body: salt · record size · key id (our ephemeral public key) · ciphertext. */
export function encryptPayload(
  sub: WebSubscription,
  plaintext: Uint8Array,
  salt: Buffer = randomBytes(16),
): Buffer {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const as = createECDH("prime256v1");
  const asPublic = as.generateKeys();
  const ecdhSecret = as.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
  );
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // One record: the payload, then the 0x02 "last record" delimiter.
  const body = Buffer.concat([
    cipher.update(Buffer.concat([plaintext, Buffer.from([0x02])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** RFC 8292 `Authorization: vapid t=…, k=…` for an endpoint's origin, valid 12 hours. */
export function vapidAuthorization(
  endpoint: string,
  privateKey: string,
  subject: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const publicKey = vapidPublicKey(privateKey);
  const pub = unb64u(publicKey);
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: privateKey,
      x: b64u(pub.subarray(1, 33)),
      y: b64u(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(
    Buffer.from(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: subject }),
    ),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${publicKey}`;
}

export type WebPushResult = "sent" | "gone" | "failed";

/** Send one encrypted push. 404 / 410 mean the subscription is gone (revoke the device). */
export async function sendWebPush(
  sub: WebSubscription,
  payload: unknown,
  privateKey: string,
  subject: string,
): Promise<{ result: WebPushResult; status: number }> {
  const r = await fetch(sub.endpoint, {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: vapidAuthorization(sub.endpoint, privateKey, subject),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "86400",
      urgency: "normal",
    },
    body: new Uint8Array(encryptPayload(sub, Buffer.from(JSON.stringify(payload)))),
  });
  if (r.status === 404 || r.status === 410) return { result: "gone", status: r.status };
  return { result: r.ok ? "sent" : "failed", status: r.status };
}
