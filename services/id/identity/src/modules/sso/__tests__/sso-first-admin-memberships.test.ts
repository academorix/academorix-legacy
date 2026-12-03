/**
 * @file sso-first-admin-memberships.test.ts
 * @description Encore suite for ACA-4029 (CTO 3 Dec): the save that FIRST makes an organization
 * connection admin-mapped lists, with the domains and the token it inherits (ACA-4025), every
 * directory membership stored in the groups it makes admin. The member keeps only the ones they
 * name in that same save (the one their "Confirm it's you" covers); the rest are dropped with it.
 * So a token minted while the connection was viewer-only can't put someone in a group that later
 * gives admin: not at the mapping, and not at a later routine directory update. Every SCIM write
 * takes the realm's lock (shared), so a write sent with the save lands wholly before it (listed,
 * dropped) or wholly after it (its token revoked). Audit: counts only.
 * Written for the test box; not run on the build boxes (owner law FIG-88: ship first, test behind).
 * Boundary: test-only; provisions its own organizations, people and domains, never real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-4025, ACA-4029.
 */
import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem, testSlug } from "#lib/testing";
import { completeStepUp } from "../../../__tests__/step-up/testing";
import { db } from "../../../infra/database";
import { scimForTests } from "../../identity/actions/scim.action";
import { organizationDomainAct } from "../actions/sso.action";

type GroupRole = { group: string; role: "admin" | "viewer"; reach: { academyIds: null } };
type Membership = { group: string; userId: string };
type Confirmation = {
  verifiedDomains: string[];
  revokeScimToken: boolean;
  memberships?: Membership[];
};

const EVERY = { academyIds: null } as const;
const VIEWERS: GroupRole[] = [{ group: "Staff", role: "viewer", reach: EVERY }];
const ADMIN: GroupRole[] = [...VIEWERS, { group: "Heads", role: "admin", reach: EVERY }];

/** The stable code of a refusal (`step_up_required` …), "scim_401" for a refused token, or "ok". */
const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if ((e as { status?: unknown }).status === 401) return "scim_401";
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

/** The list a refusal asks the member to confirm (`details.confirmDirectory`), or null. */
const listed = async (p: Promise<unknown>): Promise<Confirmation | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    const d = (e as { details?: { confirmDirectory?: Confirmation } }).details;
    return d?.confirmDirectory ?? null;
  }
};

/** A member's own signed-in session, borrowed: a session, and no fresh confirmation. */
const borrowed = (a: AuthData): AuthData => ({
  ...a,
  method: "session_cookie",
  sessionRef: `sr_${newPublicId("event")}`,
  secondFactor: null,
  secondFactorAt: null,
});

/**
 * An organization with its owner, a viewer-only connection (revision 1), one domain verified and a
 * token minted with a borrowed session (nothing asked while viewer-only), and an insider the
 * directory made (SSO-linked) through that token.
 */
async function organization(tag: string) {
  const u = await identity.createUser({
    email: `${testSlug(tag)}@example.test`,
    name: `${tag} Owner`,
    password: null,
    givenName: tag,
    familyName: "Owner",
    verified: true,
  });
  // Server-built and named: the test world's owner, which sets up the organization.
  const owner = authAs({ tenantID: null, userID: u.userId, name: "Test owner" });
  await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: owner },
  );
  const id = (await tenancy.myOrganizations({ authData: owner })).organizations[0]!.id;
  const realm = { kind: "organization" as const, id };

  const save = (by: AuthData, revision: number, groupToRole: GroupRole[], confirm?: Confirmation) =>
    identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id,
        revision,
        protocol: "oidc",
        label: "Directory",
        oidc: { issuer: "https://idp.example.org", clientId: "client-m", clientSecret: "secret-m" },
        jit: false,
        groupToRole,
        ...(confirm ? { confirmDirectory: confirm } : {}),
      },
      { authData: by },
    );
  const view = async () =>
    (await identity.getOrganizationSso({ id }, { authData: owner })).connection!;
  const mint = async (by: AuthData) =>
    (await identity.organizationScim({ id, enabled: true }, { authData: by })).token!;
  const txt = async (name: string) => {
    const rows = await db.queryAll<{ domain: string; t: string }>`
      SELECT d.domain, d.verification_token AS t FROM sso_domains d
      JOIN sso_connections c ON c.id = d.connection_id WHERE c.realm_id = ${id}`;
    return rows
      .filter((r) => name === `_academorix-sso.${r.domain}`)
      .map((r) => `academorix-sso=${r.t}`);
  };
  /** One SCIM write as the raw endpoint runs it: under the realm's lock, the token re-checked. */
  const scim = <T>(
    token: string,
    write: (c: Parameters<typeof scimForTests.setMembers>[0]) => Promise<T>,
  ) => scimForTests.underRealmLock(`Bearer ${token}`, write);
  /** The insider's organization role ("admin", "viewer" or null). */
  const roleOf = async (userId: string) =>
    (await tenancy.organizationRoleOf({ accountId: id, userId })).role ?? null;
  /** The directory memberships stored for the connection, as {group, userId}. */
  const stored = async (): Promise<Membership[]> =>
    (
      await db.queryAll<{ group_name: string; user_id: string }>`
        SELECT m.group_name, m.user_id FROM scim_group_members m
        JOIN sso_connections c ON c.id = m.connection_id WHERE c.realm_id = ${id}
        ORDER BY m.group_name, m.user_id`
    ).map((r) => ({ group: r.group_name, userId: r.user_id }));
  const lastEvent = async (action: string) =>
    db.queryRow<{ actor: string | null; details: Record<string, unknown> }>`
      SELECT actor_id AS actor, details FROM security_events
      WHERE realm_id = ${id} AND action = ${action} ORDER BY at DESC LIMIT 1`;

  expect((await save(owner, 0, VIEWERS)).revision).toBe(1);
  const domain = `${testSlug(`${tag}d`)}.example.org`;
  await identity.organizationSsoDomain(
    { id, action: "add", domain },
    { authData: borrowed(owner) },
  );
  await organizationDomainAct(realm, borrowed(owner), "verify", domain, txt);
  // Viewer-only: a borrowed owner session mints with nothing asked (ACA-4019).
  const token = await mint(borrowed(owner));
  const insider = (
    await scim(token, (c) =>
      scimForTests.createUserFrom(c, {
        userName: `${testSlug(`${tag}i`)}@${domain}`,
        displayName: "Insider Person",
        externalId: `ext-${tag}`,
        active: true,
      }),
    )
  ).id;
  return {
    id,
    owner,
    userId: u.userId,
    domain,
    token,
    insider,
    save,
    view,
    mint,
    scim,
    roleOf,
    stored,
    lastEvent,
  };
}

describe("the first admin mapping lists the stored directory memberships (ACA-4029)", () => {
  it("a viewer-only-era token puts someone in a group; the first admin mapping does not make them admin", async () => {
    const O = await organization("fammap");
    // The borrowed token provisions the insider into "Heads" while it gives nothing.
    await O.scim(O.token, (c) => scimForTests.setMembers(c, "Heads", [O.insider], []));
    expect(await O.stored()).toEqual([{ group: "Heads", userId: O.insider }]);
    expect(await O.roleOf(O.insider)).toBeNull();
    const all: Confirmation = {
      verifiedDomains: [O.domain],
      revokeScimToken: true,
      memberships: [{ group: "Heads", userId: O.insider }],
    };

    // Not answering the membership list: refused with it (even confirmed); nothing written.
    expect(await listed(O.save(borrowed(O.owner), 1, ADMIN))).toEqual(all);
    const noMembers = { verifiedDomains: [O.domain], revokeScimToken: true };
    expect(await listed(O.save(await completeStepUp(O.owner), 1, ADMIN, noMembers))).toEqual(all);
    // Naming someone not stored: refused (a stale or made-up list).
    expect(
      await stable(
        O.save(await completeStepUp(O.owner), 1, ADMIN, {
          ...noMembers,
          memberships: [{ group: "Heads", userId: O.userId }],
        }),
      ),
    ).toBe("identity_sso_confirm_directory");
    // Answered, but borrowed: the step-up refuses; the membership is still stored.
    expect(
      await stable(O.save(borrowed(O.owner), 1, ADMIN, { ...noMembers, memberships: [] })),
    ).toMatch(/^step_up_/);
    expect((await O.view()).revision).toBe(1);
    expect(await O.stored()).toHaveLength(1);

    // Confirmed, keeping none: saved, the membership dropped with it, nobody made admin.
    const kept: Confirmation = { ...noMembers, memberships: [] };
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, kept)).revision).toBe(2);
    expect(await O.stored()).toEqual([]);
    expect(await O.roleOf(O.insider)).not.toBe("admin");
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      privilegedGroups: 1,
      verifiedDomainsConfirmed: 1,
      scimTokenRevoked: true,
      directoryMembershipsConfirmed: 0,
      directoryMembershipsDropped: 1,
    });

    // A later routine directory update (a new, asked token; PATCH active) does not make them admin.
    const fresh = await O.mint(await completeStepUp(O.owner));
    await O.scim(fresh, (c) => scimForTests.patchUser(c, O.insider, { active: true }));
    expect(await O.roleOf(O.insider)).not.toBe("admin");
    expect(await O.stored()).toEqual([]);
  });

  it("a membership the owner names in the confirmed save is kept and then applies", async () => {
    const O = await organization("famkeep");
    await O.scim(O.token, (c) => scimForTests.setMembers(c, "Heads", [O.insider], []));
    const confirm: Confirmation = {
      verifiedDomains: [O.domain],
      revokeScimToken: true,
      memberships: [{ group: "Heads", userId: O.insider }],
    };
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, confirm)).revision).toBe(2);
    expect(await O.stored()).toEqual([{ group: "Heads", userId: O.insider }]);
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      directoryMembershipsConfirmed: 1,
      directoryMembershipsDropped: 0,
    });
    // The old token was revoked with the save; the directory's next update uses a new one.
    expect(await stable(O.scim(O.token, async () => "write"))).toBe("scim_401");
    const fresh = await O.mint(await completeStepUp(O.owner));
    await O.scim(fresh, (c) => scimForTests.patchUser(c, O.insider, { active: true }));
    expect(await O.roleOf(O.insider)).toBe("admin");
  });

  it("a viewer group's members are not listed or dropped", async () => {
    const O = await organization("famview");
    await O.scim(O.token, (c) => scimForTests.setMembers(c, "Staff", [O.insider], []));
    const confirm: Confirmation = { verifiedDomains: [O.domain], revokeScimToken: true };
    expect(await listed(O.save(borrowed(O.owner), 1, ADMIN))).toEqual(confirm);
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, confirm)).revision).toBe(2);
    expect(await O.stored()).toEqual([{ group: "Staff", userId: O.insider }]);
  });
});

describe("SCIM writes take the realm's lock (ACA-4029)", () => {
  it("a SCIM write sent with the first admin mapping lands wholly before or wholly after it", async () => {
    const O = await organization("famrace");
    let token = O.token;
    for (let round = 0; round < 4; round++) {
      const before = await O.view();
      expect(before.groupToRole.some((g) => g.role === "admin")).toBe(false);
      // The save is confirmed and keeps no membership (none stored when it was sent); the write
      // uses the viewer-only-era token.
      const confirmed = await completeStepUp(O.owner);
      const [saved, wrote] = await Promise.all([
        stable(
          O.save(confirmed, before.revision, ADMIN, {
            verifiedDomains: [O.domain],
            revokeScimToken: true,
            memberships: [],
          }),
        ),
        stable(O.scim(token, (c) => scimForTests.setMembers(c, "Heads", [O.insider], []))),
      ]);
      // Either the write landed first (stored, then dropped by the save) or the save did (the
      // token it revoked is refused). Never a membership that gives admin.
      expect(saved).toBe("ok");
      expect(["ok", "scim_401"]).toContain(wrote);
      expect(await O.stored()).toEqual([]);
      expect(await O.roleOf(O.insider)).not.toBe("admin");
      // Back to viewer-only (narrowing asks nothing) and a new viewer-era token for the next round.
      const after = await O.view();
      await O.save(borrowed(O.owner), after.revision, VIEWERS);
      token = await O.mint(borrowed(O.owner));
    }
  });
});
