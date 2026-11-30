import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import type {
  SessionBookingChangedV1,
  SessionChangedV1,
} from "../../../../../../academorix/scheduling/src/infra/topics";
import { linkedAthletes } from "../../../../../../academorix/people/src/__tests__/testing";
import { idem } from "#lib/testing";
import { systemActor, writeOp } from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { onSessionBookingChanged, onSessionChanged } from "../listeners/consumption.listener";
import { PAY_SHEET, type FundingQuoteRequest } from "../actions/funding.action";
import { raisePaygInvoice } from "../functions/payg.function";

/*
 * ACA-2201 (spec 058 E.22, brief 5.4): the academy cancels a session with pay-as-you-go money
 * already on it. The family did not cancel, so the money ALWAYS comes back, whatever the policy's
 * `academyCancel` says and however late the cancel is; a family's own late cancel keeps it. The
 * policy decides only whether units earn a make-up lot (a PAYG booking draws none). There is no
 * "refund" option; a version stored with the old value reads as `release`.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const today = () => new Date().toISOString().slice(0, 10);

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

/** An academy with a 100.00 AED pay-as-you-go rate, taking PAYG online at booking. */
async function academy(label: string, terms: Record<string, unknown>) {
  const w = await makeWorld(label);
  const athletes = await linkedAthletes(w.tenantId, w.family.userID);
  const policy = randomUUID();
  await sql(
    w,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [policy, w.rootPath, JSON.stringify({ paygMode: "online", ...terms })],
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
  return { w, policy, athletes };
}

const ask = (
  w: World,
  athleteId: string,
  session: { id: string; startsInHours: number },
): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + session.startsInHours * HOUR).toISOString();
  return {
    athleteId,
    payerUserId: w.family.userID,
    paygAuthorized: true,
    clientCaps: [PAY_SHEET],
    session: {
      sessionId: session.id,
      kind: "training",
      scopePath: w.rootPath,
      startsAt,
      date: startsAt.slice(0, 10),
    },
  };
};

/** The academy calls the session off (the scheduling event commerce consumes). */
const academyCancel = (w: World, eventId: string): SessionChangedV1 => ({
  version: 1,
  dedupeKey: `cancelled:${eventId}:1`,
  tenantId: w.tenantId,
  eventId,
  teamId: newPublicId("team"),
  scopePath: w.rootPath,
  kind: "cancelled",
  title: "Training",
  startsAt: new Date(Date.now() + 2 * HOUR).toISOString(),
  endsAt: new Date(Date.now() + 3 * HOUR).toISOString(),
  previousStartsAt: null,
  previousEndsAt: null,
  reason: "pitch closed",
  athleteIds: [],
  occurredAt: new Date().toISOString(),
});

const payCash = (w: World, invoiceId: string, amountMinor: number) =>
  commerce.recordInvoicePayment(
    { id: invoiceId, idempotencyKey: idem(), method: "cash", amountMinor, reference: "RCPT-AC" },
    { authData: w.finance },
  );

const paygKey = (booking: string) => `payg:${fromPublicId("sessionBooking", booking)}`;

interface ChargeRow {
  status: string;
  invoice_id: string | null;
  invoice_status: string | null;
  total: string;
}

const charge = async (w: World, booking: string) =>
  (
    await sql<ChargeRow>(
      w,
      `SELECT o.status, o.invoice_id, i.status AS invoice_status, o.total_minor::text AS total
         FROM orders o LEFT JOIN invoices i ON i.id = o.invoice_id
        WHERE o.external_ref = ? ORDER BY o.created_at LIMIT 1`,
      [paygKey(booking)],
    )
  )[0]!;

const refundsOf = (w: World, invoiceId: string) =>
  sql<{ amount: string; destination: string; status: string }>(
    w,
    `SELECT amount_minor::text AS amount, destination, status FROM refunds WHERE invoice_id = ?`,
    [invoiceId],
  );

const fundingStatus = async (w: World, booking: string) =>
  (
    await sql<{ status: string }>(w, `SELECT status FROM booking_fundings WHERE booking_id = ?`, [
      fromPublicId("sessionBooking", booking),
    ])
  )[0]?.status;

const makeUpLots = async (w: World, booking: string) =>
  (
    await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM entitlement_grants WHERE grant_key = ?`,
      [`make_up:${fromPublicId("sessionBooking", booking)}`],
    )
  )[0]!.n;

/** Policy terms an academy can hold: both live options, and the removed `refund` as an old row has it. */
const POLICIES: { name: string; terms: Record<string, unknown> }[] = [
  { name: "make_up (the default)", terms: {} },
  { name: "release", terms: { academyCancel: "release" } },
  { name: "refund (removed, stored on an old version)", terms: { academyCancel: "refund" } },
];

describe("an academy cancel with pay-as-you-go money (ACA-2201)", () => {
  for (const { name, terms } of POLICIES) {
    it(`gives every PAYG charge back under a ${name} policy: unpaid voided, part-paid split, paid to the wallet`, async () => {
      const { w, athletes } = await academy(`ac2201-${name.slice(0, 4)}`, terms);
      const session = { id: newPublicId("event"), startsInHours: 72 };
      const book = async () => {
        const booking = newPublicId("sessionBooking");
        const held = await commerce.reserveFunding(
          { ...ask(w, athletes.next(), session), bookingId: booking },
          { authData: w.family },
        );
        expect(held.status).toBe("held");
        return { booking, due: held.paymentDue! };
      };
      const unpaid = await book();
      const part = await book();
      const paid = await book();
      await payCash(w, part.due.invoiceId, 4_000);
      await payCash(w, paid.due.invoiceId, paid.due.amountMinor);

      const called = academyCancel(w, session.id);
      await onSessionChanged(called);
      // The same message again (a redelivery) changes nothing.
      await onSessionChanged(called);

      for (const b of [unpaid, part, paid]) {
        expect(await fundingStatus(w, b.booking)).toBe("released");
        // A PAYG booking draws no units, so there is no make-up lot under any policy.
        expect(await makeUpLots(w, b.booking)).toBe(0);
      }

      // Unpaid: the invoice is voided, nothing was taken, nothing is refunded.
      expect(await charge(w, unpaid.booking)).toMatchObject({
        status: "cancelled",
        invoice_status: "void",
      });
      expect(await refundsOf(w, fromPublicId("invoice", unpaid.due.invoiceId))).toEqual([]);

      // Part-paid: what was paid goes back to the wallet once, the rest is credited, nobody chases it.
      const p = await charge(w, part.booking);
      expect(p).toMatchObject({ status: "cancelled", invoice_status: "paid" });
      expect(await refundsOf(w, fromPublicId("invoice", part.due.invoiceId))).toEqual([
        { amount: "4000", destination: "wallet", status: "processed" },
      ]);

      // Paid in full: the whole amount goes back to the wallet once.
      expect(await charge(w, paid.booking)).toMatchObject({ status: "refunded" });
      expect(await refundsOf(w, fromPublicId("invoice", paid.due.invoiceId))).toEqual([
        {
          amount: String(paid.due.amountMinor),
          destination: "wallet",
          status: "processed",
        },
      ]);
    });
  }

  it("gives the money back however late the cancel is, where a family's own late cancel keeps it", async () => {
    const { w, policy, athletes } = await academy("ac2201late", { paygMode: "invoice_after" });
    // Two reserved PAYG bookings for a session that starts in an hour: the 24 h window is gone.
    const session = { id: newPublicId("event"), startsAt: new Date(Date.now() + HOUR) };
    const reserved = async () => {
      const booking = newPublicId("sessionBooking");
      const athlete = athletes.next();
      await sql(
        w,
        `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
           status, source, draws, units, amount_minor, currency, session_scope_path, policy_version_id,
           cancel_deadline, created_at, updated_at)
         VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'payg', '[]'::jsonb, 1, 10000, 'AED', ?::ltree, ?, ?,
           now(), now())`,
        [
          randomUUID(),
          fromPublicId("sessionBooking", booking),
          fromPublicId("event", session.id),
          fromPublicId("athlete", athlete),
          fromPublicId("user", w.family.userID),
          w.rootPath,
          policy,
          new Date(Date.now() - 23 * HOUR).toISOString(),
        ],
      );
      // The invoice (as the register's mark raises it) and the family's payment at the desk.
      await writeOp(
        systemActor(w.tenantId, "Test invoice"),
        { op: "testRaisePayg", key: `test-raise:${booking}`, request: {} },
        (tx) =>
          raisePaygInvoice(tx, {
            bookingId: fromPublicId("sessionBooking", booking),
            athleteId: fromPublicId("athlete", athlete),
            payerUserId: fromPublicId("user", w.family.userID),
            amountMinor: 10_000,
            currency: "AED",
            sessionScopePath: w.rootPath,
          }),
      );
      const c = await charge(w, booking);
      await payCash(w, toPublicId("invoice", c.invoice_id!), Number(c.total));
      return { booking, athlete, invoiceId: c.invoice_id!, total: c.total };
    };
    const family = await reserved();
    const academyCalled = await reserved();

    // The family cancels late: the unit is forfeited and the money stays.
    const cancelled: SessionBookingChangedV1 = {
      version: 1,
      dedupeKey: `session-booking.cancelled:${family.booking}`,
      tenantId: w.tenantId,
      bookingId: family.booking,
      eventId: session.id,
      athleteId: family.athlete,
      scopePath: w.rootPath,
      kind: "cancelled",
      startsAt: session.startsAt.toISOString(),
      at: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    };
    await onSessionBookingChanged(cancelled);
    expect(await refundsOf(w, family.invoiceId)).toEqual([]);
    expect(await charge(w, family.booking)).toMatchObject({ status: "paid" });

    // The academy cancels the same session at the same late hour: the other booking's money is back.
    await onSessionChanged(academyCancel(w, session.id));
    expect(await fundingStatus(w, academyCalled.booking)).toBe("released");
    expect(await refundsOf(w, academyCalled.invoiceId)).toEqual([
      { amount: academyCalled.total, destination: "wallet", status: "processed" },
    ]);
    expect(await charge(w, academyCalled.booking)).toMatchObject({ status: "refunded" });
    // The family's own late cancel is still kept after the academy's event (it is no longer live).
    expect(await refundsOf(w, family.invoiceId)).toEqual([]);
  });
});
