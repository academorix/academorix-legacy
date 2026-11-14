import { randomUUID } from "node:crypto";

import {
  addMonthsIso,
  firstCycle,
  prorateFirstCycle,
  weeklyAllowanceUnits,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, people, settings, tenancy } from "~encore/clients";

import type { AttendanceRecordedV1 } from "../../../academy/attendance/events";
import { GuardianLinkRow } from "../../../academy/people/entities";
import { getOrm as peopleOrm } from "../../../academy/people/orm";
import { buildTestWorld, draft } from "../../../academy/people/testing";
import { idem } from "../../../lib/testing";
import { runDunningFor } from "../internal";
import { dropCachedSettings } from "../settings";
import { getOrm } from "../orm";
import { makeWorld, type World } from "../test-world";
import { onAttendanceRecorded } from "./consumption";
import type { FundingQuoteRequest } from "./funding";

/*
 * Billing day 1, slice 2 (owner decisions 2026-11-14):
 *   D1 / item 4   calendar-month cycles honour the plan's cycleAnchor; the first cycle is prorated
 *                 in price and sessions (sessions rounded up), and the working is shown
 *   item 5        weekly-frequency allowances grant per cycle, partial weeks at the edges
 *   item 6        a free trial per programme, once per athlete, never charged
 *   item 7        the desk books pay as you go for a family (named guardian) or a visitor (walk-in)
 *   item 9        family prices with VAT included and the VAT part, per entity
 *   item 10       ONE grace setting: reminders say "Pay by" due + grace; suspension on that day
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const today = () => new Date().toISOString().slice(0, 10);
/** The `day`-th of next month (YYYY-MM-DD). */
const nextMonth = (day: number) =>
  `${addMonthsIso(`${today().slice(0, 7)}-01`, 1).slice(0, 7)}-${String(day).padStart(2, "0")}`;

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

const code = async (p: Promise<unknown>) =>
  p.then(
    () => ({ code: "ok", message: "" }),
    (e: { code?: string; message?: string }) => ({ code: e.code ?? "?", message: e.message ?? "" }),
  );

async function plan(w: World, terms: Record<string, unknown>, priceMinor = 45_000) {
  const p = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: `Plan ${randomUUID().slice(0, 6)}`,
      cadence: "monthly",
      priceMinor,
      currency: "AED",
      description: "",
      active: true,
    },
    { authData: w.finance },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: p.id,
      effectiveFrom: today(),
      priceMinor,
      currency: "AED",
      terms,
    },
    { authData: w.finance },
  );
  return p;
}

const start = (w: World, planId: string, planName: string, startsOn: string, priceMinor = 45_000) =>
  commerce.startMembership(
    {
      athleteId: newPublicId("athlete"),
      payerUserId: w.family.userID,
      scopeId: w.rootScopeId,
      planId,
      planName,
      priceMinor,
      cadence: "monthly",
      startsOn,
      sourceKey: `test:${randomUUID()}`,
    },
    { authData: w.owner },
  );

const allowanceOf = async (w: World, athleteId: string) =>
  (
    await sql<{ units: number; reason: string | null; cycle_end: string }>(
      w,
      `SELECT units, reason, cycle_end::text AS cycle_end FROM entitlement_grants
        WHERE athlete_id = ? AND source = 'allowance'`,
      [fromPublicId("athlete", athleteId)],
    )
  )[0];

describe("D1 / item 4: calendar-month cycles, a prorated first cycle with its working", () => {
  it("starting on the 13th: the rest of the month in price and sessions (rounded up), renews on the 1st", async () => {
    const w = await makeWorld("s2cal");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "calendar_month",
    });
    const startsOn = nextMonth(13);
    const fc = firstCycle(startsOn, 1, "calendar_month");
    const want = prorateFirstCycle({
      priceMinor: 45_000,
      sessionsPerCycle: 8,
      days: fc.days,
      ofDays: fc.ofDays,
    });
    const m = await start(w, p.id, p.name, startsOn);
    expect(m.nextBillOn).toBe(fc.nextBillOn);
    expect(m.currentPeriodEnd).toBe(fc.periodEnd);
    const working = `${fc.days} of ${fc.ofDays} days: ${want.sessions} of 8 sessions`;
    expect(m.firstCycle).toMatchObject({
      prorated: true,
      days: fc.days,
      ofDays: fc.ofDays,
      priceMinor: want.priceMinor,
      ofPriceMinor: 45_000,
      sessions: want.sessions,
      ofSessions: 8,
      working,
    });
    const lot = await allowanceOf(w, m.athleteId);
    expect(lot).toMatchObject({ units: want.sessions, reason: working, cycle_end: fc.periodEnd });
    const [inv] = await sql<{ lines: { unitMinor: number; description: string }[] }>(
      w,
      `SELECT lines FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m.id)],
    );
    expect(inv!.lines[0]!.unitMinor).toBe(want.priceMinor);
    expect(inv!.lines[0]!.description).toContain(`prorated: ${working}`);
  });

  it("a plan anchored on the start date rolls from it: no proration", async () => {
    const w = await makeWorld("s2roll");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "subscription_start",
    });
    const startsOn = nextMonth(13);
    const m = await start(w, p.id, p.name, startsOn);
    expect(m.nextBillOn).toBe(addMonthsIso(startsOn, 1));
    expect(m.firstCycle).toMatchObject({ prorated: false, priceMinor: 45_000, sessions: 8 });
    expect((await allowanceOf(w, m.athleteId))!.units).toBe(8);
  });
});

describe("item 5: weekly-frequency allowances", () => {
  it("'2 times a week' grants each week of the cycle, partial weeks at the edges by allowed days", async () => {
    const w = await makeWorld("s2week");
    const p = await plan(w, {
      allowanceMode: "weekly_frequency",
      sessionsPerWeek: 2,
      allowedDays: [1, 3],
      cycleAnchor: "calendar_month",
    });
    const startsOn = nextMonth(18);
    const fc = firstCycle(startsOn, 1, "calendar_month");
    const want = weeklyAllowanceUnits({
      perWeek: 2,
      start: startsOn,
      end: fc.periodEnd,
      allowedDays: [1, 3],
    }).units;
    const m = await start(w, p.id, p.name, startsOn);
    expect((await allowanceOf(w, m.athleteId))!.units).toBe(want);
    expect(m.firstCycle?.sessions).toBe(want);
  });
});

describe("item 10: one renewal grace for 'Pay by' and the suspension day", () => {
  it("reminders say Pay by due + 7; suspended on that day, not on day 14; the setting moves both", async () => {
    const w = await makeWorld("s2grace");
    const p = await plan(w, {
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      cycleAnchor: "calendar_month",
    });
    const m = await start(w, p.id, p.name, today());
    const [inv] = await sql<{ id: string; due_on: string }>(
      w,
      `SELECT id::text AS id, due_on::text AS due_on FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m.id)],
    );
    const plus = (d: number) =>
      new Date(Date.parse(`${inv!.due_on}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
    const status = async () =>
      (
        await sql<{ status: string }>(w, `SELECT status FROM memberships WHERE id = ?`, [
          fromPublicId("membership", m.id),
        ])
      )[0]!.status;
    await runDunningFor(w.tenantId, plus(3));
    // The outbox carries public ids: match the reminder by the invoice number.
    const byNumber = await sql<{ pay_by: string | null }>(
      w,
      `SELECT e.payload->>'payBy' AS pay_by FROM event_outbox e
         JOIN invoices i ON i.number = e.payload->>'number'
        WHERE e.topic = 'invoice-changed' AND e.payload->>'kind' = 'reminder' AND i.id = ?`,
      [inv!.id],
    );
    expect(byNumber.map((r) => r.pay_by)).toContain(plus(7));
    await runDunningFor(w.tenantId, plus(6));
    expect(await status()).toBe("past_due");
    await runDunningFor(w.tenantId, plus(7));
    expect(await status()).toBe("paused");

    // A 3-day grace: suspended on day 3.
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "commerce.dunning.graceDays", value: 3 },
      { authData: w.owner },
    );
    // Commerce caches settings until `settings-changed` arrives; the test doesn't wait for it.
    dropCachedSettings(w.tenantId);
    const m2 = await start(w, p.id, p.name, today());
    const [inv2] = await sql<{ due_on: string }>(
      w,
      `SELECT due_on::text AS due_on FROM invoices WHERE membership_id = ?`,
      [fromPublicId("membership", m2.id)],
    );
    const day3 = new Date(Date.parse(`${inv2!.due_on}T00:00:00Z`) + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await runDunningFor(w.tenantId, day3);
    const [s2] = await sql<{ status: string }>(w, `SELECT status FROM memberships WHERE id = ?`, [
      fromPublicId("membership", m2.id),
    ]);
    expect(s2!.status).toBe("paused");
  });
});

describe("item 6: a free trial per programme, once per athlete", () => {
  it("grants the programme's trial sessions once, never charged; they fund a booking there", async () => {
    const w = await makeWorld("s2trial");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value: "entitlements" },
      { authData: w.owner },
    );
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "trial.sessions",
        value: { default: 0, programmes: { [w.dubai.path]: 2 } },
      },
      { authData: w.owner },
    );
    const athlete = newPublicId("athlete");
    const none = await code(
      commerce.grantTrial(
        {
          idempotencyKey: idem(),
          athleteId: athlete,
          programmePath: w.riyadh.path,
          payerUserId: w.family.userID,
        },
        { authData: w.frontDesk },
      ),
    );
    expect(none.code).toBe("failed_precondition");
    expect(none.message).toMatch(/no free trial/);
    const g = await commerce.grantTrial(
      {
        idempotencyKey: idem(),
        athleteId: athlete,
        programmePath: w.dubai.path,
        payerUserId: w.family.userID,
      },
      { authData: w.frontDesk },
    );
    expect(g.units).toBe(2);
    const again = await code(
      commerce.grantTrial(
        {
          idempotencyKey: idem(),
          athleteId: athlete,
          programmePath: w.dubai.path,
          payerUserId: w.family.userID,
        },
        { authData: w.frontDesk },
      ),
    );
    expect(again.message).toMatch(/already had the free trial/);
    expect((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n).toBe("0");
    const startsAt = new Date(Date.now() + 72 * HOUR).toISOString();
    const f = await commerce.reserveFunding(
      {
        athleteId: athlete,
        payerUserId: w.family.userID,
        bookingId: newPublicId("sessionBooking"),
        session: {
          sessionId: newPublicId("event"),
          kind: "training",
          scopePath: `${w.dubai.path}`,
          startsAt,
          date: startsAt.slice(0, 10),
        },
      },
      { authData: w.family },
    );
    expect(f).toMatchObject({ source: "trial", units: 1 });
  });
});

/** A booking funding the desk might reserve: pay as you go for a 100.00 AED session. */
async function paygAcademy(label: string, terms: Record<string, unknown>) {
  const w = await makeWorld(label);
  await sql(
    w,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [randomUUID(), w.rootPath, JSON.stringify(terms)],
  );
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value: "entitlements" },
    { authData: w.owner },
  );
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: w.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: today(),
      priceMinor: 10_000,
      currency: "AED",
    },
    { authData: w.owner },
  );
  return w;
}

const ask = (w: World, athleteId = newPublicId("athlete")): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + 72 * HOUR).toISOString();
  return {
    athleteId,
    paygAuthorized: true,
    session: {
      sessionId: newPublicId("event"),
      kind: "training",
      scopePath: w.rootPath,
      startsAt,
      date: startsAt.slice(0, 10),
    },
  };
};

async function linkGuardian(w: World, athleteId: string, userId: string) {
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(GuardianLinkRow, {
      tenantId: w.tenantId as never,
      athleteId: athleteId as never,
      userId: userId as never,
      relationship: "father",
      isPrimary: true,
      order: 0,
      consents: {} as never,
      consentLog: [] as never,
      custodyNote: null,
      canPickUp: true,
      communication: {} as never,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

describe("item 7: the desk books pay as you go for a family or a visitor", () => {
  it("a visitor paying on the spot: invoiced to the walk-in payer, confirmed at once, the invoice to collect", async () => {
    const w = await paygAcademy("s2desk", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const q = await commerce.quoteFunding(
      { ...ask(w), paygCollect: "desk" },
      { authData: w.frontDesk },
    );
    expect(q).toMatchObject({ source: "payg", paygAvailable: true });
    expect(q.familyPrice).toMatchObject({ amountMinor: 10_500, vatMinor: 500, vatIncluded: true });
    const f = await commerce.reserveFunding(
      { ...ask(w), paygCollect: "desk", bookingId: booking },
      { authData: w.frontDesk },
    );
    expect(f.paymentDue).toBeNull();
    expect(f.invoiceToCollect).toMatchObject({ amountMinor: 10_500, currency: "AED" });
    const c = await commerce.confirmFunding({ bookingId: booking }, { authData: w.frontDesk });
    expect(c.status).toBe("reserved");
    // The desk takes cash: paid; the receipt follows the paid invoice.
    await commerce.recordInvoicePayment(
      {
        id: f.invoiceToCollect!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: 10_500,
        reference: "DESK-1",
      },
      { authData: w.finance },
    );
    const paid = await sql<{ n: string }>(
      w,
      `SELECT COUNT(*)::text AS n FROM event_outbox WHERE topic = 'invoice-changed'
          AND payload->>'kind' = 'paid'`,
    );
    expect(Number(paid[0]!.n)).toBeGreaterThanOrEqual(1);
  });

  it("collected on arrival for a named guardian: no invoice until the register marks the child", async () => {
    const w = await paygAcademy("s2arr", { paygMode: "online" });
    const athlete = newPublicId("athlete");
    const req = {
      ...ask(w, athlete),
      paygCollect: "arrival" as const,
      payerUserId: w.family.userID,
    };
    // Not this child's guardian: refused.
    const stranger = await code(
      commerce.reserveFunding(
        { ...req, bookingId: newPublicId("sessionBooking") },
        { authData: w.frontDesk },
      ),
    );
    expect(stranger.message).toMatch(/guardian of this child/);
    await linkGuardian(w, athlete, w.family.userID);
    const booking = newPublicId("sessionBooking");
    const f = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.frontDesk },
    );
    expect(f).toMatchObject({ source: "payg", paymentDue: null, invoiceToCollect: null });
    await commerce.confirmFunding({ bookingId: booking }, { authData: w.frontDesk });
    const orders = async () =>
      Number((await sql<{ n: string }>(w, `SELECT COUNT(*)::text AS n FROM orders`))[0]!.n);
    expect(await orders()).toBe(0);
    const id = `aev-${randomUUID()}`;
    const mark: AttendanceRecordedV1 = {
      version: 1,
      dedupeKey: id,
      attendanceEventId: id,
      tenantId: w.tenantId,
      eventId: req.session.sessionId,
      athleteId: athlete,
      teamId: newPublicId("team"),
      scopePath: w.rootPath,
      status: "present",
      chargeable: true,
      revision: 1,
      occurredAt: new Date().toISOString(),
    };
    await onAttendanceRecorded(mark);
    expect(await orders()).toBe(1);
  });

  it("only staff book it: a family's request for desk collection is refused", async () => {
    const w = await paygAcademy("s2deskf", { paygMode: "online" });
    const r = await code(
      commerce.reserveFunding(
        {
          ...ask(w),
          payerUserId: w.family.userID,
          paygCollect: "desk",
          bookingId: newPublicId("sessionBooking"),
        },
        { authData: w.family },
      ),
    );
    expect(r.code).toBe("permission_denied");
  });
});

describe("item 9: family prices with VAT included, per business entity", () => {
  it("UAE shows VAT included with its part; an entity set to exclude shows net; invoices say which", async () => {
    const w = await paygAcademy("s2vat", { paygMode: "online" });
    const q = await commerce.quoteFunding(
      { ...ask(w), payerUserId: w.family.userID, clientCaps: ["pay_sheet"] },
      { authData: w.family },
    );
    expect(q.familyPrice).toEqual({
      vatIncluded: true,
      rateBps: 500,
      amountMinor: 10_500,
      netMinor: 10_000,
      vatMinor: 500,
      totalMinor: 10_500,
      currency: "AED",
    });
    const f = await commerce.reserveFunding(
      {
        ...ask(w),
        payerUserId: w.family.userID,
        clientCaps: ["pay_sheet"],
        bookingId: newPublicId("sessionBooking"),
      },
      { authData: w.family },
    );
    const inv = await commerce.familyInvoice(
      { id: f.paymentDue!.invoiceId },
      { authData: w.family },
    );
    expect(inv.pricesVatIncluded).toBe(true);
    expect(inv.lines[0]).toMatchObject({
      total: { amountMinor: 10_500 },
      tax: { amountMinor: 500 },
    });

    expect(inv.issuerEntityId).toMatch(/^ent_/);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "commerce.prices.vatIncluded",
        value: { [inv.issuerEntityId!]: false },
      },
      { authData: w.owner },
    );
    // Commerce caches settings until `settings-changed` arrives; the test doesn't wait for it.
    dropCachedSettings(w.tenantId);
    const q2 = await commerce.quoteFunding(
      { ...ask(w), payerUserId: w.family.userID, clientCaps: ["pay_sheet"] },
      { authData: w.family },
    );
    expect(q2.familyPrice).toMatchObject({
      vatIncluded: false,
      amountMinor: 10_000,
      vatMinor: 500,
    });
  });
});

describe("item 8: the plans and packs that fit a child, priced as the family sees them", () => {
  it("a guardian sees offers for their child's programme and age, VAT included; another family can't", async () => {
    const P = await buildTestWorld("s2offer");
    // A UAE business entity for the academy, so prices carry 5% VAT.
    const ae = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Offers Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-7654321",
        address: "Dubai",
      },
      { authData: P.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: ae.id, patch: { assignedScopeIds: [P.rootScopeId] } },
      { authData: P.owner },
    );
    const created = await people.createAthlete(draft(P.teams.u10.id) as never, {
      authData: P.frontDesk,
    });
    for (const g of created.guardians) await P.claim(g.userId);
    const guardian = P.guardianAuth(created.guardians[0]!.userId);
    const athleteId = created.athlete.id;
    const offer = async (name: string, eligibility: Record<string, unknown>) => {
      const p = await commerce.upsertPlan(
        {
          idempotencyKey: idem(),
          name,
          cadence: "monthly",
          priceMinor: 40_000,
          currency: "AED",
          description: "",
          active: true,
        },
        { authData: P.finance },
      );
      await commerce.publishPriceVersion(
        {
          idempotencyKey: idem(),
          offerId: p.id,
          effectiveFrom: today(),
          priceMinor: 40_000,
          currency: "AED",
          terms: {
            allowanceMode: "fixed_cycle",
            sessionsPerCycle: 8,
            cycleAnchor: "calendar_month",
          },
          eligibility,
        },
        { authData: P.finance },
      );
      return p.id;
    };
    const fits = await offer("U10 plan", { scopePaths: [P.teams.u10.scopePath] });
    const tooYoung = await offer("Seniors plan", { minAge: 14 });
    const otherTeam = await offer("Swim plan", { scopePaths: [P.teams.swim.scopePath] });
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "5 sessions",
        description: "",
        priceMinor: 25_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 5,
        active: true,
      },
      { authData: P.finance },
    );
    const r = await commerce.childOffers({ athleteId }, { authData: guardian });
    const ids = r.plans.map((x) => x.id);
    expect(ids).toContain(fits);
    expect(ids).not.toContain(tooYoung);
    expect(ids).not.toContain(otherTeam);
    const plan = r.plans.find((x) => x.id === fits)!;
    expect(plan.price).toMatchObject({ vatIncluded: true, amountMinor: 42_000, vatMinor: 2_000 });
    expect(plan.joiningToday.working).toMatch(/ of \d+ days: \d+ of 8 sessions/);
    expect(plan.joiningToday.familyPrice.totalMinor).toBeLessThanOrEqual(42_000);
    expect(r.packs.find((x) => x.name === "5 sessions")).toMatchObject({
      credits: 5,
      price: { amountMinor: 26_250, vatMinor: 1_250 },
    });
    // Another family: not_found (no existence leak).
    const stranger = P.guardianAuth(newPublicId("user"), "Stranger");
    expect((await code(commerce.childOffers({ athleteId }, { authData: stranger }))).code).toBe(
      "not_found",
    );
  });
});
