/**
 * @file org-admin-step-up.test.ts
 * @description Encore suite for ACA-3565 (CTO 3 Dec catalogue change, fix round 1 of the
 * a2-money-baseline lane). Written for the test box; not run on the build boxes (owner law FIG-88:
 * ship first, test behind). Giving an organization's admin role (an invite by email, or a role
 * change) makes the person an academy admin on the root of every academy in reach, so it is the
 * always-asked `privilegedRole` act, whatever the academy's "Changing a role" row says. With the
 * platform flag `security.stepUpPolicy` at its development default (on), a BORROWED
 * organization-owner session (the owner's own sign-in, no fresh confirmation) is refused, and
 * nothing is written, when it adds an admin or makes a viewer an admin, with the row off AND on
 * (and outside any academy). A viewer add is not asked; server-built AuthData still adds an admin.
 * The founder comes from `identity.createUser` with no authenticator or passkey, and the act is
 * strong, so each refusal is `step_up_authenticator_required` ("turn one on"), as development's
 * org-ownership-transfer suite expects for such a member; one with a factor gets `step_up_required`.
 * Purpose: prove addOrganizationMember / updateOrganizationMember (organizations.action.ts) end to end.
 * Boundary: test-only; provisions its own organization, academies and people.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565.
 */
import { DEFAULT_STEP_UP_POLICY, STEP_UP_POLICY_SETTING_KEY } from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, outcomeOf, testSlug } from "../../../../../service-kit/testing";
import { ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

async function person(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${label} Saleh`,
    password: null,
    givenName: label,
    familyName: "Saleh",
    verified: true,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: `${label} Saleh` }),
  };
}

const academy = (slug: string) => ({
  idempotencyKey: idem(),
  name: `Academy ${slug}`,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

/** The caller's own signed-in session, borrowed: a session, and no fresh confirmation. */
const borrowed = (a: AuthData): AuthData => ({
  ...a,
  method: "session_cookie",
  sessionRef: `sr_${newPublicId("event")}`,
  secondFactor: null,
  secondFactorAt: null,
});

/** The same caller with a passkey proved a minute ago (what the policy row's own write asks). */
const withPasskey = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "passkey",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

const memberCount = async (accountId: string) =>
  Number(
    (
      await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: string }[]>(
          `SELECT COUNT(*)::text AS n FROM account_members WHERE account_id = ?::uuid`,
          [fromPublicId("account", accountId)],
        ),
      )
    )[0]?.n ?? "0",
  );

const roleOf = async (accountId: string, userId: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ role: string }[]>(
        `SELECT role FROM account_members WHERE account_id = ?::uuid AND user_id = ?`,
        [fromPublicId("account", accountId), userId],
      ),
    )
  )[0]?.role ?? null;

describe("giving organization admin is always asked (ACA-3565, CTO 3 Dec)", () => {
  let founder: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  /** The founder's AuthData inside each academy: the row off in the first, on in the second. */
  let rowOff: AuthData;
  let rowOn: AuthData;

  /** The founder as owner of academy `tenantId` (its root scope), as the authHandler builds it. */
  async function ownerIn(tenantId: string): Promise<AuthData> {
    const root = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { parentId: null }),
    );
    return authAs({
      tenantID: tenantId,
      userID: founder.userId,
      name: "founder Saleh",
      grants: [grant("owner", String(root.path))],
    });
  }

  async function setRoleRow(owner: AuthData, on: boolean) {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: STEP_UP_POLICY_SETTING_KEY,
        value: { ...DEFAULT_STEP_UP_POLICY, roleChange: { on, minutes: 5 } },
      },
      { authData: withPasskey(owner) },
    );
  }

  beforeAll(async () => {
    founder = await person("suorg-founder");
    const first = await tenancy.createAcademy(academy(`suorg-a-${testSlug("a")}`), {
      authData: founder.auth,
    });
    const orgs = await tenancy.myOrganizations({ authData: founder.auth });
    const org = orgs.organizations.find((o) => o.academies.some((x) => x.id === first.tenantId));
    orgId = org ? org.id : "";
    const second = await tenancy.createOrganizationAcademy(
      { ...academy(`suorg-b-${testSlug("b")}`), id: orgId },
      { authData: founder.auth },
    );
    rowOff = await ownerIn(first.tenantId);
    rowOn = await ownerIn(second.tenantId);
    await setRoleRow(rowOff, false);
    await setRoleRow(rowOn, true);
  });

  it("a borrowed owner session can't add its own address as admin, row off or on; nothing is written", async () => {
    const callers: Record<string, AuthData> = {
      "row off": borrowed(rowOff),
      "row on": borrowed(rowOn),
      "outside any academy": borrowed(founder.auth),
    };
    for (const [who, authData] of Object.entries(callers)) {
      const before = await memberCount(orgId);
      const email = `${testSlug("suorg-mine")}@example.test`;
      expect(
        await outcomeOf(
          tenancy.addOrganizationMember(
            {
              idempotencyKey: idem(),
              id: orgId,
              email,
              name: "Mine Saleh",
              role: "admin",
              academyIds: null,
            },
            { authData },
          ),
        ),
        who,
      ).toBe("step_up_authenticator_required");
      expect(await memberCount(orgId), who).toBe(before);
    }
  });

  it("a borrowed owner session can't make a viewer an admin, row off or on; the role stays viewer", async () => {
    const viewer = await person("suorg-viewer");
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: viewer.email,
        name: "viewer Saleh",
        role: "viewer",
        academyIds: null,
      },
      { authData: founder.auth },
    );
    for (const [who, authData] of Object.entries({
      "row off": borrowed(rowOff),
      "row on": borrowed(rowOn),
    })) {
      expect(
        await outcomeOf(
          tenancy.updateOrganizationMember(
            { idempotencyKey: idem(), id: orgId, userId: viewer.userId, role: "admin" },
            { authData },
          ),
        ),
        who,
      ).toBe("step_up_authenticator_required");
      expect(await roleOf(orgId, viewer.userId), who).toBe("viewer");
    }
  });

  it("a viewer add is not asked, row on (no role row covers organization viewers)", async () => {
    const p = await person("suorg-plain");
    expect(
      await outcomeOf(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email: p.email,
            name: "plain Saleh",
            role: "viewer",
            academyIds: null,
          },
          { authData: borrowed(rowOn) },
        ),
      ),
    ).toBe("ok");
    expect(await roleOf(orgId, p.userId)).toBe("viewer");
  });

  it("server-built AuthData still adds an admin (no person to confirm, as before)", async () => {
    const p = await person("suorg-admin");
    expect(
      await outcomeOf(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email: p.email,
            name: "admin Saleh",
            role: "admin",
            academyIds: null,
          },
          { authData: founder.auth },
        ),
      ),
    ).toBe("ok");
    expect(await roleOf(orgId, p.userId)).toBe("admin");
  });
});
