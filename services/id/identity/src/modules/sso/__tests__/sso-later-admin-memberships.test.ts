/**
 * @file sso-later-admin-memberships.test.ts
 * @description Encore suite for ACA-4052 (CTO 3 Dec): not only the first admin mapping (ACA-4029)
 * but every later organization save that maps a group to admin anew lists the directory
 * memberships stored in that group. A token from the viewer-only period can put someone in a group
 * nobody mapped then ("Board"); after the first admin mapping ("Heads"), a later save that maps
 * "Board" to admin must not make them organization admin at the next routine directory write
 * unless the member saving names them in that same save (the one their "Confirm it's you" covers).
 * Unnamed memberships are dropped with the save. Audit: counts only.
 * Written for the test box; not run on the build boxes (owner law FIG-88: ship first, test behind).
 * Boundary: test-only; provisions its own organizations, people and domains, never real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-4029, ACA-4052.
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
const HEADS: GroupRole[] = [...VIEWERS, { group: "Heads", role: "admin", reach: EVERY }];
const BOARD: GroupRole[] = [...HEADS, { group: "Board", role: "admin", reach: EVERY }];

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
 * An organization with its owner and a viewer-only connection (revision 1), one domain verified, a
 * token minted with a borrowed session (nothing asked while viewer-only) and an insider that token
 * made and put in "Board", a group nobody maps yet. Then the first admin mapping ("Heads", revision
 * 2), confirmed: the viewer-era token is revoked, "Board" is not listed (not admin), and a fresh,
 * asked token is minted for the directory's routine writes.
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
        oidc: { issuer: "https://idp.example.org", clientId: "client-l", clientSecret: "secret-l" },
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
  /** A person's organization role ("admin", "viewer" or null). */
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
    db.queryRow<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE realm_id = ${id} AND action = ${action} ORDER BY at DESC LIMIT 1`;

  expect((await save(owner, 0, VIEWERS)).revision).toBe(1);
  const domain = `${testSlug(`${tag}d`)}.example.org`;
  await identity.organizationSsoDomain(
    { id, action: "add", domain },
    { authData: borrowed(owner) },
  );
  await organizationDomainAct(realm, borrowed(owner), "verify", domain, txt);
  // Viewer-only: a borrowed owner session mints with nothing asked (ACA-4019).
  const viewerToken = await mint(borrowed(owner));
  const insider = (
    await scim(viewerToken, (c) =>
      scimForTests.createUserFrom(c, {
        userName: `${testSlug(`${tag}i`)}@${domain}`,
        displayName: "Insider Person",
        externalId: `ext-${tag}`,
        active: true,
      }),
    )
  ).id;
  // The viewer-era token puts the insider in "Board", which gives nothing yet.
  await scim(viewerToken, (c) => scimForTests.setMembers(c, "Board", [insider], []));
  expect(await stored()).toEqual([{ group: "Board", userId: insider }]);

  // The first admin mapping ("Heads") lists no "Board" membership (not admin) and is confirmed.
  const first: Confirmation = { verifiedDomains: [domain], revokeScimToken: true };
  expect(await listed(save(borrowed(owner), 1, HEADS))).toEqual(first);
  expect((await save(await completeStepUp(owner), 1, HEADS, first)).revision).toBe(2);
  expect(await stored()).toEqual([{ group: "Board", userId: insider }]);
  expect(await roleOf(insider)).not.toBe("admin");
  // The directory's routine writes from now on use a new token, minted under "Confirm it's you".
  const token = await mint(await completeStepUp(owner));
  return { owner, insider, token, save, view, scim, roleOf, stored, lastEvent };
}

describe("every later admin mapping lists the stored directory memberships (ACA-4052)", () => {
  it("a later save mapping a viewer-era group to admin does not make its member admin unconfirmed", async () => {
    const O = await organization("lammap");
    const need: Confirmation = {
      verifiedDomains: [],
      revokeScimToken: false,
      memberships: [{ group: "Board", userId: O.insider }],
    };

    // The later save that maps "Board" to admin lists the stored membership, borrowed or confirmed.
    expect(await listed(O.save(borrowed(O.owner), 2, BOARD))).toEqual(need);
    expect(await listed(O.save(await completeStepUp(O.owner), 2, BOARD))).toEqual(need);
    // Answered, but borrowed: the step-up refuses; nothing written, the membership still stored.
    const none: Confirmation = { verifiedDomains: [], revokeScimToken: false, memberships: [] };
    expect(await stable(O.save(borrowed(O.owner), 2, BOARD, none))).toMatch(/^step_up_/);
    expect((await O.view()).revision).toBe(2);
    expect(await O.stored()).toEqual([{ group: "Board", userId: O.insider }]);

    // Confirmed, keeping none: saved, the membership dropped with it, the token kept.
    expect((await O.save(await completeStepUp(O.owner), 2, BOARD, none)).revision).toBe(3);
    expect(await O.stored()).toEqual([]);
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      privilegedGroups: 1,
      verifiedDomainsConfirmed: 0,
      scimTokenRevoked: false,
      directoryMembershipsConfirmed: 0,
      directoryMembershipsDropped: 1,
    });

    // The next routine directory write (same, asked token; PATCH active) does not make them admin.
    await O.scim(O.token, (c) => scimForTests.patchUser(c, O.insider, { active: true }));
    expect(await O.roleOf(O.insider)).not.toBe("admin");
    expect(await O.stored()).toEqual([]);
  });

  it("a membership the owner names in the later confirmed save is kept and then applies", async () => {
    const O = await organization("lamkeep");
    const keep: Confirmation = {
      verifiedDomains: [],
      revokeScimToken: false,
      memberships: [{ group: "Board", userId: O.insider }],
    };
    expect((await O.save(await completeStepUp(O.owner), 2, BOARD, keep)).revision).toBe(3);
    expect(await O.stored()).toEqual([{ group: "Board", userId: O.insider }]);
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      directoryMembershipsConfirmed: 1,
      directoryMembershipsDropped: 0,
    });
    // The token was not revoked by a later save: the directory's next write applies the mapping.
    await O.scim(O.token, (c) => scimForTests.patchUser(c, O.insider, { active: true }));
    expect(await O.roleOf(O.insider)).toBe("admin");
  });

  it("a later save that maps no stored group to admin anew lists nothing", async () => {
    const O = await organization("lamnone");
    // The same mapping again maps nothing anew: no list (the client secret sent again is still
    // asked, so the save is confirmed).
    expect(await stable(O.save(await completeStepUp(O.owner), 2, HEADS))).toBe("ok");
    expect(await O.stored()).toEqual([{ group: "Board", userId: O.insider }]);
    const coaches: GroupRole[] = [...HEADS, { group: "Coaches", role: "admin", reach: EVERY }];
    // A new admin group nobody is stored in: asked ("Confirm it's you"), but nothing to list.
    expect(await listed(O.save(borrowed(O.owner), 3, coaches))).toBeNull();
    expect((await O.save(await completeStepUp(O.owner), 3, coaches)).revision).toBe(4);
    expect(await O.stored()).toEqual([{ group: "Board", userId: O.insider }]);
  });
});
