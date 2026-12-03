/**
 * @file sso-mapping-step-up.test.ts
 * @description Encore suite for the CTO ruling of 3 Dec (ACA-3565): SETTING or CHANGING an
 * organization's directory-group mapping that gives admin is the always-asked `privilegedRole`
 * act. With `security.stepUpPolicy` on (its default in every environment), a borrowed owner
 * session (signed in, no fresh confirmation) is refused and nothing is written; after a real
 * "Confirm it's you" (identity's shared `completeStepUp`) the admin mapping saves and the save's
 * security event counts it. A viewer mapping, or the same admin mapping saved again, asks nothing.
 * Keeping the admin mapping while swapping what decides who is in its group (the issuer, a new
 * client secret, the groups claim) is asked too, and a borrowed session writes nothing (fix round
 * 1, B1).
 * Applying the saved admin mapping when someone signs in through the provider (`settleClaims`) is
 * not a step-up event: nobody confirms anything there and the person gets the mapped role.
 * Written for the test box; not run on the build boxes (owner law FIG-88: ship first, test behind).
 * Boundary: test-only; provisions its own organization, people and domain, never real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565.
 */
import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem, testSlug } from "#lib/testing";
import { completeStepUp } from "../../../__tests__/step-up/testing";
import { db } from "../../../infra/database";
import { recordTest, settleClaims, verifyDomain } from "../actions/sso.action";

type GroupRole = { group: string; role: "admin" | "viewer"; reach: { academyIds: null } };

const EVERY = { academyIds: null } as const;

/** The stable code of a refusal (`step_up_required` …), or "ok". */
const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

/** The owner's own signed-in session, borrowed: a session, and no fresh confirmation. */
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

describe("an organization's group mapping that gives admin is always asked (ACA-3565)", () => {
  let O: Awaited<ReturnType<typeof organization>>;
  const domain = `${testSlug("mapcorp")}.example.org`;

  type Provider = {
    issuer?: string;
    clientSecret?: string;
    attributeMap?: { groups: string };
  };
  const ISSUER = "https://idp.example.org";
  const save = (
    by: AuthData,
    revision: number,
    groupToRole: GroupRole[],
    label = "Directory",
    provider: Provider = { clientSecret: "secret-m" },
  ) =>
    identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id: O.id,
        revision,
        protocol: "oidc",
        label,
        oidc: {
          issuer: provider.issuer ?? ISSUER,
          clientId: "client-m",
          ...(provider.clientSecret ? { clientSecret: provider.clientSecret } : {}),
        },
        ...(provider.attributeMap ? { attributeMap: provider.attributeMap } : {}),
        jit: true,
        groupToRole,
      },
      { authData: by },
    );
  const saved = async () =>
    (await identity.getOrganizationSso({ id: O.id }, { authData: O.owner })).connection;
  const lastSave = async () =>
    db.queryRow<{ privileged: number | null }>`
      SELECT (details->>'privilegedGroups')::int AS privileged FROM security_events
      WHERE realm_id = ${O.id} AND action = 'sso.connection.saved' ORDER BY at DESC LIMIT 1`;

  beforeAll(async () => {
    O = await organization("ssomap");
  });

  it("a borrowed session can't set an admin mapping; nothing is written", async () => {
    expect(
      await stable(save(borrowed(O.owner), 0, [{ group: "Heads", role: "admin", reach: EVERY }])),
    ).toBe("step_up_authenticator_required");
    expect(await saved()).toBeNull();
  });

  it("a viewer mapping is not asked", async () => {
    const out = await save(borrowed(O.owner), 0, [
      { group: "Staff", role: "viewer", reach: EVERY },
    ]);
    expect(out.revision).toBe(1);
    expect((await lastSave())?.privileged).toBe(0);
  });

  it("raising a group to admin is asked; a real 'Confirm it's you' saves it, counted in the audit", async () => {
    const next: GroupRole[] = [
      { group: "Staff", role: "viewer", reach: EVERY },
      { group: "Heads", role: "admin", reach: EVERY },
    ];
    expect(await stable(save(borrowed(O.owner), 1, next))).toBe("step_up_authenticator_required");
    expect((await saved())?.revision).toBe(1);
    const out = await save(await completeStepUp(O.owner), 1, next);
    expect(out.revision).toBe(2);
    expect((await lastSave())?.privileged).toBe(1);
    // Turned an app on to confirm: a borrowed session is now asked to confirm again.
    expect(
      await stable(
        save(borrowed(O.owner), 2, [{ group: "Leads", role: "admin", reach: EVERY }, ...next]),
      ),
    ).toBe("step_up_required");
    expect((await saved())?.revision).toBe(2);
  });

  const KEPT: GroupRole[] = [
    { group: "Staff", role: "viewer", reach: EVERY },
    { group: "Heads", role: "admin", reach: EVERY },
  ];

  it("the same admin mapping saved again (a new label, same provider) asks nothing", async () => {
    const out = await save(borrowed(O.owner), 2, KEPT, "Directory (renamed)", {});
    expect(out.revision).toBe(3);
    expect((await lastSave())?.privileged).toBe(0);
  });

  it("a borrowed session can't swap the provider behind the admin mapping; nothing is written (B1)", async () => {
    const swaps: Provider[] = [
      { issuer: "https://attacker.example.com" },
      { clientSecret: "attacker-secret" },
      { attributeMap: { groups: "roles" } },
    ];
    for (const provider of swaps)
      expect(
        await stable(save(borrowed(O.owner), 3, KEPT, "Directory (renamed)", provider)),
      ).toMatch(/^step_up_/);
    const c = await saved();
    expect(c?.revision).toBe(3);
    expect(c?.oidc?.issuer).toBe(ISSUER);
    expect(c?.attributeMap.groups).toBe("groups");
  });

  it("applying the saved admin mapping at sign-in is not a step-up event", async () => {
    await identity.organizationSsoDomain(
      { id: O.id, action: "add", domain },
      { authData: O.owner },
    );
    const conn = (await db.queryRow<{ id: string }>`
      SELECT id FROM sso_connections WHERE realm_id = ${O.id}`)!;
    const tok = (await db.queryRow<{ t: string }>`
      SELECT verification_token AS t FROM sso_domains WHERE connection_id = ${conn.id}`)!.t;
    await verifyDomain({ kind: "organization", id: O.id }, domain, O.userId, async (n) =>
      n === `_academorix-sso.${domain}` ? [`academorix-sso=${tok}`] : [],
    );
    const row = (await db.queryRow`SELECT * FROM sso_connections WHERE id = ${conn.id}`) as never;
    const claims = {
      subject: `head-${testSlug("h")}`,
      email: `head@${domain}`,
      name: "Hala Head",
      groups: ["Heads"],
      mfa: false,
    };
    expect(await recordTest(row, claims, null)).toBe(true);
    const out = await settleClaims(row, claims);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect((await tenancy.organizationRoleOf({ accountId: O.id, userId: out.userId })).role).toBe(
      "admin",
    );
  });
});
