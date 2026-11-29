import { defaultSignInPolicy } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { operatorSessionState } from "./operator-session-rule";
import {
  ACCESS_TOKEN_EXPIRATION,
  ACCESS_TOKEN_SECONDS,
  MEMBER_IDLE_MS,
  OPERATOR_ABSOLUTE_HOURS,
  OPERATOR_IDLE_MINUTES,
  authRoutePath,
  hashRefreshToken,
  isRefreshTokenShaped,
  isSessionCookie,
  memberIdleLimitMs,
  newRefreshToken,
  refreshExpiry,
  refreshStartRefusal,
  refreshVerdict,
  sessionClientOf,
  sessionIdleVerdict,
  sessionTokenIn,
  type RefreshFacts,
} from "./refresh-token-rule";

/* ACA-2783: session tokens hardened, as pure rules on a fixed clock. */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A fixed clock: 29 Nov 2026, 12:00 UTC. */
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

const live = (over: Partial<RefreshFacts> = {}): RefreshFacts => ({
  usedAt: null,
  tokenExpiresAt: NOW + 14 * DAY,
  familyEndedAt: null,
  familyLastUsedAt: NOW - 5 * MIN,
  idleLimitMs: MEMBER_IDLE_MS.mobile,
  sessionLive: true,
  ...over,
});

describe("access token", () => {
  it("lives ten minutes", () => {
    expect(ACCESS_TOKEN_SECONDS).toBe(600);
    expect(ACCESS_TOKEN_EXPIRATION).toBe("10m");
  });
});

describe("refresh token values", () => {
  it("are 256 random bits with a prefix, and only their SHA-256 is kept", () => {
    const a = newRefreshToken();
    const b = newRefreshToken();
    expect(a).not.toBe(b);
    expect(isRefreshTokenShaped(a)).toBe(true);
    expect(a.startsWith("amr_")).toBe(true);
    expect(hashRefreshToken(a)).toHaveLength(43);
    expect(hashRefreshToken(a)).not.toContain(a.slice(4, 20));
    expect(hashRefreshToken(a)).toBe(hashRefreshToken(a));
  });

  it("refuses anything else before a lookup", () => {
    for (const v of [
      "",
      "amr_",
      "amr_short",
      `amx_${"a".repeat(43)}`,
      `amr_${"a".repeat(42)}!`,
      42,
      null,
    ])
      expect(isRefreshTokenShaped(v), String(v)).toBe(false);
  });
});

describe("rotation, reuse and expiry", () => {
  it("rotates an unspent token of a live family", () => {
    expect(refreshVerdict(live(), NOW)).toEqual({ kind: "rotate" });
  });

  it("a spent token presented again is a reuse: the family ends", () => {
    expect(refreshVerdict(live({ usedAt: NOW - MIN }), NOW)).toEqual({ kind: "reuse" });
  });

  it("a spent token of an ended family is refused without ending anything again", () => {
    expect(refreshVerdict(live({ usedAt: NOW - DAY, familyEndedAt: NOW - HOUR }), NOW)).toEqual({
      kind: "refuse",
      end: null,
    });
  });

  it("an unspent token of an ended family (the reuse ended it) is refused", () => {
    expect(refreshVerdict(live({ familyEndedAt: NOW - MIN }), NOW)).toEqual({
      kind: "refuse",
      end: null,
    });
  });

  it("a token past its expiry ends the family", () => {
    expect(refreshVerdict(live({ tokenExpiresAt: NOW }), NOW)).toEqual({
      kind: "refuse",
      end: "expired",
    });
    expect(refreshVerdict(live({ tokenExpiresAt: NOW + 1 }), NOW).kind).toBe("rotate");
  });

  it("a family whose session ended is refused and ended", () => {
    expect(refreshVerdict(live({ sessionLive: false }), NOW)).toEqual({
      kind: "refuse",
      end: "session_ended",
    });
  });

  it("a new token never outlives its session", () => {
    expect(refreshExpiry(NOW, 14 * DAY, NOW + 3 * DAY)).toBe(NOW + 3 * DAY);
    expect(refreshExpiry(NOW, DAY, NOW + 30 * DAY)).toBe(NOW + DAY);
  });
});

describe("idle expiry on a fixed clock, per realm", () => {
  it("members: 14 days on the phone, 24 hours on the web and in the desktop app", () => {
    expect(MEMBER_IDLE_MS).toEqual({ mobile: 14 * DAY, web: DAY, desktop: DAY });
    // A family: the phone's window counts from its last refresh.
    const phone = memberIdleLimitMs("mobile", 720);
    expect(
      refreshVerdict(live({ familyLastUsedAt: NOW - 14 * DAY, idleLimitMs: phone }), NOW).kind,
    ).toBe("rotate");
    expect(
      refreshVerdict(live({ familyLastUsedAt: NOW - 14 * DAY - 1, idleLimitMs: phone }), NOW),
    ).toEqual({ kind: "refuse", end: "idle" });
    const desk = memberIdleLimitMs("desktop", 720);
    expect(
      refreshVerdict(live({ familyLastUsedAt: NOW - DAY - 1, idleLimitMs: desk }), NOW),
    ).toEqual({
      kind: "refuse",
      end: "idle",
    });
    // A web session: its last request.
    const web = { client: null, realmKind: null, impersonationId: null };
    const webLimit = memberIdleLimitMs("web", 720);
    expect(sessionIdleVerdict({ ...web, lastActiveAt: new Date(NOW - DAY) }, webLimit, NOW)).toBe(
      "ok",
    );
    expect(
      sessionIdleVerdict({ ...web, lastActiveAt: new Date(NOW - DAY - 1) }, webLimit, NOW),
    ).toBe("idle");
    // The phone's session token (an older app): 14 days.
    const app = { client: "mobile", realmKind: null, impersonationId: null };
    const appLimit = memberIdleLimitMs(sessionClientOf("mobile"), 720);
    expect(
      sessionIdleVerdict({ ...app, lastActiveAt: new Date(NOW - 13 * DAY) }, appLimit, NOW),
    ).toBe("ok");
    expect(
      sessionIdleVerdict({ ...app, lastActiveAt: new Date(NOW - 15 * DAY) }, appLimit, NOW),
    ).toBe("idle");
  });

  it("members: an academy's shorter session lifetime is stricter", () => {
    expect(memberIdleLimitMs("mobile", 8)).toBe(8 * HOUR);
    expect(memberIdleLimitMs("web", 8)).toBe(8 * HOUR);
    expect(memberIdleLimitMs("web", 48)).toBe(DAY);
    // A value that is not a positive number never loosens the default.
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(memberIdleLimitMs("mobile", bad)).toBe(14 * DAY);
  });

  it("a session with no recorded activity is not idle (counted from its next request)", () => {
    expect(
      sessionIdleVerdict(
        { client: null, realmKind: null, impersonationId: null, lastActiveAt: null },
        DAY,
        NOW,
      ),
    ).toBe("ok");
  });

  it("realm-host and support sessions are judged by their own rules, not this one", () => {
    const old = new Date(NOW - 60 * DAY);
    expect(
      sessionIdleVerdict(
        { client: null, realmKind: "authority", impersonationId: null, lastActiveAt: old },
        DAY,
        NOW,
      ),
    ).toBe("not_judged");
    expect(
      sessionIdleVerdict(
        { client: null, realmKind: null, impersonationId: "imp-1", lastActiveAt: old },
        DAY,
        NOW,
      ),
    ).toBe("not_judged");
  });

  it("operators keep 30 minutes idle and 12 hours absolute", () => {
    expect([OPERATOR_IDLE_MINUTES, OPERATOR_ABSOLUTE_HOURS]).toEqual([30, 12]);
    const policy = {
      idleMs: OPERATOR_IDLE_MINUTES * MIN,
      maxAgeMs: OPERATOR_ABSOLUTE_HOURS * HOUR,
    };
    const facts = { createdAt: NOW - HOUR, secondFactorAt: null, lockedAt: null };
    expect(operatorSessionState({ ...facts, seenAt: NOW - 30 * MIN }, policy, NOW)).toBe("active");
    expect(operatorSessionState({ ...facts, seenAt: NOW - 30 * MIN - 1 }, policy, NOW)).toBe(
      "idle",
    );
    expect(
      operatorSessionState(
        { createdAt: NOW - 12 * HOUR - 1, secondFactorAt: null, lockedAt: null, seenAt: NOW },
        policy,
        NOW,
      ),
    ).toBe("expired");
  });

  it("officials follow their authority's policy (its idle limit is tighter than a member's)", () => {
    const p = defaultSignInPolicy("authority");
    expect(p.session.idleMinutes * MIN).toBeLessThan(MEMBER_IDLE_MS.web);
  });
});

describe("who may start a family", () => {
  const app = {
    method: "bearer",
    impersonated: false,
    realmKind: null,
    client: "mobile",
    refreshBound: false,
  };

  it("the phone or desktop app's own session, by its session token", () => {
    expect(refreshStartRefusal(app)).toBeNull();
    expect(refreshStartRefusal({ ...app, client: "desktop" })).toBeNull();
  });

  it("never a browser cookie, a JWT, an API key, a support or realm session, or twice", () => {
    expect(refreshStartRefusal({ ...app, method: "session_cookie" })).toBe("not_bearer");
    expect(refreshStartRefusal({ ...app, method: "jwt" })).toBe("not_bearer");
    expect(refreshStartRefusal({ ...app, method: "api_key" })).toBe("not_bearer");
    expect(refreshStartRefusal({ ...app, impersonated: true })).toBe("support_session");
    expect(refreshStartRefusal({ ...app, realmKind: "authority" })).toBe("realm_session");
    expect(refreshStartRefusal({ ...app, realmKind: "academy" })).toBe("realm_session");
    expect(refreshStartRefusal({ ...app, client: null })).toBe("not_app_session");
    expect(refreshStartRefusal({ ...app, client: "web" })).toBe("not_app_session");
    expect(refreshStartRefusal({ ...app, refreshBound: true })).toBe("already_bound");
  });
});

describe("credentials on the /auth/* mount", () => {
  it("reads the session token from a bearer or the session cookie, never a JWT or API key", () => {
    const token = "a".repeat(32);
    expect(sessionTokenIn({ authorization: `Bearer ${token}` })).toBe(token);
    expect(sessionTokenIn({ authorization: `Bearer ${token}.c2lnbmF0dXJl` })).toBe(token);
    expect(sessionTokenIn({ authorization: `bearer ${token}%2Esig` })).toBe(token);
    expect(sessionTokenIn({ cookie: `x=1; better-auth.session_token=${token}.sig; y=2` })).toBe(
      token,
    );
    expect(sessionTokenIn({ cookie: `__Secure-better-auth.session_token=${token}.sig` })).toBe(
      token,
    );
    expect(sessionTokenIn({ authorization: "Bearer aaa.bbb.ccc" })).toBeNull();
    expect(sessionTokenIn({ authorization: `Bearer amx_${token}` })).toBeNull();
    // A JWT bearer beside a cookie: the cookie is still read (and gated).
    expect(
      sessionTokenIn({ authorization: "Bearer aaa.bbb.ccc", cookie: `a.session_token=${token}.s` }),
    ).toBe(token);
    expect(sessionTokenIn({})).toBeNull();
    expect(sessionTokenIn({ cookie: "session_token=<script>" })).toBeNull();
  });

  it("names the Better Auth route and the session's own cookies", () => {
    expect(authRoutePath("/auth/token")).toBe("/token");
    expect(authRoutePath("/auth/token?x=1")).toBe("/token");
    expect(authRoutePath("/auth/get-session")).toBe("/get-session");
    expect(authRoutePath(undefined)).toBe("");
    expect(isSessionCookie("__Secure-better-auth.session_token=abc; Path=/")).toBe(true);
    expect(isSessionCookie("better-auth.session_data=abc; Path=/")).toBe(true);
    expect(isSessionCookie("better-auth.dont_remember=true")).toBe(true);
    expect(isSessionCookie("academorix_link_browser=abc")).toBe(false);
  });
});
