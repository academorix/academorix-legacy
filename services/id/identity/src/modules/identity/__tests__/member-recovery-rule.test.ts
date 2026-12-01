import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  cancelEffect,
  enrolUntilAfter,
  identityShortens,
  isUaePassCallback,
  MEMBER_RECOVERY_CODE_TRIES,
  MEMBER_RECOVERY_CODE_TTL_MS,
  MEMBER_RECOVERY_ENROL_MS,
  MEMBER_RECOVERY_FLAG,
  MEMBER_RECOVERY_LIMITS,
  MEMBER_RECOVERY_LIVE_CODES,
  MEMBER_RECOVERY_WAIT_HOURS_MAX,
  MEMBER_RECOVERY_WAIT_HOURS_MIN,
  MEMBER_RECOVERY_WAIT_SETTING,
  memberRecoveryEligibility,
  memberRecoveryStatusOf,
  memberRecoveryWaitHours,
  newRecoveryToken,
  tokenHash,
  viewOf,
  wellFormedCode,
  wellFormedToken,
  type MemberRecoveryStatus,
} from "../actions/member-recovery-rule";

/*
 * ACA-2768: the pure rules of a member's self-serve recovery (no Encore). The wait (platform floor,
 * an academy may only lengthen it), who may use the path, what "This wasn't me" does, when a UAE
 * PASS sign-in shortens the wait, and the tokens.
 */

const H = 3_600_000;
const NOW = Date.parse("2026-12-01T10:00:00Z");

describe("member recovery: the wait", () => {
  it("is 72 hours by default and never less, whatever a setting says", () => {
    expect(MEMBER_RECOVERY_WAIT_SETTING).toBe("security.recovery.waitHours");
    expect(MEMBER_RECOVERY_WAIT_HOURS_MIN).toBe(72);
    expect(MEMBER_RECOVERY_WAIT_HOURS_MAX).toBe(720);
    expect(memberRecoveryWaitHours(72, [])).toBe(72);
    expect(memberRecoveryWaitHours(undefined, [])).toBe(72);
    // Out of range, unreadable or fractional: the floor, never less.
    for (const v of [0, 1, 24, 71, 721, 72.5, "96", null, Number.NaN])
      expect(memberRecoveryWaitHours(v, [])).toBe(72);
  });

  it("the platform can lengthen it; an academy can only lengthen it further", () => {
    expect(memberRecoveryWaitHours(96, [])).toBe(96);
    expect(memberRecoveryWaitHours(96, [120])).toBe(120);
    // An academy asking for less than the platform changes nothing.
    expect(memberRecoveryWaitHours(96, [72])).toBe(96);
    // An academy asking for less than the floor reads as the floor.
    expect(memberRecoveryWaitHours(72, [1])).toBe(72);
  });

  it("a member in several academies waits the longest of them", () => {
    expect(memberRecoveryWaitHours(72, [80, 200, 96])).toBe(200);
    expect(memberRecoveryWaitHours(72, [80, "bad", 720])).toBe(720);
  });
});

describe("member recovery: who may use it", () => {
  it("only an account with a second step that is neither an operator nor an official", () => {
    expect(memberRecoveryEligibility({ operator: false, official: false, hasFactor: true })).toBe(
      "eligible",
    );
    expect(memberRecoveryEligibility({ operator: true, official: false, hasFactor: true })).toBe(
      "operator",
    );
    expect(memberRecoveryEligibility({ operator: false, official: true, hasFactor: true })).toBe(
      "official",
    );
    expect(memberRecoveryEligibility({ operator: false, official: false, hasFactor: false })).toBe(
      "no_factor",
    );
  });

  it("an unreadable roster counts as on it (operators recover in Ops)", () => {
    expect(
      memberRecoveryEligibility({ operator: "unknown", official: false, hasFactor: true }),
    ).toBe("operator");
  });

  it("an operator who is also an official is refused as an operator first", () => {
    expect(memberRecoveryEligibility({ operator: true, official: true, hasFactor: false })).toBe(
      "operator",
    );
  });
});

describe("member recovery: This wasn't me", () => {
  it("cancels a waiting request", () => {
    expect(cancelEffect({ status: "waiting", enrolUntil: null, now: NOW })).toBe("cancel");
  });

  it("closes a completed request's set-up window while it is open", () => {
    expect(cancelEffect({ status: "completed", enrolUntil: new Date(NOW + H), now: NOW })).toBe(
      "close",
    );
  });

  it("anything that already ended answers as ended (sessions still end at the route)", () => {
    expect(cancelEffect({ status: "completed", enrolUntil: new Date(NOW - 1), now: NOW })).toBe(
      "ended",
    );
    expect(cancelEffect({ status: "completed", enrolUntil: null, now: NOW })).toBe("ended");
    const ended: MemberRecoveryStatus[] = ["cancelled", "closed", "refused"];
    for (const status of ended)
      expect(cancelEffect({ status, enrolUntil: new Date(NOW + H), now: NOW })).toBe("ended");
    expect(cancelEffect({ status: "completed", enrolUntil: "not a date", now: NOW })).toBe("ended");
  });
});

describe("member recovery: a verified identity shortens the wait", () => {
  const waiting: MemberRecoveryStatus = "waiting";
  const base = {
    status: waiting,
    requestCreatedAt: new Date(NOW - 10 * H),
    linkCreatedAt: new Date(NOW - 100 * H),
    level: "sop2",
    confirmedAt: new Date(NOW - 60_000),
    now: NOW,
  };

  it("a UAE PASS SOP2 or SOP3 link older than the request, confirmed by this sign-in", () => {
    expect(identityShortens(base)).toBe(true);
    expect(identityShortens({ ...base, level: "sop3" })).toBe(true);
  });

  it("refused for SOP1 or an unknown level", () => {
    expect(identityShortens({ ...base, level: "sop1" })).toBe(false);
    expect(identityShortens({ ...base, level: null })).toBe(false);
    expect(identityShortens({ ...base, level: "SOP2" })).toBe(false);
  });

  it("refused for an identity linked during the wait (it proves nothing about who asked)", () => {
    expect(identityShortens({ ...base, linkCreatedAt: new Date(NOW - 5 * H) })).toBe(false);
    expect(identityShortens({ ...base, linkCreatedAt: base.requestCreatedAt })).toBe(false);
  });

  it("refused when the identity was not confirmed by this sign-in (stale or before the request)", () => {
    expect(identityShortens({ ...base, confirmedAt: new Date(NOW - 6 * 60_000) })).toBe(false);
    expect(identityShortens({ ...base, confirmedAt: new Date(NOW - 11 * H) })).toBe(false);
    expect(identityShortens({ ...base, confirmedAt: null })).toBe(false);
    expect(identityShortens({ ...base, confirmedAt: new Date(NOW + 5 * 60_000) })).toBe(false);
  });

  it("refused unless the request is waiting, and with no link at all", () => {
    const others: MemberRecoveryStatus[] = ["cancelled", "completed", "closed", "refused"];
    for (const status of others) expect(identityShortens({ ...base, status })).toBe(false);
    expect(identityShortens({ ...base, linkCreatedAt: null })).toBe(false);
  });

  it("only the UAE PASS callback paths are considered", () => {
    expect(isUaePassCallback("/oauth2/callback/uaepass")).toBe(true);
    expect(isUaePassCallback("/oauth2/callback/uae-pass")).toBe(true);
    expect(isUaePassCallback("/oauth2/callback/:providerId")).toBe(true);
    for (const p of ["/callback/google", "/sign-in/email", "/oauth2/link", "", null, undefined])
      expect(isUaePassCallback(p)).toBe(false);
  });
});

describe("member recovery: codes, tokens and numbers", () => {
  it("six digits, ten minutes, five tries, three live codes", () => {
    expect(MEMBER_RECOVERY_CODE_TTL_MS).toBe(10 * 60_000);
    expect(MEMBER_RECOVERY_CODE_TRIES).toBe(5);
    expect(MEMBER_RECOVERY_LIVE_CODES).toBe(3);
    expect(wellFormedCode("012345")).toBe(true);
    for (const c of ["12345", "1234567", "12345a", "١٢٣٤٥٦", 123456, null])
      expect(wellFormedCode(c)).toBe(false);
  });

  it("a token is 256 random bits, stored only as its SHA-256", () => {
    const a = newRecoveryToken();
    const b = newRecoveryToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(tokenHash(a)).toBe(createHash("sha256").update(a).digest("base64url"));
    expect(tokenHash(a)).not.toBe(a);
    expect(wellFormedToken(a)).toBe(true);
    for (const t of ["short", "x".repeat(129), "has space".padEnd(43, "x"), 1, null])
      expect(wellFormedToken(t)).toBe(false);
  });

  it("set-up stays due for 24 hours after the clearing, a constant", () => {
    expect(MEMBER_RECOVERY_ENROL_MS).toBe(24 * H);
    expect(enrolUntilAfter(NOW).getTime()).toBe(NOW + 24 * H);
  });

  it("the start limits: 10 an hour per network, 3 an hour per address", () => {
    expect(MEMBER_RECOVERY_LIMITS.startIp.max).toBe(10);
    expect(MEMBER_RECOVERY_LIMITS.startEmail.max).toBe(3);
    expect(MEMBER_RECOVERY_LIMITS.startEmail.windowMs).toBe(H);
  });

  it("is behind its own platform flag", () => {
    expect(MEMBER_RECOVERY_FLAG).toBe("identity.memberRecovery");
  });
});

describe("member recovery: the view", () => {
  it("says the status and times, never a token or an address", () => {
    const v = viewOf({
      status: "waiting",
      wait_until: new Date(NOW + 72 * H),
      enrol_until: null,
      shortened_by: null,
    });
    expect(v).toEqual({
      status: "waiting",
      waitUntil: new Date(NOW + 72 * H).toISOString(),
      enrolUntil: null,
      shortened: false,
    });
    expect(Object.keys(v).sort()).toEqual(["enrolUntil", "shortened", "status", "waitUntil"]);
  });

  it("an unknown stored status reads as closed", () => {
    expect(memberRecoveryStatusOf("approved")).toBe("closed");
    expect(memberRecoveryStatusOf("completed")).toBe("completed");
  });
});
