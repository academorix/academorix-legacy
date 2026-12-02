import { describe, expect, it } from "vitest";

import type { AuthData } from "../auth-data";
import { readStoredAuthData } from "../stored-auth-data";

/*
 * ACA-3113: AuthData kept before trace leak lane 1 (a job-requested message in flight at the
 * deploy, a stored job actor) can still hold the caller's display name and the session row id. It
 * comes back slim: ids and authorization state only, nothing else, nothing invented.
 */

const slim: AuthData & { tenantID: string } = {
  userID: "usr_1",
  personID: "per_1",
  method: "session_cookie",
  sessionRef: "sref_opaque",
  tenantID: "ten_1",
  activeScopePath: null,
  grants: [
    {
      id: "grt_1",
      role: "admin",
      permission: null,
      scopePath: "academy",
      conditions: [],
      startsAt: null,
      expiresAt: null,
    },
  ],
  grantedPaths: ["academy"],
  permissions: ["people.view"],
  grantsVersion: 3,
};

describe("readStoredAuthData", () => {
  it("an old stored AuthData with displayName and sessionID comes back slim", () => {
    const old = {
      ...slim,
      displayName: "Layla Haddad",
      sessionID: "ses_row_123",
    } as AuthData & { tenantID: string };
    const back = readStoredAuthData(old);
    expect(back).toEqual(slim);
    expect(back).not.toHaveProperty("displayName");
    expect(back).not.toHaveProperty("sessionID");
    expect(JSON.stringify(back)).not.toContain("Layla");
    expect(JSON.stringify(back)).not.toContain("ses_row_123");
  });

  it("a slim AuthData comes back unchanged, absent keys stay absent", () => {
    const back = readStoredAuthData(slim);
    expect(back).toEqual(slim);
    expect(back).not.toHaveProperty("actingFor");
    expect(back).not.toHaveProperty("actorLabel");
  });

  it("an old Acting-For Marker keeps its own keys only", () => {
    const actingFor = {
      operatorUserID: "usr_op",
      grantID: "sag_1",
      grantScope: "academy",
      sessionID: "ims_1",
      special: false,
      expiresAt: "2026-12-02T18:00:00Z",
    };
    const old = {
      ...slim,
      actingFor: { ...actingFor, operatorName: "Op Erator" },
      displayName: "Layla Haddad",
    } as AuthData;
    const back = readStoredAuthData(old);
    expect(back.actingFor).toEqual(actingFor);
    expect(JSON.stringify(back)).not.toContain("Erator");
    expect(back).not.toHaveProperty("displayName");
  });
});
