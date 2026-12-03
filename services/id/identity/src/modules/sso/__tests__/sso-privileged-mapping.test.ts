/**
 * @file sso-privileged-mapping.test.ts
 * @description Unit tests for `ssoPrivilegedMappingChanges` (CTO ruling 3 Dec, ACA-3565): setting
 * or changing a directory-group mapping that gives organization admin is always asked; keeping,
 * removing or narrowing one is not; keeping an admin mapping while changing what decides who is in
 * its group (provider, secret, certificate, groups claim, jit on) is (fix round 1, B1). A connection
 * is admin-mapped (its SCIM token and domains are always asked, ACA-4019) when a saved group gives
 * admin (`ssoAdminGroups`). The save that first makes it admin-mapped names every verified domain
 * and the SCIM token it revokes (`ssoFirstAdminDirectory`, `ssoDirectoryConfirmed`, ACA-4025).
 * Pure: runs without Encore.
 */
import { describe, expect, it } from "vitest";

import {
  SSO_PRIVILEGED_ORG_ROLES,
  ssoAdminGroups,
  ssoDirectoryConfirmed,
  ssoFirstAdminDirectory,
  ssoPrivilegedMappingChanges,
  ssoPrivilegedSave,
  ssoTrustChanges,
  type SsoTrust,
} from "../functions/sso-privileged-mapping.function";

const all = { academyIds: null };
const some = (...ids: string[]) => ({ academyIds: ids });

describe("ssoPrivilegedMappingChanges", () => {
  it("only admin is privileged among the roles a group may give", () => {
    expect(SSO_PRIVILEGED_ORG_ROLES).toEqual(["admin"]);
  });

  it("a new admin mapping is a change; a new viewer mapping is not", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [],
        [
          { group: "Heads", role: "admin", reach: all },
          { group: "Staff", role: "viewer", reach: all },
        ],
      ),
    ).toEqual(["Heads"]);
  });

  it("a group raised from viewer to admin is a change", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Staff", role: "viewer", reach: all }],
        [{ group: "Staff", role: "admin", reach: all }],
      ),
    ).toEqual(["Staff"]);
  });

  it("an admin group's reach changed (wider or narrower) is a change", () => {
    const saved = [{ group: "Heads", role: "admin", reach: some("ten_a") }];
    expect(
      ssoPrivilegedMappingChanges(saved, [{ group: "Heads", role: "admin", reach: all }]),
    ).toEqual(["Heads"]);
    expect(
      ssoPrivilegedMappingChanges(saved, [
        { group: "Heads", role: "admin", reach: some("ten_a", "ten_b") },
      ]),
    ).toEqual(["Heads"]);
  });

  it("the same admin mapping saved again asks nothing, the academies in any order", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: some("ten_a", "ten_b") }],
        [{ group: "Heads", role: "admin", reach: some("ten_b", "ten_a") }],
      ),
    ).toEqual([]);
    // A reach stored as JSON text (rows written before ACA-2640) reads the same.
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: JSON.stringify(all) }],
        [{ group: "Heads", role: "admin", reach: all }],
      ),
    ).toEqual([]);
  });

  it("removing an admin mapping or narrowing it to viewer asks nothing", () => {
    const saved = [{ group: "Heads", role: "admin", reach: all }];
    expect(ssoPrivilegedMappingChanges(saved, [])).toEqual([]);
    expect(
      ssoPrivilegedMappingChanges(saved, [{ group: "Heads", role: "viewer", reach: all }]),
    ).toEqual([]);
  });

  it("a renamed admin group is a new mapping", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: all }],
        [{ group: "Leads", role: "admin", reach: all }],
      ),
    ).toEqual(["Leads"]);
  });
});

const oidcTrust: SsoTrust = {
  protocol: "oidc",
  issuer: "https://idp.example.org",
  clientId: "client-m",
  entityId: null,
  signInUrl: null,
  certificateFingerprint: null,
  attributeMap: { email: "email", name: "name", groups: "groups" },
  jit: true,
};
const samlTrust: SsoTrust = {
  protocol: "saml",
  issuer: null,
  clientId: null,
  entityId: "https://idp.example.org/saml",
  signInUrl: "https://idp.example.org/sso",
  certificateFingerprint: "ab12",
  attributeMap: { email: "mail", name: "displayName", groups: "memberOf" },
  jit: false,
};

describe("ssoTrustChanges", () => {
  it("the first save is all new", () => {
    expect(ssoTrustChanges(null, oidcTrust, true)).toEqual(["connection"]);
  });

  it("the same provider saved again (a label change) changes nothing", () => {
    expect(ssoTrustChanges(oidcTrust, { ...oidcTrust }, false)).toEqual([]);
    expect(ssoTrustChanges(samlTrust, { ...samlTrust }, false)).toEqual([]);
  });

  it("each OIDC trust input counts: issuer, client id, a new client secret", () => {
    expect(
      ssoTrustChanges(oidcTrust, { ...oidcTrust, issuer: "https://evil.example.com" }, false),
    ).toEqual(["issuer"]);
    expect(ssoTrustChanges(oidcTrust, { ...oidcTrust, clientId: "other" }, false)).toEqual([
      "clientId",
    ]);
    expect(ssoTrustChanges(oidcTrust, { ...oidcTrust }, true)).toEqual(["clientSecret"]);
  });

  it("each SAML trust input counts: entity id, sign-in URL, certificate; the same certificate does not", () => {
    expect(ssoTrustChanges(samlTrust, { ...samlTrust, entityId: "https://evil" }, false)).toEqual([
      "entityId",
    ]);
    expect(
      ssoTrustChanges(samlTrust, { ...samlTrust, signInUrl: "https://evil/sso" }, false),
    ).toEqual(["signInUrl"]);
    expect(
      ssoTrustChanges(samlTrust, { ...samlTrust, certificateFingerprint: "cd34" }, false),
    ).toEqual(["certificateFingerprint"]);
    expect(
      ssoTrustChanges(samlTrust, { ...samlTrust, certificateFingerprint: "ab12" }, false),
    ).toEqual([]);
  });

  it("a protocol switch counts", () => {
    expect(ssoTrustChanges(samlTrust, oidcTrust, true)).toContain("protocol");
  });

  it("the claim that carries the groups (any attribute) counts", () => {
    expect(
      ssoTrustChanges(
        oidcTrust,
        { ...oidcTrust, attributeMap: { ...oidcTrust.attributeMap, groups: "roles" } },
        false,
      ),
    ).toEqual(["attributeMap"]);
  });

  it("jit off to on counts; on to off does not", () => {
    expect(ssoTrustChanges(samlTrust, { ...samlTrust, jit: true }, false)).toEqual(["jit"]);
    expect(ssoTrustChanges(oidcTrust, { ...oidcTrust, jit: false }, false)).toEqual([]);
  });
});

describe("ssoPrivilegedSave", () => {
  const kept = [
    { group: "Staff", role: "viewer", reach: all },
    { group: "Heads", role: "admin", reach: all },
  ];

  it("an admin mapping kept while the provider is swapped counts every admin group", () => {
    expect(ssoPrivilegedSave(kept, kept, ["issuer"])).toEqual(["Heads"]);
    expect(ssoPrivilegedSave(kept, kept, ["clientSecret", "jit"])).toEqual(["Heads"]);
  });

  it("a provider swap behind viewer-only mappings asks nothing", () => {
    const viewers = [{ group: "Staff", role: "viewer", reach: all }];
    expect(ssoPrivilegedSave(viewers, viewers, ["issuer"])).toEqual([]);
  });

  it("with the trust unchanged it is the mapping rule", () => {
    expect(ssoPrivilegedSave(kept, kept, [])).toEqual([]);
    expect(
      ssoPrivilegedSave(kept, [...kept, { group: "Leads", role: "admin", reach: all }], []),
    ).toEqual(["Leads"]);
  });

  it("removing the last admin mapping while swapping the provider asks nothing", () => {
    expect(ssoPrivilegedSave(kept, [kept[0]!], ["issuer"])).toEqual([]);
  });
});

describe("ssoAdminGroups (ACA-4019: an admin-mapped connection)", () => {
  it("names every group the saved mapping gives admin, whatever its reach", () => {
    expect(
      ssoAdminGroups([
        { group: "Staff", role: "viewer", reach: all },
        { group: "Heads", role: "admin", reach: all },
        { group: "Leads", role: "admin", reach: some("ten_a") },
      ]),
    ).toEqual(["Heads", "Leads"]);
  });

  it("no mapping, or viewers only, is not admin-mapped", () => {
    expect(ssoAdminGroups([])).toEqual([]);
    expect(ssoAdminGroups([{ group: "Staff", role: "viewer", reach: all }])).toEqual([]);
  });

  it("a role no group may give (owner) is not read as admin", () => {
    expect(ssoAdminGroups([{ group: "Founders", role: "owner", reach: all }])).toEqual([]);
  });
});

describe("ssoFirstAdminDirectory (ACA-4025: the save that first makes a connection admin-mapped)", () => {
  const viewers = [{ group: "Staff", role: "viewer", reach: all }];
  const admins = [...viewers, { group: "Heads", role: "admin", reach: all }];
  const live = {
    verifiedDomains: ["B.example.org", "a.example.org", "a.example.org"],
    scimTokenLive: true,
  };

  it("lists the verified domains (sorted, lower case, once) and the live token to revoke", () => {
    expect(ssoFirstAdminDirectory(viewers, admins, live)).toEqual({
      verifiedDomains: ["a.example.org", "b.example.org"],
      revokeScimToken: true,
    });
  });

  it("is the first save even with nothing to confirm (no domain, no token)", () => {
    expect(
      ssoFirstAdminDirectory([], admins, { verifiedDomains: [], scimTokenLive: false }),
    ).toEqual({ verifiedDomains: [], revokeScimToken: false });
  });

  it("is null when the connection already was admin-mapped, or the save gives no admin", () => {
    expect(ssoFirstAdminDirectory(admins, admins, live)).toBeNull();
    expect(
      ssoFirstAdminDirectory(admins, [{ group: "Leads", role: "admin", reach: all }], live),
    ).toBeNull();
    expect(ssoFirstAdminDirectory(viewers, viewers, live)).toBeNull();
    expect(ssoFirstAdminDirectory(admins, viewers, live)).toBeNull();
  });
});

describe("ssoDirectoryConfirmed (ACA-4025)", () => {
  const need = { verifiedDomains: ["a.example.org", "b.example.org"], revokeScimToken: true };

  it("passes the exact list, in any order or case", () => {
    expect(ssoDirectoryConfirmed(need, need)).toBe(true);
    expect(
      ssoDirectoryConfirmed(need, {
        verifiedDomains: ["B.example.org", "a.example.org"],
        revokeScimToken: true,
      }),
    ).toBe(true);
  });

  it("refuses nothing sent, a domain short or extra, or the token not named", () => {
    expect(ssoDirectoryConfirmed(need, undefined)).toBe(false);
    expect(ssoDirectoryConfirmed(need, null)).toBe(false);
    expect(
      ssoDirectoryConfirmed(need, { verifiedDomains: ["a.example.org"], revokeScimToken: true }),
    ).toBe(false);
    expect(
      ssoDirectoryConfirmed(need, {
        verifiedDomains: [...need.verifiedDomains, "c.example.org"],
        revokeScimToken: true,
      }),
    ).toBe(false);
    expect(ssoDirectoryConfirmed(need, { ...need, revokeScimToken: false })).toBe(false);
    expect(
      ssoDirectoryConfirmed(need, { verifiedDomains: "a.example.org", revokeScimToken: true }),
    ).toBe(false);
    expect(ssoDirectoryConfirmed(need, { verifiedDomains: [1, 2], revokeScimToken: true })).toBe(
      false,
    );
  });

  it("a stale list (a domain verified since) is refused; nothing to confirm passes anything", () => {
    const stale = { verifiedDomains: ["a.example.org"], revokeScimToken: false };
    expect(
      ssoDirectoryConfirmed(
        { verifiedDomains: ["a.example.org", "b.example.org"], revokeScimToken: false },
        stale,
      ),
    ).toBe(false);
    expect(ssoDirectoryConfirmed({ verifiedDomains: [], revokeScimToken: false }, undefined)).toBe(
      true,
    );
    expect(ssoDirectoryConfirmed({ verifiedDomains: [], revokeScimToken: true }, undefined)).toBe(
      false,
    );
  });
});
