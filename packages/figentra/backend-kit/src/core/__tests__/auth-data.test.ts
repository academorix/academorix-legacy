import { describe, expect, it } from "vitest";

import {
  ACTING_FOR_KEYS,
  AUTH_DATA_KEYS,
  AUTH_HANDLER_KEYS,
  slimAuthData,
  type AuthData,
} from "../auth-data";

/*
 * ACA-2952 trace leak lane 1: Encore writes AuthData whole into every auth span and every
 * x-encore-meta-authdata header. It carries ids and authorization state only: these tests pin the
 * exact key set and fail on any extra key.
 */
const EXPECTED_KEYS = [
  "userID",
  "principal",
  "authority",
  "realm",
  "realmFactorDue",
  "stepUpMinutes",
  "realmSignInRequired",
  "orgSignInRequired",
  "personID",
  "method",
  "sessionRef",
  "tenantID",
  "activeScopePath",
  "grants",
  "grantedPaths",
  "permissions",
  "grantsVersion",
  "tenantReadOnly",
  "tenantStatus",
  "factorEnrolmentDue",
  "factorEnrolmentConsoleRole",
  "apiKeyAccess",
  "apiKeyId",
  "operator",
  "secondFactor",
  "secondFactorAt",
  "ssoStepUpAt",
  "operatorSession",
  "sessionLocked",
  "sessionRotationDue",
  "purpose",
  "readOnly",
  "actingFor",
  "aiChannelWrite",
  "actorLabel",
];

/** Every key set, as the authHandler could answer it, plus what a leaky builder might add. */
const leaky = {
  userID: "usr_1",
  principal: "member",
  authority: null,
  realm: { kind: "academy", id: "ten_1" },
  realmFactorDue: false,
  stepUpMinutes: 10,
  realmSignInRequired: null,
  orgSignInRequired: [],
  personID: "per_1",
  method: "session_cookie",
  sessionRef: "sr1.handle",
  tenantID: "ten_1",
  activeScopePath: null,
  grants: [],
  grantedPaths: [],
  permissions: [],
  grantsVersion: 3,
  tenantReadOnly: false,
  tenantStatus: "active",
  factorEnrolmentDue: false,
  factorEnrolmentConsoleRole: null,
  apiKeyAccess: "read",
  apiKeyId: "apk_1",
  operator: false,
  secondFactor: "totp",
  secondFactorAt: "2026-12-01T00:00:00.000Z",
  ssoStepUpAt: null,
  operatorSession: { state: "active", expiresAt: "2026-12-01T08:00:00.000Z", idleMinutes: 15 },
  sessionLocked: false,
  sessionRotationDue: false,
  purpose: null,
  readOnly: false,
  actingFor: {
    operatorUserID: "usr_op",
    grantID: "sag_1",
    grantScope: "academy",
    sessionID: "ims_1",
    special: false,
    expiresAt: "2026-12-01T08:00:00.000Z",
    operatorName: "Omar Support",
  },
  aiChannelWrite: null,
  actorLabel: "Calendar sync",
  // what must never reach a trace
  displayName: "Sara Haddad",
  sessionID: "better-auth-session-row-id",
  email: "sara@example.com",
} as unknown as AuthData;

describe("AuthData carries ids only (ACA-2952)", () => {
  it("the allowed key set is exactly this list", () => {
    expect([...AUTH_DATA_KEYS]).toEqual(EXPECTED_KEYS);
    expect([...ACTING_FOR_KEYS]).toEqual([
      "operatorUserID",
      "grantID",
      "grantScope",
      "sessionID",
      "special",
      "expiresAt",
    ]);
  });

  it("serialised, slim AuthData has exactly the allowed keys: no name, email or session row id", () => {
    const wire = JSON.parse(JSON.stringify(slimAuthData(leaky))) as Record<string, unknown>;
    expect(Object.keys(wire).sort()).toEqual([...EXPECTED_KEYS].sort());
    expect(Object.keys(wire.actingFor as object).sort()).toEqual([...ACTING_FOR_KEYS].sort());
    const text = JSON.stringify(wire);
    for (const leak of [
      "Sara Haddad",
      "sara@example.com",
      "better-auth-session-row-id",
      "Omar Support",
    ])
      expect(text).not.toContain(leak);
  });

  it("the authHandler's answer drops the server actor label too", () => {
    const wire = JSON.parse(JSON.stringify(slimAuthData(leaky, AUTH_HANDLER_KEYS))) as Record<
      string,
      unknown
    >;
    expect(Object.keys(wire).sort()).toEqual(
      EXPECTED_KEYS.filter((k) => k !== "actorLabel").sort(),
    );
  });

  it("an absent key stays absent, and no actingFor stays null", () => {
    const wire = slimAuthData({
      userID: "usr_1",
      personID: null,
      method: "bearer",
      sessionRef: null,
      tenantID: null,
      activeScopePath: null,
      grants: [],
      grantedPaths: [],
      permissions: [],
      grantsVersion: 0,
      actingFor: null,
    } as AuthData);
    expect(Object.keys(wire)).not.toContain("operator");
    expect(wire.actingFor).toBeNull();
  });
});
