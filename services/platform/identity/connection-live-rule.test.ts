/**
 * The rule behind `identity.connectionLive` (ACA-2769): which facts refuse a long-lived
 * connection, in which order, and which revoked-before stamps reach it. Pure.
 */

import { describe, expect, it } from "vitest";

import {
  judgeConnection,
  openedAtOf,
  stampedSince,
  type ConnectionFacts,
} from "./connection-live-rule";
import { NO_STAMPS, stampsFromRows } from "./token-revocation-rule";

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
