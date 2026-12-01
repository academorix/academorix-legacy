import { describe, expect, it } from "vitest";

import {
  clientHash,
  EMAIL_UNLOCK_INBOX_COPY,
  emailUnlockInboxCopy,
  emailUnlockNoticeDue,
  emailUnlockSurfaceOf,
  linkIdHash,
  readWasntMeToken,
  signWasntMeToken,
  WASNT_ME_TTL_SECONDS,
  wasntMeLinkDue,
  wasntMePath,
} from "../actions/email-unlock-rule";

/*
 * The email-unlock notice's pure rules (ACA-2901 f4): when it is due, the surface, the signed
 * "This wasn't me" token, the audit hashes and the inbox words. No Encore, so plain vitest.
 */

const KEY = "fake-hmac-key-for-tests";
const NOW = 1_800_000_000;
const claims = {
  linkId: "Abcdefghijklmnopqrstuvwxyz0123456789_-AB",
  userId: "usr_01JTESTMEMBER",
  expiresAt: NOW + WASNT_ME_TTL_SECONDS,
};

describe("emailUnlockNoticeDue", () => {
  it("is due only for the emailed code, a member with a factor, and the flag on", () => {
    expect(emailUnlockNoticeDue({ factor: "email_code", enrolled: true, forEnrolled: true })).toBe(
      true,
    );
  });

  it("is never due with the flag off (production)", () => {
    expect(emailUnlockNoticeDue({ factor: "email_code", enrolled: true, forEnrolled: false })).toBe(
      false,
    );
  });

  it("is not due for a member with no passkey and no app (the code is their factor)", () => {
    expect(emailUnlockNoticeDue({ factor: "email_code", enrolled: false, forEnrolled: true })).toBe(
      false,
    );
  });

  it("is not due for any other factor", () => {
    for (const factor of ["totp", "backup_code", "passkey"] as const)
      expect(emailUnlockNoticeDue({ factor, enrolled: true, forEnrolled: true })).toBe(false);
  });
});

describe("emailUnlockSurfaceOf", () => {
  it("a locked session was unlocked; anything else was a step-up", () => {
    expect(emailUnlockSurfaceOf(true)).toBe("idle_lock");
    expect(emailUnlockSurfaceOf(false)).toBe("step_up");
    expect(emailUnlockSurfaceOf(undefined)).toBe("step_up");
  });
});

describe("the This wasn't me token", () => {
  it("reads back what it was signed with", () => {
    const token = signWasntMeToken(claims, KEY);
    expect(token.startsWith("wm1.")).toBe(true);
    expect(readWasntMeToken(token, KEY, NOW)).toEqual({ ok: true, claims });
  });

  it("expires: a token read at or after its expiry is refused as expired", () => {
    const token = signWasntMeToken(claims, KEY);
    expect(readWasntMeToken(token, KEY, claims.expiresAt)).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(readWasntMeToken(token, KEY, claims.expiresAt - 1).ok).toBe(true);
  });

  it("a token signed with another key, or edited, is invalid (never expired)", () => {
    const token = signWasntMeToken(claims, KEY);
    expect(readWasntMeToken(token, `${KEY}x`, NOW)).toEqual({ ok: false, reason: "invalid" });
    // Another member put in the payload, the signature kept.
    const [v, , sig] = token.split(".");
    const other = Buffer.from(
      JSON.stringify({ l: claims.linkId, u: "usr_01JOTHERMEMBER", e: claims.expiresAt }),
    ).toString("base64url");
    expect(readWasntMeToken(`${v}.${other}.${sig}`, KEY, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    // A later expiry put in the payload: still refused, and as invalid, before any expiry read.
    const later = Buffer.from(
      JSON.stringify({ l: claims.linkId, u: claims.userId, e: NOW - 10 }),
    ).toString("base64url");
    expect(readWasntMeToken(`${v}.${later}.${sig}`, KEY, NOW).ok).toBe(false);
  });

  it("garbage never throws", () => {
    for (const t of ["", "wm1", "wm1..", "x.y.z", "wm1.e30.AAAA", "wm2.a.b", " ".repeat(5)])
      expect(readWasntMeToken(t, KEY, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("a well signed payload of the wrong shape is invalid", () => {
    const bad = signWasntMeToken({ ...claims, userId: "not-a-user" }, KEY);
    expect(readWasntMeToken(bad, KEY, NOW)).toEqual({ ok: false, reason: "invalid" });
    const short = signWasntMeToken({ ...claims, linkId: "short" }, KEY);
    expect(readWasntMeToken(short, KEY, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("the stored form of a link id is its SHA-256, never the id", () => {
    const h = linkIdHash(claims.linkId);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(claims.linkId);
  });

  it("the link opens the console's This wasn't me page with the token", () => {
    const token = signWasntMeToken(claims, KEY);
    expect(wasntMePath(token)).toBe(`/security/wasnt-me?token=${token}`);
  });
});

describe("clientHash (the audit line's IP / UA)", () => {
  it("is a keyed hash, never the value, and differs between IP and UA", () => {
    const ip = clientHash("ip", "203.0.113.7", KEY);
    const ua = clientHash("ua", "203.0.113.7", KEY);
    expect(ip).toMatch(/^[0-9a-f]{32}$/);
    expect(ip).not.toBe(ua);
    expect(ip).not.toContain("203.0.113.7");
    expect(clientHash("ip", "203.0.113.7", `${KEY}x`)).not.toBe(ip);
  });

  it("is null when there is nothing to hash", () => {
    expect(clientHash("ip", "unknown", KEY)).toBeNull();
    expect(clientHash("ua", "", KEY)).toBeNull();
    expect(clientHash("ua", null, KEY)).toBeNull();
  });
});

describe("the inbox words", () => {
  it("say the console was unlocked with an email code, in every language", () => {
    expect(emailUnlockInboxCopy("en").title).toBe("Your console was unlocked with an email code");
    expect(Object.keys(EMAIL_UNLOCK_INBOX_COPY)).toHaveLength(15);
    const en = EMAIL_UNLOCK_INBOX_COPY.en;
    for (const [locale, c] of Object.entries(EMAIL_UNLOCK_INBOX_COPY)) {
      expect(c.title.length, locale).toBeGreaterThan(10);
      expect(c.body.length, locale).toBeGreaterThan(10);
    }
    const translated = Object.entries(EMAIL_UNLOCK_INBOX_COPY).filter(([l]) => l !== "en");
    for (const [locale, c] of translated) expect(c.title, locale).not.toBe(en.title);
  });

  it("never carry a placeholder (no name, child, academy or device can be put in)", () => {
    for (const c of Object.values(EMAIL_UNLOCK_INBOX_COPY))
      expect(`${c.title} ${c.body}`).not.toMatch(/[{}$]/);
  });
});

describe("the lock screen's escape is always told (CTO ruling 30 Nov)", () => {
  it("the notice is due with the flag off when the escape was used", () => {
    expect(
      emailUnlockNoticeDue({
        factor: "email_code",
        enrolled: true,
        forEnrolled: false,
        lockEscape: true,
      }),
    ).toBe(true);
  });

  it("but never for another factor", () => {
    expect(
      emailUnlockNoticeDue({
        factor: "passkey",
        enrolled: true,
        forEnrolled: false,
        lockEscape: true,
      }),
    ).toBe(false);
  });

  it("carries This wasn't me only while the flag is on", () => {
    expect(wasntMeLinkDue({ forEnrolled: false })).toBe(false);
    expect(wasntMeLinkDue({ forEnrolled: true })).toBe(true);
  });
});
