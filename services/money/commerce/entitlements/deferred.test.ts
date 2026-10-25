import { randomBytes } from "node:crypto";

import { reverseEntries, unitMoves } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../lib/testing";
import { systemActor, writeOp, type Tx } from "../op";
import { getOrm } from "../orm";
import { makeWorld, type World } from "../test-world";
import { postUnits } from "./consumption";
import { carryDeferred, deferLot } from "./deferred";
import { grantUnits } from "./units";

/*
 * Spec 058 §6 (ACA-517): session lots on the money ledger. A paid pack defers its line net; use,
 * forfeit, expiry and corrections true the lot's deferred balance up to live units × unit value
 * (revenue_recognised / deferred_breakage / revenue_reversed); a carry-over moves value lot to
 * lot; a voided cycle invoice releases its lot; `revenue.recognition = invoice` defers nothing;
 * the roll-forward's money columns are the ledger and reconcile with the units.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const today = () => new Date().toISOString().slice(0, 10);

let W: World;
let I: World;

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

const op = <R>(w: World, fn: (tx: Tx) => Promise<R>) =>
  writeOp(
    systemActor(w.tenantId, "deferred revenue test"),
    { op: "deferredTest", key: `dt-${randomBytes(8).toString("hex")}`, request: {} },
    fn,
  );

/** The lot's deferred balance (credit-normal) and what it released to revenue / breakage. */
const lotMoney = async (w: World, lot: string) => {
  const [r] = await sql<{ deferred: string; revenue: string; breakage: string }>(
    w,
    `SELECT (SELECT -COALESCE(SUM(amount_minor), 0) FROM ledger_entries
              WHERE tenant_id = ${T} AND lot_id = ?)::text AS deferred,
            (-COALESCE(SUM(o.amount_minor) FILTER (WHERE o.account = 'revenue'), 0))::text AS revenue,
            (-COALESCE(SUM(o.amount_minor) FILTER (WHERE o.account = 'breakage'), 0))::text AS breakage
       FROM ledger_entries o
      WHERE o.tenant_id = ${T} AND o.lot_id IS NULL
        AND o.txn_id IN (SELECT txn_id FROM ledger_entries WHERE tenant_id = ${T} AND lot_id = ?)`,
    [lot, lot],
  );
  return {
    deferred: Number(r!.deferred),
    revenue: Number(r!.revenue),
    breakage: Number(r!.breakage),
  };
};

async function packProduct(w: World, credits: number, priceMinor: number) {
  const p = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "session_pack",
      name: `${credits}-session pack`,
      description: "Sessions",
      priceMinor,
      currency: "AED",
      returnWindowDays: null,
      variants: [],
      sessions: credits,
      active: true,
    },
    { authData: w.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: p.id,
      effectiveFrom: today(),
      priceMinor,
      currency: "AED",
      terms: { credits },
    },
    { authData: w.owner },
  );
  return p.id;
}

/** Buy and pay a pack for `athleteId`; answers the lot (uuid) and the invoice line's net. */
async function paidPack(w: World, productId: string, athleteId: string) {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: w.family.userID,
      scopeId: w.dubai.id,
      lines: [{ productId, quantity: 1, athleteId }],
      submit: true,
    },
    { authData: w.owner },
  );
  await commerce.recordInvoicePayment(
    {
      id: o.invoice!.id,
      idempotencyKey: idem(),
      method: "cash",
      amountMinor: o.total.amountMinor,
      reference: `RCPT-${randomBytes(3).toString("hex")}`,
    },
    { authData: w.finance },
  );
  const [lot] = await sql<{ id: string; net: string }>(
    w,
    `SELECT g.id::text AS id, (i.lines->0->>'netMinor') AS net
       FROM entitlement_grants g JOIN invoices i ON i.tenant_id = g.tenant_id AND i.id = g.invoice_id
      WHERE g.tenant_id = ${T} AND g.invoice_id = ?`,
    [fromPublicId("invoice", o.invoice!.id)],
  );
  return { lot: lot!.id, net: Number(lot!.net), athleteUuid: fromPublicId("athlete", athleteId) };
}

beforeAll(async () => {
  W = await makeWorld("dfr");
  I = await makeWorld("dfi");
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "revenue.recognition", value: "invoice" },
    { authData: I.owner },
  );
});

describe("ACA-517 deferred revenue for session lots", () => {
  it("a paid pack defers its net; use, forfeit, correction and expiry true it up", async () => {
    const { lot, net, athleteUuid } = await paidPack(
      W,
      await packProduct(W, 3, 10_000),
      W.athleteId,
    );
    expect(net).toBeGreaterThan(0);
    expect(await lotMoney(W, lot)).toEqual({ deferred: net, revenue: -net, breakage: 0 });
    const unit = Math.floor(net / 3);

    const consume = (key: string) =>
      op(W, (tx) =>
        postUnits(
          tx,
          { kind: "consume_direct", key, athleteId: athleteUuid },
          unitMoves.consume_direct(lot, 1),
        ),
      );
    await consume("dt-consume-1");
    expect((await lotMoney(W, lot)).deferred).toBe(net - unit);
    // A replayed unit txn posts nothing more.
    await consume("dt-consume-1");
    expect((await lotMoney(W, lot)).deferred).toBe(net - unit);

    // The attendance correction gives the unit back: revenue reversed.
    await op(W, (tx) =>
      postUnits(
        tx,
        { kind: "reverse", key: "dt-reverse-1", athleteId: athleteUuid },
        reverseEntries(unitMoves.consume_direct(lot, 1)),
      ),
    );
    expect((await lotMoney(W, lot)).deferred).toBe(net);

    // Reserve + late-cancel forfeit, then the rest expires.
    await op(W, async (tx) => {
      await postUnits(
        tx,
        { kind: "reserve", key: "dt-reserve-2", athleteId: athleteUuid },
        unitMoves.reserve(lot, 1),
      );
      await postUnits(
        tx,
        { kind: "forfeit", key: "dt-forfeit-2", athleteId: athleteUuid },
        unitMoves.forfeit(lot, 1),
      );
    });
    expect((await lotMoney(W, lot)).deferred).toBe(net - unit);
    await op(W, (tx) =>
      postUnits(
        tx,
        { kind: "expire", key: "dt-expire-3", athleteId: athleteUuid },
        unitMoves.expire(lot, 2),
      ),
    );
    // Fully spent: nothing deferred, the net split between revenue (forfeit) and breakage (expiry).
    expect(await lotMoney(W, lot)).toEqual({
      deferred: 0,
      revenue: unit - net,
      breakage: net - unit,
    });
    const kinds = await sql<{ kind: string }>(
      W,
      `SELECT DISTINCT t.kind FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
        WHERE t.tenant_id = ${T} AND e.lot_id = ? ORDER BY t.kind`,
      [lot],
    );
    expect(kinds.map((k) => k.kind)).toEqual([
      "deferred_breakage",
      "revenue_deferred",
      "revenue_recognised",
      "revenue_reversed",
    ]);
  });

  it("the roll-forward's money is the ledger and reconciles with live units × unit value", async () => {
    const { lot, net, athleteUuid } = await paidPack(
      W,
      await packProduct(W, 4, 9_999),
      W.athlete2Id,
    );
    await op(W, (tx) =>
      postUnits(
        tx,
        { kind: "consume_direct", key: `dt-rf-${lot}`, athleteId: athleteUuid },
        unitMoves.consume_direct(lot, 1),
      ),
    );
    const r = await commerce.sessionReport({ from: today(), to: today() }, { authData: W.finance });
    const aed = r.rollForward.find((x) => x.currency === "AED")!;
    const [ledger] = await sql<{ s: string }>(
      W,
      `SELECT (-COALESCE(SUM(amount_minor), 0))::text AS s FROM ledger_entries
        WHERE tenant_id = ${T} AND account = 'deferred_revenue'`,
    );
    expect(aed.closingMinor).toBe(Number(ledger!.s));
    expect(aed.closingMinor - aed.openingMinor).toBe(
      aed.grantedMinor - aed.usedMinor - aed.forfeitedMinor - aed.expiredMinor + aed.otherMinor,
    );
    // This lot: 3 live units at ⌊net ÷ 4⌋, the remainder riding on the last one.
    expect((await lotMoney(W, lot)).deferred).toBe(net - Math.floor(net / 4));
  });

  it("a carry-over moves the carried units' value onto the new lot", async () => {
    const athleteUuid = fromPublicId("athlete", newPublicId("athlete"));
    const payerUuid = fromPublicId("user", W.family.userID);
    const out = await op(W, async (tx) => {
      const a = await grantUnits(tx, {
        key: `dt-carry-a:${athleteUuid}`,
        source: "allowance",
        athleteUuid,
        payerUuid,
        units: 3,
        validFrom: today(),
        expiresOn: today(),
      });
      await deferLot(tx, {
        uuid: a.id!,
        valueMinor: 900,
        currency: "AED",
        invoiceId: null,
        costCentre: null,
      });
      const b = await grantUnits(tx, {
        key: `dt-carry-b:${athleteUuid}`,
        source: "carryover",
        athleteUuid,
        payerUuid,
        units: 2,
        validFrom: today(),
        expiresOn: today(),
      });
      await postUnits(
        tx,
        { kind: "expire", key: `carryover:${a.id}`, athleteId: athleteUuid, skipDeferred: true },
        unitMoves.expire(a.id!, 2),
      );
      await carryDeferred(tx, a.id!, b.id!);
      return { a: a.id!, b: b.id! };
    });
    expect((await lotMoney(W, out.a)).deferred).toBe(300);
    expect((await lotMoney(W, out.b)).deferred).toBe(600);
  });

  it("voiding a plan cycle's invoice releases its lot's deferral", async () => {
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Squad 4",
        cadence: "monthly",
        priceMinor: 40_000,
        currency: "AED",
        teamId: null,
        description: "Four sessions a month",
        active: true,
      },
      { authData: W.owner },
    );
    await commerce.publishPriceVersion(
      {
        idempotencyKey: idem(),
        offerId: plan.id,
        effectiveFrom: today(),
        priceMinor: 40_000,
        currency: "AED",
        terms: { allowanceMode: "fixed_cycle", sessionsPerCycle: 4 },
      },
      { authData: W.owner },
    );
    const m = await commerce.startMembership(
      {
        athleteId: W.athleteId,
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        planId: plan.id,
        planName: "Squad 4",
        priceMinor: 40_000,
        cadence: "monthly",
        startsOn: today(),
        sourceKey: `dfr-${randomBytes(6).toString("hex")}`,
      },
      { authData: W.owner },
    );
    const [row] = await sql<{ lot: string; inv: string }>(
      W,
      `SELECT g.id::text AS lot, i.id::text AS inv FROM entitlement_grants g
         JOIN invoices i ON i.tenant_id = g.tenant_id AND i.membership_id = g.membership_id
        WHERE g.tenant_id = ${T} AND g.membership_id = ?`,
      [fromPublicId("membership", m.id)],
    );
    const before = await lotMoney(W, row!.lot);
    expect(before.deferred).toBeGreaterThan(0);
    const inv = (await commerce.adminInvoices({}, { authData: W.finance })).invoices.find(
      (i) => fromPublicId("invoice", i.id) === row!.inv,
    )!;
    const res = await commerce.voidInvoices(
      { idempotencyKey: idem(), invoiceIds: [inv.id], reason: "Waived this month" },
      { authData: W.finance },
    );
    expect(res.ok).toEqual([inv.id]);
    expect((await lotMoney(W, row!.lot)).deferred).toBe(0);
    // Closed: using a unit afterwards earns nothing more.
    const athleteUuid = fromPublicId("athlete", W.athleteId);
    await op(W, (tx) =>
      postUnits(
        tx,
        { kind: "consume_direct", key: `dt-void-${row!.lot}`, athleteId: athleteUuid },
        unitMoves.consume_direct(row!.lot, 1),
      ),
    );
    expect((await lotMoney(W, row!.lot)).deferred).toBe(0);
  });

  it("on invoice books (`revenue.recognition = invoice`) nothing is deferred", async () => {
    const { lot } = await paidPack(I, await packProduct(I, 2, 5_000), I.athleteId);
    const [n] = await sql<{ n: number }>(
      I,
      `SELECT COUNT(*)::int AS n FROM ledger_entries WHERE tenant_id = ${T} AND lot_id = ?`,
      [lot],
    );
    expect(n!.n).toBe(0);
  });
});
