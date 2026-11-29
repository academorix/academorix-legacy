import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { expireHolds, type FundingQuoteRequest } from "../actions/funding";

/*
 * Row 15.16 / spec 058 E.9 + E.10: a paid session pack becomes one credit lot (a replayed payment
 * grants once), a fixed-cycle plan grants its cycle allowance, and the funding engine quotes,
 * holds, confirms and releases units under a per-athlete lock — the last unit is never spent twice.
 */

let W: World;
let other: World;
let packProduct: string;

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Units per bucket for one athlete, summed over the ledger. */
async function buckets(w: World, athleteId: string): Promise<Record<string, number>> {
  const rows = await withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ bucket: string; n: string }[]>(
      `SELECT e.bucket, SUM(e.units)::text AS n FROM entitlement_entries e
         JOIN entitlement_grants g ON g.id = e.grant_id
        WHERE g.tenant_id = ${T} AND g.athlete_id = ? AND e.bucket <> 'issued'
        GROUP BY e.bucket`,
      [fromPublicId("athlete", athleteId)],
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.bucket, Number(r.n)]));
}

const grantsOf = async (w: World, athleteId: string) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ source: string; units: number; grant_key: string }[]>(
      `SELECT source, units, grant_key FROM entitlement_grants
        WHERE tenant_id = ${T} AND athlete_id = ? ORDER BY granted_at`,
      [fromPublicId("athlete", athleteId)],
    ),
  );

const session = (w: World, startsInHours = 72): FundingQuoteRequest["session"] => {
  const startsAt = new Date(Date.now() + startsInHours * 3_600_000).toISOString();
  return {
    sessionId: newPublicId("event"),
    kind: "training",
    scopePath: w.dubai.path,
    startsAt,
    date: startsAt.slice(0, 10),
  };
};

// Staff book here, so no payer is named (review H1: only desk pay as you go names one).
const ask = (w: World, athleteId: string, startsInHours = 72): FundingQuoteRequest => ({
  athleteId,
  payerUserId: null,
  session: session(w, startsInHours),
});

const reserve = (w: World, athleteId: string, startsInHours = 72) =>
  commerce.reserveFunding(
    { ...ask(w, athleteId, startsInHours), bookingId: newPublicId("sessionBooking") },
    { authData: w.owner },
  );

/** Buy and pay `qty` packs of `packProduct` for an athlete (cash at the desk). */
async function buyPacks(athleteId: string, qty = 1) {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: packProduct, quantity: qty, athleteId }],
      submit: true,
    },
    { authData: W.owner },
  );
  const pay = {
    id: o.invoice!.id,
    idempotencyKey: idem(),
    method: "cash" as const,
    amountMinor: o.total.amountMinor,
    reference: "RCPT-PACK",
  };
  await commerce.recordInvoicePayment(pay, { authData: W.finance });
  return pay;
}

beforeAll(async () => {
  W = await makeWorld("fnd");
  other = await makeWorld("fnd2");
  packProduct = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "2-session pack",
        description: "Two sessions",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 2,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("E.9 grants", () => {
  it("a paid pack grants one lot per line, once, valid for the default 90 days", async () => {
    const athlete = newPublicId("athlete");
    const pay = await buyPacks(athlete);
    // A replayed payment (same key) grants nothing more.
    await commerce.recordInvoicePayment(pay, { authData: W.finance });
    const grants = await grantsOf(W, athlete);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ source: "pack", units: 2 });
    expect(grants[0]!.grant_key).toMatch(/^pack:/);
    expect(await buckets(W, athlete)).toEqual({ available: 2 });
  });

  it("an unpaid pack grants nothing", async () => {
    const athlete = newPublicId("athlete");
    await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: packProduct, quantity: 1, athleteId: athlete }],
        submit: true,
      },
      { authData: W.owner },
    );
    expect(await grantsOf(W, athlete)).toHaveLength(0);
  });

  it("a fixed-cycle plan grants the cycle allowance at start, and funding uses it first", async () => {
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "8 a month",
        cadence: "monthly",
        priceMinor: 40_000,
        currency: "AED",
        teamId: null,
        description: "Eight sessions a month",
        active: true,
      },
      { authData: W.owner },
    );
    await withTenant(await getOrm(), W.owner, (em) =>
      em.execute(
        `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
           price_minor, currency, terms, created_at)
         VALUES (?, ${T}, 'plan', ?, 1, ?, 40000, 'AED', ?::jsonb, now())`,
        [
          randomUUID(),
          fromPublicId("plan", plan.id),
          day(-1),
          JSON.stringify({ allowanceMode: "fixed_cycle", sessionsPerCycle: 8 }),
        ],
      ),
    );
    const athlete = newPublicId("athlete");
    const start = {
      athleteId: athlete,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId: plan.id,
      planName: plan.name,
      priceMinor: 40_000,
      cadence: "monthly" as const,
      startsOn: day(),
      sourceKey: `fnd-${randomBytes(6).toString("hex")}`,
    };
    await commerce.startMembership(start, { authData: W.owner });
    await commerce.startMembership(start, { authData: W.owner });
    const grants = await grantsOf(W, athlete);
    expect(grants).toEqual([
      expect.objectContaining({
        source: "allowance",
        units: 8,
        grant_key: expect.stringMatching(/^allowance:/),
      }),
    ]);

    await buyPacks(athlete);
    const q = await commerce.quoteFunding(ask(W, athlete), { authData: W.owner });
    expect(q).toMatchObject({ source: "allowance", units: 1, remainingAfter: 9 });
  });
});

describe("E.10 funding engine", () => {
  it("quotes credits with the cancellation deadline, holds, replays and confirms", async () => {
    const athlete = newPublicId("athlete");
    await buyPacks(athlete);
    const req = ask(W, athlete);
    const q = await commerce.quoteFunding(req, { authData: W.owner });
    expect(q).toMatchObject({ source: "credits", units: 1, remainingAfter: 1, override: false });
    expect(Date.parse(q.cancelDeadline)).toBe(Date.parse(req.session.startsAt) - 24 * 3_600_000);

    const bookingId = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding({ ...req, bookingId }, { authData: W.owner });
    expect(held).toMatchObject({ status: "held", units: 1, source: "pack", bookingId });
    expect(held.id).toMatch(/^bfd_/);
    expect(held.holdExpiresAt).not.toBeNull();
    const again = await commerce.reserveFunding({ ...req, bookingId }, { authData: W.owner });
    expect(again.id).toBe(held.id);
    expect(await buckets(W, athlete)).toEqual({ available: 1, reserved: 1 });

    const confirmed = await commerce.confirmFunding({ bookingId }, { authData: W.owner });
    expect(confirmed).toMatchObject({ status: "reserved", holdExpiresAt: null });

    // Cancel before the deadline: the unit comes back, once.
    const released = await commerce.releaseFunding({ bookingId }, { authData: W.owner });
    expect(released.status).toBe("released");
    await commerce.releaseFunding({ bookingId }, { authData: W.owner });
    expect(await buckets(W, athlete)).toEqual({ available: 2, reserved: 0 });
  });

  it("two bookings racing for the last unit: exactly one wins (AC-06)", async () => {
    const athlete = newPublicId("athlete");
    await buyPacks(athlete);
    await reserve(W, athlete);
    const race = await Promise.allSettled([reserve(W, athlete), reserve(W, athlete)]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = race.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(lost.reason)).toMatch(/No sessions left/);
    expect(await buckets(W, athlete)).toEqual({ available: 0, reserved: 2 });
  });

  it("the last unit under concurrency (spec 058 E.12): 50 runs, exactly one wins each time", async () => {
    const athlete = newPublicId("athlete");
    await buyPacks(athlete);
    await reserve(W, athlete); // one unit left
    for (let run = 0; run < 50; run++) {
      const race = await Promise.allSettled([reserve(W, athlete), reserve(W, athlete)]);
      const won = race.filter((r) => r.status === "fulfilled");
      expect(won, `run ${run}`).toHaveLength(1);
      const lost = race.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(String(lost.reason), `run ${run}`).toMatch(/No sessions left/);
      // Never spent twice: while the winner holds it, nothing is available and two are reserved.
      expect(await buckets(W, athlete), `run ${run}`).toEqual({ available: 0, reserved: 2 });
      // The winner cancels before the deadline: the last unit is free again for the next run.
      const { bookingId } = (won[0] as PromiseFulfilledResult<{ bookingId: string }>).value;
      const out = await commerce.releaseFunding({ bookingId }, { authData: W.owner });
      expect(out.status, `run ${run}`).toBe("released");
    }
    expect(await buckets(W, athlete)).toEqual({ available: 1, reserved: 1 });
  }, 240_000); // 50 races + a ledger read each on a standard hosted runner: the default 30 s is not enough

  it("a late cancel forfeits under the locked policy; an unconfirmed hold expires", async () => {
    const athlete = newPublicId("athlete");
    await buyPacks(athlete);
    const late = await reserve(W, athlete, 2); // starts in 2 h: inside the 24 h window
    await commerce.confirmFunding({ bookingId: late.bookingId }, { authData: W.owner });
    const out = await commerce.releaseFunding({ bookingId: late.bookingId }, { authData: W.owner });
    expect(out.status).toBe("forfeited");

    await reserve(W, athlete);
    // Also expires the earlier race's unconfirmed holds in this academy.
    expect(await expireHolds(W.tenantId, new Date(Date.now() + 3_600_000))).toBeGreaterThan(0);
    expect(await buckets(W, athlete)).toEqual({ available: 1, reserved: 0, forfeited: 1 });
  });

  it("refuses when nothing can fund it, and keeps other tenants out", async () => {
    const athlete = newPublicId("athlete");
    await expect(reserve(W, athlete)).rejects.toThrow(/No sessions left/);
    expect(await commerce.quoteFunding(ask(W, athlete), { authData: W.owner })).toMatchObject({
      source: "none",
      reason: "no_eligible_source",
    });

    await buyPacks(athlete);
    const mine = await reserve(W, athlete);
    // Another academy sees neither the lot nor the booking.
    expect(
      await commerce.quoteFunding(ask(other, athlete), { authData: other.owner }),
    ).toMatchObject({ source: "none" });
    await expect(
      commerce.confirmFunding({ bookingId: mine.bookingId }, { authData: other.owner }),
    ).rejects.toThrow(/not found/);
  });

  it("rejects malformed ids and dates", async () => {
    await expect(
      commerce.quoteFunding(
        { ...ask(W, newPublicId("athlete")), athleteId: "ath_nope" },
        { authData: W.owner },
      ),
    ).rejects.toThrow();
    const bad = ask(W, newPublicId("athlete"));
    await expect(
      commerce.quoteFunding(
        { ...bad, session: { ...bad.session, date: "tomorrow" } },
        { authData: W.owner },
      ),
    ).rejects.toThrow(/date/);
  });
});
