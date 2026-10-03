import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const START = "2026-09-28T09:00:00Z";
const HOUR = 3_600_000;

/** A client whose clock the test can move (the fixture reads `options.now` on every call). */
async function world(email = "reem@elite.academy") {
  const clock = new Date(START);
  const c = createFixtureClient({ latencyMs: 0, now: clock });
  await c.signIn({ email });
  const as = (e: string) => c.signIn({ email: e });
  const advance = (hours: number) => clock.setTime(clock.getTime() + hours * HOUR);
  return { c, as, advance, clock };
}
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `m4-${++n}`;

describe("waitlist + auto-offers", () => {
  it("U10 Boys is full once open offers hold the free places; the queue is ordered", async () => {
    const { c } = await world();
    const board = await c.adminWaitlist({ teamId: "tea_u10" });
    const u10 = board.teams[0]!;
    expect(u10).toMatchObject({ capacity: 16, enrolled: 14, openOffers: 2, free: 0 });
    expect(u10.entries.filter((e) => e.status === "waiting").map((e) => e.position)).toEqual([
      1, 2, 3,
    ]);
    expect(u10.entries.find((e) => e.child.firstName === "Hamad")?.offer?.countdown?.urgent).toBe(
      true,
    );
    expect(board.can.manage).toBe(true);
  });

  it("an offer past its deadline expires and the place goes to the next in line", async () => {
    const { c, as, advance } = await world();
    const before = await c.adminWaitlist({ teamId: "tea_u10" });
    const next = before.teams[0]!.entries.find((e) => e.position === 1)!;

    await as("sara@elite.academy");
    const mine = await c.familyEnrollment();
    const hamad = mine.offers.find((o) => o.childName === "Hamad Al Mansoori")!;
    expect(hamad.state).toBe("sent");
    expect(hamad.can.respond).toBe(true);

    advance(23); // Hamad's offer had 22h left
    const after = await c.familyEnrollment();
    expect(after.offers.find((o) => o.id === hamad.id)?.state).toBe("expired");
    expect(
      await code(c.respondOffer({ idempotencyKey: key(), offerId: hamad.id, accept: true })),
    ).toBe("failed_precondition");

    await as("reem@elite.academy");
    const board = await c.adminWaitlist({ teamId: "tea_u10" });
    const promoted = board.teams[0]!.entries.find((e) => e.id === next.id)!;
    expect(promoted.status).toBe("offered");
    expect(promoted.offer).toMatchObject({ origin: "auto", state: "sent" });
    expect(board.teams[0]).toMatchObject({ openOffers: 2, free: 0 });
    const hamadEntry = board.teams[0]!.entries.find((e) => e.child.firstName === "Hamad")!;
    expect(hamadEntry.status).toBe("lapsed");
  });

  it("declining frees the place for the next family at once", async () => {
    const { c, as } = await world("nadia@elite.academy");
    const yusuf = (await c.familyEnrollment()).offers.find((o) => o.childName === "Yusuf Rahman")!;
    const r = await c.respondOffer({
      idempotencyKey: key(),
      offerId: yusuf.id,
      accept: false,
      reason: "Moving away",
    });
    expect(r.state).toBe("declined");
    await as("reem@elite.academy");
    const offers = await c.adminOffers({ teamId: "tea_u10", state: "sent" });
    expect(offers).toHaveLength(2);
    expect(offers.some((o) => o.child.firstName === "Yusuf")).toBe(false);
  });

  it("accepting places the child: athlete + enrollment + first invoice as the payment link", async () => {
    const { c, as } = await world("sara@elite.academy");
    const hamad = (await c.familyEnrollment()).offers.find(
      (o) => o.childName === "Hamad Al Mansoori",
    )!;
    const k = key();
    const r = await c.respondOffer({ idempotencyKey: k, offerId: hamad.id, accept: true });
    expect(r.state).toBe("accepted");
    expect(r.athleteId).toMatch(/^ath_/);
    expect(r.payLink).toMatchObject({ status: "issued", path: `/pay/${r.payLink!.invoiceId}` });
    // Idempotent replay returns the first result and places nobody twice.
    expect(
      (await c.respondOffer({ idempotencyKey: k, offerId: hamad.id, accept: true })).payLink
        ?.invoiceId,
    ).toBe(r.payLink!.invoiceId);
    const inv = await c.invoice(r.payLink!.invoiceId);
    expect(inv.payerUserId).toBe("usr_sara");

    await as("reem@elite.academy");
    const u10 = (await c.adminWaitlist({ teamId: "tea_u10" })).teams[0]!;
    expect(u10).toMatchObject({ enrolled: 15, openOffers: 1, free: 0 });
    const reg = (await c.adminRegistrations()).find((x) => x.child.firstName === "Hamad")!;
    expect(reg.status).toBe("accepted");
  });

  it("families see only their own offers; staff may answer on a family's behalf", async () => {
    const { c, as } = await world("khalid@elite.academy");
    await as("nadia@elite.academy");
    const yusuf = (await c.familyEnrollment()).offers.find((o) => o.childName === "Yusuf Rahman")!;
    await as("omar@elite.academy");
    expect(
      await code(c.respondOffer({ idempotencyKey: key(), offerId: yusuf.id, accept: false })),
    ).toBe("not_found");
    await as("hessa@elite.academy");
    const r = await c.respondOffer({
      idempotencyKey: key(),
      offerId: yusuf.id,
      accept: false,
      reason: "Phoned",
    });
    expect(r.reason).toMatch(/on the family's behalf/);
  });

  it("manual offers need a free place and a reason to skip the queue", async () => {
    const { c } = await world();
    const u10 = (await c.adminWaitlist({ teamId: "tea_u10" })).teams[0]!;
    const third = u10.entries.find((e) => e.position === 3)!;
    expect(await code(c.sendOffer({ idempotencyKey: key(), entryId: third.id }))).toBe(
      "failed_precondition",
    );
  });
});

describe("registrations", () => {
  it("accepting reuses createAthlete: athlete, guardian link, enrollment and first invoice", async () => {
    const { c, as } = await world("hessa@elite.academy");
    const lina = (await c.adminRegistrations({ status: "open" })).find(
      (r) => r.child.firstName === "Lina",
    )!;
    const detail = await c.adminRegistration(lina.id);
    const tennis = detail.placements.find((p) => p.teamId === "tea_tennis")!;
    expect(tennis.free).toBeGreaterThan(0);
    const r = await c.decideRegistration({
      idempotencyKey: key(),
      registrationId: lina.id,
      decision: "accept",
      teamId: "tea_tennis",
    });
    expect(r.status).toBe("accepted");
    expect(r.result).toMatchObject({ teamId: "tea_tennis" });
    expect(r.result?.invoiceId).toMatch(/^inv_/);
    await as("nadia@elite.academy");
    const fam = await c.familyEnrollment();
    expect(fam.registrations.find((x) => x.id === lina.id)?.status).toBe("accepted");
  });

  it("a full team refuses acceptance but takes the child on its waitlist", async () => {
    const { c, as } = await world();
    const sami = (await c.adminRegistrations()).find((r) => r.child.firstName === "Sami")!;
    expect(
      await code(
        c.decideRegistration({
          idempotencyKey: key(),
          registrationId: sami.id,
          decision: "accept",
          teamId: "tea_u10",
        }),
      ),
    ).toBe("failed_precondition");
    const r = await c.decideRegistration({
      idempotencyKey: key(),
      registrationId: sami.id,
      decision: "waitlist",
      teamId: "tea_u10",
    });
    expect(r.status).toBe("waitlisted");
    expect(r.waitlistPosition).toBeGreaterThan(0);
    await as("omar@elite.academy");
    const fam = await c.familyEnrollment();
    const w = fam.waitlist.find((x) => x.childName === "Sami Haddad")!;
    expect(w.position).toBe(r.waitlistPosition);
    expect(w.waitingCount).toBeGreaterThanOrEqual(w.position!);
  });

  it("the public link needs no sign-in; waitlisting it creates the guardian's family account", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: new Date(START) });
    const opts = await c.registrationOptions();
    expect(opts.programmes.some((p) => p.sportKey === "football")).toBe(true);
    const bad = await code(
      c.submitPublicRegistration({
        idempotencyKey: key(),
        tenantId: "ten_elite",
        child: { firstName: "Leo", lastName: "Stone", dateOfBirth: "2017-05-05", gender: "male" },
        guardian: {
          firstName: "Ann",
          lastName: "Stone",
          email: "ann.stone@example.com",
          phone: null,
        },
        sportKey: "football",
        marketingConsent: false,
      }),
    );
    expect(bad).toBe("invalid_argument"); // terms not accepted
    const { id } = await c.submitPublicRegistration({
      idempotencyKey: key(),
      tenantId: "ten_elite",
      child: { firstName: "Leo", lastName: "Stone", dateOfBirth: "2017-05-05", gender: "male" },
      guardian: {
        firstName: "Ann",
        lastName: "Stone",
        email: "ann.stone@example.com",
        phone: null,
      },
      sportKey: "football",
      preferredTeamId: "tea_u10",
      marketingConsent: false,
      acceptTerms: true,
    });
    await c.signIn({ email: "reem@elite.academy" });
    await c.decideRegistration({
      idempotencyKey: key(),
      registrationId: id,
      decision: "waitlist",
      teamId: "tea_u10",
    });
    expect(c.world.users.some((u) => u.email === "ann.stone@example.com")).toBe(true);
  });

  it("the family app submits for the signed-in guardian; finance can't review", async () => {
    const { c, as } = await world("omar@elite.academy");
    const r = await c.submitRegistration({
      idempotencyKey: key(),
      child: { firstName: "Nour", lastName: "Haddad", dateOfBirth: "2016-08-08", gender: "female" },
      guardian: { firstName: "x", lastName: "y", email: "ignored@example.com", phone: null },
      sportKey: "football",
      preferredTeamId: "tea_u12g",
      marketingConsent: true,
    });
    expect(r.guardian).toMatchObject({ userId: "usr_omar", email: "omar@elite.academy" });
    expect(r.channel).toBe("family_app");
    expect(await code(c.adminRegistrations())).toBe("permission_denied");
    await as("hessa@elite.academy");
    expect((await c.adminRegistration(r.id)).registration.can.review).toBe(true);
  });
});

describe("leads", () => {
  it("the board carries stages, attribution, follow-ups and the server's moves", async () => {
    const { c } = await world();
    const b = await c.adminLeads();
    expect(b.leads.length).toBeGreaterThanOrEqual(14);
    expect(b.sources.find((s) => s.source === "referral")!.total).toBeGreaterThan(0);
    expect(b.followUpsDue).toBeGreaterThan(0);
    const fresh = b.leads.find((l) => l.stage === "new")!;
    expect(fresh.moves).not.toContain("trial_booked"); // no trial booked yet
  });

  it("booking and recording a trial moves the lead; lost needs a reason", async () => {
    const { c, advance } = await world("hessa@elite.academy");
    const b = await c.adminLeads();
    const laila = b.leads.find((l) => l.contact.firstName === "Laila")!;
    const session = (await c.trialSessions()).find((s) => !s.blocker)!;
    const booked = await c.bookTrial({
      idempotencyKey: key(),
      leadId: laila.id,
      sessionId: session.id,
    });
    expect(booked.stage).toBe("trial_booked");
    expect(
      await code(
        c.recordTrial({ idempotencyKey: key(), bookingId: booked.trial!.id, attended: true }),
      ),
    ).toBe("failed_precondition"); // not started yet
    advance(24 * 8);
    const done = await c.recordTrial({
      idempotencyKey: key(),
      bookingId: booked.trial!.id,
      attended: true,
      outcome: "recommend",
    });
    expect(done.stage).toBe("trial_done");
    expect(await code(c.moveLead({ idempotencyKey: key(), leadId: laila.id, to: "lost" }))).toBe(
      "failed_precondition",
    );
    expect(
      (
        await c.moveLead({
          idempotencyKey: key(),
          leadId: laila.id,
          to: "lost",
          lostReason: "price",
        })
      ).stage,
    ).toBe("lost");
  });

  it("no marketing without consent — the rest are skipped with a reason", async () => {
    const { c } = await world();
    const b = await c.adminLeads();
    const ids = b.leads.filter((l) => l.stage !== "lost").map((l) => l.id);
    const r = await c.messageLeads({
      idempotencyKey: key(),
      leadIds: ids,
      purpose: "marketing",
      channel: "email",
      body: "Autumn camp",
    });
    const consented = b.leads
      .filter((l) => l.stage !== "lost" && l.marketingBlocker === null)
      .map((l) => l.id);
    expect([...r.sent].sort()).toEqual([...consented].sort());
    expect(r.skipped.every((s) => /consent|Opted out|No email/.test(s.reason))).toBe(true);
  });

  it("only lead roles can work leads", async () => {
    const { c, as } = await world();
    const lead = (await c.adminLeads()).leads[0]!;
    await as("sara@elite.academy");
    expect(await code(c.adminLeads())).toBe("permission_denied");
    await as("hessa@elite.academy");
    expect(
      await code(
        c.logLeadActivity({
          idempotencyKey: key(),
          leadId: lead.id,
          kind: "call",
          body: "Called back",
        }),
      ),
    ).toBe("ok");
  });
});
