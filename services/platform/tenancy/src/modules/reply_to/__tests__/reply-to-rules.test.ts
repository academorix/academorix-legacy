import { describe, expect, it } from "vitest";

import {
  CODE_TTL_MINUTES,
  codeMatches,
  hashCode,
  MAX_ATTEMPTS,
  MAX_SENDS_PER_HOUR,
  newCode,
  nextSendAt,
  normaliseCode,
  replyToState,
  RESEND_WAIT_SECONDS,
  sendsInWindow,
  verifiedReplyTo,
  type ReplyToRow,
} from "../functions/reply-to-rules.function";

/*
 * Spec 057 §4.3 (V.7, row 15.20): the pure rules of the Reply-To verification — which address
 * reaches mail, when a code can be entered, when a new one can be sent, and the code itself.
 */

const NOW = new Date("2026-11-10T10:00:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000);
const later = (s: number) => new Date(NOW.getTime() + s * 1000);

const ADDRESS = "office@elite.example";

function pending(over: Partial<ReplyToRow> = {}): ReplyToRow {
  const c = newCode();
  return {
    address: ADDRESS,
    status: "pending",
    code_hash: c.hash,
    code_salt: c.salt,
    expires_at: later(CODE_TTL_MINUTES * 60 - 30),
    attempts: 0,
    last_sent_at: ago(30),
    sends_window_start: ago(30),
    sends_in_window: 1,
    verified_at: null,
    ...over,
  };
}

describe("verifiedReplyTo", () => {
  it("answers the setting only when the row verified that same address", () => {
    expect(verifiedReplyTo(ADDRESS, { address: ADDRESS, status: "verified" })).toBe(ADDRESS);
  });

  it("a pending row, another address, no row or no setting answer null", () => {
    expect(verifiedReplyTo(ADDRESS, { address: ADDRESS, status: "pending" })).toBeNull();
    expect(verifiedReplyTo(ADDRESS, { address: "old@elite.example", status: "verified" })).toBe(
      null,
    );
    expect(verifiedReplyTo(ADDRESS, null)).toBeNull();
    expect(verifiedReplyTo(null, { address: ADDRESS, status: "verified" })).toBeNull();
  });
});

describe("replyToState", () => {
  it("no saved address is `none`, whatever the row says", () => {
    const s = replyToState(null, pending({ status: "verified", verified_at: ago(60) }), NOW);
    expect(s).toMatchObject({ status: "none", codeUsable: false, attemptsLeft: 0 });
  });

  it("a fresh code for the saved address can be entered", () => {
    const row = pending();
    const s = replyToState(ADDRESS, row, NOW);
    expect(s.status).toBe("pending");
    expect(s.codeUsable).toBe(true);
    expect(s.attemptsLeft).toBe(MAX_ATTEMPTS);
    expect(s.codeExpiresAt?.toISOString()).toBe(row.expires_at?.toISOString());
    expect(s.codeSentAt?.toISOString()).toBe(row.last_sent_at?.toISOString());
    // Sent 30 s ago: the 60 s wait still runs.
    expect(s.resendAvailableAt?.toISOString()).toBe(later(RESEND_WAIT_SECONDS - 30).toISOString());
  });

  it("a verified row for the saved address is `verified` and exposes no code", () => {
    const s = replyToState(
      ADDRESS,
      pending({ status: "verified", code_hash: null, code_salt: null, verified_at: ago(5) }),
      NOW,
    );
    expect(s).toMatchObject({ status: "verified", codeUsable: false, codeExpiresAt: null });
    expect(s.verifiedAt?.toISOString()).toBe(ago(5).toISOString());
  });

  it("a verification of another address does not carry over to a new one", () => {
    const old = pending({ address: "old@elite.example", status: "verified", verified_at: ago(9) });
    const s = replyToState(ADDRESS, old, NOW);
    expect(s.status).toBe("pending");
    expect(s.codeUsable).toBe(false);
    expect(s.verifiedAt).toBeNull();
  });

  it("an expired code, or one with no tries left, is no longer usable", () => {
    const expired = replyToState(ADDRESS, pending({ expires_at: ago(1) }), NOW);
    expect(expired).toMatchObject({ codeUsable: false, codeExpiresAt: null, attemptsLeft: 0 });
    const usedUp = replyToState(ADDRESS, pending({ attempts: MAX_ATTEMPTS }), NOW);
    expect(usedUp).toMatchObject({ codeUsable: false, attemptsLeft: 0 });
    const oneLeft = replyToState(ADDRESS, pending({ attempts: MAX_ATTEMPTS - 1 }), NOW);
    expect(oneLeft).toMatchObject({ codeUsable: true, attemptsLeft: 1 });
  });

  it("a row with no code (the hourly cap held it back) is pending without a code", () => {
    const s = replyToState(
      ADDRESS,
      pending({ code_hash: null, code_salt: null, expires_at: null }),
      NOW,
    );
    expect(s).toMatchObject({ status: "pending", codeUsable: false, codeSentAt: null });
  });
});

describe("send limits", () => {
  it("counts sends only inside the running hour", () => {
    expect(sendsInWindow(null, NOW)).toBe(0);
    expect(sendsInWindow(pending({ sends_in_window: 3 }), NOW)).toBe(3);
    const old = pending({ sends_window_start: ago(60 * 60 + 1), sends_in_window: 5 });
    expect(sendsInWindow(old, NOW)).toBe(0);
  });

  it("waits 60 s after the last send", () => {
    expect(nextSendAt(null, NOW)).toBeNull();
    expect(nextSendAt(pending({ last_sent_at: ago(10) }), NOW)?.toISOString()).toBe(
      later(RESEND_WAIT_SECONDS - 10).toISOString(),
    );
    expect(nextSendAt(pending({ last_sent_at: ago(RESEND_WAIT_SECONDS) }), NOW)).toBeNull();
  });

  it("holds every send once the academy's hourly cap is used up, until the hour ends", () => {
    const capped = pending({
      last_sent_at: ago(5 * 60),
      sends_window_start: ago(20 * 60),
      sends_in_window: MAX_SENDS_PER_HOUR,
    });
    expect(nextSendAt(capped, NOW)?.toISOString()).toBe(later(40 * 60).toISOString());
    const under = { ...capped, sends_in_window: MAX_SENDS_PER_HOUR - 1 };
    expect(nextSendAt(under, NOW)).toBeNull();
  });
});

describe("the code", () => {
  it("is six digits, salted and hashed; the hash never equals the code", () => {
    const c = newCode();
    expect(c.code).toMatch(/^\d{6}$/);
    expect(c.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(c.hash).toBe(hashCode(c.salt, c.code));
    expect(c.hash).not.toContain(c.code);
    expect(newCode().salt).not.toBe(c.salt);
  });

  it("matches only the code it was made from", () => {
    const c = newCode();
    const row = { code_hash: c.hash, code_salt: c.salt };
    expect(codeMatches(row, c.code)).toBe(true);
    const wrong = c.code === "000000" ? "000001" : "000000";
    expect(codeMatches(row, wrong)).toBe(false);
    expect(codeMatches({ code_hash: null, code_salt: null }, c.code)).toBe(false);
    expect(codeMatches({ code_hash: "abc", code_salt: c.salt }, c.code)).toBe(false);
  });

  it("normalises what a member types: spaces and dashes go, anything else is refused", () => {
    expect(normaliseCode(" 123 456 ")).toBe("123456");
    expect(normaliseCode("123-456")).toBe("123456");
    expect(normaliseCode("12345")).toBeNull();
    expect(normaliseCode("1234567")).toBeNull();
    expect(normaliseCode("12a456")).toBeNull();
    expect(normaliseCode("")).toBeNull();
    expect(normaliseCode(null)).toBeNull();
    expect(normaliseCode(undefined)).toBeNull();
  });
});
