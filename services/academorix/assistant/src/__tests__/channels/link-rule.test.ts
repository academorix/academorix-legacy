import { describe, expect, it } from "vitest";

import {
  CHANNEL_LINK_DAYS,
  senderHash,
} from "../../modules/ai_consent/functions/consent-channels-rule";
import {
  IDLE_STEP_UP_HOURS,
  LINK_BUSY,
  LINK_CODE_ATTEMPTS,
  LINK_CODE_MINUTES,
  LINK_REQUEST_MINUTES,
  LINK_WAIT,
  LINKED,
  WRITE_STEP_UP_MINUTES,
  checkCode,
  codeHash,
  codeMatches,
  confirmLive,
  confirmRequest,
  issueRequest,
  isPhoneChannel,
  linkExpiresAt,
  linkReplyText,
  linkUrl,
  newLinkCode,
  newLinkToken,
  newRequestId,
  phoneCheck,
  requestOpen,
  stepUpNeed,
  stepUpReplyText,
  stepUpUrl,
  tokenHash,
  tokenShaped,
  typedLinkCode,
  type LinkRequest,
  type ReplyLocale,
} from "../../modules/ai_consent/functions/channels/link-rule";

/*
 * ACA-2718 — the linking rules (pure). Threat model: a chat can't be linked to someone who didn't
 * sign in and confirm, nor to a phone that isn't the member's verified one; the code is single use,
 * short-lived and rate-limited, and a wrong or expired one reveals nothing; the reply to an unknown
 * sender is the same whoever asks; a link idle for 12 hours, or a write without a recent step-up,
 * waits for the person to sign in again.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse("2026-11-29T10:00:00Z");
const PHONE = "+971 50 123 4567";
const WA = "971501234567";
const LOCALES: ReplyLocale[] = ["en", "ar", "ru"];

const hashOf = (id: string) => senderHash("whatsapp", id) ?? "";

function request(over: Partial<LinkRequest> = {}): LinkRequest {
  return issueRequest(null, {
    channel: "whatsapp",
    senderHash: hashOf(WA),
    senderHint: "•••4567",
    tokenHash: tokenHash(newLinkToken()),
    now: NOW,
    newId: () => "req-1",
    ...over,
  });
}

const confirmed = (code = "123456", at = NOW) =>
  confirmRequest(request(), {
    tenantId: "ten_a",
    userId: "usr_a",
    code,
    steppedUp: false,
    now: at,
  });

describe("tokens and codes", () => {
  it("a token is 32 random bytes in base64url; only its hash is stored", () => {
    const t = newLinkToken();
    expect(tokenShaped(t)).toBe(true);
    expect(newLinkToken()).not.toBe(t);
    expect(tokenHash(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(t)).not.toContain(t);
    for (const bad of ["", "short", `${t}x`, t.replace(/./, "+"), 42, null])
      expect(tokenShaped(bad)).toBe(false);
  });

  it("a code is six digits, zero-padded, over the whole range", () => {
    expect(newLinkCode(() => 7)).toBe("000007");
    expect(newLinkCode(() => 999_999)).toBe("999999");
    expect(newLinkCode()).toMatch(/^\d{6}$/);
    let seen = 0;
    newLinkCode((min, max) => {
      expect([min, max]).toEqual([0, 1_000_000]);
      seen++;
      return 0;
    });
    expect(seen).toBe(1);
  });

  it("a code is stored as a hash over the request id, compared in constant time", () => {
    const h = codeHash("req-1", "123456");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("123456");
    expect(codeHash("req-2", "123456")).not.toBe(h);
    expect(codeMatches("req-1", "123456", h)).toBe(true);
    expect(codeMatches("req-1", "123457", h)).toBe(false);
    expect(codeMatches("req-2", "123456", h)).toBe(false);
    expect(codeMatches("req-1", "123456", "abc")).toBe(false);
    expect(newRequestId()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("reads a typed code in Western, Arabic-Indic or Persian digits, spaced or dashed", () => {
    expect(typedLinkCode("123456")).toBe("123456");
    expect(typedLinkCode(" 123 456 ")).toBe("123456");
    expect(typedLinkCode("123-456")).toBe("123456");
    expect(typedLinkCode("١٢٣٤٥٦")).toBe("123456");
    expect(typedLinkCode("۱۲۳۴۵۶")).toBe("123456");
    expect(typedLinkCode("１２３４５６")).toBe("123456");
  });

  it("anything that isn't only six digits is not a code (a question about 123456 stays a question)", () => {
    for (const t of ["12345", "1234567", "my code is 123456", "12345a", "", null, undefined])
      expect(typedLinkCode(t)).toBeNull();
    expect(typedLinkCode(`${"1".repeat(6)}${" ".repeat(40)}`)).toBeNull();
  });
});

describe("the request", () => {
  it("a sign-in link works for ten minutes; a code for ten minutes after the page confirms", () => {
    const r = request();
    expect(r.expiresAt - NOW).toBe(LINK_REQUEST_MINUTES * MIN);
    expect(requestOpen(r, NOW + LINK_REQUEST_MINUTES * MIN - 1)).toBe(true);
    expect(requestOpen(r, NOW + LINK_REQUEST_MINUTES * MIN)).toBe(false);
    const c = confirmed().confirm;
    expect(c?.codeExpiresAt).toBe(NOW + LINK_CODE_MINUTES * MIN);
    expect(c && confirmLive(c, NOW + LINK_CODE_MINUTES * MIN)).toBe(false);
  });

  it("the confirmation is bound to the page's session (academy and person), never the chat", () => {
    const c = confirmed().confirm;
    expect(c).toMatchObject({ tenantId: "ten_a", userId: "usr_a", attempts: 0 });
    expect(c?.codeHash).toBe(codeHash("req-1", "123456"));
  });

  it("a new reply replaces the link (new token) but keeps a code the person already has", () => {
    const r = confirmed();
    const t2 = tokenHash(newLinkToken());
    const next = issueRequest(r, {
      channel: "whatsapp",
      senderHash: r.senderHash,
      senderHint: r.senderHint,
      tokenHash: t2,
      now: NOW + MIN,
    });
    expect(next.id).toBe(r.id);
    expect(next.tokenHash).toBe(t2);
    expect(next.confirm).toEqual(r.confirm);
  });

  it("a burned or expired code is not carried into a new link; another sender starts afresh", () => {
    const r = confirmed();
    const later = issueRequest(r, {
      channel: "whatsapp",
      senderHash: r.senderHash,
      senderHint: r.senderHint,
      tokenHash: "t",
      now: NOW + LINK_CODE_MINUTES * MIN,
    });
    expect(later.confirm).toBeNull();
    const other = issueRequest(r, {
      channel: "whatsapp",
      senderHash: hashOf("971509999999"),
      senderHint: "•••9999",
      tokenHash: "t",
      now: NOW,
      newId: () => "req-9",
    });
    expect(other.id).toBe("req-9");
    expect(other.confirm).toBeNull();
  });
});

describe("the code typed back (single use, short-lived, limited, no tells)", () => {
  it("the right code links, once", () => {
    const check = checkCode(confirmed(), "123456", NOW + MIN);
    expect(check.ok).toBe(true);
  });

  it("no request, no confirmation, an expired code and a wrong code are the same miss", () => {
    const none = checkCode(null, "123456", NOW);
    const unconfirmed = checkCode(request(), "123456", NOW);
    const expired = checkCode(confirmed(), "123456", NOW + LINK_CODE_MINUTES * MIN);
    const wrong = checkCode(confirmed(), "654321", NOW);
    for (const c of [none, unconfirmed, expired, wrong]) expect(c.ok).toBe(false);
  });

  it("a wrong code counts; the fifth burns the code and the right one then fails (brute force)", () => {
    let r: LinkRequest | null = confirmed();
    for (let i = 1; i <= LINK_CODE_ATTEMPTS; i++) {
      const c = checkCode(r, String(100000 + i), NOW);
      expect(c.ok).toBe(false);
      r = c.ok ? null : c.next;
    }
    expect(r?.confirm).toBeNull();
    expect(checkCode(r, "123456", NOW).ok).toBe(false);
  });

  it("a replayed code after the link is made opens nothing (the request was taken)", () => {
    // The Encore side drops the request when the right code links (`takePending`).
    expect(checkCode(null, "123456", NOW + MIN).ok).toBe(false);
  });
});

describe("the phone check (verified phone only, hashes only)", () => {
  it("WhatsApp is a phone channel; Telegram, email and Apple are not", () => {
    expect(isPhoneChannel("whatsapp")).toBe(true);
    for (const c of ["telegram", "email", "apple"] as const) {
      expect(isPhoneChannel(c)).toBe(false);
      expect(phoneCheck(c, "x", null)).toBe("not_needed");
    }
  });

  it("matches the verified phone in any spelling; an unverified or absent phone never counts", () => {
    const h = hashOf(WA);
    expect(phoneCheck("whatsapp", h, PHONE)).toBe("match");
    expect(phoneCheck("whatsapp", h, "+971501234567")).toBe("match");
    expect(phoneCheck("whatsapp", h, "+971509999999")).toBe("mismatch");
    expect(phoneCheck("whatsapp", h, null)).toBe("unverified");
    expect(phoneCheck("whatsapp", h, "   ")).toBe("unverified");
  });
});

describe("step-up (12 idle hours, writes)", () => {
  const fresh = { verifiedAt: NOW, lastUsedAt: NOW, steppedUpAt: NOW };

  it("a link used in the last 12 hours reads without a step-up", () => {
    expect(stepUpNeed(fresh, "read", NOW + IDLE_STEP_UP_HOURS * HOUR)).toBe("none");
  });

  it("after 12 idle hours nothing is answered until the person steps up", () => {
    expect(stepUpNeed(fresh, "read", NOW + IDLE_STEP_UP_HOURS * HOUR + 1)).toBe("idle");
    expect(stepUpNeed(fresh, "write", NOW + IDLE_STEP_UP_HOURS * HOUR + 1)).toBe("idle");
    // A step-up resets the idle clock.
    const up = { ...fresh, steppedUpAt: NOW + 13 * HOUR };
    expect(stepUpNeed(up, "read", NOW + 13 * HOUR + MIN)).toBe("none");
  });

  it("a write needs a step-up in the last ten minutes", () => {
    expect(stepUpNeed(fresh, "write", NOW + WRITE_STEP_UP_MINUTES * MIN)).toBe("none");
    expect(stepUpNeed(fresh, "write", NOW + WRITE_STEP_UP_MINUTES * MIN + 1)).toBe("write");
    expect(stepUpNeed({ ...fresh, steppedUpAt: null }, "write", NOW)).toBe("write");
  });

  it("a time in the future is not trusted (it can't hold a link open)", () => {
    const future = { verifiedAt: NOW - 13 * HOUR, lastUsedAt: NOW + 10 * HOUR, steppedUpAt: null };
    expect(stepUpNeed(future, "read", NOW)).toBe("idle");
    expect(stepUpNeed({ ...fresh, steppedUpAt: NOW + 5 * MIN }, "write", NOW)).toBe("write");
  });

  it("a link lasts 90 days", () => {
    expect(linkExpiresAt(NOW) - NOW).toBe(CHANNEL_LINK_DAYS * 24 * HOUR);
    expect(CHANNEL_LINK_DAYS).toBe(90);
  });
});

describe("the replies (one fixed reply, no account facts, no number)", () => {
  const token = newLinkToken();
  const url = linkUrl("https://auth.academorix.com/", token);

  it("the token is in the URL fragment on the sign-in host, never in the path or query", () => {
    expect(url).toBe(`https://auth.academorix.com/link/chat#r=${token}`);
    expect(stepUpUrl("https://auth.academorix.com", token)).toBe(
      `https://auth.academorix.com/link/chat#s=${token}`,
    );
    expect(new URL(url).search).toBe("");
    expect(new URL(url).pathname).toBe("/link/chat");
  });

  it("every reply exists in English, Arabic and Russian; the link reply carries the link and the code instruction", () => {
    for (const l of LOCALES) {
      const text = linkReplyText(l, url);
      expect(text).toContain(url);
      expect(text).toMatch(/6/);
      for (const lines of [LINK_WAIT, LINKED, LINK_BUSY])
        expect(lines[l].length).toBeGreaterThan(10);
      expect(stepUpReplyText(l, "idle", url)).toContain(url);
      expect(stepUpReplyText(l, "write", url)).toContain(url);
    }
  });

  it("no reply names a person, an academy, a number or whether an account exists", () => {
    for (const l of LOCALES)
      for (const text of [
        linkReplyText(l, url).replace(url, ""),
        LINK_WAIT[l],
        LINKED[l],
        LINK_BUSY[l],
      ]) {
        expect(text).not.toMatch(/\+?\d{7,}/);
        expect(text).not.toMatch(/@/);
        expect(text.toLowerCase()).not.toMatch(
          /no account|not found|unknown number|isn't registered/,
        );
      }
  });
});
