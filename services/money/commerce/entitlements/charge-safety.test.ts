import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, settings, tenancy } from "~encore/clients";

import type {
  AttendanceCorrectedV1,
  AttendanceRecordedV1,
} from "../../../academy/attendance/events";
import type { SessionBookingChangedV1 } from "../../../academy/scheduling/events";
import { idem } from "../../../lib/testing";
import { systemActor, writeOp } from "../op";
import { getOrm } from "../orm";
import { makeWorld, type World } from "../test-world";
import {
  onAttendanceCorrected,
  onAttendanceRecorded,
  onSessionBookingChanged,
} from "./consumption";
import { expireHolds, type FundingQuoteRequest } from "./funding";
import { endHoldOnFailedPayment } from "./payg";

/*
 * Billing day 1, slice 1 (owner decisions 2026-11-14): charge safety and pay as you go.
 *
 *   R1 / AC-14  a correction ends with exactly ONE live charge (PAYG and extras), corrections stay
 *               reversals plus new rows
 *   R2          a cancelled, part-paid PAYG booking gives back what was paid and is no longer chased
 *   R3          a refunded pack takes back its unused credits and flags the used ones
 *   D4          online-at-booking takes the payment BEFORE the booking is confirmed
 *   D6          PAYG owed while the academy was paused (at the mark) is held for staff, once
 *   item 6      a waitlist offer's hold never raises a charge
 *   D7          a parent approves an extra only before its session starts
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const today = () => new Date().toISOString().slice(0, 10);

type Mark = AttendanceRecordedV1["status"];

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** An academy funding bookings, with a 100.00 AED pay-as-you-go rate and a policy version. */
async function academy(label: string, terms: Record<string, unknown>) {
  const w = await makeWorld(label);
  const policy = randomUUID();
  await sql(
    w,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [policy, w.rootPath, JSON.stringify(terms)],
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
  return { w, policy };
}

/** A reserved pay-as-you-go funding, as the funding engine writes it. */
async function paygFunding(w: World, policy: string, deadline = new Date(Date.now() + 48 * HOUR)) {
  const b = {
    athlete: newPublicId("athlete"),
    session: newPublicId("event"),
    booking: newPublicId("sessionBooking"),
  };
  await sql(
    w,
    `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
       status, source, draws, units, amount_minor, currency, session_scope_path, policy_version_id,
       cancel_deadline, created_at, updated_at)
     VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'payg', '[]'::jsonb, 1, 10000, 'AED', ?::ltree, ?, ?,
       now(), now())`,
    [
      randomUUID(),
      fromPublicId("sessionBooking", b.booking),
      fromPublicId("event", b.session),
      fromPublicId("athlete", b.athlete),
      fromPublicId("user", w.family.userID),
      w.rootPath,
      policy,
      deadline.toISOString(),
    ],
  );
  return b;
}

const mark = (
  w: World,
  b: { session: string; athlete: string },
  status: Mark,
  revision: number,
  extra: Partial<AttendanceRecordedV1> = {},
): AttendanceRecordedV1 => {
  const id = `aev-${randomUUID()}`;
  return {
    version: 1,
    dedupeKey: id,
    attendanceEventId: id,
    tenantId: w.tenantId,
    eventId: b.session,
    athleteId: b.athlete,
    teamId: newPublicId("team"),
    scopePath: w.rootPath,
    status,
    chargeable: status === "present" || status === "late",
    revision,
    occurredAt: new Date().toISOString(),
    ...extra,
  };
};

const correction = (
  w: World,
  b: { session: string; athlete: string },
  prev: AttendanceRecordedV1,
  status: Mark,
  extra: Partial<AttendanceCorrectedV1> = {},
): AttendanceCorrectedV1 => ({
  ...mark(w, b, status, prev.revision + 1),
  supersedesEventId: prev.attendanceEventId,
  previousStatus: prev.status,
  source: "correction",
  ...extra,
});

interface ChargeRow {
  external_ref: string;
  status: string;
  invoice_status: string | null;
  invoice_id: string | null;
  total: string;
}

/** Every order behind a charge key (`payg:<booking>` and its re-raises), oldest first. */
const charges = (w: World, key: string) =>
  sql<ChargeRow>(
    w,
    `SELECT o.external_ref, o.status, i.status AS invoice_status, o.invoice_id, o.total_minor::text AS total
       FROM orders o LEFT JOIN invoices i ON i.id = o.invoice_id
      WHERE o.external_ref = ? OR o.external_ref LIKE ? ORDER BY o.created_at, o.id`,
    [key, `${key}:r%`],
  );

const live = (rows: ChargeRow[]) =>
  rows.filter((r) => r.status !== "cancelled" && r.status !== "refunded");

const paygKey = (booking: string) => `payg:${fromPublicId("sessionBooking", booking)}`;

/** Pay an invoice at the desk (cash), recorded by finance. */
const payCash = (w: World, invoiceId: string, amountMinor: number) =>
  commerce.recordInvoicePayment(
    { id: invoiceId, idempotencyKey: idem(), method: "cash", amountMinor, reference: "RCPT-T" },
    { authData: w.finance },
  );

const fundingStatus = async (w: World, booking: string) =>
  (
    await sql<{ status: string }>(w, `SELECT status FROM booking_fundings WHERE booking_id = ?`, [
      fromPublicId("sessionBooking", booking),
    ])
  )[0]?.status;

const exceptionsOf = (w: World, booking: string) =>
  sql<{ id: string; kind: string; status: string; resolution: string | null; occurrences: number }>(
    w,
    `SELECT id::text AS id, kind, status, resolution, occurrences FROM entitlement_exceptions
      WHERE booking_id = ?`,
    [fromPublicId("sessionBooking", booking)],
  );

async function pause(w: World) {
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: w.owner });
  await tenancy.devExpireTrial({ authData: w.owner });
  expect(await tenancy.planState({ tenantId: w.tenantId })).toMatchObject({ readOnly: true });
}

async function resume(w: World) {
  await tenancy.setAcademyPlan({ plan: "pro" }, { authData: w.owner });
  expect(await tenancy.planState({ tenantId: w.tenantId })).toMatchObject({ readOnly: false });
}

// --- R1 / AC-14 -----------------------------------------------------------------------------------

describe("AC-14 (R1): a corrected mark ends with exactly one live charge", () => {
  it("PAYG invoice_after: present → excused → present → excused → present", async () => {
    const { w, policy } = await academy("r1payg", { paygMode: "invoice_after" });
    const b = await paygFunding(w, policy);
    const key = paygKey(b.booking);

    const m1 = mark(w, b, "present", 1);
    await onAttendanceRecorded(m1);
    expect(live(await charges(w, key))).toHaveLength(1);

    const m2 = correction(w, b, m1, "excused");
    await onAttendanceCorrected(m2);
    let rows = await charges(w, key);
    expect(live(rows)).toHaveLength(0);
    expect(rows[0]).toMatchObject({ status: "cancelled", invoice_status: "void" });

    const m3 = correction(w, b, m2, "present");
    await onAttendanceCorrected(m3);
    await onAttendanceCorrected(m3); // a replay raises nothing more
    rows = await charges(w, key);
    expect(live(rows)).toHaveLength(1);
    expect(live(rows)[0]!.external_ref).toBe(`${key}:r2`);
    expect(live(rows)[0]!.invoice_status).toBe("issued");
    // History is kept: the first charge stays void (a reversal), the new one is a new row.
    expect(rows).toHaveLength(2);

    const m4 = correction(w, b, m3, "excused");
    await onAttendanceCorrected(m4);
    expect(live(await charges(w, key))).toHaveLength(0);
    const m5 = correction(w, b, m4, "present");
    await onAttendanceCorrected(m5);
    rows = await charges(w, key);
    expect(live(rows)).toHaveLength(1);
    expect(rows).toHaveLength(3);
    expect(await fundingStatus(w, b.booking)).toBe("consumed");
  });

  it("PAYG paid then corrected away: the money comes back as wallet credit; back again: one new invoice", async () => {
    const { w, policy } = await academy("r1paid", { paygMode: "invoice_after" });
    const b = await paygFunding(w, policy);
    const key = paygKey(b.booking);
    const m1 = mark(w, b, "present", 1);
    await onAttendanceRecorded(m1);
    const [first] = await charges(w, key);
    await payCash(w, toPublicId("invoice", first!.invoice_id!), Number(first!.total));

    const m2 = correction(w, b, m1, "excused");
    await onAttendanceCorrected(m2);
    const after = await charges(w, key);
    expect(after[0]!.status).toBe("refunded");
    expect(live(after)).toHaveLength(0);
    const refunds = await sql<{ amount: string; destination: string; status: string }>(
      w,
      `SELECT amount_minor::text AS amount, destination, status FROM refunds WHERE invoice_id = ?`,
      [first!.invoice_id],
    );
    expect(refunds).toEqual([{ amount: first!.total, destination: "wallet", status: "processed" }]);

    await onAttendanceCorrected(correction(w, b, m2, "present"));
    const rows = await charges(w, key);
    expect(live(rows)).toHaveLength(1);
    expect(live(rows)[0]!.invoice_status).toBe("issued");
  });

  it("an extra: invoiced → corrected away (voided) → corrected back: a new invoice, never a void one", async () => {
    const { w } = await academy("r1extra", { extrasMode: "preauthorized" });
    const payer = fromPublicId("user", w.family.userID);
    const x = { athlete: newPublicId("athlete"), session: newPublicId("event") };
    const grant = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at)
       VALUES (?, ${T}, ?, ?, ?, 'pack', 1, current_date, now())`,
      [grant, `pack:${grant}:0`, fromPublicId("athlete", x.athlete), payer],
    );
    await sql(
      w,
      `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope,
         consent_version, channel, authorized_by, authorized_at)
       VALUES (?, ${T}, ?, ?, 'standing', 'extras-2026-11', 'app', ?, now())`,
      [randomUUID(), payer, fromPublicId("athlete", x.athlete), payer],
    );
    // Spend the one unit so the marks become extras.
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, 'grant', ?, ?, now())`,
      [grant, `grant:${grant}`, fromPublicId("athlete", x.athlete)],
    );
    const key = `extra:${fromPublicId("athlete", x.athlete)}:${fromPublicId("event", x.session)}`;
    const extra = () =>
      sql<{ status: string; invoice_id: string | null }>(
        w,
        `SELECT status, invoice_id::text AS invoice_id FROM extra_sessions WHERE extra_key = ?`,
        [key],
      );

    const m1 = mark(w, x, "present", 1);
    await onAttendanceRecorded(m1);
    expect((await extra())[0]!.status).toBe("invoiced");
    const m2 = correction(w, x, m1, "excused");
    await onAttendanceCorrected(m2);
    expect((await extra())[0]!.status).toBe("voided");
    await onAttendanceCorrected(correction(w, x, m2, "present"));
    const [now] = await extra();
    expect(now!.status).toBe("invoiced");
    const rows = await charges(w, key);
    expect(rows).toHaveLength(2);
    expect(live(rows)).toHaveLength(1);
    const inv = await sql<{ status: string }>(w, `SELECT status FROM invoices WHERE id = ?`, [
      now!.invoice_id,
    ]);
    expect(inv[0]!.status).toBe("issued");
  });
});

// --- R2 --------------------------------------------------------------------------------------------

const ask = (
  w: World,
  startsInHours = 72,
  athleteId = newPublicId("athlete"),
): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + startsInHours * HOUR).toISOString();
  return {
    athleteId,
    payerUserId: w.family.userID,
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

describe("R2: a cancelled, part-paid pay-as-you-go booking is settled, not chased", () => {
  it("what was paid comes back to the wallet, the unpaid rest is credited, the order is no longer live", async () => {
    const { w } = await academy("r2part", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...ask(w), bookingId: booking },
      { authData: w.family },
    );
    expect(held.status).toBe("held");
    expect(held.paymentDue).not.toBeNull();
    const total = held.paymentDue!.amountMinor;
    await payCash(w, held.paymentDue!.invoiceId, 4_000);

    // The family cancels before paying the rest.
    await commerce.releaseFunding({ bookingId: booking, cancelled: true }, { authData: w.family });
    const key = paygKey(booking);
    const rows = await charges(w, key);
    expect(live(rows)).toHaveLength(0);
    const inv = await sql<{ status: string }>(w, `SELECT status FROM invoices WHERE id = ?`, [
      rows[0]!.invoice_id,
    ]);
    // Closed: nothing is due, so no reminder chases it.
    expect(inv[0]!.status).toBe("paid");
    const notes = await sql<{ total: string; for_open_amount: boolean }>(
      w,
      `SELECT total_minor::text AS total, for_open_amount FROM credit_notes WHERE invoice_id = ?
        ORDER BY for_open_amount DESC`,
      [rows[0]!.invoice_id],
    );
    expect(notes).toEqual([
      { total: String(total - 4_000), for_open_amount: true },
      { total: "4000", for_open_amount: false },
    ]);
    const refunds = await sql<{ amount: string; destination: string; status: string }>(
      w,
      `SELECT amount_minor::text AS amount, destination, status FROM refunds WHERE invoice_id = ?`,
      [rows[0]!.invoice_id],
    );
    expect(refunds).toEqual([{ amount: "4000", destination: "wallet", status: "processed" }]);
    expect(await fundingStatus(w, booking)).toBe("released");
  });
});

// --- R3 --------------------------------------------------------------------------------------------

describe("R3: a refunded pack takes back its unused credits", () => {
  it("full refund: available credits go, the booked one is flagged for staff, never below zero; once", async () => {
    const { w } = await academy("r3pack", {});
    const product = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "session_pack",
        name: "3-session pack",
        description: "Three sessions",
        priceMinor: 30_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: 3,
        active: true,
      },
      { authData: w.owner },
    );
    const athlete = newPublicId("athlete");
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: w.family.userID,
        scopeId: w.rootScopeId,
        lines: [{ productId: product.id, quantity: 1, athleteId: athlete }],
        submit: true,
      },
      { authData: w.owner },
    );
    await payCash(w, o.invoice!.id, o.total.amountMinor);
    // One credit booked.
    const booking = newPublicId("sessionBooking");
    await commerce.reserveFunding(
      { ...ask(w, 72, athlete), paygAuthorized: false, bookingId: booking },
      { authData: w.family },
    );
    const buckets = async () =>
      Object.fromEntries(
        (
          await sql<{ bucket: string; n: number }>(
            w,
            `SELECT e.bucket, SUM(e.units)::int AS n FROM entitlement_entries e
               JOIN entitlement_grants g ON g.id = e.grant_id
              WHERE g.athlete_id = ? AND e.bucket <> 'issued' GROUP BY e.bucket`,
            [fromPublicId("athlete", athlete)],
          )
        )
          .filter((r) => r.n !== 0)
          .map((r) => [r.bucket, r.n]),
      );
    expect(await buckets()).toEqual({ available: 2, reserved: 1 });

    const refund = {
      idempotencyKey: idem(),
      invoiceId: o.invoice!.id,
      amountMinor: o.total.amountMinor,
      destination: "wallet" as const,
      reason: "other",
      note: "Pack returned",
    };
    await commerce.issueRefund(refund, { authData: w.finance });
    const decide = await sql<{ id: string; status: string }>(
      w,
      `SELECT id::text AS id, status FROM refunds WHERE invoice_id = ?`,
      [fromPublicId("invoice", o.invoice!.id)],
    );
    if (decide[0]!.status === "pending_approval")
      await commerce.decideRefunds(
        {
          idempotencyKey: idem(),
          refundIds: [toPublicId("refund", String(decide[0]!.id))],
          approve: true,
          note: "ok",
        },
        { authData: w.owner },
      );
    expect(await buckets()).toEqual({ reserved: 1 });
    const txns = await sql<{ kind: string; key: string; reason: string }>(
      w,
      `SELECT kind, key, reason FROM entitlement_txns WHERE starts_with(key, 'pack-return:')`,
    );
    expect(txns).toHaveLength(1);
    expect(txns[0]).toMatchObject({ kind: "adjust", reason: "Pack money returned" });
    const flagged = await sql<{ kind: string; units: number; status: string }>(
      w,
      `SELECT kind, units, status FROM entitlement_exceptions WHERE kind = 'pack_reversed'`,
    );
    expect(flagged).toEqual([{ kind: "pack_reversed", units: 1, status: "open" }]);
    // The staff queue shows it (no session: it is about a lot).
    const q = await commerce.listEntitlementExceptions(
      { kind: "pack_reversed" },
      { authData: w.owner },
    );
    expect(q.exceptions[0]).toMatchObject({ sessionId: null, units: 1, invoiceId: o.invoice!.id });
  });
});

// --- D4 --------------------------------------------------------------------------------------------

describe("D4: online at booking takes the payment before the booking is confirmed", () => {
  it("the quote offers pay as you go only when the academy's policy makes it possible", async () => {
    const off = await academy("d4off", {}); // defaults: invoice_after + block
    const q0 = await commerce.quoteFunding(
      { ...ask(off.w), paygAuthorized: false },
      {
        authData: off.w.family,
      },
    );
    expect(q0).toMatchObject({
      source: "none",
      reason: "no_eligible_source",
      paygAvailable: false,
    });
    const on = await academy("d4on", { paygMode: "online" });
    const q1 = await commerce.quoteFunding(
      { ...ask(on.w), paygAuthorized: false },
      {
        authData: on.w.family,
      },
    );
    expect(q1).toMatchObject({ source: "none", reason: "payg_not_allowed", paygAvailable: true });
    expect(q1.paygMode).toBe("online");
    // The desk can't book pay as you go for a family yet: no switch for it.
    const desk = await commerce.quoteFunding(
      { ...ask(on.w), payerUserId: null, paygAuthorized: false },
      { authData: on.w.owner },
    );
    expect(desk.paygAvailable).toBe(false);
  });

  it("held until paid; the payment confirms it once (a replayed payment changes nothing)", async () => {
    const { w } = await academy("d4pay", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...ask(w), bookingId: booking },
      { authData: w.family },
    );
    expect(held.status).toBe("held");
    expect(held.paymentDue).toMatchObject({ amountMinor: 10_500, currency: "AED" });
    // Scheduling commits the seat: still not confirmed (direct call and the booked event).
    const c = await commerce.confirmFunding({ bookingId: booking }, { authData: w.family });
    expect(c.status).toBe("held");
    expect(c.paymentDue?.invoiceId).toBe(held.paymentDue!.invoiceId);
    await onSessionBookingChanged({
      version: 1,
      dedupeKey: `session-booking.booked:${booking}`,
      tenantId: w.tenantId,
      bookingId: booking,
      eventId: newPublicId("event"),
      athleteId: newPublicId("athlete"),
      scopePath: w.rootPath,
      kind: "booked",
      startsAt: new Date(Date.now() + 72 * HOUR).toISOString(),
      at: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(await fundingStatus(w, booking)).toBe("held");

    const pay = {
      id: held.paymentDue!.invoiceId,
      idempotencyKey: idem(),
      method: "cash" as const,
      amountMinor: 10_500,
      reference: "RCPT-D4",
    };
    await commerce.recordInvoicePayment(pay, { authData: w.finance });
    expect(await fundingStatus(w, booking)).toBe("reserved");
    await commerce.recordInvoicePayment(pay, { authData: w.finance }); // replay
    expect(await fundingStatus(w, booking)).toBe("reserved");
    const confirmed = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'entitlement-notice'
          AND payload->>'kind' = 'booking_confirmed' AND payload->>'bookingId' = ?`,
      [booking],
    );
    expect(confirmed[0]!.n).toBe(1);
  });

  it("an abandoned or failed payment leaves no confirmed booking and no paid invoice", async () => {
    const { w } = await academy("d4lost", { paygMode: "online" });
    const abandoned = newPublicId("sessionBooking");
    const a = await commerce.reserveFunding(
      { ...ask(w), bookingId: abandoned },
      { authData: w.family },
    );
    const failed = newPublicId("sessionBooking");
    const f = await commerce.reserveFunding(
      { ...ask(w), bookingId: failed },
      { authData: w.family },
    );
    // The card is declined: the hold ends now.
    await writeOp(
      systemActor(w.tenantId, "Test"),
      { op: "testDecline", key: `decline:${failed}`, request: {} },
      (tx) => endHoldOnFailedPayment(tx, f.paymentDue!.invoiceId),
    );
    expect(await expireHolds(w.tenantId, new Date(Date.now() + 1_000))).toBe(1);
    expect(await fundingStatus(w, failed)).toBe("expired");
    expect(await fundingStatus(w, abandoned)).toBe("held");
    // The abandoned one's hold (10 minutes) runs out.
    expect(await expireHolds(w.tenantId, new Date(Date.now() + 11 * 60_000))).toBe(1);
    expect(await fundingStatus(w, abandoned)).toBe("expired");
    for (const id of [a.paymentDue!.invoiceId, f.paymentDue!.invoiceId]) {
      const inv = await sql<{ status: string }>(w, `SELECT status FROM invoices WHERE id = ?`, [
        fromPublicId("invoice", id),
      ]);
      expect(inv[0]!.status).toBe("void");
    }
  });
});

// --- D6 --------------------------------------------------------------------------------------------

describe("D6: pay as you go owed while the academy was paused is held for staff", () => {
  it("decided by the pause state at the mark, held once, invoiced once after billing resumes", async () => {
    const { w, policy } = await academy("d6held", { paygMode: "invoice_after" });
    const b = await paygFunding(w, policy);
    // Marked while paused; the message is handled after billing resumed (the academy is fine now).
    const m1 = mark(w, b, "present", 1, { billingPaused: true });
    await onAttendanceRecorded(m1);
    await onAttendanceRecorded(m1); // a replay
    expect(await charges(w, paygKey(b.booking))).toHaveLength(0);
    let ex = await exceptionsOf(w, b.booking);
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ kind: "payg_held", status: "open" });

    // Staff can't invoice it while the academy is paused.
    await pause(w);
    const id = toPublicId("entitlementException", ex[0]!.id);
    expect(
      await code(
        commerce.resolveEntitlementException(
          { idempotencyKey: idem(), id, resolution: "invoice", reason: "Bill the drop-in" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await resume(w);
    const key = idem();
    const ok = await commerce.resolveEntitlementException(
      { idempotencyKey: key, id, resolution: "invoice", reason: "Bill the drop-in" },
      { authData: w.owner },
    );
    expect(ok.resolution).toBe("invoice");
    await commerce.resolveEntitlementException(
      { idempotencyKey: key, id, resolution: "invoice", reason: "Bill the drop-in" },
      { authData: w.owner },
    );
    expect(live(await charges(w, paygKey(b.booking)))).toHaveLength(1);
    ex = await exceptionsOf(w, b.booking);
    expect(ex[0]).toMatchObject({ status: "resolved", resolution: "invoice" });
    // A second resolve is refused; nothing is raised twice.
    expect(
      await code(
        commerce.resolveEntitlementException(
          { idempotencyKey: idem(), id, resolution: "invoice", reason: "Again please" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await charges(w, paygKey(b.booking))).toHaveLength(1);
    const audits = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'audit-recorded'
          AND payload->>'action' = 'entitlement_exception.resolved'
          AND payload->>'reason' = 'Bill the drop-in'`,
    );
    expect(audits[0]!.n).toBe(1);
  });

  it("a mark taken while billing ran is billed even if handled while paused; waive needs a reason", async () => {
    const { w, policy } = await academy("d6mark", { paygMode: "invoice_after" });
    const billed = await paygFunding(w, policy);
    const held = await paygFunding(w, policy);
    await pause(w);
    await onAttendanceRecorded(mark(w, billed, "present", 1, { billingPaused: false }));
    expect(live(await charges(w, paygKey(billed.booking)))).toHaveLength(1);
    // No pause state in the message: read when handled (paused) → held.
    await onAttendanceRecorded(mark(w, held, "absent", 1));
    expect(await fundingStatus(w, held.booking)).toBe("forfeited");
    const [ex] = await exceptionsOf(w, held.booking);
    expect(ex).toMatchObject({ kind: "payg_held", status: "open" });
    await resume(w);
    const id = toPublicId("entitlementException", ex!.id);
    expect(
      await code(
        commerce.resolveEntitlementException(
          { idempotencyKey: idem(), id, resolution: "waive", reason: "" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await commerce.resolveEntitlementException(
      { idempotencyKey: idem(), id, resolution: "waive", reason: "Paused period, goodwill" },
      { authData: w.owner },
    );
    expect(await charges(w, paygKey(held.booking))).toHaveLength(0);
  });

  it("a correction that releases a held session withdraws it; a late cancel while paused is held", async () => {
    const { w, policy } = await academy("d6corr", { paygMode: "invoice_after" });
    const b = await paygFunding(w, policy);
    const m1 = mark(w, b, "present", 1, { billingPaused: true });
    await onAttendanceRecorded(m1);
    await onAttendanceCorrected(correction(w, b, m1, "excused", { billingPaused: true }));
    expect((await exceptionsOf(w, b.booking))[0]).toMatchObject({
      status: "resolved",
      resolution: "withdrawn",
    });
    expect(await charges(w, paygKey(b.booking))).toHaveLength(0);

    const late = await paygFunding(w, policy, new Date(Date.now() - HOUR));
    const msg: SessionBookingChangedV1 = {
      version: 1,
      dedupeKey: `session-booking.cancelled:${late.booking}`,
      tenantId: w.tenantId,
      bookingId: late.booking,
      eventId: late.session,
      athleteId: late.athlete,
      scopePath: w.rootPath,
      kind: "cancelled",
      startsAt: new Date(Date.now() + HOUR).toISOString(),
      at: new Date().toISOString(),
      billingPaused: true,
      occurredAt: new Date().toISOString(),
    };
    await onSessionBookingChanged(msg);
    expect(await fundingStatus(w, late.booking)).toBe("forfeited");
    expect(await charges(w, paygKey(late.booking))).toHaveLength(0);
    expect((await exceptionsOf(w, late.booking))[0]).toMatchObject({ kind: "payg_held" });
  });

  it("an extra that would be invoiced while paused waits for review, flagged academy_paused", async () => {
    const { w } = await academy("d6extra", { extrasMode: "preauthorized" });
    const payer = fromPublicId("user", w.family.userID);
    const x = { athlete: newPublicId("athlete"), session: newPublicId("event") };
    const grant = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at)
       VALUES (?, ${T}, ?, ?, ?, 'pack', 1, current_date, now())`,
      [grant, `pack:${grant}:0`, fromPublicId("athlete", x.athlete), payer],
    );
    await sql(
      w,
      `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope,
         consent_version, channel, authorized_by, authorized_at)
       VALUES (?, ${T}, ?, ?, 'standing', 'extras-2026-11', 'app', ?, now())`,
      [randomUUID(), payer, fromPublicId("athlete", x.athlete), payer],
    );
    await onAttendanceRecorded(mark(w, x, "present", 1, { billingPaused: true }));
    const rows = await sql<{ status: string; flag: string | null; order_id: string | null }>(
      w,
      `SELECT status, flag, order_id::text AS order_id FROM extra_sessions WHERE athlete_id = ?`,
      [fromPublicId("athlete", x.athlete)],
    );
    expect(rows).toEqual([{ status: "pending_review", flag: "academy_paused", order_id: null }]);
  });
});

// --- item 6: waitlist ----------------------------------------------------------------------------

describe("a waitlist offer's hold never raises a charge (item 6)", () => {
  it("the offer holds without an invoice; the family's booking raises it; paused, the booking is refused", async () => {
    const { w } = await academy("wlhold", { paygMode: "online" });
    const booking = newPublicId("sessionBooking");
    const offer = {
      ...ask(w),
      bookingId: booking,
      holdUntil: new Date(Date.now() + 2 * HOUR).toISOString(),
    };
    const held = await commerce.reserveFunding(offer, { authData: w.family });
    expect(held.status).toBe("held");
    expect(held.paymentDue).toBeNull();
    expect(await charges(w, paygKey(booking))).toHaveLength(0);

    // Paused when the family accepts: refused, nothing charged.
    await pause(w);
    expect(
      await code(commerce.reserveFunding({ ...offer, holdUntil: null }, { authData: w.family })),
    ).toBe("failed_precondition");
    expect(await charges(w, paygKey(booking))).toHaveLength(0);
    await resume(w);
    const accepted = await commerce.reserveFunding(
      { ...offer, holdUntil: null },
      { authData: w.family },
    );
    expect(accepted.status).toBe("held");
    expect(accepted.paymentDue?.amountMinor).toBe(10_500);
    expect(live(await charges(w, paygKey(booking)))).toHaveLength(1);
  });

  it("while paused, an online pay-as-you-go offer gets no hold and no invoice", async () => {
    const { w } = await academy("wlpause", { paygMode: "online" });
    await pause(w);
    const booking = newPublicId("sessionBooking");
    expect(
      await code(
        commerce.reserveFunding(
          { ...ask(w), bookingId: booking, holdUntil: new Date(Date.now() + HOUR).toISOString() },
          { authData: w.family },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await charges(w, paygKey(booking))).toHaveLength(0);
  });
});

// --- D7 --------------------------------------------------------------------------------------------

describe("D7: a parent approves an extra only before its session starts", () => {
  async function pendingExtra(w: World, startsAt: Date) {
    const payer = fromPublicId("user", w.family.userID);
    const x = { athlete: newPublicId("athlete"), session: newPublicId("event") };
    const grant = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at)
       VALUES (?, ${T}, ?, ?, ?, 'pack', 1, current_date, now())`,
      [grant, `pack:${grant}:0`, fromPublicId("athlete", x.athlete), payer],
    );
    await onAttendanceRecorded(
      mark(w, x, "present", 1, { sessionStartsAt: startsAt.toISOString() }),
    );
    const [row] = await sql<{ id: string; status: string }>(
      w,
      `SELECT id::text AS id, status FROM extra_sessions WHERE athlete_id = ?`,
      [fromPublicId("athlete", x.athlete)],
    );
    expect(row!.status).toBe("pending_authorization");
    return { ...x, extraId: toPublicId("extraSession", row!.id) };
  }

  it("after the start: refused with a clear error, the extra goes to staff review", async () => {
    const { w } = await academy("d7late", { extrasMode: "preauthorized" });
    const x = await pendingExtra(w, new Date(Date.now() - HOUR));
    const err = await commerce
      .giveExtraAuthorization(
        {
          idempotencyKey: idem(),
          athleteId: x.athlete,
          scope: "session",
          eventId: x.session,
          consentVersion: "extras-2026-11",
          extraId: x.extraId,
          payerUserId: w.family.userID,
        },
        { authData: w.owner },
      )
      .then(
        () => null,
        (e: { code?: string; message?: string }) => e,
      );
    expect(err?.code).toBe("failed_precondition");
    expect(err?.message).toMatch(/already started/);
    const [row] = await sql<{ status: string }>(
      w,
      `SELECT status FROM extra_sessions WHERE id = ?`,
      [fromPublicId("extraSession", x.extraId)],
    );
    expect(row!.status).toBe("pending_review");
    expect(
      (await sql<{ n: number }>(w, `SELECT COUNT(*)::int AS n FROM extra_authorizations`))[0]!.n,
    ).toBe(0);
  });

  it("before the start: the answer is accepted and the extra invoiced", async () => {
    const { w } = await academy("d7early", { extrasMode: "preauthorized" });
    const x = await pendingExtra(w, new Date(Date.now() + HOUR));
    await commerce.giveExtraAuthorization(
      {
        idempotencyKey: idem(),
        athleteId: x.athlete,
        scope: "session",
        eventId: x.session,
        consentVersion: "extras-2026-11",
        extraId: x.extraId,
        payerUserId: w.family.userID,
      },
      { authData: w.owner },
    );
    const [row] = await sql<{ status: string }>(
      w,
      `SELECT status FROM extra_sessions WHERE id = ?`,
      [fromPublicId("extraSession", x.extraId)],
    );
    expect(row!.status).toBe("invoiced");
  });
});

// --- isolation -------------------------------------------------------------------------------------

describe("the new queue rows stay in their academy", () => {
  it("tenant B can't list, read, resolve or change tenant A's held items", async () => {
    const { w: A, policy } = await academy("isoa", { paygMode: "invoice_after" });
    const { w: B } = await academy("isob", {});
    const b = await paygFunding(A, policy);
    await onAttendanceRecorded(mark(A, b, "present", 1, { billingPaused: true }));
    const [ex] = await exceptionsOf(A, b.booking);
    const id = toPublicId("entitlementException", ex!.id);
    const seen = await commerce.listEntitlementExceptions({ status: "all" }, { authData: B.owner });
    expect(seen.exceptions.map((e) => e.id)).not.toContain(id);
    expect(
      await code(
        commerce.resolveEntitlementException(
          { idempotencyKey: idem(), id, resolution: "waive", reason: "Not ours to waive" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // Under B's tenant the row is invisible to SQL too (RLS ENABLE + FORCE).
    expect(
      await sql<{ id: string }>(B, `SELECT id FROM entitlement_exceptions WHERE id = ?`, [ex!.id]),
    ).toEqual([]);
    const updated = await sql<{ id: string }>(
      B,
      `UPDATE entitlement_exceptions SET status = 'resolved' WHERE id = ? RETURNING id`,
      [ex!.id],
    );
    expect(updated).toEqual([]);
    const deleted = await sql<{ id: string }>(
      B,
      `DELETE FROM entitlement_exceptions WHERE id = ? RETURNING id`,
      [ex!.id],
    );
    expect(deleted).toEqual([]);
    expect((await exceptionsOf(A, b.booking))[0]!.status).toBe("open");
  });
});
