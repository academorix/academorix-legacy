import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  assistantSenderConfigured,
  linkedSender,
  REPLAY_WINDOW_MS,
  replayVerdict,
  secretTokenMatches,
  verifyHmacSha256,
  whatsappSenderFor,
  type ChannelLink,
} from "../../modules/ai_consent/functions/security/channel-rules";

/*
 * Threats CS and RP (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): what every assistant channel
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

describe("the two WhatsApp senders (ACA-2733)", () => {
  const ids = { messaging: "111", assistant: "222" };

  it("routes the assistant number to the assistant and the messaging number to messaging", () => {
    expect(whatsappSenderFor("222", ids)).toBe("assistant");
    expect(whatsappSenderFor("111", ids)).toBe("messaging");
  });

  it("never sends one sender's event to the other", () => {
    const ids_ = ["111", "222", "333", "", null, undefined];
    const routed = ids_.map((id) => whatsappSenderFor(id, ids));
    expect(routed.filter((s) => s === "assistant")).toHaveLength(1);
    expect(routed.filter((s) => s === "messaging")).toHaveLength(1);
    expect(routed).toEqual(["messaging", "assistant", "unknown", "unknown", "unknown", "unknown"]);
  });

  it("refuses an event that names another number, or none, once the assistant exists", () => {
    expect(whatsappSenderFor("333", ids)).toBe("unknown");
    expect(whatsappSenderFor("", ids)).toBe("unknown");
    expect(whatsappSenderFor(null, ids)).toBe("unknown");
    expect(whatsappSenderFor(undefined, ids)).toBe("unknown");
    // A configured assistant beside an unconfigured messaging number: only the assistant routes.
    expect(whatsappSenderFor("111", { messaging: "", assistant: "222" })).toBe("unknown");
    expect(whatsappSenderFor("222", { messaging: "", assistant: "222" })).toBe("assistant");
  });

  it("keeps the messaging number's own events while no assistant number is configured", () => {
    for (const assistant of ["", null]) {
      const before = { messaging: "111", assistant };
      expect(assistantSenderConfigured(before)).toBe(false);
      for (const id of ["111", "", null, undefined])
        expect(whatsappSenderFor(id, before)).toBe("messaging");
    }
  });

  it("refuses another number while no assistant number is configured (F-AI-08)", () => {
    // The assistant number receives before its id is configured: its events must never reach
    // the messaging relay (a staff-family thread) or its STOP every academy.
    for (const assistant of ["", null]) {
      const before = { messaging: "111", assistant };
      for (const id of ["222", "333"]) expect(whatsappSenderFor(id, before)).toBe("unknown");
    }
    // With no messaging id known either, nothing can be told apart: messaging's handler decides
    // (and applies nothing without its own credentials).
    expect(whatsappSenderFor("222", { messaging: "", assistant: "" })).toBe("messaging");
  });

  it("never treats the messaging number as the assistant, even when configured the same", () => {
    const same = { messaging: "111", assistant: "111" };
    expect(assistantSenderConfigured(same)).toBe(false);
    expect(whatsappSenderFor("111", same)).toBe("messaging");
    expect(whatsappSenderFor("222", same)).toBe("unknown");
  });
});
