/**
 * The rule behind `identity.connectionLive` (ACA-2769): which facts refuse a long-lived
 * connection, in which order, and which revoked-before stamps reach it. Pure.
 */

import { describe, expect, it } from "vitest";

import {
  judgeConnection,
  openedAtOf,
  sessionCheckOf,
  sessionFactOf,
  stampedSince,
  type ConnectionFacts,
} from "../actions/connection-live-rule";
import { openSessionRefWith, sealSessionRefWith } from "../actions/session-ref-core";
import { NO_STAMPS, stampsFromRows } from "../actions/token-revocation-rule";

const live: ConnectionFacts = {
  account: true,
  support: null,
  key: null,
  session: true,
  stamped: false,
  member: true,
};

const A = "0190f0f0-0000-7000-8000-00000000000a";
const B = "0190f0f0-0000-7000-8000-00000000000b";

describe("judgeConnection", () => {
  it("a live session member in the academy stands", () => {
    expect(judgeConnection(live)).toBeNull();
    expect(judgeConnection({ ...live, session: null })).toBeNull();
    expect(judgeConnection({ ...live, session: null, key: true })).toBeNull();
    expect(judgeConnection({ ...live, support: true })).toBeNull();
  });

  it("each trigger refuses on its own", () => {
    // Account deletion (marked, erased, merged or gone).
    expect(judgeConnection({ ...live, account: false })).toBe("account_ended");
    // Key revoked, expired or rotated away.
    expect(judgeConnection({ ...live, session: null, key: false })).toBe("key_revoked");
    // Sign-out: the session row is gone (or its refresh family ended).
    expect(judgeConnection({ ...live, session: false })).toBe("session_ended");
    // Removal / leaving / deprovisioning: no active membership.
    expect(judgeConnection({ ...live, member: false })).toBe("membership_ended");
    // A revoked-before stamp newer than the credential.
    expect(judgeConnection({ ...live, stamped: true })).toBe("revoked_before");
    // Support access ended.
    expect(judgeConnection({ ...live, support: false })).toBe("support_ended");
  });

  it("names the first reason when several apply (a deletion also ends sessions)", () => {
    expect(
      judgeConnection({ ...live, account: false, session: false, stamped: true, member: false }),
    ).toBe("account_ended");
    expect(judgeConnection({ ...live, session: false, member: false })).toBe("session_ended");
  });
});

describe("stampedSince", () => {
  const stamps = (rows: { scope: string; at: number }[]) =>
    stampsFromRows(rows.map((r) => ({ scope: r.scope, revokedBefore: r.at })));

  it("no stamps: nothing covers it", () => {
    expect(stampedSince(NO_STAMPS, { apiKey: false, issuedAt: 1_000, tenantUuid: A })).toBe(false);
  });

  it("an every-academy stamp after the credential covers a session, never a key", () => {
    const s = stamps([{ scope: "*", at: 2_000 }]);
    expect(stampedSince(s, { apiKey: false, issuedAt: 1_000, tenantUuid: A })).toBe(true);
    expect(stampedSince(s, { apiKey: false, issuedAt: 3_000, tenantUuid: A })).toBe(false);
    expect(stampedSince(s, { apiKey: true, issuedAt: 1_000, tenantUuid: A })).toBe(false);
  });

  it("an academy's stamp covers that academy only, keys included", () => {
    const s = stamps([{ scope: A, at: 2_000 }]);
    expect(stampedSince(s, { apiKey: false, issuedAt: 1_000, tenantUuid: A })).toBe(true);
    expect(stampedSince(s, { apiKey: true, issuedAt: 1_000, tenantUuid: A })).toBe(true);
    expect(stampedSince(s, { apiKey: false, issuedAt: 1_000, tenantUuid: B })).toBe(false);
  });

  it("an unknown issue time is covered by any stamp that applies", () => {
    const s = stamps([{ scope: "*", at: 2_000 }]);
    expect(stampedSince(s, { apiKey: false, issuedAt: null, tenantUuid: A })).toBe(true);
  });
});

describe("openedAtOf", () => {
  it("is the open time, never later than now", () => {
    expect(openedAtOf(1_000, 5_000)).toBe(1_000);
    expect(openedAtOf(9_000, 5_000)).toBe(5_000);
  });

  it("anything else is unknown", () => {
    expect(openedAtOf(Number.NaN, 5_000)).toBeNull();
    expect(openedAtOf(0, 5_000)).toBeNull();
    expect(openedAtOf("1000", 5_000)).toBeNull();
  });
});

describe("sessionCheckOf (ACA-2769 v1: the promo2 fail-closed rule, narrowed)", () => {
  // Fixed, obviously non-secret test keys: identity's own and some other service's.
  const KEY = "connection-live-rule-test-key";
  const OTHER = "connection-live-rule-other-key";
  const open = (ref: string) => openSessionRefWith(KEY, ref);
  const SID = "kq3mVd8pZ0rT5sLx2yW9bN1c";
  const sealed = sealSessionRefWith(KEY, SID) as string;

  it("a handle that opens names its session row, for every session method", () => {
    for (const method of ["session_cookie", "bearer", "jwt"] as const)
      expect(sessionCheckOf({ method, sessionRef: sealed }, open)).toEqual({
        kind: "row",
        sessionId: SID,
      });
  });

  it("a handle that does not open is refused: tampered, another key, made up, empty, not a string", () => {
    const last = sealed.at(-1) === "A" ? "B" : "A";
    const refs: unknown[] = [
      sealed.slice(0, -1) + last,
      `${sealed.slice(0, 10)}${sealed.at(10) === "x" ? "y" : "x"}${sealed.slice(11)}`,
      sealSessionRefWith(OTHER, SID),
      "sr1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      SID,
      "",
      42,
      { id: SID },
    ];
    for (const sessionRef of refs)
      for (const method of ["session_cookie", "bearer", "jwt"] as const)
        expect(sessionCheckOf({ method, sessionRef }, open)).toEqual({ kind: "refused" });
  });

  it("no handle: a JWT without sid and member AuthData built with no sign-in are judged by their other facts", () => {
    for (const sessionRef of [null, undefined]) {
      expect(sessionCheckOf({ method: "jwt", sessionRef }, open)).toEqual({ kind: "none" });
      expect(sessionCheckOf({ method: "bearer", sessionRef }, open)).toEqual({ kind: "none" });
    }
    expect(sessionCheckOf({ method: "bearer" }, open)).toEqual({ kind: "none" });
  });

  it("a cookie is a session: a cookie with no handle is refused", () => {
    expect(sessionCheckOf({ method: "session_cookie", sessionRef: null }, open)).toEqual({
      kind: "refused",
    });
  });

  it("an API key is judged by its key, whatever handle it carries", () => {
    for (const sessionRef of [null, sealed, "made-up"])
      expect(sessionCheckOf({ method: "api_key", sessionRef }, open)).toEqual({ kind: "none" });
  });

  it("an unknown method with no handle is refused", () => {
    const method = "magic" as unknown as "jwt";
    expect(sessionCheckOf({ method, sessionRef: null }, open)).toEqual({ kind: "refused" });
  });
});

describe("sessionFactOf", () => {
  const row = { kind: "row", sessionId: "s1" } as const;

  it("none = nothing to check; refused = session_ended", () => {
    expect(sessionFactOf({ kind: "none" }, undefined)).toBeNull();
    expect(sessionFactOf({ kind: "refused" }, { familyLive: true })).toBe(false);
    expect(
      judgeConnection({ ...live, session: sessionFactOf({ kind: "refused" }, undefined) }),
    ).toBe("session_ended");
    expect(
      judgeConnection({ ...live, session: sessionFactOf({ kind: "none" }, undefined) }),
    ).toBeNull();
  });

  it("a row: live only while it exists and its refresh family has not ended", () => {
    expect(sessionFactOf(row, { familyLive: true })).toBe(true);
    expect(sessionFactOf(row, { familyLive: false })).toBe(false);
    expect(sessionFactOf(row, null)).toBe(false);
    expect(sessionFactOf(row, undefined)).toBe(false);
  });
});
