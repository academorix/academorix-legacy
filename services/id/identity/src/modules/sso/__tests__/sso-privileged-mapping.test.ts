/**
 * @file sso-privileged-mapping.test.ts
 * @description Unit tests for `ssoPrivilegedMappingChanges` (CTO ruling 3 Dec, ACA-3565): setting
 * or changing a directory-group mapping that gives organization admin is always asked; keeping,
 * removing or narrowing one is not; keeping an admin mapping while changing what decides who is in
 * its group (provider, secret, certificate, groups claim, jit on) is (fix round 1, B1). A connection
 * is admin-mapped (its SCIM token and domains are always asked, ACA-4019) when a saved group gives
 * admin (`ssoAdminGroups`). The save that first makes it admin-mapped names every verified domain
 * and the SCIM token it revokes (`ssoFirstAdminDirectory`, `ssoDirectoryConfirmed`, ACA-4025), and
 * every directory membership stored in the groups it makes admin; the ones not named are dropped
 * (`ssoUnconfirmedMemberships`, ACA-4029). Every later save does the same for the groups it maps
 * to admin anew (`ssoAdminMappingDirectory`, ACA-4052).
 * Pure: runs without Encore.
 */
import { describe, expect, it } from "vitest";

import {
  SSO_PRIVILEGED_ORG_ROLES,
  ssoAdminGroups,
  ssoAdminMappingDirectory,
  ssoDirectoryConfirmed,
  ssoFirstAdminDirectory,
  ssoPrivilegedMappingChanges,
  ssoPrivilegedSave,
  ssoTrustChanges,
  ssoUnconfirmedMemberships,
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

describe("the first admin mapping lists the stored directory memberships (ACA-4029)", () => {
  const viewers = [{ group: "Staff", role: "viewer", reach: all }];
  const admins = [
    { group: "Staff", role: "viewer", reach: all },
    { group: "Heads", role: "admin", reach: all },
    { group: "Board", role: "admin", reach: some("ten_a") },
  ];
  const stored = [
    { group: "Staff", userId: "usr_c" },
    { group: "Heads", userId: "usr_b" },
    { group: "Heads", userId: "usr_a" },
    { group: "Board", userId: "usr_b" },
    { group: "Heads", userId: "usr_a" },
  ];
  const live = { verifiedDomains: [], scimTokenLive: true, memberships: stored };
  const listed = [
    { group: "Board", userId: "usr_b" },
    { group: "Heads", userId: "usr_a" },
    { group: "Heads", userId: "usr_b" },
  ];

  it("lists every stored membership of the groups the save makes admin, once, in order", () => {
    expect(ssoFirstAdminDirectory(viewers, admins, live)).toEqual({
      verifiedDomains: [],
      revokeScimToken: true,
      memberships: listed,
    });
  });

  it("leaves the field out when no admin group holds anyone (viewer groups are not listed)", () => {
    expect(
      ssoFirstAdminDirectory([], admins, {
        verifiedDomains: [],
        scimTokenLive: false,
        memberships: [{ group: "Staff", userId: "usr_c" }],
      }),
    ).toEqual({ verifiedDomains: [], revokeScimToken: false });
    expect(ssoFirstAdminDirectory(admins, admins, live)).toBeNull();
  });

  const need = { verifiedDomains: [], revokeScimToken: true, memberships: listed };

  it("a save that does not answer the membership list is refused, even with nothing else", () => {
    expect(ssoDirectoryConfirmed(need, { verifiedDomains: [], revokeScimToken: true })).toBe(false);
    expect(ssoDirectoryConfirmed(need, undefined)).toBe(false);
    const onlyMembers = { verifiedDomains: [], revokeScimToken: false, memberships: listed };
    expect(ssoDirectoryConfirmed(onlyMembers, undefined)).toBe(false);
    expect(
      ssoDirectoryConfirmed(onlyMembers, { verifiedDomains: [], revokeScimToken: false }),
    ).toBe(false);
  });

  it("keeps any subset named; an empty list keeps none; the rest are dropped", () => {
    const none = { verifiedDomains: [], revokeScimToken: true, memberships: [] };
    expect(ssoDirectoryConfirmed(need, none)).toBe(true);
    expect(ssoUnconfirmedMemberships(need, none)).toEqual(listed);
    const one = { ...none, memberships: [{ group: "Heads", userId: "usr_a" }] };
    expect(ssoDirectoryConfirmed(need, one)).toBe(true);
    expect(ssoUnconfirmedMemberships(need, one)).toEqual([
      { group: "Board", userId: "usr_b" },
      { group: "Heads", userId: "usr_b" },
    ]);
    expect(ssoDirectoryConfirmed(need, { ...none, memberships: [...listed].reverse() })).toBe(true);
    expect(ssoUnconfirmedMemberships(need, { ...none, memberships: listed })).toEqual([]);
  });

  it("refuses a membership not listed, in another group, or of the wrong shape", () => {
    const base = { verifiedDomains: [], revokeScimToken: true };
    expect(
      ssoDirectoryConfirmed(need, { ...base, memberships: [{ group: "Heads", userId: "usr_z" }] }),
    ).toBe(false);
    expect(
      ssoDirectoryConfirmed(need, { ...base, memberships: [{ group: "Staff", userId: "usr_c" }] }),
    ).toBe(false);
    expect(
      ssoDirectoryConfirmed(need, { ...base, memberships: [{ group: "heads", userId: "usr_a" }] }),
    ).toBe(false);
    expect(ssoDirectoryConfirmed(need, { ...base, memberships: "usr_a" })).toBe(false);
    expect(ssoDirectoryConfirmed(need, { ...base, memberships: [{ group: "Heads" }] })).toBe(false);
    expect(ssoDirectoryConfirmed(need, { ...base, memberships: [null] })).toBe(false);
  });

  it("a membership named when none is stored any more (a stale list) is refused", () => {
    expect(
      ssoDirectoryConfirmed(
        { verifiedDomains: [], revokeScimToken: true },
        { verifiedDomains: [], revokeScimToken: true, memberships: [listed[0]] },
      ),
    ).toBe(false);
    // Nothing listed and nothing named: the confirmation of the domains and the token decides.
    expect(
      ssoDirectoryConfirmed(
        { verifiedDomains: [], revokeScimToken: true },
        { verifiedDomains: [], revokeScimToken: true },
      ),
    ).toBe(true);
  });
});

describe("every later admin mapping lists the stored directory memberships (ACA-4052)", () => {
  const heads = { group: "Heads", role: "admin", reach: all };
  const boardViewer = { group: "Board", role: "viewer", reach: all };
  const boardAdmin = { group: "Board", role: "admin", reach: all };
  // A viewer-era token put usr_i in "Board" (unmapped then) and usr_h in "Heads".
  const live = {
    verifiedDomains: ["example.org"],
    scimTokenLive: true,
    memberships: [
      { group: "Heads", userId: "usr_h" },
      { group: "Board", userId: "usr_i" },
    ],
  };

  it("a later save that maps a stored group to admin lists its members, no domain or token", () => {
    const need = ssoAdminMappingDirectory([heads], [heads, boardAdmin], live);
    expect(need).toEqual({
      verifiedDomains: [],
      revokeScimToken: false,
      memberships: [{ group: "Board", userId: "usr_i" }],
    });
    // Not answered (the old later-save request): refused with the list.
    expect(ssoDirectoryConfirmed(need!, undefined)).toBe(false);
    expect(ssoDirectoryConfirmed(need!, { verifiedDomains: [], revokeScimToken: false })).toBe(
      false,
    );
    // Answered keeping none: confirmed, the membership dropped with the save.
    const none = { verifiedDomains: [], revokeScimToken: false, memberships: [] };
    expect(ssoDirectoryConfirmed(need!, none)).toBe(true);
    expect(ssoUnconfirmedMemberships(need!, none)).toEqual([{ group: "Board", userId: "usr_i" }]);
    // Kept by name: nothing dropped. A membership of a group already admin is never listed.
    const kept = { ...none, memberships: [{ group: "Board", userId: "usr_i" }] };
    expect(ssoDirectoryConfirmed(need!, kept)).toBe(true);
    expect(ssoUnconfirmedMemberships(need!, kept)).toEqual([]);
    expect(
      ssoDirectoryConfirmed(need!, { ...none, memberships: [{ group: "Heads", userId: "usr_h" }] }),
    ).toBe(false);
  });

  it("a viewer group raised to admin, or an admin group widened, counts as anew", () => {
    expect(
      ssoAdminMappingDirectory([heads, boardViewer], [heads, boardAdmin], live)?.memberships,
    ).toEqual([{ group: "Board", userId: "usr_i" }]);
    const narrow = { group: "Heads", role: "admin", reach: some("aca_1") };
    expect(ssoAdminMappingDirectory([narrow], [heads], live)?.memberships).toEqual([
      { group: "Heads", userId: "usr_h" },
    ]);
  });

  it("a later save that maps nothing anew, or whose new groups hold nobody, lists nothing", () => {
    expect(ssoAdminMappingDirectory([heads, boardAdmin], [heads, boardAdmin], live)).toBeNull();
    expect(ssoAdminMappingDirectory([heads, boardAdmin], [heads], live)).toBeNull();
    expect(ssoAdminMappingDirectory([heads], [heads, boardViewer], live)).toBeNull();
    const empty = { group: "Coaches", role: "admin", reach: all };
    expect(ssoAdminMappingDirectory([heads], [heads, empty], live)).toBeNull();
  });

  it("the first admin mapping still answers as ssoFirstAdminDirectory", () => {
    expect(ssoAdminMappingDirectory([boardViewer], [boardViewer, heads], live)).toEqual(
      ssoFirstAdminDirectory([boardViewer], [boardViewer, heads], live),
    );
    expect(ssoAdminMappingDirectory([], [boardViewer], live)).toBeNull();
  });
});
