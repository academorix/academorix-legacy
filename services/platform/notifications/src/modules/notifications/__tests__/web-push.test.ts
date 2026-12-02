import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";

import { describe, expect, it } from "vitest";

import { mergePushOutcomes } from "../services/channels.service";
import {
  encryptPayload,
  isWebPushToken,
  parseWebPushToken,
  vapidAuthorization,
  vapidPublicKey,
  webPushToken,
} from "../functions/web-push.function";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");

/** A browser's side of a subscription: its key pair and auth secret. */
function browser(endpoint = "https://fcm.googleapis.com/fcm/send/abc123") {
  const ua = createECDH("prime256v1");
  const p256dh = b64u(ua.generateKeys());
  const auth = randomBytes(16);
  return { ua, auth, sub: { endpoint, keys: { p256dh, auth: b64u(auth) } } };
}

/** RFC 8291 decryption, as the browser does it. */
function decrypt(body: Buffer, ua: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLen = body[20]!;
  const asPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  const secret = ua.computeSecret(asPublic);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", secret, auth, info, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
  );
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([
    d.update(ciphertext.subarray(0, ciphertext.length - 16)),
    d.final(),
  ]);
  expect(plain[plain.length - 1]).toBe(0x02);
  return plain.subarray(0, plain.length - 1).toString("utf8");
}

describe("web push (row 11.17)", () => {
  it("round-trips a subscription through a device token", () => {
    const { sub } = browser();
    const token = webPushToken(sub);
    expect(isWebPushToken(token)).toBe(true);
    expect(parseWebPushToken(token)).toEqual(sub);
  });

  it("refuses endpoints off the known push services, and malformed keys", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://evil.example.com/push",
      "https://fcm.googleapis.com:8443/x",
      "https://169.254.169.254/latest",
    ])
      expect(parseWebPushToken(webPushToken(browser(endpoint).sub))).toBeNull();
    const { sub } = browser();
    expect(
      parseWebPushToken(webPushToken({ ...sub, keys: { ...sub.keys, auth: "AAAA" } })),
    ).toBeNull();
    expect(parseWebPushToken("webpush:not-json")).toBeNull();
    expect(parseWebPushToken("ExponentPushToken[abcdefghijkl]")).toBeNull();
  });

  it("encrypts a payload only the subscribed browser can read", () => {
    const { ua, auth, sub } = browser();
    const body = encryptPayload(sub, Buffer.from('{"title":"Moved"}'));
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(decrypt(body, ua, auth)).toBe('{"title":"Moved"}');
  });

  it("signs a VAPID token for the endpoint's origin with the server key", () => {
    const server = createECDH("prime256v1");
    server.generateKeys();
    const priv = b64u(server.getPrivateKey());
    expect(vapidPublicKey(priv)).toBe(b64u(server.getPublicKey()));
    const header = vapidAuthorization(
      "https://web.push.apple.com/abc",
      priv,
      "mailto:notifications@academorix.com",
      1_000,
    );
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(vapidPublicKey(priv));
    const [h, c, s] = jwt!.split(".");
    const claims = JSON.parse(Buffer.from(c!, "base64url").toString()) as Record<string, unknown>;
    expect(claims).toEqual({
      aud: "https://web.push.apple.com",
      exp: 1_000 + 12 * 3600,
      sub: "mailto:notifications@academorix.com",
    });
    const pub = server.getPublicKey();
    const key = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) },
      format: "jwk",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${h}.${c}`),
        { key, dsaEncoding: "ieee-p1363" },
        Buffer.from(s!, "base64url"),
      ),
    ).toBe(true);
  });

  it("merges Expo and browser outcomes: any sent wins, all bounced bounces", () => {
    const sent = { status: "sent" as const, providerRef: "x", deadTokens: ["a"] };
    const bounced = { status: "bounced" as const, error: "gone", deadTokens: ["b"] };
    const skipped = {
      status: "skipped" as const,
      error: "web push not configured",
      deadTokens: [],
    };
    expect(mergePushOutcomes([bounced, sent])).toEqual({ ...sent, deadTokens: ["b", "a"] });
    expect(mergePushOutcomes([bounced, skipped]).status).toBe("skipped");
    expect(mergePushOutcomes([bounced]).status).toBe("bounced");
  });
});
