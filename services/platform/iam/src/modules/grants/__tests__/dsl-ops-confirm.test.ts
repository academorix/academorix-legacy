/**
 * @file dsl-ops-confirm.test.ts
 * @description Encore suite for Academorix Ops confirming a safeguarding-lead change in a one-owner
 * academy (ACA-2885 s2, owner ruling 30 Nov). Written for ci-box; NOT run on box 1 (no Encore suites
 * there; the test track runs it after landing). It drives the real endpoints with real grants:
 *
 *   one owner: the owner's request is held back by the 90-day rule when its nominee accepts, the
 *   owner can't confirm it, an operator without a fresh second factor or without a reason is
 *   refused, an operator with both confirms it (audited with the operator id), the owner sees who
 *   and when on the drawer, the nominee then accepts and holds the role once · the owner on the
 *   roster still can't confirm their own change · two
 *   owners: Ops is refused and the different-owner rule stays · isolation: a member is never let in
 *   as an operator, the academy comes from the record (confirming A's request leaves academy B's
 *   waiting), the Ops list of one academy never shows another's, and an unknown id is not found.
 *
 * The owner names the lead through a request, never a direct grant: an owner never holds
 * `safeguarding.cases.read`, so an owner's direct `dsl` grant answers `iam_you_cannot_give` before
 * the 90-day step (no escalation, ACA-2885 B1; r10 order, `unheldConferred`). The first cut of this
 * suite (written, not run) gave the role by `createGrant` as the owner, which can never reach the
 * confirmation; r10 (ACA-2885 w1) moved it to the request path the owner actually has.
 *
 * Purpose: prove dsl-ops-confirm.ts, dsl-ops-roster.ts and the s2 changes in dsl-confirmations.ts end
 * to end.
 * Boundary: test-only; provisions its own academies, members and roster entries.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: Linear ACA-2885 (s2); skill security-tenancy-isolation-test.
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import { recordSafeguardingTraining } from "../actions/dsl-testing";

const REASON = "The academy's only owner asked by phone; ticket 4411 checked.";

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

async function staff(A: Academy, ...roles: string[]): Promise<Person> {
  const userId = await member(A.tenantId);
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

const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/** An Academorix Ops operator on the roster (`support`), outside any academy. */
async function operator(userId = newPublicId("user")): Promise<AuthData> {
  await support.devAddOperator({ userId, capabilities: ["support"] });
  return authAs({ tenantID: null, userID: userId, name: "Ops Operator", operator: true });
}

async function holdsDsl(tenantId: string, userId: string): Promise<boolean> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return r.grants.some((g) => g.role === "dsl");
}

/** A request held back for a confirmation: its id and the owner's request it waits on. */
type Held = { id: string; nominationId: string };

/**
 * `subject` asked someone and cancelled it (a recent nominator); then `owner` asks `subject` to be
 * the lead and `subject` accepts: refused by the 90-day rule (`iam_dsl_confirm_required`, never
 * `iam_you_cannot_give`), the owner's request stays open and the confirmation waits.
 */
async function heldBack(A: Academy, owner: Person, subject: Person): Promise<Held> {
  const coach = await staff(A, "coach");
  const asked = await iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: coach.userId },
    { authData: subject.auth },
  );
  await iam.cancelSafeguardingLeadNomination(
    { idempotencyKey: idem(), nominationId: asked.id },
    { authData: subject.auth },
  );
  const n = await iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: subject.userId },
    { authData: owner.auth },
  );
  const e = await iam
    .acceptSafeguardingLead(
      { idempotencyKey: idem(), nominationId: n.id },
      { authData: fresh(subject.auth) },
    )
    .catch((x: unknown) => x);
  expect(refusalCode(e)).toBe("iam_dsl_confirm_required");
  expect(await holdsDsl(A.tenantId, subject.userId)).toBe(false);
  const waiting = (await iam.safeguardingLead({ authData: owner.auth })).confirmations.find(
    (c) => c.nominationId === n.id && c.status === "requested",
  );
  expect(waiting).toMatchObject({ subjectUserId: subject.userId, via: "nomination" });
  return { id: waiting?.id ?? "", nominationId: n.id };
}

/** The owner withdraws a request left open, so the academy's next request isn't blocked by it. */
const withdraw = (owner: Person, h: Held) =>
  iam.cancelSafeguardingLeadNomination(
    { idempotencyKey: idem(), nominationId: h.nominationId },
    { authData: owner.auth },
  );

const opsConfirm = (who: AuthData, confirmationId: string, reason: string | undefined = REASON) =>
  iam
    .opsConfirmSafeguardingLeadGrant(
      { confirmationId, reason: reason as string, idempotencyKey: idem() },
      { authData: who },
    )
    .catch((x: unknown) => x);

describe("Academorix Ops confirms a safeguarding-lead change (ACA-2885 s2)", () => {
  let One: Academy;
  let Two: Academy;
  let soleOwner: Person;
  let ownerA: Person;
  let ownerB: Person;

  beforeAll(async () => {
    One = await provision("dslops1");
    Two = await provision("dslops2");
    soleOwner = await staff(One, "owner");
    ownerA = await staff(Two, "owner");
    ownerB = await staff(Two, "owner");
  });

  it("one owner: Ops confirms with a step-up and a reason; the owner sees who and when", async () => {
    const ops = await operator();
    expect(
      (await iam.opsSafeguardingLeadConfirmations({ tenantId: One.tenantId }, { authData: ops }))
        .ownerCount,
    ).toBe(1);
    const subject = await staff(One, "admin");
    const held = await heldBack(One, soleOwner, subject);
    const id = held.id;

    // The owner asked: they can't confirm their own change.
    const own = await iam
      .confirmSafeguardingLeadGrant(
        { idempotencyKey: idem(), confirmationId: id },
        { authData: soleOwner.auth },
      )
      .catch((x: unknown) => x);
    expect(refusalCode(own)).toBe("iam_dsl_confirmer_not_allowed");

    // Refused without step-up, then without a reason; nothing changes.
    expect(refusalCode(await opsConfirm(ops, id))).toBe("operator_step_up_required");
    expect(refusalCode(await opsConfirm(fresh(ops), id, ""))).toBe(
      "operator_reason_must_be_characters",
    );
    const list = await iam.opsSafeguardingLeadConfirmations(
      { tenantId: One.tenantId },
      { authData: ops },
    );
    expect(list.confirmations.find((c) => c.id === id)).toMatchObject({
      status: "requested",
      canConfirm: true,
    });

    // Step-up and a reason: confirmed, the academy read from the record.
    const ok = await iam.opsConfirmSafeguardingLeadGrant(
      { confirmationId: id, reason: REASON, idempotencyKey: idem() },
      { authData: fresh(ops) },
    );
    expect(ok.tenantId).toBe(One.tenantId);
    expect(ok.confirmation).toMatchObject({ status: "confirmed", confirmedByOps: true });

    // The owner sees who (the name Ops shows academies) and when.
    const seen = (await iam.safeguardingLead({ authData: soleOwner.auth })).confirmations.find(
      (c) => c.id === id,
    );
    expect(seen?.confirmedByOps).toBe(true);
    expect(seen?.confirmedByName).toBeTruthy();
    expect(seen?.confirmedAt).toBeTruthy();

    // The subject accepts again: given once; the confirmation is spent.
    const done = await iam.acceptSafeguardingLead(
      { idempotencyKey: idem(), nominationId: held.nominationId },
      { authData: fresh(subject.auth) },
    );
    expect(done.status).toBe("accepted");
    expect(await holdsDsl(One.tenantId, subject.userId)).toBe(true);
    expect(refusalCode(await opsConfirm(fresh(ops), id))).toBe("iam_dsl_confirmation_closed");
  });

  it("the owner on the Ops roster still can't confirm their own change", async () => {
    const subject = await staff(One, "admin");
    const held = await heldBack(One, soleOwner, subject);
    const id = held.id;
    const ownerAsOps = await operator(soleOwner.userId);
    expect(refusalCode(await opsConfirm(fresh(ownerAsOps), id))).toBe(
      "iam_dsl_ops_confirmer_in_grant",
    );
    // The grantee on the roster neither.
    const subjectAsOps = await operator(subject.userId);
    expect(refusalCode(await opsConfirm(fresh(subjectAsOps), id))).toBe(
      "iam_dsl_ops_confirmer_in_grant",
    );
    expect(await holdsDsl(One.tenantId, subject.userId)).toBe(false);
    await withdraw(soleOwner, held);
  });

  it("two owners: Ops is refused; another owner confirms as before", async () => {
    const ops = await operator();
    const subject = await staff(Two, "admin");
    const { id } = await heldBack(Two, ownerA, subject);
    expect(refusalCode(await opsConfirm(fresh(ops), id))).toBe(
      "iam_dsl_ops_confirm_not_single_owner",
    );
    const list = await iam.opsSafeguardingLeadConfirmations(
      { tenantId: Two.tenantId },
      { authData: ops },
    );
    expect(list.ownerCount).toBe(2);
    expect(list.confirmations.find((c) => c.id === id)?.canConfirm).toBe(false);
    const ok = await iam.confirmSafeguardingLeadGrant(
      { idempotencyKey: idem(), confirmationId: id },
      { authData: ownerB.auth },
    );
    expect(ok.status).toBe("confirmed");
    expect(ok.confirmedByOps).toBe(false);
  });

  describe("isolation", () => {
    it("a member (not an operator) is never let in: not found", async () => {
      const subject = await staff(One, "admin");
      const held = await heldBack(One, soleOwner, subject);
      const id = held.id;
      for (const who of [fresh(soleOwner.auth), fresh(subject.auth)]) {
        expect(refusalCode(await opsConfirm(who, id))).toBe("iam_dsl_confirmation_not_found");
        const e = await iam
          .opsSafeguardingLeadConfirmations({ tenantId: One.tenantId }, { authData: who })
          .catch((x: unknown) => x);
        expect(refusalCode(e)).toBe("iam_dsl_confirmation_not_found");
      }
      await withdraw(soleOwner, held);
    });

    it("tenant B is never affected: the academy comes from the record", async () => {
      const ops = await operator();
      const B = await provision("dslops3");
      const bOwner = await staff(B, "owner");
      const bSubject = await staff(B, "admin");
      const { id: bId } = await heldBack(B, bOwner, bSubject);
      const aSubject = await staff(One, "admin");
      const aHeld = await heldBack(One, soleOwner, aSubject);
      const aId = aHeld.id;

      // A's list never shows B's request, and B's never shows A's.
      const aList = await iam.opsSafeguardingLeadConfirmations(
        { tenantId: One.tenantId },
        { authData: ops },
      );
      const bList = await iam.opsSafeguardingLeadConfirmations(
        { tenantId: B.tenantId },
        { authData: ops },
      );
      expect(aList.confirmations.map((c) => c.id)).not.toContain(bId);
      expect(bList.confirmations.map((c) => c.id)).not.toContain(aId);

      // Confirming A's request leaves B's waiting.
      const ok = await iam.opsConfirmSafeguardingLeadGrant(
        { confirmationId: aId, reason: REASON, idempotencyKey: idem() },
        { authData: fresh(ops) },
      );
      expect(ok.tenantId).toBe(One.tenantId);
      const bAfter = (await iam.safeguardingLead({ authData: bOwner.auth })).confirmations.find(
        (c) => c.id === bId,
      );
      expect(bAfter?.status).toBe("requested");
      expect(await holdsDsl(B.tenantId, bSubject.userId)).toBe(false);
      await withdraw(soleOwner, aHeld);
    });

    it("an unknown or malformed id is not found", async () => {
      const ops = await operator();
      for (const id of [newPublicId("dslConfirmation"), "not-an-id"])
        expect(refusalCode(await opsConfirm(fresh(ops), id))).toBe(
          "iam_dsl_confirmation_not_found",
        );
    });
  });
});
