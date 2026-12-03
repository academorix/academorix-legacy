/**
 * @file owner-rank-flow.test.ts
 * @description Encore suite for ACA-2894 (CTO ruling 30 Nov). Written for ci-box; not run on box 1
 * (no Encore suites there; owner law FIG-88: ship first, test behind). It drives the real endpoints
 * with real grants, with `iam.ownerRank` at its development and staging default (on):
 *
 *   admin → owner refused (the role, the owner-only permission, at the root and at a branch) and
 *   nothing written · owner → owner allowed · a support session acting for an owner refused ·
 *   a freshly self-made owner (made by the nominating owner after the refusal) is refused as the
 *   confirmer with its own code, while an owner from elsewhere confirms · the drawer says the
 *   self-made owner can't confirm · a time-boxed admin or medical grant never gets more time
 *   (`iam_grant_more_time_refused`, plain words, nothing written) and revoke-and-regrant still
 *   works · tenant isolation: an owner of academy B can neither give owner rank in A nor confirm
 *   A's request.
 *
 * Purpose: prove owner-rank.ts, the self-made owner rule (dsl-nominations-rules.ts,
 * dsl-confirmations.ts) and the plain extension refusal (endpoints.ts) end to end.
 * Boundary: test-only; provisions its own academies and members, never touches real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: Linear ACA-2894; skill security-tenancy-isolation-test.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { ActingFor, AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import { recordSafeguardingTraining } from "../actions/dsl-testing";
import { getOrm } from "../../../database/orm";

/** A real member of the academy, with no role yet. */
async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}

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

/** A member holding `roles` on the root, given by `giver` (the academy's owner by default). */
async function staff(A: Academy, roles: string[], giver: AuthData = A.owner): Promise<Person> {
  const userId = await member(A.tenantId);
  for (const role of roles)
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
      { authData: giver },
    );
  await recordSafeguardingTraining(A.owner, userId);
  return {
    userId,
    // Server-built and named (a fixed label): the step-up rule reads it as the server's own
    // AuthData, so an owner here gives admin or owner as before the "Confirm it's you" acts
    // (ACA-3565 privilegedRole, ownershipTransfer). Unnamed, a member's id reads as delegated.
    auth: authAs({
      tenantID: A.tenantId,
      userID: userId,
      name: "Test staff",
      grants: roles.map((r) => grant(r, A.rootPath)),
    }),
  };
}

const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

const underSupport = (a: AuthData): AuthData => {
  const actingFor: ActingFor = {
    operatorUserID: newPublicId("user"),
    // Well-formed ids: the Support Service records every request in a session before it runs
    // (spec 046, 4.5) and refuses ids that aren't its own kind, so "sag_test" / "ims_test" were
    // answered `unavailable` (nothing served unrecorded) before the endpoint's own rule.
    grantID: newPublicId("supportGrant"),
    grantScope: "academy",
    sessionID: newPublicId("impersonationSession"),
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  return { ...a, actingFor };
};

/** Whether `userId` holds the owner role in force (the server's own resolve). */
async function holdsOwner(tenantId: string, userId: string): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return r.grants.some((g) => g.role === "owner");
}

/** A grant written straight to the table with an end (one a giver here can't give). */
async function seedTimeBoxed(A: Academy, userId: string, role: string, end: Date): Promise<string> {
  const id = newPublicId("grant");
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, permission,
                           conditions, starts_at, expires_at, note, created_by, created_at,
                           updated_at, revoked_at, revoked_by)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, ?, NULL, '{}', NULL,
               ?::timestamptz, 'test: time-boxed grant', NULL, now(), now(), NULL, NULL)`,
      [
        fromPublicId("grant", id),
        fromPublicId("tenant", A.tenantId),
        fromPublicId("scope", A.rootScopeId),
        A.rootPath,
        fromPublicId("user", userId),
        role,
        end.toISOString(),
      ],
    ),
  );
  return id;
}

describe("owner rank (ACA-2894)", () => {
  let A: Academy;
  let B: Academy;
  let owner1: Person;
  let owner2: Person;
  let admin: Person;

  beforeAll(async () => {
    A = await provision("ownra");
    B = await provision("ownrb");
    owner1 = await staff(A, ["owner"]);
    owner2 = await staff(A, ["owner"]);
    admin = await staff(A, ["admin"]);
  });

  describe("only an owner gives owner rank", () => {
    it("admin → owner refused at the root and at a branch; nothing is written", async () => {
      const target = await member(A.tenantId);
      const team = await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "team", parentId: A.rootScopeId, name: "U14" },
        { authData: A.owner },
      );
      for (const scopeId of [A.rootScopeId, team.id]) {
        const e = await iam
          .createGrant(
            { idempotencyKey: idem(), subjectUserId: target, role: "owner", scopeId },
            { authData: admin.auth },
          )
          .catch((x: unknown) => x);
        expect(refusalCode(e)).toBe("iam_owner_change_needs_owner");
      }
      // The admin can't make themself an owner either.
      const self = await iam
        .createGrant(
          {
            idempotencyKey: idem(),
            subjectUserId: admin.userId,
            role: "owner",
            scopeId: A.rootScopeId,
          },
          { authData: admin.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(self)).toBe("iam_owner_change_needs_owner");
      expect(await holdsOwner(A.tenantId, target)).toBe(false);
      expect(await holdsOwner(A.tenantId, admin.userId)).toBe(false);
    });

    it("admin → an owner-only permission refused", async () => {
      const target = await member(A.tenantId);
      // The transfer permission is never a grant of its own (ACA-2774, 60d641ca17), so it answers
      // iam_owner_by_transfer_only for anyone; the other owner-rank permission needs an owner.
      const refusals: [string, string][] = [
        ["settings.ownership.transfer", "iam_owner_by_transfer_only"],
        ["settings.billing.manage", "iam_owner_change_needs_owner"],
      ];
      for (const [permission, code] of refusals) {
        const e = await iam
          .createGrant(
            { idempotencyKey: idem(), subjectUserId: target, permission, scopeId: A.rootScopeId },
            { authData: admin.auth },
          )
          .catch((x: unknown) => x);
        expect(refusalCode(e), permission).toBe(code);
      }
      const r = await iam.resolve({ userID: target, tenantID: A.tenantId });
      expect(r.grants).toEqual([]);
    });

    it("owner → owner allowed", async () => {
      const target = await member(A.tenantId);
      const g = await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: target, role: "owner", scopeId: A.rootScopeId },
        { authData: owner1.auth },
      );
      expect(g.role).toBe("owner");
      expect(await holdsOwner(A.tenantId, target)).toBe(true);
    });

    it("an owner acting under a support session is refused", async () => {
      const target = await member(A.tenantId);
      const e = await iam
        .createGrant(
          { idempotencyKey: idem(), subjectUserId: target, role: "owner", scopeId: A.rootScopeId },
          { authData: underSupport(owner1.auth) },
        )
        .then(
          () => null,
          (x: unknown) => x,
        );
      expect(e).not.toBeNull();
      expect(["iam_owner_change_needs_owner", "missing_permission"]).toContain(refusalCode(e));
      expect(await holdsOwner(A.tenantId, target)).toBe(false);
    });

    it("an admin still gives every other role", async () => {
      const target = await member(A.tenantId);
      const g = await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: target, role: "coach", scopeId: A.rootScopeId },
        { authData: admin.auth },
      );
      expect(g.role).toBe("coach");
    });
  });

  describe("a freshly self-made owner can't be the 90-day confirmer", () => {
    it("refused with its own code; an owner from elsewhere confirms", async () => {
      const subject = await staff(A, ["admin"]);
      const coach = await staff(A, ["coach"]);
      // The subject asked someone lately (so a dsl grant to them needs another owner).
      const asked = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: subject.auth },
      );
      await iam.declineSafeguardingLead(
        { idempotencyKey: idem(), nominationId: asked.id },
        { authData: coach.auth },
      );
      // owner1 asks the subject; the acceptance is held back for a confirmation.
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: subject.userId },
        { authData: owner1.auth },
      );
      const refused = await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(subject.auth) },
        )
        .catch((e: unknown) => e);
      expect(refusalCode(refused)).toBe("iam_dsl_confirm_required");
      // owner1 (the nominating owner) now makes an accomplice an owner: allowed as a grant...
      const accomplice = await staff(A, ["owner"], owner1.auth);
      const s = await iam.safeguardingLead({ authData: owner2.auth });
      const waiting = s.confirmations.find((c) => c.nominationId === n.id);
      expect(waiting?.status).toBe("requested");
      // ...but the accomplice is not a different owner: the drawer says so, and the confirm refuses.
      const asAccomplice = await iam.safeguardingLead({ authData: accomplice.auth });
      expect(asAccomplice.confirmations.find((c) => c.id === waiting?.id)?.canConfirm).toBe(false);
      const e = await iam
        .confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
          { authData: accomplice.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_confirmer_self_made");
      // An owner made by someone outside the grant confirms; the subject then accepts.
      const ok = await iam.confirmSafeguardingLeadGrant(
        { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
        { authData: owner2.auth },
      );
      expect(ok.status).toBe("confirmed");
      const done = await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(subject.auth) },
      );
      expect(done.status).toBe("accepted");
    });
  });

  describe("a time-boxed admin or medical grant never gets more time", () => {
    it("PATCH a later end: plain catalogue refusal, nothing written; revoke and regrant works", async () => {
      const person = await member(A.tenantId);
      const end = new Date(Date.now() + 7 * 86_400_000);
      const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
      const adminGrant = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: person,
          role: "admin",
          scopeId: A.rootScopeId,
          expiresAt: end.toISOString(),
        },
        { authData: owner1.auth },
      );
      const medicalGrant = await seedTimeBoxed(A, person, "medical", end);
      for (const id of [adminGrant.id, medicalGrant]) {
        const e = await iam
          .updateGrant({ idempotencyKey: idem(), id, expiresAt: later }, { authData: owner1.auth })
          .catch((x: unknown) => x);
        expect(refusalCode(e)).toBe("iam_grant_more_time_refused");
        expect(String((e as Error).message)).not.toContain("community.publish_external");
        const g = await iam.getGrant({ id }, { authData: owner1.auth });
        expect(new Date(g.expiresAt ?? 0).getTime()).toBe(end.getTime());
      }
      // Revoke and give again with the new end date.
      await iam.revokeGrant({ id: adminGrant.id }, { authData: owner1.auth });
      const again = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: person,
          role: "admin",
          scopeId: A.rootScopeId,
          expiresAt: later,
        },
        { authData: owner1.auth },
      );
      expect(again.expiresAt).toBe(later);
    });
  });

  describe("tenant isolation", () => {
    it("an owner of B can't give owner rank in A, nor confirm A's request", async () => {
      const ownerB = await staff(B, ["owner"]);
      const target = await member(A.tenantId);
      const e = await iam
        .createGrant(
          { idempotencyKey: idem(), subjectUserId: target, role: "owner", scopeId: A.rootScopeId },
          { authData: ownerB.auth },
        )
        .then(
          () => null,
          (x: unknown) => x,
        );
      // Refused (A's node is not B's: not found), whatever the code; nothing written in A.
      expect(e).not.toBeNull();
      expect(await holdsOwner(A.tenantId, target)).toBe(false);
      // A's open confirmations never show in B, and a confirm across academies is not found.
      const sA = await iam.safeguardingLead({ authData: owner2.auth });
      const sB = await iam.safeguardingLead({ authData: ownerB.auth });
      for (const c of sA.confirmations) {
        expect(sB.confirmations.map((x) => x.id)).not.toContain(c.id);
        const x = await iam
          .confirmSafeguardingLeadGrant(
            { idempotencyKey: idem(), confirmationId: c.id },
            { authData: ownerB.auth },
          )
          .catch((y: unknown) => y);
        expect(refusalCode(x)).toBe("iam_dsl_confirmation_not_found");
      }
      // The owner grants B's self-made rule reads are B's own (RLS): A's owners are not there.
      const bOwners = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.execute<{ subject: string }[]>(
          `SELECT subject_user_id::text AS subject FROM grants WHERE role = 'owner'`,
        ),
      );
      const aIds = [owner1.userId, owner2.userId].map((u) => fromPublicId("user", u));
      for (const r of bOwners) expect(aIds).not.toContain(r.subject);
    });
  });
});
