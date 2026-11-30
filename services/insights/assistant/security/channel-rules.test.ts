import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  linkedSender,
  REPLAY_WINDOW_MS,
  replayVerdict,
  secretTokenMatches,
  verifyHmacSha256,
  type ChannelLink,
} from "./channel-rules";

/*
 * Threats CS and RP (docs/security/threat-model-ai-surface.md): what every assistant channel
 * adapter checks before a message reaches the agent (ACA-2717 and the channel issues).
 */

const SECRET = "test-app-secret-not-real";
const body = '{"entry":[{"changes":[{"value":{"messages":[{"id":"wamid.1"}]}}]}]}';
const sign = (b: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(b).digest("hex")}`;

describe("signed webhooks", () => {
  it("accepts the HMAC-SHA256 of the raw body under the app secret", () => {
    expect(verifyHmacSha256(SECRET, body, sign(body))).toBe(true);
    expect(verifyHmacSha256(SECRET, Buffer.from(body), sign(body))).toBe(true);
    const bare = createHmac("sha256", SECRET).update(body).digest("hex");
    expect(verifyHmacSha256(SECRET, body, bare, "")).toBe(true);
  });

  it("refuses a tampered body, another secret, a missing or malformed header, or no secret", () => {
    expect(verifyHmacSha256(SECRET, `${body} `, sign(body))).toBe(false);
    expect(verifyHmacSha256(SECRET, body, sign(body, "other"))).toBe(false);
    expect(verifyHmacSha256(SECRET, body, undefined)).toBe(false);
    expect(verifyHmacSha256(SECRET, body, null)).toBe(false);
    expect(verifyHmacSha256(SECRET, body, "")).toBe(false);
    expect(verifyHmacSha256(SECRET, body, sign(body).toUpperCase())).toBe(false);
    expect(verifyHmacSha256(SECRET, body, sign(body).replace("sha256=", "sha1="))).toBe(false);
    expect(verifyHmacSha256(SECRET, body, sign(body).slice(0, -2))).toBe(false);
    expect(verifyHmacSha256(SECRET, body, `${sign(body)}00`)).toBe(false);
    expect(verifyHmacSha256("", body, sign(body, ""))).toBe(false);
  });

  it("compares a shared secret token header exactly", () => {
    expect(secretTokenMatches("tg-secret", "tg-secret")).toBe(true);
    for (const p of ["tg-secre", "tg-secret ", "TG-SECRET", "", undefined, null])
      expect(secretTokenMatches("tg-secret", p), String(p)).toBe(false);
    expect(secretTokenMatches("", "")).toBe(false);
  });
});

describe("replay", () => {
  const now = 1_800_000_000_000;
  it("accepts a new, fresh message once", () => {
    expect(replayVerdict("wamid.1", now - 1000, new Set(), now)).toBe("accept");
    expect(replayVerdict("wamid.1", now - 1000, new Set(["wamid.1"]), now)).toBe("duplicate");
  });

  it("refuses a message outside the window either way, or without an id or time", () => {
    expect(replayVerdict("m", now - REPLAY_WINDOW_MS - 1, new Set(), now)).toBe("stale");
    expect(replayVerdict("m", now + REPLAY_WINDOW_MS + 1, new Set(), now)).toBe("stale");
    expect(replayVerdict("m", now - REPLAY_WINDOW_MS, new Set(), now)).toBe("accept");
    expect(replayVerdict("", now, new Set(), now)).toBe("stale");
    expect(replayVerdict("m", Number.NaN, new Set(), now)).toBe("stale");
  });
});

describe("linked senders only", () => {
  const now = 1_800_000_000_000;
  const link = (o: Partial<ChannelLink> = {}): ChannelLink => ({
    channel: "whatsapp",
    senderId: "971500000001",
    userId: "usr_owner",
    tenantId: "ten_A",
    verified: true,
    expiresAt: now + 86_400_000,
    revokedAt: null,
    ...o,
  });

  it("finds the one live, verified link for this channel and sender", () => {
    const l = link();
    expect(linkedSender([l], "whatsapp", "971500000001", now)).toBe(l);
  });

  it("refuses an unknown, unverified, expired, revoked or other-channel sender", () => {
    expect(linkedSender([link()], "whatsapp", "971500000002", now)).toBeNull();
    expect(linkedSender([link({ verified: false })], "whatsapp", "971500000001", now)).toBeNull();
    expect(linkedSender([link({ expiresAt: now })], "whatsapp", "971500000001", now)).toBeNull();
    expect(
      linkedSender([link({ revokedAt: now - 1 })], "whatsapp", "971500000001", now),
    ).toBeNull();
    expect(linkedSender([link()], "telegram", "971500000001", now)).toBeNull();
    expect(linkedSender([link()], "whatsapp", "", now)).toBeNull();
  });

  it("two live links for one sender are ambiguous and refused (the person picks again)", () => {
    expect(
      linkedSender([link(), link({ tenantId: "ten_B" })], "whatsapp", "971500000001", now),
    ).toBeNull();
    // A revoked second link leaves the first one standing.
    const l = link();
    expect(
      linkedSender(
        [l, link({ tenantId: "ten_B", revokedAt: now - 1 })],
        "whatsapp",
        "971500000001",
        now,
      ),
    ).toBe(l);
  });
});
