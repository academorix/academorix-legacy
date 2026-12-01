import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, forms, people } from "~encore/clients";

import { authAs, grant } from "#lib/testing";
// The MS-4 chain runs on Pub/Sub: a subscription exists in this test process only once its module is loaded.
import "../../../../../../pay/commerce/src/modules/commerce/listeners/subscriptions.listener";
import "../listeners/subscriptions.listener";
import { OfferRow } from "../../../database/entities/entities";
import { applyTrialSession } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  draft,
  familyLeadMarketingConsent,
  idem,
  letters,
  type TestTeam,
  type TestWorld,
} from "../../../__tests__/testing";

/*
 * Port of the retired fixture adapter's enrollment tests: waitlists with auto-offers, offer
 * expiry (the sweep — scheduled and on demand), accept / decline, registrations (family app,
 * public link, review), leads (board, trials, consent-aware messaging, roles). The fixture
 * moves a clock; here deadlines and session times are moved in the database instead.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
/**
 * The squad every `family()` child joins. Its own, roomy one: the file makes 21 families and the world's
 * swim squad holds 20, so the 21st (since the MS-4 test, 21dc7e2e66) was refused as "full".
 */
let familySquad: TestTeam;

beforeAll(async () => {
  W = await buildTestWorld("enr");
  familySquad = await W.addTeam({
    name: "Family Squad",
    sportKey: "swimming",
    ageGroup: "Open",
    ageRule: null,
    capacity: 200,
  });
});

/** A family (guardian account + one child on the family squad). */
async function family() {
  const r = await people.createAthlete(draft(familySquad.id) as never, { authData: W.frontDesk });
  const userId = r.guardians[0]!.userId;
  await W.claim(userId); // spec 052: a claimed family, so its next child's link is active at once
  return { userId, auth: W.guardianAuth(userId, "Mona Nasser"), athleteId: r.athlete.id };
}

const child = () => ({
  firstName: "Hamad",
  lastName: `Rahman${letters(4)}`,
  dateOfBirth: "2017-05-05",
});

/** A full-ish U10 team (capacity 2, one enrolled) with `n` families waiting. */
async function queue(n: number) {
  const team = await W.addTeam({ name: `U10 ${letters(5)}`, capacity: 2 });
  await people.createAthlete(draft(team.id) as never, { authData: W.frontDesk });
  const families = [];
  for (let i = 0; i < n; i++) {
    const f = await family();
    const e = await people.joinWaitlist(
      {
        idempotencyKey: idem(),
        teamId: team.id,
        child: child(),
        guardianUserId: f.userId,
        priority: "standard",
      },
      { authData: W.frontDesk },
    );
    families.push({ ...f, entryId: e.id });
  }
  return { team, families };
}

async function expireOffer(offerId: string) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: W.tenantId }, (em) =>
    em.execute("UPDATE offers SET expires_at = now() - interval '1 minute' WHERE id = ?", [
      fromPublicId("offer", offerId),
    ]),
  );
}

const board = async (team: TestTeam) =>
  (await people.waitlistBoard({ teamId: team.id }, { authData: W.owner })).teams[0]!;

describe("waitlist + auto-offers", () => {
  it("open offers hold the free places; the queue is ordered", async () => {
    const { team } = await queue(3);
    const run = await people.runWaitlist(
      { idempotencyKey: idem(), teamId: team.id },
      { authData: W.owner },
    );
    expect(run.offered).toHaveLength(1);
    expect(run.offered[0]).toMatchObject({ origin: "auto", state: "sent" });
    const b = await board(team);
    expect(b).toMatchObject({ capacity: 2, enrolled: 1, openOffers: 1, free: 0, waiting: 2 });
    expect(b.entries.filter((e) => e.status === "waiting").map((e) => e.position)).toEqual([1, 2]);
    const offered = b.entries.find((e) => e.status === "offered")!;
    expect(offered.offer?.countdown?.urgent).toBe(false);
  });

  it("an offer past its deadline expires and the place goes to the next in line", async () => {
    const { team, families } = await queue(2);
    const [first] = (
      await people.runWaitlist({ idempotencyKey: idem(), teamId: team.id }, { authData: W.owner })
    ).offered;
    const mine = await people.familyEnrollment({ authData: families[0]!.auth });
    expect(mine.offers.find((o) => o.id === first!.id)).toMatchObject({
      state: "sent",
      can: { respond: true },
    });
    await expireOffer(first!.id);
    const after = await people.familyEnrollment({ authData: families[0]!.auth });
    expect(after.offers.find((o) => o.id === first!.id)?.state).toBe("expired");
    expect(
      await code(
        people.respondOffer(
          { idempotencyKey: idem(), offerId: first!.id, accept: true },
          { authData: families[0]!.auth },
        ),
      ),
    ).toBe("failed_precondition");
    // The sweep (scheduled; here on demand) closes it and offers the place to the next in line.
    const run = await people.runWaitlist(
      { idempotencyKey: idem(), teamId: team.id },
      { authData: W.owner },
    );
    expect(run.expired.map((o) => o.id)).toEqual([first!.id]);
    const b = await board(team);
    expect(b.entries.find((e) => e.id === families[0]!.entryId)!.status).toBe("lapsed");
    const promoted = b.entries.find((e) => e.id === families[1]!.entryId)!;
    expect(promoted.status).toBe("offered");
    expect(promoted.offer).toMatchObject({ origin: "auto", state: "sent" });
    expect(b).toMatchObject({ openOffers: 1, free: 0 });
  });

  it("the scheduled sweep expires lapsed offers and re-offers across tenants", async () => {
    const { team, families } = await queue(2);
    const [first] = (
      await people.runWaitlist({ idempotencyKey: idem(), teamId: team.id }, { authData: W.owner })
    ).offered;
    await expireOffer(first!.id);
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute("UPDATE sweep_schedule SET due_at = now() - interval '1 minute'"),
    );
    const r = await people.sweep();
    expect(r.tenants).toBeGreaterThanOrEqual(1);
    expect(r.expired).toBeGreaterThanOrEqual(1);
    const b = await board(team);
    expect(b.entries.find((e) => e.id === families[1]!.entryId)!.status).toBe("offered");
    // The tenant's next visit is the new offer's deadline, not "now".
    const [row] = await withGlobal(orm, (em) =>
      em.execute<{ due_at: Date }[]>("SELECT due_at FROM sweep_schedule WHERE tenant_id = ?", [
        fromPublicId("tenant", W.tenantId),
      ]),
    );
    expect(new Date(row!.due_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("declining frees the place for the next family at once", async () => {
    const { team, families } = await queue(2);
    const [first] = (
      await people.runWaitlist({ idempotencyKey: idem(), teamId: team.id }, { authData: W.owner })
    ).offered;
    const r = await people.respondOffer(
      { idempotencyKey: idem(), offerId: first!.id, accept: false, reason: "Moving away" },
      { authData: families[0]!.auth },
    );
    expect(r.state).toBe("declined");
    const sent = await people.listOffers({ teamId: team.id, state: "sent" }, { authData: W.owner });
    expect(sent.offers.map((o) => o.guardianUserId)).toEqual([families[1]!.userId]);
  });

  it("accepting places the child: athlete + enrollment; idempotent replay places nobody twice", async () => {
    const { team, families } = await queue(1);
    const [first] = (
      await people.runWaitlist({ idempotencyKey: idem(), teamId: team.id }, { authData: W.owner })
    ).offered;
    const k = idem();
    const r = await people.respondOffer(
      { idempotencyKey: k, offerId: first!.id, accept: true },
      { authData: families[0]!.auth },
    );
    expect(r.state).toBe("accepted");
    expect(r.athleteId).toMatch(/^ath_/);
    expect(r.enrollmentId).toMatch(/^enr_/);
    // Community's backfill sees the enrolment by id and its team node (PR 874 findings 6 and F).
    const facts = await people.athleteFacts({ authData: W.owner });
    const mine = facts.athletes.find((x) => x.enrolments.some((e) => e.id === r.enrollmentId));
    expect(mine?.teamPaths).toEqual(mine?.enrolments.map((e) => e.path));
    // The first invoice comes from commerce (athlete-registered); the pay link follows it.
    expect(r.payLink).toBeNull();
    const again = await people.respondOffer(
      { idempotencyKey: k, offerId: first!.id, accept: true },
      { authData: families[0]!.auth },
    );
    expect(again.athleteId).toBe(r.athleteId);
    expect(await board(team)).toMatchObject({ enrolled: 2, openOffers: 0, free: 0 });
    const f = await people.family({ authData: families[0]!.auth });
    expect(f.children.map((c) => c.athlete.id)).toContain(r.athleteId);
  });

  it("an offer's Pay now follows the real commerce invoice behind it as it is paid (MS-4)", async () => {
    // A real plan in commerce; the offer names it, so accepting starts a membership there.
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: `Monthly squad ${letters(4)}`,
        cadence: "monthly",
        priceMinor: 40_000,
        currency: "AED",
        description: "",
        active: true,
      },
      { authData: W.owner },
    );
    const { team, families } = await queue(1);
    const sent = await people.sendOffer(
      { idempotencyKey: idem(), entryId: families[0]!.entryId, planId: plan.id },
      { authData: W.owner },
    );
    expect(sent.planId).toBe(plan.id);
    const r = await people.respondOffer(
      { idempotencyKey: idem(), offerId: sent.id, accept: true },
      { authData: families[0]!.auth },
    );
    expect(r.state).toBe("accepted");
    // people -> athlete-registered -> commerce (membership + first invoice) ->
    // invoice-issued-for-registration -> people keeps the pay link on the offer.
    const staffView = async () =>
      (await people.listOffers({ teamId: team.id }, { authData: W.owner })).offers.find(
        (o) => o.id === sent.id,
      )!;
    const familyView = async () =>
      (await people.familyEnrollment({ authData: families[0]!.auth })).offers.find(
        (o) => o.id === sent.id,
      )!;
    await vi.waitFor(async () => expect((await staffView()).payLink).not.toBeNull(), {
      timeout: 15_000,
      interval: 250,
    });
    const first = (await staffView()).payLink!;
    expect(first.invoiceId).toMatch(/^inv_/);
    expect(first.path).toBe(`/pay/${first.invoiceId}`);
    expect(first.amountDue.currency).toBe("AED");
    expect(Number.isInteger(first.amountDue.amountMinor)).toBe(true);
    expect(first.amountDue.amountMinor).toBeGreaterThan(5_000);
    const total = first.amountDue.amountMinor;

    // A part payment in commerce: staff and the family both see what is still due, not the stored copy.
    await commerce.recordInvoicePayment(
      {
        id: first.invoiceId,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: 5_000,
        reference: "MS4-PART",
      },
      { authData: W.owner },
    );
    const part = (await staffView()).payLink!;
    expect(part).toMatchObject({
      invoiceId: first.invoiceId,
      number: first.number,
      status: "partially_paid",
      amountDue: { amountMinor: total - 5_000, currency: "AED" },
      path: `/pay/${first.invoiceId}`,
    });
    expect((await familyView()).payLink).toEqual(part);

    // Paid in full: nothing is due and the offer says so.
    await commerce.recordInvoicePayment(
      {
        id: first.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: total - 5_000,
        reference: "MS4-REST",
      },
      { authData: W.owner },
    );
    expect((await familyView()).payLink).toMatchObject({
      status: "paid",
      amountDue: { amountMinor: 0, currency: "AED" },
    });

    // The stored copy stays as commerce first reported it: the read is live, the row untouched.
    const stored = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(OfferRow, { id: sent.id as never }, { filters: { scope: false } }),
    );
    expect(stored!.payLink).toMatchObject({
      invoiceId: first.invoiceId,
      amountDue: { amountMinor: total },
    });
  });

  it("families see only their own offers; staff may answer on a family's behalf", async () => {
    const { team, families } = await queue(1);
    const [first] = (
      await people.runWaitlist({ idempotencyKey: idem(), teamId: team.id }, { authData: W.owner })
    ).offered;
    const stranger = await family();
    expect(
      await code(
        people.respondOffer(
          { idempotencyKey: idem(), offerId: first!.id, accept: false },
          { authData: stranger.auth },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        people.respondOffer(
          { idempotencyKey: idem(), offerId: first!.id, accept: false },
          { authData: W.coach },
        ),
      ),
    ).toBe("not_found");
    const r = await people.respondOffer(
      { idempotencyKey: idem(), offerId: first!.id, accept: false, reason: "Phoned" },
      { authData: W.frontDesk },
    );
    expect(r.reason).toMatch(/on the family's behalf/);
    expect(families[0]!.userId).toBe(r.guardianUserId);
  });

  it("manual offers need a free place and a reason to skip the queue", async () => {
    const { team, families } = await queue(3);
    // One place free: the third in line needs a reason; the first doesn't.
    expect(
      await code(
        people.sendOffer(
          { idempotencyKey: idem(), entryId: families[2]!.entryId },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const o = await people.sendOffer(
      {
        idempotencyKey: idem(),
        entryId: families[2]!.entryId,
        reason: "Sibling already in the squad",
      },
      { authData: W.owner },
    );
    expect(o).toMatchObject({ origin: "manual", state: "sent" });
    // Now the team is held full.
    expect(
      await code(
        people.sendOffer(
          { idempotencyKey: idem(), entryId: families[0]!.entryId },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const ext = await people.extendOffer(
      {
        idempotencyKey: idem(),
        offerId: o.id,
        expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      },
      { authData: W.owner },
    );
    expect(Date.parse(ext.expiresAt)).toBeGreaterThan(Date.parse(o.expiresAt));
    const w = await people.withdrawOffer(
      { idempotencyKey: idem(), offerId: o.id, reason: "Sent in error" },
      { authData: W.owner },
    );
    expect(w.state).toBe("withdrawn");
    expect((await board(team)).entries.find((e) => e.id === families[2]!.entryId)!.status).toBe(
      "waiting",
    );
  });
});

describe("registrations", () => {
  const request = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    child: {
      firstName: "Lina",
      lastName: `Saeed${letters(4)}`,
      dateOfBirth: "2017-02-02",
      gender: "female",
    },
    guardian: {
      firstName: "Nadia",
      lastName: "Saeed",
      email: `nadia.${letters(6)}@example.com`,
      phone: null,
    },
    sportKey: "football",
    marketingConsent: false,
    ...over,
  });

  it("accepting reuses the create flow: athlete, guardian link and enrollment", async () => {
    const f = await family();
    const reg = await people.submitRegistration(
      request({ preferredTeamId: W.teams.u10.id }) as never,
      { authData: f.auth },
    );
    const detail = await people.getRegistration({ id: reg.id }, { authData: W.frontDesk });
    const u10 = detail.placements.find((p) => p.teamId === W.teams.u10.id)!;
    expect(u10).toMatchObject({ eligible: true });
    expect(u10.free).toBeGreaterThan(0);
    expect(detail.placements[0]!.teamId).toBe(W.teams.u10.id); // preferred first
    const r = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "accept", teamId: W.teams.u10.id },
      { authData: W.frontDesk },
    );
    expect(r.status).toBe("accepted");
    expect(r.result).toMatchObject({ teamId: W.teams.u10.id });
    expect(r.result?.athleteId).toMatch(/^ath_/);
    const fam = await people.familyEnrollment({ authData: f.auth });
    expect(fam.registrations.find((x) => x.id === reg.id)?.status).toBe("accepted");
    expect((await people.family({ authData: f.auth })).children.map((c) => c.athlete.id)).toContain(
      r.result!.athleteId,
    );
  });

  it("the registration's medical note goes back to its guardian and never to the desk (ACA-2208)", async () => {
    const NOTE = "Severe nut allergy: two pens in the bag";
    const f = await family();
    const reg = await people.submitRegistration(
      request({
        preferredTeamId: W.teams.u10.id,
        child: {
          firstName: "Lina",
          lastName: `Note${letters(4)}`,
          dateOfBirth: "2017-02-02",
          gender: "female",
          medicalNotes: NOTE,
        },
      }) as never,
      { authData: f.auth },
    );
    // The guardian who typed it gets it back, on the submit answer and on their own list.
    expect(reg.child.medicalNotes).toBe(NOTE);
    const own = (await people.familyEnrollment({ authData: f.auth })).registrations.find(
      (x) => x.id === reg.id,
    );
    expect(own?.child.medicalNotes).toBe(NOTE);
    // Everyone who reviews registrations or manages leads without medical.profile.read: null on
    // the list, the detail and the lead (the branch manager holds leads.* but not the review).
    for (const [role, as] of [
      ["front desk", W.frontDesk],
      ["admin", W.admin],
      ["owner", W.owner],
    ] as const) {
      const listed = (await people.listRegistrations({}, { authData: as })).registrations.find(
        (x) => x.id === reg.id,
      );
      expect([role, "list", listed?.child.medicalNotes ?? null]).toEqual([role, "list", null]);
      const detail = (await people.getRegistration({ id: reg.id }, { authData: as })).registration;
      expect([role, "detail", detail.child.medicalNotes ?? null]).toEqual([role, "detail", null]);
    }
    const leadId = (await people.getRegistration({ id: reg.id }, { authData: W.owner }))
      .registration.leadId;
    if (leadId)
      for (const as of [W.frontDesk, W.branchManager, W.owner]) {
        const d = await people.getLead({ id: leadId }, { authData: as });
        expect(d.registration?.child.medicalNotes ?? null).toBeNull();
      }
    // The note still reaches the athlete's record when the desk accepts (nothing was dropped).
    const accepted = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "accept", teamId: W.teams.u10.id },
      { authData: W.frontDesk },
    );
    expect(accepted.child.medicalNotes ?? null).toBeNull();
    const profile = await people.athleteProfile(
      { id: accepted.result!.athleteId! },
      { authData: W.medical },
    );
    expect(profile.athlete.medicalNotes).toBe(NOTE);
  });

  it("a full team refuses acceptance but takes the child on its waitlist", async () => {
    const { team } = await queue(0);
    await people.createAthlete(draft(team.id) as never, { authData: W.frontDesk }); // now 2/2
    const f = await family();
    const reg = await people.submitRegistration(request() as never, { authData: f.auth });
    expect(
      await code(
        people.decideRegistration(
          { idempotencyKey: idem(), id: reg.id, decision: "accept", teamId: team.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const r = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "waitlist", teamId: team.id },
      { authData: W.owner },
    );
    expect(r.status).toBe("waitlisted");
    expect(r.waitlistPosition).toBe(1);
    const fam = await people.familyEnrollment({ authData: f.auth });
    const w = fam.waitlist.find((x) => x.childName.startsWith("Lina"))!;
    expect(w).toMatchObject({ position: 1, waitingCount: 1 });
  });

  it("the public link needs no sign-in; waitlisting it creates the guardian's account", async () => {
    const opts = await people.publicRegistrationOptions({ tenantId: W.tenantId });
    expect(opts.programmes.some((p) => p.sportKey === "football")).toBe(true);
    expect(
      await code(people.submitPublicRegistration({ ...request(), tenantId: W.tenantId } as never)),
    ).toBe("invalid_argument"); // terms
    const { id } = await people.submitPublicRegistration({
      ...request({ preferredTeamId: W.teams.u10.id, acceptTerms: true }),
      tenantId: W.tenantId,
    } as never);
    const pre = await people.getRegistration({ id }, { authData: W.owner });
    expect(pre.registration).toMatchObject({ channel: "public_link", guardian: { userId: null } });
    const { team } = await queue(0);
    await people.createAthlete(draft(team.id) as never, { authData: W.frontDesk });
    const r = await people.decideRegistration(
      { idempotencyKey: idem(), id, decision: "waitlist", teamId: team.id },
      { authData: W.owner },
    );
    expect(r.guardian.userId).toMatch(/^usr_/);
    expect(
      await code(
        people.submitPublicRegistration({
          ...request(),
          tenantId: newPublicId("tenant"),
          acceptTerms: true,
        } as never),
      ),
    ).toBe("not_found");
  });

  it("the family app submits for the signed-in guardian; finance can't review", async () => {
    const f = await family();
    const r = await people.submitRegistration(
      request({
        guardian: { firstName: "x", lastName: "y", email: "ignored@example.com", phone: null },
        preferredTeamId: W.teams.u12.id,
        child: {
          firstName: "Nour",
          lastName: `Haddad${letters(4)}`,
          dateOfBirth: "2015-08-08",
          gender: "female",
        },
      }) as never,
      { authData: f.auth },
    );
    expect(r.guardian).toMatchObject({ userId: f.userId, firstName: "Mona" });
    expect(r.channel).toBe("family_app");
    expect(r.can).toEqual({ review: false, withdraw: true });
    expect(await code(people.listRegistrations({}, { authData: W.finance }))).toBe(
      "permission_denied",
    );
    expect(
      (await people.getRegistration({ id: r.id }, { authData: W.frontDesk })).registration.can
        .review,
    ).toBe(true);
    // Duplicate requests are refused; the family can withdraw its own.
    expect(
      await code(
        people.submitRegistration(request({ child: r.child }) as never, { authData: f.auth }),
      ),
    ).toBe("failed_precondition");
    const w = await people.decideRegistration(
      { idempotencyKey: idem(), id: r.id, decision: "withdraw" },
      { authData: f.auth },
    );
    expect(w.status).toBe("withdrawn");
  });

  it("the academy's own questions: required once assigned, stored with their version", async () => {
    await forms.saveDraft(
      {
        key: "joining",
        idempotencyKey: idem(),
        document: {
          format: 1,
          key: "joining",
          version: 1,
          title: { en: "Joining" },
          sections: [
            {
              id: "kit",
              title: { en: "Kit" },
              fields: [{ key: "shirt", kind: "text", label: { en: "Shirt size" }, required: true }],
            },
          ],
          submit: { target: "people.registration" },
        },
      },
      { authData: W.owner },
    );
    await forms.publishForm({ key: "joining", idempotencyKey: idem() }, { authData: W.owner });
    await forms.assignForm(
      { target: "people.registration", formKey: "joining", idempotencyKey: idem() },
      { authData: W.owner },
    );
    try {
      const opts = await people.publicRegistrationOptions({ tenantId: W.tenantId });
      expect(opts.form).toMatchObject({ key: "joining", version: 1 });
      const base = { ...request({ acceptTerms: true }), tenantId: W.tenantId };
      // No answers, or a blank required one: refused.
      expect(await code(people.submitPublicRegistration(base as never))).toBe(
        "failed_precondition",
      );
      expect(
        await code(
          people.submitPublicRegistration({
            ...base,
            idempotencyKey: idem(),
            form: { key: "joining", version: 1, answers: { shirt: "" } },
          } as never),
        ),
      ).toBe("invalid_argument");
      const { id } = await people.submitPublicRegistration({
        ...base,
        idempotencyKey: idem(),
        form: { key: "joining", version: 1, answers: { shirt: "M" } },
      } as never);
      const d = await people.getRegistration({ id }, { authData: W.owner });
      expect(d.registration.form).toEqual({
        key: "joining",
        version: 1,
        answers: { shirt: "M" },
      });
    } finally {
      await forms.assignForm(
        { target: "people.registration", formKey: null, idempotencyKey: idem() },
        { authData: W.owner },
      );
    }
  });
});

describe("leads", () => {
  const lead = (over: Record<string, unknown> = {}) =>
    people.createLead(
      {
        idempotencyKey: idem(),
        source: "walk_in",
        contact: {
          firstName: "Laila",
          lastName: `Hamdan${letters(3)}`,
          email: `laila.${letters(6)}@example.com`,
        },
        child: { firstName: "Omar", dateOfBirth: "2017-01-01" },
        marketingConsent: false,
        ...over,
      } as never,
      { authData: W.frontDesk },
    );

  // api-e2e (ACA-482): a branch manager who is also on the DSL rota (a root grant) used to get
  // the root as the lead's home and then "missing permission leads.manage" there.
  it("a branch manager with an unrelated root grant files the lead on their branch", async () => {
    const huda = authAs({
      tenantID: W.tenantId,
      grants: [grant("branch_manager", W.branch.path), grant("dsl", W.rootPath)],
      name: "Huda Manager",
    });
    const l = await people.createLead(
      {
        idempotencyKey: idem(),
        source: "phone",
        contact: { firstName: "Lia", lastName: `Sentinel${letters(4)}`, phone: "+971501234567" },
        marketingConsent: false,
      } as never,
      { authData: huda },
    );
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute<{ scope_path: string }[]>("SELECT scope_path::text FROM leads WHERE id = ?", [
        fromPublicId("lead", l.id),
      ]),
    );
    expect(row[0]!.scope_path).toBe(W.branch.path);
    expect((await people.getLead({ id: l.id }, { authData: huda })).lead.id).toBe(l.id);
  });

  it("the board carries stages, attribution, follow-ups and the server's moves", async () => {
    await lead({
      source: "referral",
      sourceDetail: "The Rahmans",
      followUpOn: new Date().toISOString().slice(0, 10),
    });
    const fresh = await lead();
    const b = await people.leadBoard({}, { authData: W.owner });
    expect(b.sources.find((s) => s.source === "referral")!.total).toBeGreaterThan(0);
    expect(b.followUpsDue).toBeGreaterThan(0);
    const f = b.leads.find((l) => l.id === fresh.id)!;
    expect(f.stage).toBe("new");
    expect(f.moves).not.toContain("trial_booked"); // no trial booked yet
    expect(f.marketingBlocker).toMatch(/consent|Opted out/);
    const d = await people.getLead({ id: fresh.id }, { authData: W.owner });
    expect(d.activities.map((x) => x.kind)).toEqual(["system"]);
  });

  it("booking and recording a trial moves the lead; lost needs a reason", async () => {
    const l = await lead();
    const sessionId = newPublicId("event");
    const session = {
      id: sessionId,
      scopeId: W.teams.u10.scopeId,
      scopePath: W.teams.u10.scopePath,
      teamId: W.teams.u10.id,
      title: "Football trial · U10",
      sportKey: "football",
      branchName: "Downtown",
      venue: "Pitch 2",
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
      capacity: 12,
      status: "scheduled",
    };
    await applyTrialSession(W.tenantId, session);
    const s = (await people.trialSessions({ authData: W.frontDesk })).sessions.find(
      (x) => x.id === sessionId,
    )!;
    expect(s).toMatchObject({ booked: 0, blocker: null, teamName: "U10 Boys" });
    const booked = await people.bookTrial(
      { idempotencyKey: idem(), id: l.id, sessionId },
      { authData: W.frontDesk },
    );
    expect(booked.stage).toBe("trial_booked");
    expect(
      await code(
        people.recordTrial(
          { idempotencyKey: idem(), bookingId: booked.trial!.id, attended: true },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition"); // not started yet
    // Scheduling reports the session as held (the fixture moves its clock instead).
    await applyTrialSession(W.tenantId, {
      ...session,
      startsAt: new Date(Date.now() - 86_400_000).toISOString(),
      endsAt: new Date(Date.now() - 82_800_000).toISOString(),
    });
    const done = await people.recordTrial(
      { idempotencyKey: idem(), bookingId: booked.trial!.id, attended: true, outcome: "recommend" },
      { authData: W.frontDesk },
    );
    expect(done.stage).toBe("trial_done");
    expect(
      await code(
        people.moveLead(
          { idempotencyKey: idem(), id: l.id, to: "lost" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      (
        await people.moveLead(
          { idempotencyKey: idem(), id: l.id, to: "lost", lostReason: "price" },
          { authData: W.frontDesk },
        )
      ).stage,
    ).toBe("lost");
  });

  it("no marketing without consent — the rest are skipped with a reason", async () => {
    // ACA-2584 (CTO ruling, FIG-88): the desk used to tick the lead's marketing consent here;
    // staff can't give it any more (refused), so the yes is the family's own web-form tick.
    expect(await code(lead({ marketingConsent: true }))).toBe("permission_denied");
    const yes = await lead();
    await familyLeadMarketingConsent(W.tenantId, yes.id);
    const no = await lead();
    const phoneOnly = await lead({
      contact: { firstName: "P", lastName: "Only", phone: "+971 50 000 0000" },
    });
    await familyLeadMarketingConsent(W.tenantId, phoneOnly.id);
    const r = await people.messageLeads(
      {
        idempotencyKey: idem(),
        leadIds: [yes.id, no.id, phoneOnly.id],
        purpose: "marketing",
        channel: "email",
        body: "Autumn camp",
      },
      { authData: W.owner },
    );
    expect(r.sent).toEqual([yes.id]);
    expect(r.skipped.map((s) => [s.leadId, s.reason])).toEqual([
      [no.id, "Opted out of marketing"],
      [phoneOnly.id, "No email address"],
    ]);
    expect((await people.getLead({ id: yes.id }, { authData: W.owner })).lead.stage).toBe(
      "contacted",
    );
  });

  it("only lead roles can work leads", async () => {
    const l = await lead();
    const f = await family();
    expect(await code(people.leadBoard({}, { authData: f.auth }))).toBe("permission_denied");
    expect(await code(people.leadBoard({}, { authData: W.finance }))).toBe("permission_denied");
    expect(
      await code(
        people.logLeadActivity(
          { idempotencyKey: idem(), id: l.id, kind: "call", body: "Called back" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("ok");
    expect((await people.getLead({ id: l.id }, { authData: W.owner })).lead.stage).toBe(
      "contacted",
    );
  });
});
