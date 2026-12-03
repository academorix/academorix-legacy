/**
 * @file sso-directory-step-up.test.ts
 * @description Encore suite for the CTO ruling of 3 Dec (ACA-4019): on an admin-mapped
 * organization connection (a saved directory group gives organization admin), minting or rotating
 * the SCIM token and adding or verifying a domain are the always-asked `privilegedRole` act. With
 * `security.stepUpPolicy` on (its default in every environment), a borrowed session (signed in, no
 * fresh confirmation) is refused and nothing is written (the old token keeps working, no domain row
 * appears, a pending domain stays pending); after a real "Confirm it's you" (identity's shared
 * `completeStepUp`) each succeeds and its security event counts the admin groups (ids and counts
 * only). On a viewer-only connection none of them asks, and switching SCIM off or removing a domain
 * never asks. A person the directory provisions into the admin-mapped group through SCIM is an
 * organization admin, and the same gate holds for them. The save that first makes the connection
 * admin-mapped names the domain verified before it and revokes the token minted before it
 * (ACA-4025, sso-first-admin-directory.test.ts has the full cases): minting again is then asked.
 * Written for the test box; not run on the build boxes (owner law FIG-88: ship first, test behind).
 * Boundary: test-only; provisions its own organization, people and domains, never real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-4019.
 */
import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem, testSlug } from "#lib/testing";
import { completeStepUp } from "../../../__tests__/step-up/testing";
import { db } from "../../../infra/database";
import { scimForTests } from "../../identity/actions/scim.action";
import { organizationDomainAct, type SsoRealm } from "../actions/sso.action";

type GroupRole = { group: string; role: "admin" | "viewer"; reach: { academyIds: null } };

const EVERY = { academyIds: null } as const;
const VIEWERS: GroupRole[] = [{ group: "Staff", role: "viewer", reach: EVERY }];
const ADMIN: GroupRole[] = [...VIEWERS, { group: "Heads", role: "admin", reach: EVERY }];

/** The stable code of a refusal (`step_up_required` …), or "ok". */
const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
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

async function organization(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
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
  return { id, owner, userId: u.userId };
}

describe("an admin-mapped connection's SCIM token and domains are always asked (ACA-4019)", () => {
  let O: Awaited<ReturnType<typeof organization>>;
  let realm: SsoRealm;
  let firstToken = "";
  let rotatedToken = "";
  const first = `${testSlug("dirone")}.example.org`;
  const second = `${testSlug("dirtwo")}.example.org`;
  const third = `${testSlug("dirthree")}.example.org`;

  const save = (
    by: AuthData,
    revision: number,
    groupToRole: GroupRole[],
    confirmDirectory?: { verifiedDomains: string[]; revokeScimToken: boolean },
  ) =>
    identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id: O.id,
        revision,
        protocol: "oidc",
        label: "Directory",
        oidc: { issuer: "https://idp.example.org", clientId: "client-d", clientSecret: "secret-d" },
        jit: false,
        groupToRole,
        ...(confirmDirectory ? { confirmDirectory } : {}),
      },
      { authData: by },
    );
  const mint = (by: AuthData, enabled = true) =>
    identity.organizationScim({ id: O.id, enabled }, { authData: by });
  const addDomain = (by: AuthData, domain: string) =>
    identity.organizationSsoDomain({ id: O.id, action: "add", domain }, { authData: by });
  /** The TXT the organization published for each of its domains (a stand-in for DNS). */
  const txt = async (name: string) => {
    const rows = await db.queryAll<{ domain: string; t: string }>`
      SELECT d.domain, d.verification_token AS t FROM sso_domains d
      JOIN sso_connections c ON c.id = d.connection_id WHERE c.realm_id = ${O.id}`;
    return rows
      .filter((r) => name === `_academorix-sso.${r.domain}`)
      .map((r) => `academorix-sso=${r.t}`);
  };
  const verify = (by: AuthData, domain: string) =>
    organizationDomainAct(realm, by, "verify", domain, txt);
  const statusOf = async (domain: string) =>
    (
      await db.queryRow<{ status: string }>`
        SELECT d.status FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
        WHERE c.realm_id = ${O.id} AND d.domain = ${domain}`
    )?.status ?? null;
  const lastEvent = async (action: string) =>
    db.queryRow<{ actor: string | null; privileged: number | null; rotated: boolean | null }>`
      SELECT actor_id AS actor, (details->>'privilegedGroups')::int AS privileged,
        (details->>'rotated')::boolean AS rotated
      FROM security_events WHERE realm_id = ${O.id} AND action = ${action}
      ORDER BY at DESC LIMIT 1`;
  const eventCount = async (action: string) =>
    (
      await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM security_events
        WHERE realm_id = ${O.id} AND action = ${action}`
    )?.n ?? 0;
  const tokenWorks = async (token: string) =>
    (await scimForTests.connectionOfToken(`Bearer ${token}`)) !== null;

  beforeAll(async () => {
    O = await organization("ssodir");
    realm = { kind: "organization", id: O.id };
  });

  it("on a viewer-only connection, minting the token and adding or verifying a domain ask nothing", async () => {
    expect((await save(O.owner, 0, VIEWERS)).revision).toBe(1);
    const on = await mint(borrowed(O.owner));
    expect(on.token).toMatch(/^amx_scim_/);
    firstToken = on.token!;
    expect(await lastEvent("sso.scim.enabled")).toMatchObject({ privileged: 0, rotated: false });
    await addDomain(borrowed(O.owner), first);
    expect((await lastEvent("sso.domain.added"))?.privileged).toBe(0);
    await verify(borrowed(O.owner), first);
    expect(await statusOf(first)).toBe("verified");
  });

  it("the admin mapping itself is saved after a real confirmation (ACA-3565), revoking the token (ACA-4025)", async () => {
    const inherited = { verifiedDomains: [first], revokeScimToken: true };
    // Not naming what it inherits: refused with the list, before anything is asked or written.
    expect(await stable(save(borrowed(O.owner), 1, ADMIN))).toBe("identity_sso_confirm_directory");
    expect(await stable(save(borrowed(O.owner), 1, ADMIN, inherited))).toMatch(/^step_up_/);
    expect(await tokenWorks(firstToken)).toBe(true);
    expect((await save(await completeStepUp(O.owner), 1, ADMIN, inherited)).revision).toBe(2);
    expect(await tokenWorks(firstToken)).toBe(false);
  });

  it("minting a new token is asked: refused writes nothing and directory sync stays off", async () => {
    const before = await eventCount("sso.scim.enabled");
    expect(await stable(mint(borrowed(O.owner)))).toBe("step_up_required");
    expect(await tokenWorks(firstToken)).toBe(false);
    expect(await eventCount("sso.scim.enabled")).toBe(before);
  });

  it("a real confirmation mints it: the new one works, the revoked one never comes back, audited", async () => {
    const out = await mint(await completeStepUp(O.owner));
    expect(out).toMatchObject({ enabled: true });
    rotatedToken = out.token!;
    expect(rotatedToken).not.toBe(firstToken);
    expect(await tokenWorks(firstToken)).toBe(false);
    expect(await tokenWorks(rotatedToken)).toBe(true);
    expect(await lastEvent("sso.scim.enabled")).toEqual({
      actor: O.userId,
      privileged: 1,
      rotated: false,
    });
  });

  it("adding a domain is asked: refused adds no row; confirmed adds it, audited", async () => {
    const before = await eventCount("sso.domain.added");
    expect(await stable(addDomain(borrowed(O.owner), second))).toBe("step_up_required");
    expect(await statusOf(second)).toBeNull();
    expect(await eventCount("sso.domain.added")).toBe(before);
    await addDomain(await completeStepUp(O.owner), second);
    expect(await statusOf(second)).toBe("pending");
    expect(await lastEvent("sso.domain.added")).toMatchObject({ actor: O.userId, privileged: 1 });
  });

  it("verifying a domain is asked: refused stays pending; confirmed verifies it, audited", async () => {
    expect(await stable(verify(borrowed(O.owner), second))).toBe("step_up_required");
    expect(await statusOf(second)).toBe("pending");
    await verify(await completeStepUp(O.owner), second);
    expect(await statusOf(second)).toBe("verified");
    expect(await lastEvent("sso.domain.verified")).toMatchObject({
      actor: O.userId,
      privileged: 1,
    });
  });

  it("a person SCIM provisions into the admin-mapped group is an admin, and the gate holds for them", async () => {
    const conn = await scimForTests.connectionOfToken(`Bearer ${rotatedToken}`);
    expect(conn).not.toBeNull();
    const user = await scimForTests.createUserFrom(conn!, {
      userName: `ada@${first}`,
      displayName: "Ada Admin",
      externalId: `ext-${testSlug("ada")}`,
    });
    await scimForTests.setMembers(conn!, "Heads", [user.id], []);
    expect((await tenancy.organizationRoleOf({ accountId: O.id, userId: user.id })).role).toBe(
      "admin",
    );
    const ada = authAs({ tenantID: null, userID: user.id, name: "Ada Admin" });
    // Minting stays the owners' alone (CTO ruling 28 Nov), confirmed or not.
    expect(await stable(mint(borrowed(ada)))).toBe("identity_scim_owner_only");
    // No authenticator yet: told to turn one on; nothing is written.
    expect(await stable(addDomain(borrowed(ada), third))).toMatch(/^step_up_/);
    expect(await statusOf(third)).toBeNull();
    const confirmed = await completeStepUp(ada);
    await addDomain(confirmed, third);
    expect(await statusOf(third)).toBe("pending");
    expect(await lastEvent("sso.domain.added")).toMatchObject({ actor: user.id, privileged: 1 });
    // Confirmed once; a borrowed session of theirs is asked again.
    expect(await stable(verify(borrowed(ada), third))).toBe("step_up_required");
    expect(await statusOf(third)).toBe("pending");
  });

  it("removing a domain and switching SCIM off ask nothing", async () => {
    await identity.organizationSsoDomain(
      { id: O.id, action: "remove", domain: third },
      { authData: borrowed(O.owner) },
    );
    expect(await statusOf(third)).toBeNull();
    expect(await mint(borrowed(O.owner), false)).toEqual({ enabled: false, token: null });
    expect(await tokenWorks(rotatedToken)).toBe(false);
  });
});
