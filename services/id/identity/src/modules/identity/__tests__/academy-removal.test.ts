/**
 * Removing someone ends their access now (ACA-2773), through the real handlers, RLS and the
 * authHandler:
 *
 *   - "Remove from academy": the membership, every grant, the person's live session, the JWT minted
 *     from it, their API key and the invite they sent all stop at once; a person in two academies
 *     keeps working in the other (the session moves to their default academy);
 *   - the refusals: no fresh second factor, no `iam.grants.manage`, an admin removing an owner,
 *     removing yourself, the kill switch off, and another academy's member (tenant isolation:
 *     not_found, and nothing changes there);
 *   - "Leave this academy": refused for the only owner and without a fresh factor; the same effects;
 *   - deprovisioning: SCIM `active:false`, SCIM DELETE and the last single sign-on group removed end
 *     a live session within 5 seconds; a person the academy gave access directly keeps it;
 *   - fix round 1: an id in capitals is still the owner's id (D1); a removal or a leave by the
 *     academy survives the organization's sync, while what the directory took away it gives back
 *     (D2); two owners leaving, or removing each other, at once leave one owner (D3).
 */

import { createHash, randomBytes } from "node:crypto";

import { uuidv7 } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  authAs,
  grant,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import { academyRemovalGate, readAcademyRemovalFlag } from "../actions/academy-removal";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { scimForTests } from "../actions/scim.action";

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** AuthData that proved a second factor just now (the step-up the console asks for). */
const fresh = (a: AuthData): AuthData => ({ ...a, secondFactorAt: new Date().toISOString() });

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${tag} Person`,
    password,
    givenName: tag,
    familyName: "Person",
  });
  return { userId: u.userId, email };
}

/** An academy made the way a founder makes one: its owner holds a real `owner` grant. */
async function academy(tag: string) {
  const owner = await person(`${tag}o`);
  const made = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: authAs({ tenantID: null, userID: owner.userId, name: tag }) },
  );
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: made.tenantId }) });
  const ownerAuth = authAs({
    tenantID: made.tenantId,
    userID: owner.userId,
    grants: [grant("owner", root.path)],
  });
  return { tenantId: made.tenantId, root, owner, ownerAuth };
}

/** Sign in with the password and switch into `tenantId`: the session token and its AuthData. */
async function sessionIn(email: string, tenantId: string) {
  const { token } = await getAuth().api.signInEmail({ body: { email, password } });
  const signedIn = await resolveAuth({ authorization: `Bearer ${token}` });
  await identity.switchTenant({ idempotencyKey: idem(), tenantId }, { authData: signedIn });
  return { token, auth: await resolveAuth({ authorization: `Bearer ${token}` }) };
}

/** A member of the academy with `role` on its root. */
async function member(a: Awaited<ReturnType<typeof academy>>, tag: string, role: string) {
  const p = await person(tag);
  await identity.addMembership({ userId: p.userId, tenantId: a.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: p.userId, role, scopeId: a.root.id },
    { authData: a.ownerAuth },
  );
  return p;
}

const tenantsOf = async (auth: AuthData) =>
  (await identity.myMemberships({ authData: auth })).memberships.map((m) => m.tenantId);

/** The same user id with its body upper-cased: it decodes to the same person (D1). */
const upper = (id: string) => `usr_${id.slice("usr_".length).toUpperCase()}`;

describe("Remove from academy", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  let ownerA: AuthData;

  beforeAll(async () => {
    A = await academy("rma");
    B = await academy("rmb");
    ownerA = (await sessionIn(A.owner.email, A.tenantId)).auth;
  });

  afterEach(() => {
    academyRemovalGate.read = readAcademyRemovalFlag;
  });

  it("ends the membership, grants, session, JWT, API key and invite at once", async () => {
    const t = await member(A, "rmt", "admin");
    const s = await sessionIn(t.email, A.tenantId);
    expect(s.auth.tenantID).toBe(A.tenantId);
    const { token: jwt } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${s.token}` }),
    });
    const key = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Sync", permissions: { athletes: "full" } },
      { authData: s.auth },
    );
    const invite = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("inv")}@example.test`, role: "front_desk" },
      { authData: s.auth },
    );
    expect((await resolveAuth({ authorization: `Bearer ${key.secret}` })).tenantID).toBe(
      A.tenantId,
    );

    const k = idem();
    const out = await identity.removeFromAcademy(
      { idempotencyKey: k, userId: t.userId },
      { authData: fresh(ownerA) },
    );
    expect(out).toMatchObject({
      userId: t.userId,
      status: "removed",
      cause: "removed",
      sessionsMoved: 0,
      apiKeysRevoked: 1,
      invitesRevoked: 1,
    });
    expect(out.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect(out.grantsRevoked).toBeGreaterThanOrEqual(1);
    // A replay answers the same, and changes nothing more.
    expect(
      await identity.removeFromAcademy(
        { idempotencyKey: k, userId: t.userId },
        { authData: fresh(ownerA) },
      ),
    ).toEqual(out);

    // The session is gone; the JWT minted from it has no academy; switching back is not_found.
    await expect(resolveAuth({ authorization: `Bearer ${s.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const viaJwt = await resolveAuth({ authorization: `Bearer ${jwt}` });
    expect(viaJwt).toMatchObject({ tenantID: null, grants: [] });
    expect(
      await outcomeOf(
        identity.switchTenant(
          { idempotencyKey: idem(), tenantId: A.tenantId },
          { authData: viaJwt },
        ),
      ),
    ).toBe("identity_academy_not_found");
    expect(await tenantsOf(viaJwt)).not.toContain(A.tenantId);
    // The key is refused; no grant is left; the invite they sent can't be accepted.
    await expect(resolveAuth({ authorization: `Bearer ${key.secret}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect((await iam.resolve({ userID: t.userId, tenantID: A.tenantId })).grants).toEqual([]);
    const invites = await iam.staffInvites({ authData: A.ownerAuth });
    expect(invites.invites.find((i) => i.id === invite.id)?.status).toBe("revoked");
    const keys = await identity.listApiKeys({ authData: A.ownerAuth });
    expect(keys.keys.find((x) => x.id === key.key.id)?.revokedAt).not.toBeNull();
  });

  it("moves the session of a person in two academies to their other academy", async () => {
    const p = await person("rm2");
    await identity.addMembership({ userId: p.userId, tenantId: B.tenantId, personas: [] });
    await identity.addMembership({ userId: p.userId, tenantId: A.tenantId, personas: [] });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: p.userId, role: "front_desk", scopeId: A.root.id },
      { authData: A.ownerAuth },
    );
    const s = await sessionIn(p.email, A.tenantId);
    const out = await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: p.userId },
      { authData: fresh(ownerA) },
    );
    expect(out).toMatchObject({ sessionsEnded: 0, sessionsMoved: 1 });
    const after = await resolveAuth({ authorization: `Bearer ${s.token}` });
    expect(after.tenantID).toBe(B.tenantId);
    expect(
      await outcomeOf(
        identity.switchTenant(
          { idempotencyKey: idem(), tenantId: A.tenantId },
          { authData: after },
        ),
      ),
    ).toBe("identity_academy_not_found");
    // The hint of a tab still on the old academy is ignored too.
    expect(
      (await resolveAuth({ authorization: `Bearer ${s.token}`, tenantHint: A.tenantId })).tenantID,
    ).toBe(B.tenantId);
  });

  it("needs a fresh second factor and iam.grants.manage on the academy", async () => {
    const t = await member(A, "rmf", "front_desk");
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: t.userId },
          { authData: ownerA },
        ),
      ),
    ).toBe("step_up_required");
    const desk = await member(A, "rmd", "front_desk");
    const deskAuth = (await sessionIn(desk.email, A.tenantId)).auth;
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: t.userId },
          { authData: fresh(deskAuth) },
        ),
      ),
    ).toBe("missing_permission");
    expect(await tenantsOf(authAs({ tenantID: null, userID: t.userId }))).toContain(A.tenantId);
  });

  it("refuses an admin removing an owner, and anyone removing themself", async () => {
    const admin = await member(A, "rmo", "admin");
    const adminAuth = (await sessionIn(admin.email, A.tenantId)).auth;
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: A.owner.userId },
          { authData: fresh(adminAuth) },
        ),
      ),
    ).toBe("identity_only_owner_removes_owner");
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: admin.userId },
          { authData: fresh(adminAuth) },
        ),
      ),
    ).toBe("identity_remove_yourself_by_leaving");
  });

  it("compares ids in their one spelling: the owner in capitals is still the owner (D1)", async () => {
    const admin = await member(A, "rmu", "admin");
    const adminAuth = (await sessionIn(admin.email, A.tenantId)).auth;
    expect(upper(A.owner.userId)).not.toBe(A.owner.userId);
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: upper(A.owner.userId) },
          { authData: fresh(adminAuth) },
        ),
      ),
    ).toBe("identity_only_owner_removes_owner");
    // The only owner can't take themself out through the remove path either.
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: upper(A.owner.userId) },
          { authData: fresh(ownerA) },
        ),
      ),
    ).toBe("identity_remove_yourself_by_leaving");
    expect(await tenantsOf(authAs({ tenantID: null, userID: A.owner.userId }))).toContain(
      A.tenantId,
    );
    expect((await iam.rootOwners({ authData: A.ownerAuth })).userIds).toEqual([A.owner.userId]);
    // A member named in capitals is removed, and answered, under their one id.
    const t = await member(A, "rmv", "front_desk");
    const out = await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: upper(t.userId) },
      { authData: fresh(ownerA) },
    );
    expect(out).toMatchObject({ userId: t.userId, status: "removed" });
    expect(await tenantsOf(authAs({ tenantID: null, userID: t.userId }))).not.toContain(A.tenantId);
  });

  it("answers not_found for another academy's member and changes nothing there", async () => {
    const theirs = await member(B, "rmx", "front_desk");
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: theirs.userId },
          { authData: fresh(ownerA) },
        ),
      ),
    ).toBe("identity_member_not_found");
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: "usr_00000000000000000000000000" },
          { authData: fresh(ownerA) },
        ),
      ),
    ).toBe("identity_member_not_found");
    expect(await tenantsOf(authAs({ tenantID: null, userID: theirs.userId }))).toContain(
      B.tenantId,
    );
    expect((await iam.resolve({ userID: theirs.userId, tenantID: B.tenantId })).grants).not.toEqual(
      [],
    );
  });

  it("answers not_found while the kill switch is off", async () => {
    const t = await member(A, "rmk", "front_desk");
    academyRemovalGate.read = async () => false;
    expect(
      await outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: t.userId },
          { authData: fresh(ownerA) },
        ),
      ),
    ).toBe("identity_not_found");
    expect(
      await outcomeOf(
        identity.leaveAcademy({ idempotencyKey: idem() }, { authData: fresh(ownerA) }),
      ),
    ).toBe("identity_not_found");
    expect(await tenantsOf(authAs({ tenantID: null, userID: t.userId }))).toContain(A.tenantId);
  });
});

describe("Leave this academy", () => {
  let A: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    A = await academy("lva");
  });

  it("refuses the academy's only owner", async () => {
    const ownerA = (await sessionIn(A.owner.email, A.tenantId)).auth;
    expect(
      await outcomeOf(
        identity.leaveAcademy({ idempotencyKey: idem() }, { authData: fresh(ownerA) }),
      ),
    ).toBe("identity_sole_owner_cannot_leave");
    expect(await tenantsOf(ownerA)).toContain(A.tenantId);
  });

  it("needs a fresh second factor, then ends the member's own access", async () => {
    const m = await member(A, "lvm", "front_desk");
    const s = await sessionIn(m.email, A.tenantId);
    expect(
      await outcomeOf(identity.leaveAcademy({ idempotencyKey: idem() }, { authData: s.auth })),
    ).toBe("step_up_required");
    const out = await identity.leaveAcademy(
      { idempotencyKey: idem() },
      { authData: fresh(s.auth) },
    );
    expect(out).toMatchObject({ userId: m.userId, status: "left", cause: "left" });
    expect(out.sessionsEnded).toBeGreaterThanOrEqual(1);
    await expect(resolveAuth({ authorization: `Bearer ${s.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(await tenantsOf(authAs({ tenantID: null, userID: m.userId }))).not.toContain(A.tenantId);
    expect((await iam.resolve({ userID: m.userId, tenantID: A.tenantId })).grants).toEqual([]);
  });

  it("lets an owner leave while another owner stays", async () => {
    const second = await member(A, "lvo", "owner");
    const s = await sessionIn(second.email, A.tenantId);
    const out = await identity.leaveAcademy(
      { idempotencyKey: idem() },
      { authData: fresh(s.auth) },
    );
    expect(out.status).toBe("left");
    expect((await iam.rootOwners({ authData: A.ownerAuth })).userIds).toEqual([A.owner.userId]);
  });

  it("lets only one of the last two owners go when both leave at once (D3)", async () => {
    const C = await academy("lvc");
    const second = await member(C, "lvs", "owner");
    const first = (await sessionIn(C.owner.email, C.tenantId)).auth;
    const other = (await sessionIn(second.email, C.tenantId)).auth;
    const outcomes = await Promise.all([
      outcomeOf(identity.leaveAcademy({ idempotencyKey: idem() }, { authData: fresh(first) })),
      outcomeOf(identity.leaveAcademy({ idempotencyKey: idem() }, { authData: fresh(other) })),
    ]);
    expect([...outcomes].sort()).toEqual(["identity_sole_owner_cannot_leave", "ok"]);
    expect((await iam.rootOwners({ authData: C.ownerAuth })).userIds).toHaveLength(1);
  });

  it("lets only one of two owners removing each other at once go through (D3)", async () => {
    const D = await academy("lvr");
    const second = await member(D, "lvq", "owner");
    const first = (await sessionIn(D.owner.email, D.tenantId)).auth;
    const other = (await sessionIn(second.email, D.tenantId)).auth;
    const outcomes = await Promise.all([
      outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: second.userId },
          { authData: fresh(first) },
        ),
      ),
      outcomeOf(
        identity.removeFromAcademy(
          { idempotencyKey: idem(), userId: D.owner.userId },
          { authData: fresh(other) },
        ),
      ),
    ]);
    expect([...outcomes].sort()).toEqual(["identity_only_owner_removes_owner", "ok"]);
    expect((await iam.rootOwners({ authData: D.ownerAuth })).userIds).toHaveLength(1);
  });
});

describe("deprovisioning ends access and sessions", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let conn: NonNullable<Awaited<ReturnType<typeof scimForTests.connectionOfToken>>>;
  let orgId: string;
  let ownerA: AuthData;
  const domain = `${testSlug("dp")}.example.org`;

  beforeAll(async () => {
    A = await academy("dpa");
    ownerA = (await sessionIn(A.owner.email, A.tenantId)).auth;
    const org = (
      await tenancy.myOrganizations({
        authData: authAs({ tenantID: null, userID: A.owner.userId }),
      })
    ).organizations[0];
    if (!org) throw new Error("the academy's organization is missing");
    orgId = org.id;
    // A configured directory connection, made directly (sso.test.ts covers setting one up).
    const token = `amx_scim_${randomBytes(32).toString("base64url")}`;
    const connId = uuidv7();
    await db.exec`
      INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status, scim_enabled,
        scim_token_hash, created_by, updated_by)
      VALUES (${connId}, 'organization', ${org.id}, 'oidc', 'Test directory', 'configured', true,
        ${sha(token)}, ${A.owner.userId}, ${A.owner.userId})`;
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${uuidv7()}, ${connId}, ${domain}, 'test', 'verified', now())`;
    await db.exec`
      INSERT INTO sso_group_roles (connection_id, group_name, role, reach)
      VALUES (${connId}, 'Staff', 'viewer', '{"academyIds": null}'::jsonb)`;
    const found = await scimForTests.connectionOfToken(`Bearer ${token}`);
    if (!found) throw new Error("the directory connection is missing");
    conn = found;
  });

  /** A directory person in the Staff group, with a live session in the academy. */
  async function directoryPerson(tag: string) {
    const user = await scimForTests.createUserFrom(conn, {
      userName: `${testSlug(tag)}@${domain}`,
      displayName: `${tag} Directory`,
    });
    await scimForTests.setMembers(conn, "Staff", [user.id], []);
    const token = randomBytes(24).toString("base64url");
    const row = await db.queryRow<{
      id: string;
    }>`SELECT id FROM "user" WHERE email = ${user.userName}`;
    if (!row) throw new Error("the directory person is missing");
    await db.exec`
      INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId",
        "activeTenantId")
      VALUES (${uuidv7()}, now() + interval '1 day', ${token}, now(), now(), ${row.id},
        ${A.tenantId})`;
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantID).toBe(A.tenantId);
    return { userId: user.id, token };
  }

  /** Deprovision, then how long until the session's next request was refused and its row gone. */
  async function msUntilEnded(token: string, deprovision: () => Promise<unknown>) {
    const started = Date.now();
    await deprovision();
    await expect(resolveAuth({ authorization: `Bearer ${token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(await db.queryRow`SELECT 1 AS x FROM "session" WHERE token = ${token}`).toBeNull();
    return Date.now() - started;
  }

  it("SCIM active:false ends the live session within 5 seconds", async () => {
    const p = await directoryPerson("dpf");
    expect(
      await msUntilEnded(p.token, () =>
        scimForTests.patchUser(conn, p.userId, {
          schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
          Operations: [{ op: "replace", path: "active", value: false }],
        }),
      ),
    ).toBeLessThan(5_000);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).not.toContain(A.tenantId);
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).toEqual([]);
  });

  it("SCIM DELETE ends the live session within 5 seconds", async () => {
    const p = await directoryPerson("dpd");
    expect(await msUntilEnded(p.token, () => scimForTests.deleteUser(conn, p.userId))).toBeLessThan(
      5_000,
    );
  });

  it("removing the last mapped group ends the live session within 5 seconds", async () => {
    const p = await directoryPerson("dpg");
    expect(
      await msUntilEnded(p.token, () => scimForTests.setMembers(conn, "Staff", [], [p.userId])),
    ).toBeLessThan(5_000);
  });

  it("keeps a person the academy gave access to directly", async () => {
    const p = await directoryPerson("dpk");
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: p.userId, role: "front_desk", scopeId: A.root.id },
      { authData: A.ownerAuth },
    );
    await scimForTests.patchUser(conn, p.userId, {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
      Operations: [{ op: "replace", path: "active", value: false }],
    });
    expect((await resolveAuth({ authorization: `Bearer ${p.token}` })).tenantID).toBe(A.tenantId);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).toContain(A.tenantId);
  });

  /** Every way an organization re-syncs a person: SCIM, and a single sign-on sign-in with a role. */
  async function organizationResyncs(userId: string) {
    // A SCIM recompute: the directory puts the person in the Staff group again.
    await scimForTests.setMembers(conn, "Staff", [userId], []);
    // What a sign-in through the organization's provider does (sso.ts settleClaims → applyRole).
    await tenancy.syncSsoOrganizationMember({
      accountId: orgId,
      userId,
      role: "viewer",
      academyIds: null,
    });
  }

  it("a removal by the academy survives the organization's sync (D2)", async () => {
    const p = await directoryPerson("dpr");
    await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: p.userId },
      { authData: fresh(ownerA) },
    );
    await organizationResyncs(p.userId);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).not.toContain(A.tenantId);
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).toEqual([]);
  });

  it("leaving stays left whatever the organization syncs (D2)", async () => {
    const p = await directoryPerson("dpl");
    const auth = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(
      (await identity.leaveAcademy({ idempotencyKey: idem() }, { authData: fresh(auth) })).status,
    ).toBe("left");
    await organizationResyncs(p.userId);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).not.toContain(A.tenantId);
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).toEqual([]);
  });

  it("an invite from the academy brings a removed person back, then the sync applies (D2)", async () => {
    const p = await directoryPerson("dpi");
    await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: p.userId },
      { authData: fresh(ownerA) },
    );
    // The academy's own way back (an accepted invite calls addMembership without `organization`).
    expect(
      await identity.addMembership({ userId: p.userId, tenantId: A.tenantId, personas: [] }),
    ).toMatchObject({ active: true, heldByAcademy: false });
    await organizationResyncs(p.userId);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).toContain(A.tenantId);
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).not.toEqual([]);
  });

  it("the directory gives back what the directory took away (D2)", async () => {
    const p = await directoryPerson("dpb");
    await scimForTests.setMembers(conn, "Staff", [], [p.userId]);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).not.toContain(A.tenantId);
    await scimForTests.setMembers(conn, "Staff", [p.userId], []);
    expect(await tenantsOf(authAs({ tenantID: null, userID: p.userId }))).toContain(A.tenantId);
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).not.toEqual([]);
  });
});
