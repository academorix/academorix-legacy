/**
 * @file dsl-nominations.test.ts
 * @description Encore suite for naming the safeguarding lead (ACA-2881). Written for ci-box; not
 * run on box 1 (no Encore suites there). It drives the real endpoints with real grants:
 *
 *   self refused · round trip refused (accepted, open) · accept gives `dsl` only then · a stale
 *   second factor is refused and changes nothing · expire · cancel (by another admin) · decline ·
 *   nominee not active staff (no staff role, a non-member) refused · already a lead refused ·
 *   one open offer at a time · replays add nothing · the person asking never gains a safeguarding
 *   permission (no case read) · a direct `dsl` grant back up the chain is refused · tenant
 *   isolation (list, read, cancel, accept across academies; RLS fail-closed).
 *
 * Purpose: prove the endpoints in dsl-nominations.ts keep every rule of the issue end to end.
 * Boundary: test-only; provisions its own academies and members, never touches real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * ACA-2886: every staff member here has in-date safeguarding training recorded first (the
 * training filter); the filter itself is dsl-drawer.test.ts.
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov); skill security-tenancy-isolation-test.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { resolvePermissions } from "@academorix/iam";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import type { ActingFor, AuthData } from "../../../../../service-kit/auth-data";
import { toIamGrants } from "../../../../../service-kit/grants";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import { newMember, recordSafeguardingTraining } from "../actions/dsl-testing";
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

/** A member holding `role` on the root through a real grant (so the server's own reads see it). */
async function staff(A: Academy, role: string): Promise<{ userId: string; auth: AuthData }> {
  const userId = await member(A.tenantId);
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
    { authData: A.owner },
  );
  // ACA-2886: only staff with in-date safeguarding training may be asked or accept.
  await recordSafeguardingTraining(A.owner, userId);
  return {
    userId,
    auth: authAs({ tenantID: A.tenantId, userID: userId, grants: [grant(role, A.rootPath)] }),
  };
}

/** The same member having proved a second factor a minute ago (lib/step-up.ts). */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/** The same member whose last second factor is an hour old. */
const stale = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 3_600_000).toISOString(),
});

/** Whether the user holds `dsl` in the academy right now (iam's own resolve path). */
async function holdsDsl(tenantId: string, userId: string): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return r.grants.some((g) => g.role === "dsl");
}

/** Whether the user can read safeguarding cases anywhere in the academy. */
async function readsCases(tenantId: string, userId: string): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return resolvePermissions(toIamGrants({ userID: userId, grants: r.grants }), null).has(
    "safeguarding.cases.read",
  );
}

/** Close whatever offer is open, so the next test starts clean (one open offer per academy). */
async function clearOpen(A: Academy, admin: AuthData): Promise<void> {
  const s = await iam.safeguardingLead({ authData: admin });
  if (s.open)
    await iam.cancelSafeguardingLeadNomination(
      { idempotencyKey: idem(), nominationId: s.open.id },
      { authData: admin },
    );
}

describe("naming the safeguarding lead (ACA-2881)", () => {
  let A: Academy;
  let B: Academy;
  let adminA: { userId: string; auth: AuthData };
  let adminA2: { userId: string; auth: AuthData };

  beforeAll(async () => {
    A = await provision("dsla");
    B = await provision("dslb");
    adminA = await staff(A, "admin");
    adminA2 = await staff(A, "admin");
  });

  it("self is refused, and nothing is stored", async () => {
    await expect(
      iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: adminA.userId },
        { authData: adminA.auth },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const s = await iam.safeguardingLead({ authData: adminA.auth });
    expect(s.open).toBeNull();
  });

  it("accept: nothing changes until the person asked accepts with a fresh factor", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    expect(n.status).toBe("pending");
    expect(new Date(n.expiresAt).getTime() - new Date(n.createdAt).getTime()).toBe(7 * 86_400_000);
    // Open offer: no grant, no lead.
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    // The person asked sees it on their own page.
    const mine = await iam.mySafeguardingLeadOffer({ authData: coach.auth });
    expect(mine.offer).toMatchObject({ id: n.id, status: "pending" });
    // A stale factor is refused and changes nothing.
    const refused = await iam
      .acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: stale(coach.auth) },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(refused)).toBe("step_up_required");
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    // Accepted with a fresh factor: the dsl grant, and the offer is closed.
    const key = idem();
    const done = await iam.acceptSafeguardingLead(
      { idempotencyKey: key, nominationId: n.id },
      { authData: fresh(coach.auth) },
    );
    expect(done.status).toBe("accepted");
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(true);
    // A replay adds nothing.
    const again = await iam.acceptSafeguardingLead(
      { idempotencyKey: key, nominationId: n.id },
      { authData: fresh(coach.auth) },
    );
    expect(again).toEqual(done);
    const r = await iam.resolve({ userID: coach.userId, tenantID: A.tenantId });
    expect(r.grants.filter((g) => g.role === "dsl")).toHaveLength(1);
    // The person who asked never gained a safeguarding permission.
    expect(await readsCases(A.tenantId, adminA.userId)).toBe(false);
  });

  it("the person asking has no case read, before or after asking", async () => {
    const coach = await staff(A, "coach");
    expect(await readsCases(A.tenantId, adminA2.userId)).toBe(false);
    await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA2.auth },
    );
    expect(await readsCases(A.tenantId, adminA2.userId)).toBe(false);
    expect(await holdsDsl(A.tenantId, adminA2.userId)).toBe(false);
    await clearOpen(A, adminA2.auth);
  });

  it("one open offer at a time; a replay of the same request returns the same offer", async () => {
    const c1 = await staff(A, "coach");
    const c2 = await staff(A, "coach");
    const key = idem();
    const first = await iam.nominateSafeguardingLead(
      { idempotencyKey: key, nomineeUserId: c1.userId },
      { authData: adminA.auth },
    );
    const replay = await iam.nominateSafeguardingLead(
      { idempotencyKey: key, nomineeUserId: c1.userId },
      { authData: adminA.auth },
    );
    expect(replay.id).toBe(first.id);
    const other = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: c2.userId },
        { authData: adminA2.auth },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(other)).toBe("iam_dsl_nomination_pending");
    await clearOpen(A, adminA.auth);
  });

  it("round trip: A asks B and B accepts, then B can't ask A (nor give A dsl directly)", async () => {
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
    const back = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: a.userId },
        { authData: b.auth },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(back)).toBe("iam_dsl_round_trip");
    // B now holds dsl and manages access: a direct grant back to A is refused the same way.
    const bLead = authAs({
      tenantID: A.tenantId,
      userID: b.userId,
      grants: [grant("admin", A.rootPath), grant("dsl", A.rootPath)],
    });
    const direct = await iam
      .createGrant(
        { idempotencyKey: idem(), subjectUserId: a.userId, role: "dsl", scopeId: A.rootScopeId },
        { authData: bLead },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(direct)).toBe("iam_dsl_round_trip");
    expect(await holdsDsl(A.tenantId, a.userId)).toBe(false);
  });

  it("round trip while open: A asks B (pending), B can't ask A", async () => {
    const a = await staff(A, "admin");
    const b = await staff(A, "admin");
    await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: b.userId },
      { authData: a.auth },
    );
    const back = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: a.userId },
        { authData: b.auth },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(back)).toBe("iam_dsl_round_trip");
    await clearOpen(A, a.auth);
  });

  it("the iam rule stays: an admin who is not a lead still can't grant dsl through iam", async () => {
    const coach = await staff(A, "coach");
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: coach.userId,
          role: "dsl",
          scopeId: A.rootScopeId,
        },
        { authData: adminA.auth },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("expire: an offer past 7 days can't be accepted and gives nothing", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE dsl_nominations SET created_at = now() - interval '8 days',
                expires_at = now() - interval '1 day' WHERE id = ?::uuid`,
        [fromPublicId("dslNomination", n.id)],
      ),
    );
    const late = await iam
      .acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(coach.auth) },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(late)).toBe("iam_dsl_nomination_expired");
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    // It no longer blocks a new offer.
    const s = await iam.safeguardingLead({ authData: adminA.auth });
    expect(s.open).toBeNull();
  });

  it("cancel: another admin cancels; the person asked then can't accept", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    const c = await iam.cancelSafeguardingLeadNomination(
      { idempotencyKey: idem(), nominationId: n.id },
      { authData: adminA2.auth },
    );
    expect(c.status).toBe("cancelled");
    const after = await iam
      .acceptSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: fresh(coach.auth) },
      )
      .catch((e: unknown) => e);
    expect(refusalCode(after)).toBe("iam_dsl_nomination_closed");
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    // A coach (no access management) can't cancel anything.
    const n2 = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    await expect(
      iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n2.id },
        { authData: coach.auth },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await clearOpen(A, adminA.auth);
  });

  it("decline: nothing is given and a new offer may follow", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    const d = await iam.declineSafeguardingLead(
      { idempotencyKey: idem(), nominationId: n.id },
      { authData: coach.auth },
    );
    expect(d.status).toBe("declined");
    expect(await holdsDsl(A.tenantId, coach.userId)).toBe(false);
    const s = await iam.safeguardingLead({ authData: adminA.auth });
    expect(s.open).toBeNull();
  });

  it("only the person asked can answer: anyone else is not found", async () => {
    const coach = await staff(A, "coach");
    const other = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    for (const who of [other.auth, adminA.auth]) {
      const e = await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(who) },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_nomination_not_found");
    }
    expect(await holdsDsl(A.tenantId, adminA.userId)).toBe(false);
    await clearOpen(A, adminA.auth);
  });

  it("the person asked must be active staff: a member with no staff role or a non-member is refused", async () => {
    const plain = await member(A.tenantId);
    const outsider = newPublicId("user");
    for (const nomineeUserId of [plain, outsider]) {
      const e = await iam
        .nominateSafeguardingLead(
          { idempotencyKey: idem(), nomineeUserId },
          { authData: adminA.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(e)).toBe("iam_dsl_nominee_not_staff");
    }
    expect((await iam.safeguardingLead({ authData: adminA.auth })).open).toBeNull();
  });

  it("someone already a lead can't be asked again", async () => {
    const coach = await staff(A, "coach");
    const n = await iam.nominateSafeguardingLead(
      { idempotencyKey: idem(), nomineeUserId: coach.userId },
      { authData: adminA.auth },
    );
    await iam.acceptSafeguardingLead(
      { idempotencyKey: idem(), nominationId: n.id },
      { authData: fresh(coach.auth) },
    );
    const e = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: adminA2.auth },
      )
      .catch((x: unknown) => x);
    expect(refusalCode(e)).toBe("iam_dsl_already_lead");
  });

  it("a support session can't ask", async () => {
    const coach = await staff(A, "coach");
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
    const e = await iam
      .nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: { ...adminA.auth, actingFor } },
      )
      .catch((x: unknown) => x);
    expect(refusalCode(e)).toBe("iam_dsl_support_session");
    expect((await iam.safeguardingLead({ authData: adminA.auth })).open).toBeNull();
  });

  it("the drawer's answer lists eligible staff only, never the caller or a lead", async () => {
    const coach = await staff(A, "coach");
    const s = await iam.safeguardingLead({ authData: adminA.auth });
    expect(s.canNominate).toBe(true);
    const ids = s.candidates.map((c) => c.userId);
    expect(ids).toContain(coach.userId);
    expect(ids).not.toContain(adminA.userId);
    for (const c of s.candidates) expect(await holdsDsl(A.tenantId, c.userId)).toBe(false);
    // A coach can't read it at all.
    await expect(iam.safeguardingLead({ authData: coach.auth })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  describe("tenant isolation", () => {
    it("academy B never sees, cancels or accepts academy A's offer", async () => {
      const coach = await staff(A, "coach");
      const n = await iam.nominateSafeguardingLead(
        { idempotencyKey: idem(), nomineeUserId: coach.userId },
        { authData: adminA.auth },
      );
      const adminB = await staff(B, "admin");
      // List / read: B's drawer shows none of A's offer or staff.
      const sB = await iam.safeguardingLead({ authData: adminB.auth });
      expect(sB.open).toBeNull();
      expect(sB.candidates.map((c) => c.userId)).not.toContain(coach.userId);
      // Update (cancel): not found.
      const c = await iam
        .cancelSafeguardingLeadNomination(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: adminB.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(c)).toBe("iam_dsl_nomination_not_found");
      // The same person signed in to B can't answer A's offer from there.
      const inB = authAs({ tenantID: B.tenantId, userID: coach.userId, grants: [] });
      expect((await iam.mySafeguardingLeadOffer({ authData: inB })).offer).toBeNull();
      const acc = await iam
        .acceptSafeguardingLead(
          { idempotencyKey: idem(), nominationId: n.id },
          { authData: fresh(inB) },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(acc)).toBe("iam_dsl_nomination_not_found");
      expect(await holdsDsl(B.tenantId, coach.userId)).toBe(false);
      // B can't name A's staff member either.
      const cross = await iam
        .nominateSafeguardingLead(
          { idempotencyKey: idem(), nomineeUserId: coach.userId },
          { authData: adminB.auth },
        )
        .catch((x: unknown) => x);
      expect(refusalCode(cross)).toBe("iam_dsl_nominee_not_staff");
      // A's offer is untouched.
      expect((await iam.safeguardingLead({ authData: adminA.auth })).open?.id).toBe(n.id);
      await clearOpen(A, adminA.auth);
    });

    it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
      const orm = await getOrm();
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute("SELECT count(*)::int AS n FROM dsl_nominations");
      expect(rows[0]?.n).toBe(0);
    });
  });
});
