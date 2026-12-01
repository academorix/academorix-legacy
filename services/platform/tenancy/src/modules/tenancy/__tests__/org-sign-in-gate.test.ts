/**
 * @file org-sign-in-gate.test.ts
 * @description An organization's endpoints refuse a session its single sign-on rule refuses
 * (ACA-2778), and only that organization's, whichever spelling of its id the request uses.
 */
import { toPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { authAs } from "../../../../../service-kit/testing";
import type { AuthData } from "../../../../../service-kit/auth-data";
import {
  organizationUuid,
  refuseApiKeyOnOrganization,
  refuseUntilOrgSignIn,
} from "../actions/org-sign-in-gate";

const UUID = "0193b1d7-c3a7-7e5f-9b2d-6a5c3e8f1d20";
const OTHER = "0193b1d7-c3a7-7e5f-9b2d-6a5c3e8f1d21";
const canonical = toPublicId("account", UUID);
const body = canonical.slice("acc_".length);

describe("the organization sign-in gate", () => {
  it("refuses only the organizations the session's rule refuses", () => {
    const refused = { ...authAs({ tenantID: null }), orgSignInRequired: ["acc_a"] };
    expect(() => refuseUntilOrgSignIn(refused, "acc_a")).toThrow(/single sign-on/);
    expect(() => refuseUntilOrgSignIn(refused, "acc_b")).not.toThrow();
    expect(() => refuseUntilOrgSignIn(authAs({ tenantID: null }), "acc_a")).not.toThrow();
  });

  it("refuses every spelling the database reads as the same organization", () => {
    const refused = { ...authAs({ tenantID: null }), orgSignInRequired: [canonical] };
    for (const spelling of [
      canonical,
      `acc_${body.toUpperCase()}`,
      `acc_${body.slice(0, 13)}${body.slice(13).toUpperCase()}`,
      UUID,
      UUID.toUpperCase(),
    ])
      expect(() => refuseUntilOrgSignIn(refused, spelling)).toThrow(/single sign-on/);
    // Another organization, in any spelling, is not refused by this one's rule.
    expect(() => refuseUntilOrgSignIn(refused, OTHER)).not.toThrow();
    expect(() =>
      refuseUntilOrgSignIn(
        refused,
        toPublicId("account", OTHER).toUpperCase().replace("ACC_", "acc_"),
      ),
    ).not.toThrow();
  });

  it("refuses an academy API key on every organization, read or write", () => {
    // D5: a key acts as its creator but is never judged by the organization's rule.
    const key: AuthData = {
      ...authAs({ tenantID: "ten_a" }),
      method: "api_key",
      apiKeyAccess: "write",
    };
    expect(() => refuseApiKeyOnOrganization(key)).toThrow(/API keys/);
    expect(() =>
      refuseApiKeyOnOrganization({ ...authAs({ tenantID: "ten_a" }), apiKeyAccess: "read" }),
    ).toThrow(/API keys/);
    // A person's own session is left to the membership check and the sign-on rule.
    expect(() => refuseApiKeyOnOrganization(authAs({ tenantID: null }))).not.toThrow();
  });

  it("reads one organization behind its public id in any letter case and its raw uuid", () => {
    expect(organizationUuid(canonical)).toBe(UUID);
    expect(organizationUuid(`acc_${body.toUpperCase()}`)).toBe(UUID);
    expect(organizationUuid(UUID.toUpperCase())).toBe(UUID);
    // Another kind's prefix or a malformed body names no organization.
    expect(organizationUuid(`ten_${body}`)).toBeNull();
    expect(organizationUuid("acc_nonsense")).toBeNull();
  });
});
