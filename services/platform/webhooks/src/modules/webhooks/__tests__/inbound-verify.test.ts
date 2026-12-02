import { describe, expect, it } from "vitest";

import { newSigningSecret, sign } from "../functions/domain.function";
import {
  INBOUND_MAX_BODY_BYTES,
  INBOUND_REPLAY_WINDOW_SEC,
  sourceAllowed,
  verifyInboundDelivery,
  type InboundDelivery,
} from "../functions/inbound-verify.function";

/*
 * The shared inbound verifier (ACA-2984, ADR 0047 amendment, Proposed). Written, not run (owner
 * rule 1 Dec: format and typecheck only); Lukas's test track runs it after landing.
 */

const NOW = 1_700_000_000;
const BODY = '{"type":"session.completed","id":"evt_1"}';
const SECRET = newSigningSecret();

function delivery(overrides: Partial<InboundDelivery> = {}): InboundDelivery {
  const secret = overrides.secrets?.[0] ?? SECRET;
  return {
    headers: {
      "webhook-id": "msg_1",
      "webhook-timestamp": String(NOW),
      "webhook-signature": sign(secret, "msg_1", NOW, BODY),
    },
    body: BODY,
    secrets: [SECRET],
    nowSec: NOW + 10,
    ...overrides,
  };
}

describe("verifyInboundDelivery", () => {
  it("accepts what the Standard Webhooks scheme signs and returns the id to dedupe on", () => {
    expect(verifyInboundDelivery(delivery())).toEqual({
      ok: true,
      messageId: "msg_1",
      timestampSec: NOW,
    });
  });

  it("verifies the Standard Webhooks reference vector", () => {
    const verdict = verifyInboundDelivery({
      headers: {
        "webhook-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
        "webhook-timestamp": "1614265330",
        "webhook-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
      },
      body: '{"test": 2432232314}',
      secrets: ["whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"],
      nowSec: 1614265330,
    });
    expect(verdict.ok).toBe(true);
  });

  it("refuses a changed body, a changed id and another secret", () => {
    expect(verifyInboundDelivery(delivery({ body: BODY + " " }))).toEqual({
      ok: false,
      reason: "bad_signature",
    });
    const d = delivery();
    expect(
      verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-id": "msg_2" } }),
    ).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyInboundDelivery({ ...delivery(), secrets: [newSigningSecret()] })).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("binds the timestamp: a re-stamped delivery fails the MAC", () => {
    const d = delivery();
    expect(
      verifyInboundDelivery({
        ...d,
        headers: { ...d.headers, "webhook-timestamp": String(NOW + 5) },
      }),
    ).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("refuses outside the 5-minute replay window, in the past and in the future", () => {
    expect(INBOUND_REPLAY_WINDOW_SEC).toBe(300);
    expect(verifyInboundDelivery(delivery({ nowSec: NOW + 300 })).ok).toBe(true);
    expect(verifyInboundDelivery(delivery({ nowSec: NOW + 301 }))).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
    expect(verifyInboundDelivery(delivery({ nowSec: NOW - 301 }))).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
  });

  it("accepts either secret during a rotation", () => {
    const previous = newSigningSecret();
    const signedWithPrevious = delivery({ secrets: [previous] });
    expect(verifyInboundDelivery({ ...signedWithPrevious, secrets: [SECRET, previous] }).ok).toBe(
      true,
    );
  });

  it("accepts when any one of several v1 signatures matches and ignores other versions", () => {
    const d = delivery();
    const good = String(d.headers["webhook-signature"]);
    const headers = { ...d.headers, "webhook-signature": `v2,AAAA v1,AAAA ${good}` };
    expect(verifyInboundDelivery({ ...d, headers }).ok).toBe(true);
  });

  it("reads header names in any case and a raw byte body", () => {
    const d = delivery();
    const verdict = verifyInboundDelivery({
      ...d,
      headers: {
        "Webhook-Id": d.headers["webhook-id"],
        "WEBHOOK-TIMESTAMP": d.headers["webhook-timestamp"],
        "Webhook-Signature": d.headers["webhook-signature"],
      },
      body: new TextEncoder().encode(BODY),
    });
    expect(verdict.ok).toBe(true);
  });

  it("refuses with a stable code when something is missing or malformed", () => {
    const d = delivery();
    expect(verifyInboundDelivery({ ...d, secrets: [] })).toEqual({
      ok: false,
      reason: "no_secret",
    });
    expect(verifyInboundDelivery({ ...d, secrets: ["whsec_"] })).toEqual({
      ok: false,
      reason: "no_secret",
    });
    expect(
      verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-signature": undefined } }),
    ).toEqual({ ok: false, reason: "missing_header" });
    expect(
      verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-id": ["a", "b"] } }),
    ).toEqual({ ok: false, reason: "missing_header" });
    expect(
      verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-timestamp": "17e8" } }),
    ).toEqual({ ok: false, reason: "malformed_header" });
    expect(verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-id": "a b" } })).toEqual(
      { ok: false, reason: "malformed_header" },
    );
    expect(
      verifyInboundDelivery({ ...d, headers: { ...d.headers, "webhook-signature": "v1,!!" } }),
    ).toEqual({ ok: false, reason: "malformed_header" });
  });

  it("refuses a body over the limit before computing anything", () => {
    expect(
      verifyInboundDelivery(delivery({ body: "x".repeat(INBOUND_MAX_BODY_BYTES + 1) })),
    ).toEqual({ ok: false, reason: "body_too_large" });
  });

  it("checks the optional egress allow-list before the MAC", () => {
    const allowedSources = ["198.51.100.0/24", "2001:db8::/32"];
    expect(
      verifyInboundDelivery(delivery({ allowedSources, remoteAddress: "198.51.100.7" })).ok,
    ).toBe(true);
    expect(
      verifyInboundDelivery(delivery({ allowedSources, remoteAddress: "203.0.113.9" })),
    ).toEqual({ ok: false, reason: "source_not_allowed" });
    expect(verifyInboundDelivery(delivery({ allowedSources }))).toEqual({
      ok: false,
      reason: "source_not_allowed",
    });
    // Without an allow-list the address is not consulted.
    expect(verifyInboundDelivery(delivery({ remoteAddress: "203.0.113.9" })).ok).toBe(true);
  });
});

describe("sourceAllowed", () => {
  it.each([
    ["198.51.100.7", ["198.51.100.0/24"], true],
    ["::ffff:198.51.100.7", ["198.51.100.0/24"], true],
    ["198.51.101.7", ["198.51.100.0/24"], false],
    ["203.0.113.5", ["203.0.113.5"], true],
    ["2001:db8::1", ["2001:db8::/32"], true],
    ["2001:db9::1", ["2001:db8::/32"], false],
    ["198.51.100.7", [], false],
    ["198.51.100.7", ["not-an-ip", "198.51.100.0/33", "198.51.100.0/"], false],
    ["not-an-ip", ["0.0.0.0/0"], false],
  ] as const)("%s in %j → %s", (address, allowed, expected) => {
    expect(sourceAllowed(address, allowed)).toBe(expected);
  });

  it("refuses when the address is unknown", () => {
    expect(sourceAllowed(null, ["0.0.0.0/0"])).toBe(false);
  });
});
