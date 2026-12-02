/**
 * @file dsl-hardening.test.ts
 * @description Encore suite for the safeguarding-lead hardening (ACA-2885). Written for ci-box; not
 * run on box 1 (no Encore suites there). It drives the real endpoints with real grants:
 *
 *   the 90-day confirmation through an acceptance (the same owner who asked is refused, a different
 *   owner passes, the confirmation is spent once) and through createGrant (refused, confirmed by
 *   another owner, given, a replay returns the grant) · an ordinary rota addition is not affected ·
 *   the three-admin chain through a direct grant is refused · support sessions refused on cancel,
 *   decline, accept and confirm · the expiry sweep closes and tells the person who asked, once
 *   (idempotent), including a request closed lazily · candidates exclude a removed member whose
 *   grant is still in force · notices reach academy-wide owners and admins, never a branch admin ·
 *   tenant isolation (read, confirm across academies; RLS fail-closed on the new table) · B1: a
 *   condition never gets dsl past who may give it, the round trip or the 90-day rule, PATCH never
 *   drops a condition to widen a dsl or owner grant, and a conditioned owner can't confirm · B2:
 *   PATCH never gives a dsl grant more time (an ended one brought back, a time-boxed one moved
 *   later or made open), whether a non-lead admin (on someone else's grant or their own) or an
 *   owner asks; nothing is written, ending it sooner still works, and an ordinary grant can still
 *   be given more time.
 *
 * Purpose: prove dsl-confirmations.ts, dsl-nomination-sweep.ts and the ACA-2885 changes in
 * dsl-nominations.ts and endpoints.ts keep every rule end to end.
 * Boundary: test-only; provisions its own academies and members, never touches real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * ACA-2886: every staff member here has in-date safeguarding training recorded first (the
 * training filter); the filter itself is dsl-drawer.test.ts.
 * Governing contract: Linear ACA-2885 (CTO ruling 30 Nov); skill security-tenancy-isolation-test.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import type { ActingFor, AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import { sweepAcademy } from "../actions/dsl-nomination-sweep";
import { academyNoticeRecipients, academyOwners } from "../actions/dsl-store";
import { newAccount, newMember, recordSafeguardingTraining } from "../actions/dsl-testing";
import { getOrm } from "../../../database/orm";

/** A real member of the academy (an identity account and an active membership), no role yet. */
const member = newMember;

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

/** A member holding `roles` on the root through real grants (the server's own reads see them). */
async function staff(A: Academy, ...roles: string[]): Promise<Person> {
  const userId = await member(A.tenantId);
  for (const role of roles)
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
      { authData: A.owner },
    );
  // ACA-2886: only staff with in-date safeguarding training may be asked or accept.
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

/** The same member inside a support session. */
const underSupport = (a: AuthData): AuthData => {
  const actingFor: ActingFor = {
    operatorUserID: newPublicId("user"),
    operatorName: "Operator",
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

async function holdsDsl(tenantId: string, userId: string): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return r.grants.some((g) => g.role === "dsl");
}

/**
 * A grant written straight to the table, as one given before ACA-2885 B1 was closed (a conditioned
 * restricted role got past createGrant then), or one with an end already set or already passed
 * (B2). Returns its public id.
 */
async function seedGrant(
  A: Academy,
  userId: string,
  role: string,
  conditions: readonly string[],
  expiresAt: Date | null = null,
): Promise<string> {
  const id = newPublicId("grant");
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, permission,
                           conditions, starts_at, expires_at, note, created_by, created_at,
                           updated_at, revoked_at, revoked_by)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, ?, NULL, ?::text[], NULL,
               ?::timestamptz, 'test: seeded grant', NULL, now(), now(), NULL, NULL)`,
      [
        fromPublicId("grant", id),
        fromPublicId("tenant", A.tenantId),
        fromPublicId("scope", A.rootScopeId),
        A.rootPath,
        fromPublicId("user", userId),
        role,
        `{${conditions.join(",")}}`,
        expiresAt ? expiresAt.toISOString() : null,
      ],
    ),
  );
  return id;
}

/** Close whatever offer is open, so the next test starts clean (one open offer per academy). */
async function clearOpen(admin: AuthData): Promise<void> {
  const s = await iam.safeguardingLead({ authData: admin });
  if (s.open)
    await iam.cancelSafeguardingLeadNomination(
      { idempotencyKey: idem(), nominationId: s.open.id },
      { authData: admin },
    );
}

/** Ask, then let the person asked decline: the asker is now a recent nominator. */
async function askAndDecline(asker: Person, asked: Person): Promise<void> {
  const n = await iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: asked.userId },
    { authData: asker.auth },
  );
  await iam.declineSafeguardingLead(
    { idempotencyKey: idem(), nominationId: n.id },
    { authData: asked.auth },
  );
}

/** Push a request's dates back so it ran out a day ago (still `pending` in storage). */
async function runOut(tenantId: string, nominationId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE dsl_nominations SET created_at = now() - interval '8 days',
              expires_at = now() - interval '1 day' WHERE id = ?::uuid`,
      [fromPublicId("dslNomination", nominationId)],
    ),
  );
}

describe("safeguarding lead hardening (ACA-2885)", () => {
  let A: Academy;
  let B: Academy;
  let owner1: Person;
  let owner2: Person;

  beforeAll(async () => {
    A = await provision("dslha");
    B = await provision("dslhb");
    owner1 = await staff(A, "owner");
    owner2 = await staff(A, "owner");
  });

  describe("the 90-day confirmation through an acceptance", () => {
    it("same owner refused, a different owner passes, the confirmation is spent once", async () => {
      const subject = await staff(A, "admin");
      const coach = await staff(A, "coach");
      // The subject asked someone recently.
      await askAndDecline(subject, coach);
      // owner1 asks the subject; the subject accepts and is held back.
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
      expect(await holdsDsl(A.tenantId, subject.userId)).toBe(false);
      // The request waits, still open, and the confirmation shows in the drawer.
      const s1 = await iam.safeguardingLead({ authData: owner2.auth });
      expect(s1.open?.id).toBe(n.id);
      const waiting = s1.confirmations.find((c) => c.nominationId === n.id);
      expect(waiting).toMatchObject({ status: "requested", via: "nomination", canConfirm: true });
      const confirmationId = waiting?.id ?? "";
      // A second refusal reuses the same request rather than adding one.
      await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(subject.auth) },
        )
        .catch(() => null);
      const again = await iam.safeguardingLead({ authData: owner2.auth });
      expect(again.confirmations.filter((c) => c.nominationId === n.id)).toHaveLength(1);
      // The owner who asked can't confirm, nor the subject; the drawer says so for owner1.
      expect(
        (await iam.safeguardingLead({ authData: owner1.auth })).confirmations.find(
          (c) => c.id === confirmationId,
        )?.canConfirm,
      ).toBe(false);
      for (const who of [owner1.auth, subject.auth]) {
        const e = await iam
          .confirmSafeguardingLeadGrant(
            { idempotencyKey: idem(), confirmationId },
            { authData: who },
          )
          .catch((x: unknown) => x);
        expect(refusalCode(e)).toBe("iam_dsl_confirmer_not_allowed");
      }
      // A different owner confirms; the subject accepts; the grant is given once.
      const ok = await iam.confirmSafeguardingLeadGrant(
        { idempotencyKey: idem(), confirmationId },
        { authData: owner2.auth },
      );
      expect(ok.status).toBe("confirmed");
      const done = await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(subject.auth) },
      );
      expect(done.status).toBe("accepted");
      expect(await holdsDsl(A.tenantId, subject.userId)).toBe(true);
      // Spent: it can't be confirmed again.
      const twice = await iam
        .confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId },
          { authData: owner2.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(twice)).toBe("iam_dsl_confirmation_closed");
    });
  });

  describe("the 90-day confirmation through createGrant", () => {
    let lead: Person;

    beforeAll(async () => {
      // A lead who manages access, named the normal way (they never asked anyone).
      const x = await staff(A, "admin");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: x.userId },
        { authData: owner1.auth },
      );
      await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(x.auth) },
      );
      lead = {
        userId: x.userId,
        auth: authAs({
          tenantID: A.tenantId,
          userID: x.userId,
          grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
        }),
      };
    });

    it("an ordinary rota addition (no asking or cancelling) is not affected", async () => {
      const coach = await staff(A, "coach");
      const g = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: coach.userId,
          role: "dsl",
          scopeId: A.rootScopeId,
        },
        { authData: lead.auth },
      );
      expect(g.role).toBe("dsl");
      expect(await holdsDsl(A.tenantId, coach.userId)).toBe(true);
    });

    it("a recent canceller is refused until another owner confirms; a replay returns the grant", async () => {
      const s = await staff(A, "admin");
      const coach = await staff(A, "coach");
      // s asks a coach, then cancels it: a recent nominator and canceller.
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: s.auth },
      );
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: s.auth },
      );
      const key = idem();
      const give = () =>
        iam.createGrant(
          { idempotencyKey: key, subjectUserId: s.userId, role: "dsl", scopeId: A.rootScopeId },
          { authData: lead.auth },
        );
      expect(refusalCode(await give().catch((e: unknown) => e))).toBe("iam_dsl_confirm_required");
      expect(await holdsDsl(A.tenantId, s.userId)).toBe(false);
      const waiting = (await iam.safeguardingLead({ authData: owner1.auth })).confirmations.find(
        (c) => c.subjectUserId === s.userId && c.via === "grant",
      );
      expect(waiting?.status).toBe("requested");
      // The giver (an admin, not an owner) can't confirm their own grant.
      const self = await iam
        .confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
          { authData: lead.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(self)).toBe("iam_dsl_confirmer_not_allowed");
      await iam.confirmSafeguardingLeadGrant(
        { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
        { authData: owner1.auth },
      );
      const g = await give();
      expect(g.role).toBe("dsl");
      expect(await holdsDsl(A.tenantId, s.userId)).toBe(true);
      // The same key replays the grant; nothing is refused or doubled.
      expect((await give()).id).toBe(g.id);
      const r = await iam.resolve({ userID: s.userId, tenantID: A.tenantId });
      expect(r.grants.filter((x) => x.role === "dsl")).toHaveLength(1);
    });

    it("three admins: A asks B, B gives C dsl directly, C can't give it back to A", async () => {
      const a = await staff(A, "admin");
      const b = await staff(A, "admin");
      const c = await staff(A, "admin");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: b.userId },
        { authData: a.auth },
      );
      await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(b.auth) },
      );
      const bLead = authAs({
        tenantID: A.tenantId,
        userID: b.userId,
        grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
      });
      await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: c.userId, role: "dsl", scopeId: A.rootScopeId },
        { authData: bLead },
      );
      const cLead = authAs({
        tenantID: A.tenantId,
        userID: c.userId,
        grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
      });
      const back = await iam
        .createGrant(
          { idempotencyKey: idem(), subjectUserId: a.userId, role: "dsl", scopeId: A.rootScopeId },
          { authData: cLead },
        )
        .catch((e: unknown) => e);
      expect(refusalCode(back)).toBe("iam_dsl_round_trip");
      expect(await holdsDsl(A.tenantId, a.userId)).toBe(false);
    });

    it("the iam rule stays: an admin who is not a lead can't grant dsl", async () => {
      const admin = await staff(A, "admin");
      const coach = await staff(A, "coach");
      await expect(
        iam.createGrant(
          {
            idempotencyKey: idem(),
            subjectUserId: coach.userId,
            role: "dsl",
            scopeId: A.rootScopeId,
          },
          { authData: admin.auth },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });
  });

  it("support sessions: cancel, decline, accept and confirm are refused with their own code", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: owner1.auth },
    );
    const calls = [
      () =>
        iam.cancelSafeguardingLeadNomination(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: underSupport(owner2.auth) },
        ),
      () =>
        iam.declineSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: underSupport(coach.auth) },
        ),
      () =>
        iam.acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: underSupport(fresh(coach.auth)) },
        ),
      () =>
        iam.confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId: newPublicId("dslConfirmation") },
          { authData: underSupport(owner2.auth) },
        ),
    ];
    for (const call of calls)
      expect(refusalCode(await call().catch((e: unknown) => e))).toBe("iam_dsl_support_session");
    // Nothing changed: the request is still open and nobody holds dsl through it.
    expect((await iam.safeguardingLead({ authData: owner1.auth })).open?.id).toBe(n.id);
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    await clearOpen(owner1.auth);
  });

  describe("the expiry sweep", () => {
    it("closes a request that ran out and tells the person who asked, once", async () => {
      const C = await provision("dslhc");
      const asker = await staff(C, "admin");
      const coach = await staff(C, "coach");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: asker.auth },
      );
      await runOut(C.tenantId, n.id);
      const first = await sweepAcademy(C.tenantId, new Date());
      expect(first).toEqual({ closed: 1, noticed: 1 });
      // Idempotent: a second run closes and tells nothing.
      expect(await sweepAcademy(C.tenantId, new Date())).toEqual({ closed: 0, noticed: 0 });
      const [row] = await withTenant(await getOrm(), { tenantID: C.tenantId }, (em) =>
        em.execute<{ status: string; noticed: boolean }[]>(
          `SELECT status, expiry_noticed_at IS NOT NULL AS noticed FROM dsl_nominations
            WHERE id = ?::uuid`,
          [fromPublicId("dslNomination", n.id)],
        ),
      );
      expect(row).toEqual({ status: "expired", noticed: true });
      // It no longer blocks a new request.
      expect((await iam.safeguardingLead({ authData: asker.auth })).open).toBeNull();
    });

    it("a request closed lazily by a write is still noticed by the next sweep", async () => {
      const D = await provision("dslhd");
      const asker = await staff(D, "admin");
      const c1 = await staff(D, "coach");
      const c2 = await staff(D, "coach");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: c1.userId },
        { authData: asker.auth },
      );
      await runOut(D.tenantId, n.id);
      // The next request closes the old one at write time (no notice there).
      await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: c2.userId },
        { authData: asker.auth },
      );
      expect(await sweepAcademy(D.tenantId, new Date())).toEqual({ closed: 0, noticed: 1 });
      expect(await sweepAcademy(D.tenantId, new Date())).toEqual({ closed: 0, noticed: 0 });
    });
  });

  it("candidates: a removed member whose grant is still in force is never listed", async () => {
    // A grant in force for someone who is not (or no longer) a member of the academy.
    const removed = await newAccount();
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, permission,
                             conditions, starts_at, expires_at, note, created_by, created_at,
                             updated_at, revoked_at, revoked_by)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, 'coach', NULL, '{}', NULL, NULL,
                 'test: grant left behind', ?::uuid, now(), now(), NULL, NULL)`,
        [
          fromPublicId("grant", newPublicId("grant")),
          fromPublicId("tenant", A.tenantId),
          fromPublicId("scope", A.rootScopeId),
          A.rootPath,
          fromPublicId("user", removed),
          fromPublicId("user", owner1.userId),
        ],
      ),
    );
    const coach = await staff(A, "coach");
    const ids = (await iam.safeguardingLead({ authData: owner1.auth })).candidates.map(
      (c) => c.userId,
    );
    expect(ids).toContain(coach.userId);
    expect(ids).not.toContain(removed);
    // And asking them is refused as not staff.
    const e = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: removed },
        { authData: owner1.auth },
      )
      .catch((x: unknown) => x);
    expect(refusalCode(e)).toBe("iam_dsl_nominee_not_staff");
  });

  it("notices: academy-wide owners and admins only, never a branch admin", async () => {
    const rootAdmin = await staff(A, "admin");
    const team = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: A.rootScopeId, name: "U12" },
      { authData: A.owner },
    );
    const branchAdmin = await member(A.tenantId);
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: branchAdmin, role: "admin", scopeId: team.id },
      { authData: A.owner },
    );
    const who = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      academyNoticeRecipients(em, A.rootPath, new Date()),
    );
    expect(who).toContain(rootAdmin.userId);
    expect(who).toContain(owner1.userId);
    expect(who).not.toContain(branchAdmin);
  });

  describe("ACA-2885 B1: a condition never gets a restricted grant past the checks", () => {
    /** A lead named the normal way: owner1 asks, they accept (they never asked anyone). */
    async function namedLead(): Promise<Person> {
      const x = await staff(A, "admin");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: x.userId },
        { authData: owner1.auth },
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

    const giveDsl = (by: AuthData, subjectUserId: string, conditions: string[]) =>
      iam.createGrant(
        { idempotencyKey: idem(), subjectUserId, role: "dsl", scopeId: A.rootScopeId, conditions },
        { authData: by },
      );

    it("an admin who is not a lead can't give dsl with a condition either", async () => {
      const admin = await staff(A, "admin");
      const coach = await staff(A, "coach");
      const e = await giveDsl(admin.auth, coach.userId, ["own-records"]).catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_you_cannot_give");
      const r = await iam.resolve({ userID: coach.userId, tenantID: A.tenantId });
      expect(r.grants.some((g) => g.role === "dsl")).toBe(false);
    });

    it("a conditioned dsl grant to a recent canceller still needs another owner's confirmation", async () => {
      const lead = await namedLead();
      const s = await staff(A, "admin");
      const coach = await staff(A, "coach");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: s.auth },
      );
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: s.auth },
      );
      const e = await giveDsl(lead.auth, s.userId, ["own-records"]).catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_confirm_required");
      const r = await iam.resolve({ userID: s.userId, tenantID: A.tenantId });
      expect(r.grants.some((g) => g.role === "dsl")).toBe(false);
    });

    it("a conditioned dsl grant never travels back up the chain", async () => {
      const a = await staff(A, "admin");
      const b = await staff(A, "admin");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: b.userId },
        { authData: a.auth },
      );
      await iam.acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(b.auth) },
      );
      const bLead = authAs({
        tenantID: A.tenantId,
        userID: b.userId,
        grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
      });
      const back = await giveDsl(bLead, a.userId, ["own-records"]).catch((x: unknown) => x);
      expect(refusalCode(back)).toBe("iam_dsl_round_trip");
    });

    it("PATCH can't drop the condition of a conditioned dsl grant; ordinary changes still work", async () => {
      const coach = await staff(A, "coach");
      const id = await seedGrant(A, coach.userId, "dsl", ["own-records"]);
      const e = await iam
        .updateGrant({ idempotencyKey: idem(), id, conditions: [] }, { authData: A.owner })
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_you_cannot_give");
      // Nothing was written: the condition is still there.
      expect((await iam.getGrant({ id }, { authData: A.owner })).conditions).toEqual([
        "own-records",
      ]);
      // Narrowing, or changing a grant that confers nothing restricted, is unaffected.
      const coachGrant = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: coach.userId,
          role: "coach",
          scopeId: A.rootScopeId,
          conditions: ["own-teams"],
        },
        { authData: A.owner },
      );
      const widened = await iam.updateGrant(
        { idempotencyKey: idem(), id: coachGrant.id, conditions: [] },
        { authData: A.owner },
      );
      expect(widened.conditions).toEqual([]);
    });

    it("PATCH can't drop the condition of a conditioned owner grant", async () => {
      const someone = await member(A.tenantId);
      const id = await seedGrant(A, someone, "owner", ["own-records"]);
      const e = await iam
        .updateGrant({ idempotencyKey: idem(), id, conditions: [] }, { authData: A.owner })
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_you_cannot_give");
    });

    it("a conditioned owner grant is not an academy-wide owner: it can't confirm a dsl grant", async () => {
      const accomplice = await member(A.tenantId);
      await seedGrant(A, accomplice, "owner", ["own-records"]);
      const owners = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        academyOwners(em, A.rootPath, new Date()),
      );
      expect(owners.has(accomplice)).toBe(false);
      expect(owners.has(owner1.userId)).toBe(true);
      const notified = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        academyNoticeRecipients(em, A.rootPath, new Date()),
      );
      expect(notified).not.toContain(accomplice);
      // The 90-day rule: a recent asker is held back; the conditioned "owner" can't confirm it,
      // even with an owner grant in the session.
      const subject = await staff(A, "admin");
      const coach = await staff(A, "coach");
      await askAndDecline(subject, coach);
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: subject.userId },
        { authData: owner1.auth },
      );
      await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(subject.auth) },
        )
        .catch(() => null);
      const waiting = (await iam.safeguardingLead({ authData: owner2.auth })).confirmations.find(
        (c) => c.nominationId === n.id,
      );
      expect(waiting?.status).toBe("requested");
      const asAccomplice = authAs({
        tenantID: A.tenantId,
        userID: accomplice,
        grants: [grant("owner", A.rootPath)],
      });
      const e = await iam
        .confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
          { authData: asAccomplice },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_confirmer_not_allowed");
      expect(await holdsDsl(A.tenantId, subject.userId)).toBe(false);
      await clearOpen(owner1.auth);
    });
  });

  describe("ACA-2885 B2: PATCH never gives a dsl grant more time", () => {
    const DAY = 86_400_000;
    const ended = () => new Date(Date.now() - 30 * DAY);
    const inTen = () => new Date(Date.now() + 10 * DAY);

    // ACA-2894 (CTO ruling 30 Nov): the same B2 check now refuses in plain catalogue words with
    // its own code, `iam_grant_more_time_refused` (endpoints.ts updateGrant), not the raw
    // permission key behind `iam_you_cannot_give`; nothing is written either way.
    /** PATCH a grant's end as `by`: the refusal's code, or null when it went through. */
    const moveEnd = (by: AuthData, id: string, expiresAt: string | null) =>
      iam
        .updateGrant({ idempotencyKey: idem(), id, expiresAt }, { authData: by })
        .then(() => null)
        .catch((x: unknown) => refusalCode(x));

    /** The grant's end as stored now (ms since epoch, or null for no end). */
    const endOf = async (id: string): Promise<number | null> => {
      const g = await iam.getGrant({ id }, { authData: A.owner });
      return g.expiresAt ? new Date(g.expiresAt).getTime() : null;
    };

    it("an ended dsl grant can't be brought back, by a non-lead admin or by an owner", async () => {
      const admin = await staff(A, "admin");
      const coach = await staff(A, "coach");
      const end = ended();
      const id = await seedGrant(A, coach.userId, "dsl", [], end);
      expect(await moveEnd(admin.auth, id, null)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(A.owner, id, null)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(owner1.auth, id, inTen().toISOString())).toBe(
        "iam_grant_more_time_refused",
      );
      // Later, though still in the past, is more time too.
      expect(await moveEnd(A.owner, id, new Date(end.getTime() + DAY).toISOString())).toBe(
        "iam_grant_more_time_refused",
      );
      // Nothing was written: the grant still ended when it did.
      expect(await endOf(id)).toBe(end.getTime());
      expect((await iam.getGrant({ id }, { authData: A.owner })).status).toBe("expired");
    });

    it("an admin can't bring back their own ended dsl grant", async () => {
      const admin = await staff(A, "admin");
      const end = ended();
      const id = await seedGrant(A, admin.userId, "dsl", [], end);
      expect(await moveEnd(admin.auth, id, null)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(admin.auth, id, inTen().toISOString())).toBe(
        "iam_grant_more_time_refused",
      );
      expect(await endOf(id)).toBe(end.getTime());
    });

    it("a time-boxed dsl grant can't be moved later or made open; ending it sooner works", async () => {
      const admin = await staff(A, "admin");
      const coach = await staff(A, "coach");
      const end = inTen();
      const id = await seedGrant(A, coach.userId, "dsl", [], end);
      const later = new Date(end.getTime() + 50 * DAY).toISOString();
      expect(await moveEnd(admin.auth, id, later)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(admin.auth, id, null)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(A.owner, id, later)).toBe("iam_grant_more_time_refused");
      expect(await moveEnd(A.owner, id, null)).toBe("iam_grant_more_time_refused");
      expect(await endOf(id)).toBe(end.getTime());
      // Ending it sooner is allowed, and so is a note change that keeps the end.
      const sooner = new Date(end.getTime() - 5 * DAY);
      expect(await moveEnd(A.owner, id, sooner.toISOString())).toBeNull();
      expect(await endOf(id)).toBe(sooner.getTime());
      const noted = await iam.updateGrant(
        { idempotencyKey: idem(), id, note: "cover while the lead is away" },
        { authData: A.owner },
      );
      expect(noted.note).toBe("cover while the lead is away");
      expect(await endOf(id)).toBe(sooner.getTime());
      // Leave no extra lead behind for the tests after this one.
      await iam.revokeGrant({ id }, { authData: A.owner });
    });

    it("a conditioned dsl grant can't be given more time either", async () => {
      const coach = await staff(A, "coach");
      const end = ended();
      const id = await seedGrant(A, coach.userId, "dsl", ["own-records"], end);
      expect(await moveEnd(A.owner, id, null)).toBe("iam_grant_more_time_refused");
      expect(await endOf(id)).toBe(end.getTime());
    });

    it("an ordinary grant can still be given more time", async () => {
      const coach = await staff(A, "coach");
      const g = await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: coach.userId,
          role: "coach",
          scopeId: A.rootScopeId,
          expiresAt: inTen().toISOString(),
        },
        { authData: A.owner },
      );
      expect(await moveEnd(A.owner, g.id, null)).toBeNull();
      expect(await endOf(g.id)).toBeNull();
    });
  });

  describe("tenant isolation", () => {
    it("academy B never sees or confirms academy A's confirmation", async () => {
      const subject = await staff(A, "admin");
      const coach = await staff(A, "coach");
      await askAndDecline(subject, coach);
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: subject.userId },
        { authData: owner1.auth },
      );
      await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(subject.auth) },
        )
        .catch(() => null);
      const waiting = (await iam.safeguardingLead({ authData: owner2.auth })).confirmations.find(
        (c) => c.nominationId === n.id,
      );
      expect(waiting).toBeDefined();
      const ownerB = await staff(B, "owner");
      // List / read: B's drawer shows none of A's confirmations.
      const sB = await iam.safeguardingLead({ authData: ownerB.auth });
      expect(sB.confirmations.map((c) => c.id)).not.toContain(waiting?.id);
      // Update (confirm): not found.
      const e = await iam
        .confirmSafeguardingLeadGrant(
          { idempotencyKey: idem(), confirmationId: waiting?.id ?? "" },
          { authData: ownerB.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_confirmation_not_found");
      // A's request is untouched.
      const still = (await iam.safeguardingLead({ authData: owner2.auth })).confirmations.find(
        (c) => c.id === waiting?.id,
      );
      expect(still?.status).toBe("requested");
      await clearOpen(owner1.auth);
    });

    it("RLS fail-closed: a query without withTenant sees zero confirmation rows", async () => {
      const orm = await getOrm();
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute("SELECT count(*)::int AS n FROM dsl_grant_confirmations");
      expect(rows[0]?.n).toBe(0);
    });
  });
});
