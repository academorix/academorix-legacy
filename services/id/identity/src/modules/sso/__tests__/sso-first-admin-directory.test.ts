/**
 * @file sso-first-admin-directory.test.ts
 * @description Encore suite for the CTO ruling of 3 Dec (ACA-4025): the save that FIRST makes an
 * organization connection admin-mapped inherits what was set up while nothing asked. Its live SCIM
 * token is revoked with the save (not rotated: a new one only through the mint, which then asks),
 * and the member saving names every verified domain and that token in the same save their
 * "Confirm it's you" covers, or it is refused with the list (`identity_sso_confirm_directory`).
 * A domain verify and a mapping save sent at once take the realm's lock: they can't both pass
 * without the step-up. Audit: counts only (`verifiedDomainsConfirmed`, `scimTokenRevoked`).
 * Written for the test box; not run on the build boxes (owner law FIG-88: ship first, test behind).
 * Boundary: test-only; provisions its own organizations, people and domains, never real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-4025.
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
type Confirmation = { verifiedDomains: string[]; revokeScimToken: boolean };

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

/** An organization with its owner and a viewer-only connection (revision 1). */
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
        oidc: { issuer: "https://idp.example.org", clientId: "client-f", clientSecret: "secret-f" },
        jit: false,
        groupToRole,
        ...(confirm ? { confirmDirectory: confirm } : {}),
      },
      { authData: by },
    );
  const view = async () =>
    (await identity.getOrganizationSso({ id }, { authData: owner })).connection!;
  const mint = (by: AuthData) => identity.organizationScim({ id, enabled: true }, { authData: by });
  const addDomain = (by: AuthData, domain: string) =>
    identity.organizationSsoDomain({ id, action: "add", domain }, { authData: by });
  /** The TXT the organization published for each of its domains (a stand-in for DNS). */
  const txt = async (name: string) => {
    const rows = await db.queryAll<{ domain: string; t: string }>`
      SELECT d.domain, d.verification_token AS t FROM sso_domains d
      JOIN sso_connections c ON c.id = d.connection_id WHERE c.realm_id = ${id}`;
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
        WHERE c.realm_id = ${id} AND d.domain = ${domain}`
    )?.status ?? null;
  const lastEvent = async (action: string) =>
    db.queryRow<{ actor: string | null; details: Record<string, unknown> }>`
      SELECT actor_id AS actor, details FROM security_events
      WHERE realm_id = ${id} AND action = ${action} ORDER BY at DESC LIMIT 1`;
  const tokenWorks = async (token: string) =>
    (await scimForTests.connectionOfToken(`Bearer ${token}`)) !== null;

  expect((await save(owner, 0, VIEWERS)).revision).toBe(1);
  return {
    id,
    owner,
    userId: u.userId,
    save,
    view,
    mint,
    addDomain,
    verify,
    statusOf,
    lastEvent,
    tokenWorks,
  };
}

describe("the first admin mapping revokes the live SCIM token (ACA-4025)", () => {
  it("mint, then map: the old token is refused for provisioning; minting again is asked", async () => {
    const O = await organization("fadtok");
    // Viewer-only: a borrowed owner session mints with nothing asked (ACA-4019).
    const old = (await O.mint(borrowed(O.owner))).token!;
    expect(await O.tokenWorks(old)).toBe(true);
    const inherited: Confirmation = { verifiedDomains: [], revokeScimToken: true };

    // Not naming the token: refused with it listed; nothing written, the token still works.
    expect(await listed(O.save(borrowed(O.owner), 1, ADMIN))).toEqual(inherited);
    expect(await stable(O.save(await completeStepUp(O.owner), 1, ADMIN))).toBe(
      "identity_sso_confirm_directory",
    );
    // Named, but borrowed: the step-up refuses; still nothing written.
    expect(await stable(O.save(borrowed(O.owner), 1, ADMIN, inherited))).toMatch(/^step_up_/);
    expect((await O.view()).revision).toBe(1);
    expect(await O.tokenWorks(old)).toBe(true);

    // Named and confirmed: saved, and the token is invalidated with it (not rotated).
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, inherited)).revision).toBe(2);
    expect(await O.tokenWorks(old)).toBe(false);
    expect(await scimForTests.connectionOfToken(`Bearer ${old}`)).toBeNull();
    expect((await O.view()).scim.enabled).toBe(false);
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      privilegedGroups: 1,
      verifiedDomainsConfirmed: 0,
      scimTokenRevoked: true,
    });
    expect(await O.lastEvent("sso.scim.disabled")).toEqual({
      actor: O.userId,
      details: { revokedByAdminMapping: true },
    });

    // A new token only through the mint, which now asks.
    expect(await stable(O.mint(borrowed(O.owner)))).toBe("step_up_required");
    const fresh = (await O.mint(await completeStepUp(O.owner))).token!;
    expect(await O.tokenWorks(fresh)).toBe(true);
    expect(await O.tokenWorks(old)).toBe(false);
    expect((await O.lastEvent("sso.scim.enabled"))?.details).toMatchObject({
      privilegedGroups: 1,
      rotated: false,
    });
  });

  it("an admin-mapped connection saved again keeps its token (only the first mapping revokes)", async () => {
    const O = await organization("fadkeep");
    const inherited: Confirmation = { verifiedDomains: [], revokeScimToken: false };
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, inherited)).revision).toBe(2);
    const token = (await O.mint(await completeStepUp(O.owner))).token!;
    // The same admin mapping saved again (the secret sent again is asked, ACA-3565): it names
    // nothing and revokes nothing.
    expect((await O.save(await completeStepUp(O.owner), 2, ADMIN)).revision).toBe(3);
    expect(await O.tokenWorks(token)).toBe(true);
  });
});

describe("the first admin mapping names every verified domain (ACA-4025)", () => {
  it("verify, then map: the domains are listed and confirmed in the same save", async () => {
    const O = await organization("faddom");
    const a = `${testSlug("fada")}.example.org`;
    const b = `${testSlug("fadb")}.example.org`;
    for (const d of [a, b]) {
      await O.addDomain(borrowed(O.owner), d);
      await O.verify(borrowed(O.owner), d);
      expect(await O.statusOf(d)).toBe("verified");
    }
    const all: Confirmation = { verifiedDomains: [a, b].sort(), revokeScimToken: false };
    expect(await listed(O.save(borrowed(O.owner), 1, ADMIN))).toEqual(all);
    // One short: refused with the full list again.
    expect(
      await listed(
        O.save(await completeStepUp(O.owner), 1, ADMIN, {
          verifiedDomains: [a],
          revokeScimToken: false,
        }),
      ),
    ).toEqual(all);
    expect((await O.view()).revision).toBe(1);
    // Every domain, in another order and case: saved after the real confirmation.
    const named = { verifiedDomains: [b.toUpperCase(), a], revokeScimToken: false };
    expect((await O.save(await completeStepUp(O.owner), 1, ADMIN, named)).revision).toBe(2);
    expect((await O.lastEvent("sso.connection.saved"))?.details).toMatchObject({
      privilegedGroups: 1,
      verifiedDomainsConfirmed: 2,
      scimTokenRevoked: false,
    });
    // The domains stay verified; one verified from now on is asked (ACA-4019).
    expect(await O.statusOf(a)).toBe("verified");
    expect(await O.statusOf(b)).toBe("verified");
  });

  it("a domain verify and the mapping save sent at once can't both pass without the step-up", async () => {
    const O = await organization("fadrace");
    for (let round = 0; round < 4; round++) {
      const d = `${testSlug(`fadr${round}`)}.example.org`;
      await O.addDomain(borrowed(O.owner), d);
      const before = await O.view();
      expect(before.groupToRole.some((g) => g.role === "admin")).toBe(false);
      // The save is confirmed and names what it saw (no verified domain yet); the verify is a
      // borrowed session that asks nothing while the connection is viewer-only.
      const confirmed = await completeStepUp(O.owner);
      const [saved, verified] = await Promise.all([
        stable(
          O.save(confirmed, before.revision, ADMIN, {
            verifiedDomains: before.domains
              .filter((x) => x.status === "verified")
              .map((x) => x.domain),
            revokeScimToken: false,
          }),
        ),
        stable(O.verify(borrowed(O.owner), d)),
      ]);
      // Either the verify landed first and the save, which never confirmed it, is refused with
      // the list; or the save landed first and the verify is asked and stays pending.
      expect([saved, verified]).not.toEqual(["ok", "ok"]);
      const after = await O.view();
      const adminMapped = after.groupToRole.some((g) => g.role === "admin");
      const outcome = {
        saved,
        verified: verified.startsWith("step_up_") ? "step_up" : verified,
        adminMapped,
        status: await O.statusOf(d),
      };
      expect([
        { saved: "ok", verified: "step_up", adminMapped: true, status: "pending" },
        {
          saved: "identity_sso_confirm_directory",
          verified: "ok",
          adminMapped: false,
          status: "verified",
        },
      ]).toContainEqual(outcome);
      // Back to viewer-only for the next round (narrowing asks nothing).
      if (adminMapped) await O.save(borrowed(O.owner), after.revision, VIEWERS);
    }
  });
});
