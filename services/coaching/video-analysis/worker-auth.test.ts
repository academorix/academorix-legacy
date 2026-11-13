import { describe, expect, it } from "vitest";

import { deriveJobKey, signWorkerCall, verifyWorkerCall } from "./worker-auth";

/*
 * Signed worker calls (ADR 0045), pure: the shared vector (the Python worker's test_batch.py checks
 * the same one), a valid call, an expired one, a forged tenant, a tampered body and a replay.
 */

const VECTOR = {
  key: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  ts: "1794500000",
  nonce: "0123456789abcdef0123456789abcdef",
  body: '{"v":1,"tenantId":"ten_x","jobId":"vjb_y","action":"start"}',
  signature: "38cdcbb34bad616ebbd7e5ce4dfac4552cc80b4729c90930046bc88800f05ccc",
};

const SECRET = "test-callback-secret";
const T = "ten_a";
const J = "vjb_a";

function signed(body: string, ts: number, opts: { tenant?: string; nonce?: string } = {}) {
  const nonce = opts.nonce ?? "a".repeat(32);
  const key = deriveJobKey(SECRET, opts.tenant ?? T, J);
  return { timestamp: String(ts), nonce, signature: signWorkerCall(key, String(ts), nonce, body) };
}

const verify = (
  headers: ReturnType<typeof signed>,
  body: string,
  nowS: number,
  seen: (n: string) => Promise<boolean> = () => Promise.resolve(false),
) => verifyWorkerCall({ secret: SECRET, tenantId: T, jobId: J, headers, body, nowS, seen });

describe("worker call signatures", () => {
  it("matches the shared vector", () => {
    expect(signWorkerCall(VECTOR.key, VECTOR.ts, VECTOR.nonce, VECTOR.body)).toBe(VECTOR.signature);
  });

  it("keys differ per academy and per job", () => {
    const k = deriveJobKey(SECRET, T, J);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(deriveJobKey(SECRET, "ten_b", J)).not.toBe(k);
    expect(deriveJobKey(SECRET, T, "vjb_b")).not.toBe(k);
    expect(deriveJobKey("other-secret", T, J)).not.toBe(k);
  });

  it("accepts a fresh, correctly signed call", async () => {
    const body = '{"v":1}';
    expect(await verify(signed(body, 1000), body, 1010)).toEqual({ ok: true });
    // Within the 5-minute window either side.
    expect(await verify(signed(body, 1000), body, 1300)).toEqual({ ok: true });
    expect(await verify(signed(body, 1300), body, 1000)).toEqual({ ok: true });
  });

  it("refuses an expired timestamp", async () => {
    const body = '{"v":1}';
    expect(await verify(signed(body, 1000), body, 1301)).toEqual({ ok: false, reason: "expired" });
    expect(await verify(signed(body, 1302), body, 1000)).toEqual({ ok: false, reason: "expired" });
  });

  it("refuses another academy's key and a tampered body", async () => {
    const body = '{"v":1}';
    expect(await verify(signed(body, 1000, { tenant: "ten_b" }), body, 1000)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
    expect(await verify(signed(body, 1000), '{"v":2}', 1000)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("refuses a replayed nonce, and records nonces only after the signature verified", async () => {
    const seenNonces = new Set<string>();
    const seen = (n: string) => {
      const had = seenNonces.has(n);
      seenNonces.add(n);
      return Promise.resolve(had);
    };
    const body = '{"v":1}';
    const h = signed(body, 1000);
    expect(await verify(h, body, 1000, seen)).toEqual({ ok: true });
    expect(await verify(h, body, 1000, seen)).toEqual({ ok: false, reason: "replayed" });
    const forged = { ...h, nonce: "b".repeat(32) };
    expect(await verify(forged, body, 1000, seen)).toEqual({ ok: false, reason: "bad_signature" });
    expect(seenNonces.has("b".repeat(32))).toBe(false);
  });

  it("refuses missing or malformed headers", async () => {
    const body = "{}";
    const h = signed(body, 1000);
    expect(await verify({ ...h, signature: "" }, body, 1000)).toEqual({
      ok: false,
      reason: "missing_headers",
    });
    expect(await verify({ ...h, nonce: "short" }, body, 1000)).toEqual({
      ok: false,
      reason: "malformed",
    });
    expect(await verify({ ...h, timestamp: "1e3" }, body, 1000)).toEqual({
      ok: false,
      reason: "malformed",
    });
  });
});
