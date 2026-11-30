import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import type { AttendanceRecordedV1 } from "../../../../../../academorix/attendance/src/infra/topics";
import { idem } from "#lib/testing";
import { systemActor, writeOp } from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { signStripePayload } from "../../commerce/services/stripe.service";
import { linkFamily } from "../../../../../../academorix/people/src/__tests__/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../../commerce/actions/webhook.action";
import { onAttendanceRecorded } from "../listeners/consumption.listener";
import type { FundingQuoteRequest } from "../actions/funding.action";
import { grantUnits } from "../services/units.service";

/*
 * The SOW's acceptance scenarios (v1.0 §14) at the service layer, where the conformance report
 * found them proven only by pure domain tests or only in part (billing day 1, item 9):
 *
 *   AC-01  8 included sessions attended 8 times: allowance 0, no extra, no charge
 *   AC-02  a 9th attendance is an extra; nothing is charged without an authorization
 *   AC-03  an authorized 9th and 10th: at most one charge each, replays included; the 11th waits
 *   AC-08  a pack paid by card: the signed webhook delivered twice grants ONE lot and defers once
 *   AC-11  admin adjustments and waivers are in the audit trail and the ledgers refuse edits
 *   AC-12  a failed card payment for a pack: no paid invoice, no credits
 *   AC-15  a guardian sees each child's units, their invoices and refunds; another family none
 *
 * AC-14 (charges reversed by a correction) lives in `charge-safety.test.ts`.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const SECRET = `sentinel-billing-webhook-${randomBytes(8).toString("hex")}-never-printed`;

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

const event = (type: string, object: Record<string, unknown>) =>
  JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    object: "event",
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  });
const webhook = (body: string) =>
  handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);

const buckets = async (w: World, athleteId: string) =>
  Object.fromEntries(
    (
      await sql<{ bucket: string; n: number }>(
        w,
        `SELECT e.bucket, SUM(e.units)::int AS n FROM entitlement_entries e
           JOIN entitlement_grants g ON g.id = e.grant_id
          WHERE g.tenant_id = ${T} AND g.athlete_id = ? AND e.bucket <> 'issued' GROUP BY e.bucket`,
        [fromPublicId("athlete", athleteId)],
      )
    )
      .filter((r) => r.n !== 0)
      .map((r) => [r.bucket, r.n]),
  );

const present = (w: World, athleteId: string, sessionId: string): AttendanceRecordedV1 => {
  const id = `aev-${randomUUID()}`;
  return {
    version: 1,
    dedupeKey: id,
    attendanceEventId: id,
    tenantId: w.tenantId,
    eventId: sessionId,
    athleteId,
    teamId: newPublicId("team"),
    scopePath: w.rootPath,
    status: "present",
    chargeable: true,
    revision: 1,
    occurredAt: new Date().toISOString(),
  };
};

const ask = (w: World, athleteId: string, days: number): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + days * 24 * HOUR).toISOString();
  return {
    athleteId,
    payerUserId: w.family.userID,
    session: {
      sessionId: newPublicId("event"),
      kind: "training",
      scopePath: w.rootPath,
      startsAt,
      date: startsAt.slice(0, 10),
    },
  };
};

async function grantFor(w: World, athleteId: string, source: "allowance" | "pack", units: number) {
  return writeOp(
    systemActor(w.tenantId, "Test grant"),
    { op: "testGrant", key: `test-grant:${athleteId}:${source}`, request: { athleteId } },
    (tx) =>
      grantUnits(tx, {
        key: `test:${athleteId}:${source}`,
        source,
        athleteUuid: fromPublicId("athlete", athleteId),
        payerUuid: fromPublicId("user", w.family.userID),
        units,
        validFrom: new Date().toISOString().slice(0, 10),
        expiresOn: new Date(Date.now() + 40 * 24 * HOUR).toISOString().slice(0, 10),
      }),
  );
}

const ordersLike = async (w: World, prefix: string) =>
  Number(
    (
      await sql<{ n: string }>(
        w,
        `SELECT COUNT(*)::text AS n FROM orders WHERE starts_with(external_ref, ?)`,
        [prefix],
      )
    )[0]!.n,
  );

let W: World;
let other: World;
let pack: string;

beforeAll(async () => {
  W = await makeWorld("acc");
  other = await makeWorld("acc2");
  await sql(
    W,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [randomUUID(), W.rootPath, JSON.stringify({ extrasMode: "preauthorized" })],
  );
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value: "entitlements" },
    { authData: W.owner },
  );
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: W.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      priceMinor: 18_000,
      currency: "AED",
    },
    { authData: W.owner },
  );
  pack = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "Starter pack",
        description: "Three sessions",
        priceMinor: 40_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 3,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("AC-01 / AC-02 / AC-03: a plan of 8 sessions, then extras", () => {
  const athlete = newPublicId("athlete");
  // Booked by the family as the child's guardian (re-review M).
  beforeAll(() => linkFamily(W.tenantId, W.family.userID, [athlete]));
  const extraKey = (session: string) =>
    `extra:${fromPublicId("athlete", athlete)}:${fromPublicId("event", session)}`;

  it("AC-01: 8 of 8 attended — allowance at zero, 8 consumed, no extra, no charge", async () => {
    await grantFor(W, athlete, "allowance", 8);
    for (let i = 1; i <= 8; i++) {
      const req = ask(W, athlete, i);
      const booking = newPublicId("sessionBooking");
      const f = await commerce.reserveFunding(
        { ...req, bookingId: booking },
        { authData: W.family },
      );
      expect(f.source).toBe("allowance");
      await commerce.confirmFunding({ bookingId: booking }, { authData: W.family });
      await onAttendanceRecorded(present(W, athlete, req.session.sessionId));
    }
    expect(await buckets(W, athlete)).toEqual({ consumed: 8 });
    const extras = await sql<{ n: string }>(
      W,
      `SELECT COUNT(*)::text AS n FROM extra_sessions WHERE athlete_id = ?`,
      [fromPublicId("athlete", athlete)],
    );
    expect(extras[0]!.n).toBe("0");
    expect(await ordersLike(W, `extra:${fromPublicId("athlete", athlete)}:`)).toBe(0);
    expect(await ordersLike(W, "payg:")).toBe(0);
  });

  it("AC-02: the 9th attendance is an extra waiting for the parent; nothing is charged", async () => {
    const ninth = newPublicId("event");
    await onAttendanceRecorded(present(W, athlete, ninth));
    const rows = await sql<{ id: string; status: string; order_id: string | null }>(
      W,
      `SELECT id::text AS id, status, order_id::text AS order_id FROM extra_sessions
        WHERE extra_key = ?`,
      [extraKey(ninth)],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "pending_authorization", order_id: null });
    expect(await ordersLike(W, `extra:${fromPublicId("athlete", athlete)}:`)).toBe(0);
    const asked = await sql<{ n: string }>(
      W,
      `SELECT COUNT(*)::text AS n FROM event_outbox WHERE topic = 'entitlement-notice'
          AND payload->>'kind' = 'extra_approval'
          AND payload->>'extraId' = ?`,
      [toPublicId("extraSession", rows[0]!.id)],
    );
    expect(asked[0]!.n).toBe("1");
    // The 9th stays waiting: the authorization below is given after it, and covers only later marks.
  });

  it("AC-03: an authorized 10th and 11th are charged once each, replays included; the 12th waits", async () => {
    await commerce.giveExtraAuthorization(
      {
        idempotencyKey: idem(),
        athleteId: athlete,
        scope: "standing",
        maxPerMonth: 2,
        consentVersion: "extras-2026-11",
        payerUserId: W.family.userID,
      },
      { authData: W.owner },
    );
    const s10 = newPublicId("event");
    const s11 = newPublicId("event");
    const m10 = present(W, athlete, s10);
    const m11 = present(W, athlete, s11);
    await onAttendanceRecorded(m10);
    await onAttendanceRecorded(m11);
    await onAttendanceRecorded(m10); // redelivered
    await onAttendanceRecorded(m11);
    await onAttendanceRecorded({ ...present(W, athlete, s10), revision: 1 }); // another device, same mark
    for (const s of [s10, s11]) {
      const orders = await sql<{ status: string }>(
        W,
        `SELECT status FROM orders WHERE external_ref = ? OR external_ref LIKE ?`,
        [extraKey(s), `${extraKey(s)}:r%`],
      );
      expect(orders).toEqual([{ status: "pending_payment" }]);
    }
    const s12 = newPublicId("event");
    await onAttendanceRecorded(present(W, athlete, s12));
    const [twelfth] = await sql<{ status: string }>(
      W,
      `SELECT status FROM extra_sessions WHERE extra_key = ?`,
      [extraKey(s12)],
    );
    expect(twelfth!.status).toBe("pending_authorization");
    expect(await ordersLike(W, `extra:${fromPublicId("athlete", athlete)}:`)).toBe(2);
  });
});

/** A pack order for a child, paid with the app's split sheet: all by card (an intent). */
async function packByCard(athleteId: string) {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.rootScopeId,
      lines: [{ productId: pack, quantity: 1, athleteId }],
      submit: true,
    },
    { authData: W.owner },
  );
  const paid = await commerce.payWithSplit(
    { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
    { authData: W.family },
  );
  return { o, paid };
}

describe("AC-08 / AC-12: pack payments by card", () => {
  it("AC-08: the signed webhook delivered twice (and a new event for the same intent) grants one lot", async () => {
    const athlete = newPublicId("athlete");
    const { o, paid } = await packByCard(athlete);
    const intent = {
      id: paid.paymentIntent!.providerRef,
      object: "payment_intent",
      amount: o.total.amountMinor,
      currency: "aed",
      status: "succeeded",
      metadata: { tenant_id: W.tenantId, invoice_id: paid.invoice.id },
    };
    const body = event("payment_intent.succeeded", intent);
    expect(await webhook(body)).toEqual({ status: 200, outcome: "applied" });
    expect(await webhook(body)).toEqual({ status: 200, outcome: "duplicate" });
    expect((await webhook(event("payment_intent.succeeded", intent))).status).toBe(200);
    const lots = await sql<{ id: string; units: number }>(
      W,
      `SELECT id::text AS id, units FROM entitlement_grants WHERE athlete_id = ? AND source = 'pack'`,
      [fromPublicId("athlete", athlete)],
    );
    expect(lots).toHaveLength(1);
    expect(lots[0]!.units).toBe(3);
    const deferred = await sql<{ n: string }>(
      W,
      `SELECT COUNT(*)::text AS n FROM deferred_revenue_lots WHERE grant_id = ?`,
      [lots[0]!.id],
    );
    expect(deferred[0]!.n).toBe("1");
    expect(await buckets(W, athlete)).toEqual({ available: 3 });
  });

  it("AC-12: a failed card payment leaves the pack invoice unpaid and grants nothing", async () => {
    const athlete = newPublicId("athlete");
    const { paid } = await packByCard(athlete);
    const body = event("payment_intent.payment_failed", {
      id: paid.paymentIntent!.providerRef,
      object: "payment_intent",
      amount: paid.byCard.amountMinor,
      currency: "aed",
      status: "requires_payment_method",
      last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" },
      metadata: { tenant_id: W.tenantId, invoice_id: paid.invoice.id },
    });
    expect((await webhook(body)).status).toBe(200);
    const inv = await sql<{ status: string }>(W, `SELECT status FROM invoices WHERE id = ?`, [
      fromPublicId("invoice", paid.invoice.id),
    ]);
    expect(inv[0]!.status).not.toBe("paid");
    expect(await buckets(W, athlete)).toEqual({});
  });
});

describe("AC-11: adjustments and waivers are audited and can't be edited", () => {
  it("an adjustment and a waived extra leave an audit record with actor and reason", async () => {
    const athlete = newPublicId("athlete");
    await grantFor(W, athlete, "pack", 2);
    const adjusted = await commerce.adjustEntitlement(
      { idempotencyKey: idem(), athleteId: athlete, units: -1, reason: "Duplicate grant removed" },
      { authData: W.owner },
    );
    expect(adjusted.availableAfter).toBe(1);
    const [txn] = await sql<{ id: string; reason: string; actor: string | null }>(
      W,
      `SELECT id::text AS id, reason, actor_user_id::text AS actor FROM entitlement_txns
        WHERE kind = 'adjust' AND athlete_id = ?`,
      [fromPublicId("athlete", athlete)],
    );
    expect(txn).toMatchObject({ reason: "Duplicate grant removed" });
    expect(txn!.actor).toBe(fromPublicId("user", W.owner.userID!));

    // An extra (no units left for this one) waived by staff.
    const lone = newPublicId("athlete");
    await grantFor(W, lone, "pack", 1);
    await onAttendanceRecorded(present(W, lone, newPublicId("event")));
    await onAttendanceRecorded(present(W, lone, newPublicId("event")));
    const [x] = await sql<{ id: string }>(
      W,
      `SELECT id::text AS id FROM extra_sessions WHERE athlete_id = ?`,
      [fromPublicId("athlete", lone)],
    );
    await commerce.decideExtraSession(
      {
        idempotencyKey: idem(),
        id: toPublicId("extraSession", x!.id),
        decision: "waive",
        reason: "First visit, on the house",
      },
      { authData: W.owner },
    );
    const audits = await sql<{ action: string; reason: string }>(
      W,
      `SELECT payload->>'action' AS action, payload->>'reason' AS reason FROM event_outbox
        WHERE topic = 'audit-recorded'
          AND payload->>'action' IN ('entitlement.adjusted', 'extra_session.waived')
          AND (payload->'target'->>'id' = ? OR payload->'target'->>'id' = ?)
        ORDER BY payload->>'action'`,
      [athlete, toPublicId("extraSession", x!.id)],
    );
    expect(audits).toEqual([
      { action: "entitlement.adjusted", reason: "Duplicate grant removed" },
      { action: "extra_session.waived", reason: "First visit, on the house" },
    ]);
    // The unit ledger is append-only: history is corrected by reversals, never edited.
    await expect(
      sql(W, `UPDATE entitlement_txns SET reason = 'edited' WHERE id = ?`, [txn!.id]),
    ).rejects.toThrow();
    await expect(
      sql(W, `DELETE FROM entitlement_entries WHERE txn_id = ?`, [txn!.id]),
    ).rejects.toThrow();
  });
});

describe("AC-15: a guardian's view of each child", () => {
  it("per-child units, invoices and refunds; another family sees none of it", async () => {
    const kidA = newPublicId("athlete");
    const kidB = newPublicId("athlete");
    const pay = async (athleteId: string) => {
      const o = await commerce.createOrderEndpoint(
        {
          idempotencyKey: idem(),
          payerUserId: W.family.userID,
          scopeId: W.rootScopeId,
          lines: [{ productId: pack, quantity: 1, athleteId }],
          submit: true,
        },
        { authData: W.owner },
      );
      await commerce.recordInvoicePayment(
        {
          id: o.invoice!.id,
          idempotencyKey: idem(),
          method: "cash",
          amountMinor: o.total.amountMinor,
          reference: "RCPT-AC15",
        },
        { authData: W.finance },
      );
      return o;
    };
    const oA = await pay(kidA);
    const oB = await pay(kidB);
    // Book one of B's credits (as B's guardian).
    await linkFamily(W.tenantId, W.family.userID, [kidB]);
    await commerce.reserveFunding(
      { ...ask(W, kidB, 3), bookingId: newPublicId("sessionBooking") },
      { authData: W.family },
    );
    // A small goodwill refund on A's pack (to the wallet).
    const refund = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId: oA.invoice!.id,
        amountMinor: 1_000,
        destination: "wallet",
        reason: "other",
        note: "Goodwill",
      },
      { authData: W.finance },
    );
    if (refund.status === "pending_approval")
      await commerce.decideRefunds(
        { idempotencyKey: idem(), refundIds: [refund.id], approve: true, note: "ok" },
        { authData: W.owner },
      );

    const units = await commerce.myEntitlements({ authData: W.family });
    const byKid = new Map(units.children.map((c) => [c.athleteId, c]));
    // The goodwill refund took back its share of A's credits (1 of 3, rounded up — R3).
    expect(byKid.get(kidA)).toMatchObject({ available: 2, reserved: 0 });
    expect(byKid.get(kidB)).toMatchObject({ available: 2, reserved: 1 });

    const invoices = await commerce.familyInvoices({}, { authData: W.family });
    const mine = invoices.invoices.filter((i) => i.athleteId === kidA || i.athleteId === kidB);
    expect(mine.map((i) => i.id).sort()).toEqual([oA.invoice!.id, oB.invoice!.id].sort());
    const wallet = await commerce.wallet({}, { authData: W.family });
    expect(wallet.grants.some((g) => g.source === "refund" && g.amountMinor === 1_000)).toBe(true);

    // Another family (same academy) and another academy see none of it.
    const theirs = await commerce.myEntitlements({ authData: W.family2 });
    expect(theirs.children.map((c) => c.athleteId)).not.toContain(kidA);
    expect(theirs.children.map((c) => c.athleteId)).not.toContain(kidB);
    const theirInvoices = await commerce.familyInvoices({}, { authData: W.family2 });
    expect(theirInvoices.invoices.map((i) => i.id)).not.toContain(oA.invoice!.id);
    const elsewhere = await commerce.myEntitlements({ authData: other.family });
    expect(elsewhere.children).toEqual([]);
  });
});
