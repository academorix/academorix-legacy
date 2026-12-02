/**
 * @file dsl-grant-conditions.test.ts
 * @description Encore suite for ACA-2910 (from the ACA-2885 b3 adversarial verify). Written for
 * ci-box; not run on box 1 (no Encore suites there). It drives the real endpoints with real grants:
 *
 *   a non-holder (an owner, a non-lead admin) can't swap the condition of a restricted `dsl` grant
 *   (own-records to own-teams): `iam_you_cannot_give`, nothing written · a lead can't widen it
 *   either (a swap or a removal), but may narrow it (add a condition) · an ordinary grant's
 *   conditions still change · a conditioned `dsl` grant is not the safeguarding lead: it is not
 *   counted in the drawer's holders, its holder is still offered and may be asked (never "already a
 *   lead"), and their acceptance gives the academy-wide, unconditioned grant · tenant isolation:
 *   academy B can't read or change academy A's `dsl` grant, B's drawer never counts A's lead, and a
 *   query without `withTenant` sees no grant row (RLS fail-closed).
 *
 * Purpose: prove the ACA-2910 changes in endpoints.ts (`updateGrant`), dsl-store.ts (`dslHolders`)
 * and dsl-nominations.ts (`holdsDslRole` with the academy root) end to end.
 * Boundary: test-only; provisions its own academies and members, never touches real data. Tenant
 * and member come from each caller's AuthData; no request carries a tenant id.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: Linear ACA-2910 (parent ACA-2885); skills security-iam-model and
 * security-tenancy-isolation-test.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import { newMember, recordSafeguardingTraining } from "../actions/dsl-testing";
import { getOrm } from "../../../database/orm";

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

type Academy = Awaited<ReturnType<typeof provision>>;
type Person = { userId: string; auth: AuthData };

/** A member holding `roles` on the root through real grants, with in-date safeguarding training. */
async function staff(A: Academy, ...roles: string[]): Promise<Person> {
  const userId = await newMember(A.tenantId);
  for (const role of roles)
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
      { authData: A.owner },
    );
  await recordSafeguardingTraining(A.owner, userId);
  return {
    userId,
    auth: authAs({
      tenantID: A.tenantId,
      userID: userId,
      grants: roles.map((r) => grant(r, A.rootPath)),
    }),
  };
}

/** The same member having proved a second factor a minute ago (lib/step-up.ts). */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/**
 * A `dsl` grant on the root written straight to the table with `conditions`, as one given before
 * ACA-2885 B1 was closed (a conditioned restricted role got past createGrant then). Returns its id.
 */
async function seedDsl(A: Academy, userId: string, conditions: readonly string[]): Promise<string> {
  const id = newPublicId("grant");
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, permission,
                           conditions, starts_at, expires_at, note, created_by, created_at,
                           updated_at, revoked_at, revoked_by)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, 'dsl', NULL, ?::text[], NULL, NULL,
               'test: seeded grant', NULL, now(), now(), NULL, NULL)`,
      [
        fromPublicId("grant", id),
        fromPublicId("tenant", A.tenantId),
        fromPublicId("scope", A.rootScopeId),
        A.rootPath,
        fromPublicId("user", userId),
        `{${conditions.join(",")}}`,
      ],
    ),
  );
  return id;
}

/** A lead named the normal way: `by` asks an admin, the admin accepts. */
async function namedLead(A: Academy, by: Person): Promise<Person> {
  const x = await staff(A, "admin");
  const n = await iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: x.userId },
    { authData: by.auth },
  );
  await iam.acceptSafeguardingLead(
    { idempotencyKey: idem(), nominationId: n.id },
    { authData: fresh(x.auth) },
  );
  return {
    userId: x.userId,
    auth: authAs({
      tenantID: A.tenantId,
      userID: x.userId,
      grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
    }),
  };
}

const setConditions = (by: AuthData, id: string, conditions: string[]) =>
  iam.updateGrant({ idempotencyKey: idem(), id, conditions }, { authData: by });

describe("ACA-2910: dsl grant conditions and holders", () => {
  let A: Academy;
  let B: Academy;
  let ownerA: Person;
  let lead: Person;

  beforeAll(async () => {
    A = await provision("dslca");
    B = await provision("dslcb");
    ownerA = await staff(A, "owner");
    lead = await namedLead(A, ownerA);
  });

  describe("changing a restricted grant's conditions", () => {
    it("an owner who doesn't hold the case read can't swap own-records for own-teams", async () => {
      const coach = await staff(A, "coach");
      const id = await seedDsl(A, coach.userId, ["own-records"]);
      const e = await setConditions(ownerA.auth, id, ["own-teams"]).catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_you_cannot_give");
      // Nothing was written.
      expect((await iam.getGrant({ id }, { authData: A.owner })).conditions).toEqual([
        "own-records",
      ]);
    });

    it("a non-lead admin can't swap, add or drop it either", async () => {
      const admin = await staff(A, "admin");
      const coach = await staff(A, "coach");
      const id = await seedDsl(A, coach.userId, ["own-records"]);
      for (const next of [["own-teams"], ["own-records", "own-teams"], []]) {
        const e = await setConditions(admin.auth, id, next).catch((x: unknown) => x);
        expect(refusalCode(e), next.join(",")).toBe("iam_you_cannot_give");
      }
      expect((await iam.getGrant({ id }, { authData: A.owner })).conditions).toEqual([
        "own-records",
      ]);
    });

    it("a lead can't widen it (a swap or a removal), but may narrow it", async () => {
      const coach = await staff(A, "coach");
      const id = await seedDsl(A, coach.userId, ["own-records"]);
      const swap = await setConditions(lead.auth, id, ["own-teams"]).catch((x: unknown) => x);
      expect(refusalCode(swap)).toBe("iam_you_cannot_give");
      const drop = await setConditions(lead.auth, id, []).catch((x: unknown) => x);
      expect(refusalCode(drop)).toBe("iam_you_cannot_give");
      expect((await iam.getGrant({ id }, { authData: A.owner })).conditions).toEqual([
        "own-records",
      ]);
      // Narrowing (adding a condition) is allowed to someone who could give it.
      const narrowed = await setConditions(lead.auth, id, ["own-records", "own-teams"]);
      expect([...narrowed.conditions].sort()).toEqual(["own-records", "own-teams"]);
    });

    it("an ordinary grant's conditions still change, and the same list is no change", async () => {
      const coach = await staff(A, "coach");
      const g = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: coach.userId,
          role: "coach",
          scopeId: A.rootScopeId,
          conditions: ["own-teams"],
        },
        { authData: A.owner },
      );
      expect((await setConditions(A.owner, g.id, [])).conditions).toEqual([]);
      // A dsl grant re-sent with the conditions it has is not refused (nothing changes).
      const id = await seedDsl(A, coach.userId, ["own-records"]);
      expect((await setConditions(ownerA.auth, id, ["own-records"])).conditions).toEqual([
        "own-records",
      ]);
    });
  });

  describe("only an academy-wide, unconditioned dsl grant is the lead", () => {
    it("a conditioned dsl grant is not counted, is offered, may be asked and accepts in full", async () => {
      const H = await provision("dslch");
      const ownerH = await staff(H, "owner");
      const coach = await staff(H, "coach");
      await seedDsl(H, coach.userId, ["own-records"]);
      const before = await iam.safeguardingLead({ authData: ownerH.auth });
      expect(before.holderCount).toBe(0);
      expect(before.current.lead).toBeNull();
      expect(before.candidates.map((c) => c.userId)).toContain(coach.userId);
      // Not "already a lead": the request goes out.
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: ownerH.auth },
      );
      await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(coach.auth) },
      );
      // The acceptance gave the academy-wide, unconditioned grant (not nothing).
      const r = await iam.resolve({ userID: coach.userId, tenantID: H.tenantId });
      expect(
        r.grants.some(
          (g) => g.role === "dsl" && g.scopePath === H.rootPath && g.conditions.length === 0,
        ),
      ).toBe(true);
      const after = await iam.safeguardingLead({ authData: ownerH.auth });
      expect(after.holderCount).toBe(1);
      expect(after.current.lead?.userId).toBe(coach.userId);
    });
  });

  describe("tenant isolation", () => {
    it("academy B can't read or change academy A's dsl grant; A's grant is untouched", async () => {
      const coach = await staff(A, "coach");
      const id = await seedDsl(A, coach.userId, ["own-records"]);
      const ownerB = await staff(B, "owner");
      const read = await iam.getGrant({ id }, { authData: ownerB.auth }).catch((x: unknown) => x);
      expect(refusalCode(read)).toBe("iam_grant_not_found");
      const leadB = authAs({
        tenantID: B.tenantId,
        userID: ownerB.userId,
        grants: [grant("admin", B.rootPath), grant("dsl", B.rootPath)],
      });
      for (const by of [ownerB.auth, leadB]) {
        const e = await setConditions(by, id, ["own-records", "own-teams"]).catch(
          (x: unknown) => x,
        );
        expect(refusalCode(e)).toBe("iam_grant_not_found");
      }
      expect((await iam.getGrant({ id }, { authData: A.owner })).conditions).toEqual([
        "own-records",
      ]);
    });

    it("academy B's drawer never counts academy A's lead", async () => {
      const ownerB = await staff(B, "owner");
      const sB = await iam.safeguardingLead({ authData: ownerB.auth });
      expect(sB.current.lead?.userId).not.toBe(lead.userId);
      expect(sB.candidates.map((c) => c.userId)).not.toContain(lead.userId);
      const sA = await iam.safeguardingLead({ authData: ownerA.auth });
      expect(sA.current.lead?.userId).toBe(lead.userId);
    });

    it("RLS fail-closed: a query without withTenant sees zero grant rows", async () => {
      const orm = await getOrm();
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute("SELECT count(*)::int AS n FROM grants WHERE role = 'dsl'");
      expect(rows[0]?.n).toBe(0);
    });
  });
});
