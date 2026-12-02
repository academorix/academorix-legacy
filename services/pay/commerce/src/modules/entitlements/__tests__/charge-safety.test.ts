import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, settings, tenancy } from "~encore/clients";

import type {
  AttendanceCorrectedV1,
  AttendanceRecordedV1,
} from "../../../../../../academorix/attendance/src/infra/topics";
import type { SessionBookingChangedV1 } from "../../../../../../academorix/scheduling/src/infra/topics";
import { idem } from "#lib/testing";
import { GuardianLinkRow } from "../../../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../../../academorix/people/src/database/orm";
import { applyPayment, syncInvoiceUnderLock } from "../../billing/functions/billing.function";
import { InvoiceRow, ReturnRow } from "../../../database/entities/entities";
import { systemActor, writeOp } from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { createRefund } from "../../commerce/services/refunds.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { signStripePayload } from "../../commerce/services/stripe.service";
import {
  linkFamily,
  linkedAthletes,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../../commerce/actions/webhook.action";
import { heldInvoiceRefusal, sweepUnresolved } from "../actions/exceptions.action";
import {
  onAttendanceCorrected,
  onAttendanceRecorded,
  onSessionBookingChanged,
} from "../listeners/consumption.listener";
import {
  expireHold,
  expireHolds,
  PAY_SHEET,
  type FundingQuoteRequest,
} from "../actions/funding.action";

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
const SECRET = `sentinel-charge-safety-webhook-${randomBytes(8).toString("hex")}-never-printed`;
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

/** Athletes linked to each world's family (re-review M: a family pays only for its own child). */
const families = new WeakMap<World, { next: () => string }>();

/** An academy funding bookings, with a 100.00 AED pay-as-you-go rate and a policy version. */

async function academy(label: string, terms: Record<string, unknown>, priceMinor = 10_000) {
  const w = await makeWorld(label);
  families.set(w, await linkedAthletes(w.tenantId, w.family.userID));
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
      priceMinor,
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
  athleteId = families.get(w)?.next() ?? newPublicId("athlete"),
): FundingQuoteRequest => {
  const startsAt = new Date(Date.now() + startsInHours * HOUR).toISOString();
  return {
    athleteId,
    payerUserId: w.family.userID,
    paygAuthorized: true,
    // An app that opens the payment sheet (B2).
    clientCaps: [PAY_SHEET],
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
    // One credit booked (by the child's guardian).
    await linkFamily(w.tenantId, w.family.userID, [athlete]);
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
    expect(txns[0]).toMatchObject({ kind: "reverse", reason: "Pack money returned" });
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

  it("N6: the lists tell each caller whether they may decide extras / resolve exceptions", async () => {
    const { w } = await academy("n6can", {});
    const mine = await commerce.listEntitlementExceptions(
      { status: "all" },
      { authData: w.finance },
    );
    expect(mine.canResolve).toBe(true);
    const desk = await commerce.listEntitlementExceptions(
      { status: "all" },
      { authData: w.frontDesk },
    );
    expect(desk.canResolve).toBe(false);
    expect((await commerce.listExtras({}, { authData: w.finance })).canDecide).toBe(true);
    expect((await commerce.listExtras({}, { authData: w.frontDesk })).canDecide).toBe(false);
    // A support session (an operator acting for the finance member) is never told it may. The
    // list routes are plain reads, so the middleware records the session in the Support Service
    // before the handler runs; a made-up session id has no row to record against (the call is
    // refused: "support access could not be recorded"). The rule is therefore pinned on the
    // handlers' own expressions, not by calling them with a fabricated session.
    expect(readFileSync(join(__dirname, "../actions/extras.action.ts"), "utf8")).toMatch(
      /canDecide:\s*!a\.actingFor\s*&&\s*holds\(a,\s*"extras\.decide"\)/,
    );
    expect(readFileSync(join(__dirname, "../actions/exceptions.action.ts"), "utf8")).toMatch(
      /canResolve:\s*!a\.actingFor\s*&&\s*holds\(a,\s*"entitlements\.adjust"\)/,
    );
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

  it("S1: a declined card keeps the hold and a retry confirms it; a cancelled intent or the hold's end releases", async () => {
    const { w } = await academy("d4card", { paygMode: "online" });
    const declined = newPublicId("sessionBooking");
    const d = await commerce.reserveFunding(
      { ...ask(w), bookingId: declined },
      { authData: w.family },
    );
    const pay = () =>
      commerce.payWithSplit(
        {
          idempotencyKey: idem(),
          orderId: orderOf(d.paymentDue!.invoiceId),
          walletMinor: 0,
          paymentMethodId: null,
        },
        { authData: w.family },
      );
    // The orders' public ids, read once the invoices exist.
    const ids = await sql<{ id: string; invoice_id: string }>(
      w,
      `SELECT id::text AS id, invoice_id::text AS invoice_id FROM orders WHERE starts_with(external_ref, 'payg:')`,
    );
    const orderIds = new Map(
      ids.map((r) => [toPublicId("invoice", r.invoice_id), toPublicId("order", r.id)]),
    );
    function orderOf(invoiceId: string) {
      return orderIds.get(invoiceId)!;
    }
    const first = await pay();
    const intent = (id: string, amount: number) => ({
      id,
      object: "payment_intent",
      amount,
      currency: "aed",
      metadata: { tenant_id: w.tenantId, invoice_id: d.paymentDue!.invoiceId },
    });
    expect(
      (
        await webhook(
          event("payment_intent.payment_failed", {
            ...intent(first.paymentIntent!.providerRef, first.byCard.amountMinor),
            status: "requires_payment_method",
            last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" },
          }),
        )
      ).status,
    ).toBe(200);
    // Declined: still held, and the sweeper leaves it alone until payBy.
    expect(await expireHolds(w.tenantId, new Date(Date.now() + 1_000))).toBe(0);
    expect(await fundingStatus(w, declined)).toBe("held");
    // The family tries another card: it succeeds and confirms the booking.
    const retry = await pay();
    expect(
      await webhook(
        event("payment_intent.succeeded", {
          ...intent(retry.paymentIntent!.providerRef, retry.byCard.amountMinor),
          status: "succeeded",
        }),
      ),
    ).toEqual({ status: 200, outcome: "applied" });
    expect(await fundingStatus(w, declined)).toBe("reserved");

    // Another booking whose intent is cancelled: its hold ends at once.
    const cancelled = newPublicId("sessionBooking");
    const c = await commerce.reserveFunding(
      { ...ask(w), bookingId: cancelled },
      { authData: w.family },
    );
    const more = await sql<{ id: string; invoice_id: string }>(
      w,
      `SELECT id::text AS id, invoice_id::text AS invoice_id FROM orders WHERE starts_with(external_ref, 'payg:')`,
    );
    for (const r of more)
      orderIds.set(toPublicId("invoice", r.invoice_id), toPublicId("order", r.id));
    const third = await commerce.payWithSplit(
      {
        idempotencyKey: idem(),
        orderId: orderOf(c.paymentDue!.invoiceId),
        walletMinor: 0,
        paymentMethodId: null,
      },
      { authData: w.family },
    );
    expect(
      (
        await webhook(
          event("payment_intent.canceled", {
            id: third.paymentIntent!.providerRef,
            object: "payment_intent",
            amount: third.byCard.amountMinor,
            currency: "aed",
            status: "canceled",
            metadata: { tenant_id: w.tenantId, invoice_id: c.paymentDue!.invoiceId },
          }),
        )
      ).status,
    ).toBe(200);
    expect(await expireHolds(w.tenantId, new Date(Date.now() + 1_000))).toBe(1);
    expect(await fundingStatus(w, cancelled)).toBe("expired");
    const inv = await sql<{ status: string }>(w, `SELECT status FROM invoices WHERE id = ?`, [
      fromPublicId("invoice", c.paymentDue!.invoiceId),
    ]);
    expect(inv[0]!.status).toBe("void");
    // The seat goes back through the outbox (S4): one release message for that booking.
    const release = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'session-booking-release'
          AND payload->>'bookingId' = ?`,
      [cancelled],
    );
    expect(release[0]!.n).toBe(1);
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
    // CN-23 (N6-5): the queue also says the price with the VAT the invoice will add (never less than the price before VAT).
    const queue = await commerce.listEntitlementExceptions({}, { authData: w.owner });
    // b.booking is already the booking's public id (newPublicId), so it is compared as it is.
    const held = queue.exceptions.find((e) => e.bookingId === b.booking)!;
    expect(queue.canResolve).toBe(true);
    expect(
      held.amountWithVat === null || held.amountWithVat.amountMinor >= held.amount!.amountMinor,
    ).toBe(true);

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

describe("D7 / S7: a parent approves an extra only before its session starts (as a guardian)", () => {
  it("made after the start: staff review, no ask; made before: asked; answered after the start: refused", async () => {
    const { w } = await academy("d7g", { extrasMode: "preauthorized" });
    const athlete = newPublicId("athlete");
    const guardian = w.family;
    // A real guardian link in people, so the family answers as themselves (not the desk path).
    await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
      em.create(GuardianLinkRow, {
        tenantId: w.tenantId as never,
        athleteId: athlete as never,
        userId: guardian.userID as never,
        relationship: "mother",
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
    const asOwner = <R = Record<string, unknown>>(q: string, params: unknown[] = []) =>
      sql<R>(w, q, params);
    // A spent lot names the guardian as payer (no units left, so marks become extras).
    const grant = randomUUID();
    await asOwner(
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at)
       VALUES (?, ${T}, ?, ?, ?, 'pack', 1, current_date, now())`,
      [
        grant,
        `pack:${grant}:0`,
        fromPublicId("athlete", athlete),
        fromPublicId("user", guardian.userID!),
      ],
    );
    const ow = { tenantId: w.tenantId, u10: { id: newPublicId("team"), path: w.rootPath } };
    const markAt = async (startsAt: Date) => {
      const session = newPublicId("event");
      const id = `aev-${randomUUID()}`;
      await onAttendanceRecorded({
        version: 1,
        dedupeKey: id,
        attendanceEventId: id,
        tenantId: ow.tenantId,
        eventId: session,
        athleteId: athlete,
        teamId: ow.u10.id,
        scopePath: ow.u10.path,
        status: "present",
        chargeable: true,
        revision: 1,
        occurredAt: new Date().toISOString(),
        sessionStartsAt: startsAt.toISOString(),
      });
      const [row] = await asOwner<{ id: string; status: string }>(
        `SELECT id::text AS id, status FROM extra_sessions WHERE session_id = ?`,
        [fromPublicId("event", session)],
      );
      return { session, id: row!.id, status: row!.status };
    };
    const asked = async (extraUuid: string) =>
      (
        await asOwner<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'entitlement-notice'
              AND payload->>'kind' = 'extra_approval' AND payload->>'extraId' = ?`,
          [toPublicId("extraSession", extraUuid)],
        )
      )[0]!.n;
    const answer = (x: { session: string; id: string }) =>
      commerce.giveExtraAuthorization(
        {
          idempotencyKey: idem(),
          athleteId: athlete,
          scope: "session",
          eventId: x.session,
          consentVersion: "extras-2026-11",
          extraId: toPublicId("extraSession", x.id),
        },
        { authData: guardian },
      );

    // Made after the start: straight to staff review, the parent is never asked.
    const late = await markAt(new Date(Date.now() - HOUR));
    expect(late.status).toBe("pending_review");
    expect(await asked(late.id)).toBe(0);

    // Made before the start: the parent is asked…
    const early = await markAt(new Date(Date.now() + HOUR));
    expect(early.status).toBe("pending_authorization");
    expect(await asked(early.id)).toBe(1);
    // …and answers in time: invoiced.
    await answer(early);
    const [ok] = await asOwner<{ status: string }>(
      `SELECT status FROM extra_sessions WHERE id = ?`,
      [early.id],
    );
    expect(ok!.status).toBe("invoiced");

    // Asked before the start, answered after it: refused (coded), and staff review it.
    const tooLate = await markAt(new Date(Date.now() + HOUR));
    await asOwner(
      `UPDATE extra_sessions SET session_starts_at = now() - interval '1 minute' WHERE id = ?`,
      [tooLate.id],
    );
    const err = await answer(tooLate).then(
      () => null,
      (e: { code?: string; message?: string }) => e,
    );
    expect(err?.code).toBe("failed_precondition");
    expect(err?.message).toMatch(/already started/);
    const [rev] = await asOwner<{ status: string }>(
      `SELECT status FROM extra_sessions WHERE id = ?`,
      [tooLate.id],
    );
    expect(rev!.status).toBe("pending_review");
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

// --- review round: B1 (lock order), B2 (client capability), B3 (zero amount) -----------------------

const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("B1: a void never lands under a payment in flight", () => {
  it("the hold sweeper and a family cancel wait for the invoice lock a payment holds, then see it paid", async () => {
    const { w } = await academy("b1lock", { paygMode: "online" });
    for (const path of ["sweeper", "cancel"] as const) {
      const booking = newPublicId("sessionBooking");
      const held = await commerce.reserveFunding(
        { ...ask(w), bookingId: booking },
        { authData: w.family },
      );
      const invId = held.paymentDue!.invoiceId;
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      // The webhook's order: take the invoice lock, then (later) post the payment.
      const payment = writeOp(
        systemActor(w.tenantId, "Test payment"),
        { op: "testPayment", key: `test-payment:${booking}`, request: {} },
        async (tx) => {
          const inv = (await tx.em.findOne(InvoiceRow, { id: invId as never }))!;
          await syncInvoiceUnderLock(tx, inv);
          await gate;
          await applyPayment(
            tx,
            inv,
            held.paymentDue!.amountMinor,
            { kind: "card", providerRef: `pi_test_${path}` },
            `card_payment:test-${booking}`,
          );
        },
      );
      await later(100);
      let done = false;
      const voider = (
        path === "sweeper"
          ? expireHolds(w.tenantId, new Date(Date.now() + 11 * 60_000))
          : commerce.releaseFunding({ bookingId: booking, cancelled: true }, { authData: w.family })
      ).then(() => (done = true));
      await later(600);
      // Before the fix the void ran straight past the payment's lock.
      expect(done).toBe(false);
      release();
      await payment;
      await voider;
      const [inv] = await sql<{ status: string }>(w, `SELECT status FROM invoices WHERE id = ?`, [
        fromPublicId("invoice", invId),
      ]);
      const voids = await sql<{ n: number }>(
        w,
        `SELECT COUNT(*)::int AS n FROM ledger_transactions WHERE idempotency_key = ?`,
        [`invoice_voided:${invId}`],
      );
      expect(voids[0]!.n).toBe(0);
      // Paid first, the sweeper found nothing to expire (funding stays reserved, no refund); paid, then
      // cancelled in time, the money comes back to the wallet (a refund, never a void).
      const refunds = await sql<{ destination: string; status: string }>(
        w,
        `SELECT destination, status FROM refunds WHERE invoice_id = ?`,
        [fromPublicId("invoice", invId)],
      );
      expect({
        invoice: inv!.status,
        funding: await fundingStatus(w, booking),
        refunds,
      }).toEqual(
        path === "sweeper"
          ? { invoice: "paid", funding: "reserved", refunds: [] }
          : {
              invoice: "paid",
              funding: "released",
              refunds: [{ destination: "wallet", status: "processed" }],
            },
      );
    }
  });
});

describe("B2: online pay as you go needs an app that can pay", () => {
  it("an app without the payment sheet is told to update; its quote offers no switch; nothing is held", async () => {
    const { w } = await academy("b2caps", { paygMode: "online" });
    const old = { ...ask(w), clientCaps: [] };
    const q = await commerce.quoteFunding(
      { ...old, paygAuthorized: false },
      { authData: w.family },
    );
    expect(q).toMatchObject({ paygAvailable: false, reason: "no_eligible_source" });
    const booking = newPublicId("sessionBooking");
    const err = await commerce
      .reserveFunding({ ...old, bookingId: booking }, { authData: w.family })
      .then(
        () => null,
        (e: { code?: string; message?: string }) => e,
      );
    expect(err?.code).toBe("failed_precondition");
    expect(err?.message).toBe("Update the app to pay for this session");
    expect(await fundingStatus(w, booking)).toBeUndefined();
    expect(await charges(w, paygKey(booking))).toHaveLength(0);
  });
});

describe("B3: a fully discounted online booking confirms at once", () => {
  it("amount 0 never waits for a payment (direct confirm and the booked event)", async () => {
    const { w, policy } = await academy("b3zero", { paygMode: "online" });
    const zero = async () => {
      const b = {
        athlete: newPublicId("athlete"),
        session: newPublicId("event"),
        booking: newPublicId("sessionBooking"),
      };
      await sql(
        w,
        `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
           status, source, draws, units, amount_minor, currency, session_scope_path, policy_version_id,
           cancel_deadline, hold_expires_at, created_at, updated_at)
         VALUES (?, ${T}, ?, ?, ?, ?, 'held', 'payg', '[]'::jsonb, 1, 0, 'AED', ?::ltree, ?,
           now() + interval '2 days', now() + interval '10 minutes', now(), now())`,
        [
          randomUUID(),
          fromPublicId("sessionBooking", b.booking),
          fromPublicId("event", b.session),
          fromPublicId("athlete", b.athlete),
          fromPublicId("user", w.family.userID),
          w.rootPath,
          policy,
        ],
      );
      return b;
    };
    const direct = await zero();
    const c = await commerce.confirmFunding({ bookingId: direct.booking }, { authData: w.family });
    expect(c).toMatchObject({ status: "reserved", paymentDue: null });
    const viaEvent = await zero();
    await onSessionBookingChanged({
      version: 1,
      dedupeKey: `session-booking.booked:${viaEvent.booking}`,
      tenantId: w.tenantId,
      bookingId: viaEvent.booking,
      eventId: viaEvent.session,
      athleteId: viaEvent.athlete,
      scopePath: w.rootPath,
      kind: "booked",
      startsAt: new Date(Date.now() + 72 * HOUR).toISOString(),
      at: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(await fundingStatus(w, viaEvent.booking)).toBe("reserved");
  });
});

// --- review round: S2, S3, S5 ---------------------------------------------------------------------

describe("S2: an unpaid online booking near or at its session", () => {
  it("too close to the start: refused (pay at the desk); still unpaid at the register: nothing used, staff told", async () => {
    const { w } = await academy("s2near", { paygMode: "online" });
    const soon = await commerce
      .reserveFunding(
        { ...ask(w, 0.05), bookingId: newPublicId("sessionBooking") },
        { authData: w.family },
      )
      .then(
        () => null,
        (e: { message?: string }) => e,
      );
    expect(soon?.message).toMatch(/starts too soon to pay in the app/);

    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    await commerce.reserveFunding({ ...req, bookingId: booking }, { authData: w.family });
    const b = { session: req.session.sessionId, athlete: req.athleteId };
    const m1 = mark(w, b, "present", 1);
    await onAttendanceRecorded(m1);
    expect(await fundingStatus(w, booking)).toBe("held");
    // Inside the hold nobody is told yet (second review 1).
    expect(await exceptionsOf(w, booking)).toEqual([]);
    expect(live(await charges(w, paygKey(booking)))).toHaveLength(1); // the booking's own unpaid invoice
    const releases = async () =>
      (
        await sql<{ n: number }>(
          w,
          `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'session-booking-release'
              AND payload->>'bookingId' = ?`,
          [booking],
        )
      )[0]!.n;
    // Review M5: the hold ends with the child on the register (present): the seat and the invoice
    // stay, staff see payment_pending and take the payment at the desk.
    const end = Date.now() + 11 * 60_000;
    expect(await expireHolds(w.tenantId, new Date(end))).toBe(0);
    expect(await fundingStatus(w, booking)).toBe("held");
    const [ex] = await exceptionsOf(w, booking);
    expect(ex).toMatchObject({ kind: "payment_pending", status: "open", occurrences: 1 });
    expect(live(await charges(w, paygKey(booking)))).toHaveLength(1);
    expect(await releases()).toBe(0);
    // The next sweeps leave it alone (no second count, no release).
    expect(await expireHolds(w.tenantId, new Date(end + 60_000))).toBe(0);
    expect((await exceptionsOf(w, booking))[0]!.occurrences).toBe(1);
    expect(await releases()).toBe(0);
    // Corrected to absent: the next sweep expires the hold as before — invoice voided, seat back.
    await onAttendanceCorrected(correction(w, b, m1, "absent"));
    expect(await expireHolds(w.tenantId, new Date(end + 120_000))).toBe(1);
    expect(await fundingStatus(w, booking)).toBe("expired");
    expect(live(await charges(w, paygKey(booking)))).toHaveLength(0);
    expect(await releases()).toBe(1);
  });

  /** The shared first half of "final review 1": the hold, staff keep it, the sweep, the attended debt. */
  async function attendedThenKept(outcome: "paid" | "absent") {
    const { w } = await academy(`fr1keep${outcome}`, { paygMode: "online", noShow: "release" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.family },
    );
    const awaiting = () =>
      commerce.bookingsAwaitingPayment({ bookingIds: [booking, booking] }, { authData: w.owner });
    expect((await awaiting()).waiting).toEqual([{ ...held.paymentDue, bookingId: booking }]);
    const b = { session: req.session.sessionId, athlete: req.athleteId };
    const m1 = mark(w, b, "present", 1);
    await onAttendanceRecorded(m1);
    const end = Date.now() + 11 * 60_000;
    expect(await expireHolds(w.tenantId, new Date(end))).toBe(0);
    const [ex] = await exceptionsOf(w, booking);
    expect(ex).toMatchObject({ kind: "payment_pending", status: "open", occurrences: 1 });
    await commerce.resolveEntitlementException(
      {
        idempotencyKey: idem(),
        id: toPublicId("entitlementException", ex!.id),
        resolution: "keep",
        reason: "Collect it at the desk next session",
      },
      { authData: w.owner },
    );
    // The next sweep ends the hold as an attended session: nothing voided or released.
    expect(await expireHolds(w.tenantId, new Date(end + 60_000))).toBe(1);
    expect(await fundingStatus(w, booking)).toBe("consumed");
    const after = await exceptionsOf(w, booking);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      kind: "payment_pending",
      status: "resolved",
      occurrences: 1,
    });
    const open = live(await charges(w, paygKey(booking)));
    expect(open).toHaveLength(1);
    expect(open[0]!.invoice_status).toBe("issued");
    // C-08: the attended debt stays visible after the hold ends, on that same invoice.
    const [invoice] = await sql<{ due_on: string | Date }>(
      w,
      `SELECT due_on FROM invoices WHERE id = ?`,
      [fromPublicId("invoice", held.paymentDue!.invoiceId)],
    );
    expect((await awaiting()).waiting).toEqual([
      {
        ...held.paymentDue,
        bookingId: booking,
        payBy: new Date(invoice!.due_on).toISOString(),
        attended: true,
      },
    ]);
    const releases = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'session-booking-release'
        AND payload->>'bookingId' = ?`,
      [booking],
    );
    expect(releases[0]!.n).toBe(0);
    // No more holds to look at: a later sweep finds nothing.
    expect(await expireHolds(w.tenantId, new Date(end + 120_000))).toBe(0);
    return { w, held, booking, awaiting, b, m1, end, after };
  }

  it("final review 1: staff keep it, then the sweep: attended, still owed, then paid", async () => {
    const { w, held, booking, awaiting } = await attendedThenKept("paid");
    // A part payment leaves only what is outstanding to pay (integer minor units).
    const part = Math.floor(held.paymentDue!.amountMinor / 3);
    await payCash(w, held.paymentDue!.invoiceId, part);
    expect((await awaiting()).waiting).toEqual([
      expect.objectContaining({
        invoiceId: held.paymentDue!.invoiceId,
        amountMinor: held.paymentDue!.amountMinor - part,
        attended: true,
      }),
    ]);
    // The desk takes the rest: that same invoice is settled, once.
    await payCash(w, held.paymentDue!.invoiceId, held.paymentDue!.amountMinor - part);
    const paid = await charges(w, paygKey(booking));
    expect(paid).toHaveLength(1);
    expect(paid[0]!.invoice_status).toBe("paid");
    expect(await fundingStatus(w, booking)).toBe("consumed");
    expect(
      await code(payCash(w, held.paymentDue!.invoiceId, held.paymentDue!.amountMinor)),
    ).not.toBe("ok");
    expect((await exceptionsOf(w, booking))[0]!.occurrences).toBe(1);
    expect((await awaiting()).waiting).toEqual([]);
  });

  it("final review 1: staff keep it, then the sweep: attended, still owed, then absent", async () => {
    const { w, booking, awaiting, b, m1, end, after } = await attendedThenKept("absent");
    // C-07: the mark is corrected AFTER staff keep and the sweep consumed the funding.
    const m2 = correction(w, b, m1, "absent");
    await onAttendanceCorrected(m2);
    await onAttendanceCorrected(m2); // redelivery must neither reopen the hold nor charge again
    await onAttendanceRecorded(m1); // an older mark cannot resurrect the attended debt
    expect(await fundingStatus(w, booking)).toBe("released");
    const cancelled = await charges(w, paygKey(booking));
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]).toMatchObject({ status: "cancelled", invoice_status: "void" });
    expect(live(cancelled)).toHaveLength(0);
    expect(await expireHolds(w.tenantId, new Date(end + 180_000))).toBe(0);
    expect(await exceptionsOf(w, booking)).toEqual(after);
    expect((await awaiting()).waiting).toEqual([]);
  });

  it("a held booking part-paid before its pay-by time lists only the amount still outstanding, then confirms when the rest is paid", async () => {
    const { w } = await academy("heldpart", { paygMode: "online" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.family },
    );
    expect(held.status).toBe("held");
    const due = held.paymentDue!;
    const awaiting = async () =>
      (await commerce.bookingsAwaitingPayment({ bookingIds: [booking] }, { authData: w.owner }))
        .waiting;
    expect(await awaiting()).toEqual([{ ...due, bookingId: booking }]);

    const part = Math.floor(due.amountMinor / 3);
    await payCash(w, due.invoiceId, part);
    // Still held, still before its pay-by time: the same invoice and deadline, the rest to pay.
    expect(await fundingStatus(w, booking)).toBe("held");
    const [entry] = await awaiting();
    expect(entry).toEqual({
      ...due,
      bookingId: booking,
      amountMinor: due.amountMinor - part,
    });
    expect(entry).not.toHaveProperty("attended");
    expect(Number.isInteger(entry!.amountMinor)).toBe(true);

    await payCash(w, due.invoiceId, due.amountMinor - part);
    expect(await fundingStatus(w, booking)).toBe("reserved");
    expect(await awaiting()).toEqual([]);
  });

  it("review M5: a late mark at the hold's end keeps the seat too", async () => {
    const { w } = await academy("m5late", { paygMode: "online" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    await commerce.reserveFunding({ ...req, bookingId: booking }, { authData: w.family });
    await onAttendanceRecorded(
      mark(w, { session: req.session.sessionId, athlete: req.athleteId }, "late", 1),
    );
    expect(await expireHolds(w.tenantId, new Date(Date.now() + 11 * 60_000))).toBe(0);
    expect(await fundingStatus(w, booking)).toBe("held");
    expect((await exceptionsOf(w, booking))[0]).toMatchObject({ kind: "payment_pending" });
  });
});

describe("S3: cancelling a hold is a release, never a late-cancel forfeit", () => {
  it("a held booking cancelled after the deadline is released", async () => {
    const { w } = await academy("s3held", { paygMode: "online" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    await commerce.reserveFunding({ ...req, bookingId: booking }, { authData: w.family });
    await onSessionBookingChanged({
      version: 1,
      dedupeKey: `session-booking.cancelled:${booking}`,
      tenantId: w.tenantId,
      bookingId: booking,
      eventId: req.session.sessionId,
      athleteId: req.athleteId,
      scopePath: w.rootPath,
      kind: "cancelled",
      startsAt: req.session.startsAt,
      // Past the 24 h deadline locked on the booking.
      at: new Date(Date.now() + 60 * HOUR).toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(await fundingStatus(w, booking)).toBe("released");
    expect(live(await charges(w, paygKey(booking)))).toHaveLength(0);
  });
});

describe("S5: a staff Void stays void", () => {
  it("a correction back to present after a staff void raises nothing", async () => {
    const { w } = await academy("s5void", { extrasMode: "preauthorized" });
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
    const m1 = mark(w, x, "present", 1);
    await onAttendanceRecorded(m1);
    const [row] = await sql<{ id: string }>(
      w,
      `SELECT id::text AS id FROM extra_sessions WHERE athlete_id = ?`,
      [fromPublicId("athlete", x.athlete)],
    );
    await commerce.decideExtraSession(
      {
        idempotencyKey: idem(),
        id: toPublicId("extraSession", row!.id),
        decision: "void",
        reason: "Trial visit, no charge",
      },
      { authData: w.owner },
    );
    const m2 = correction(w, x, m1, "excused");
    await onAttendanceCorrected(m2);
    await onAttendanceCorrected(correction(w, x, m2, "present"));
    const [after] = await sql<{ status: string }>(
      w,
      `SELECT status FROM extra_sessions WHERE id = ?`,
      [row!.id],
    );
    expect(after!.status).toBe("voided");
    const key = `extra:${fromPublicId("athlete", x.athlete)}:${fromPublicId("event", x.session)}`;
    expect(live(await charges(w, key))).toHaveLength(0);
  });
});

// --- review round: S6, a refund belongs to its own line ---------------------------------------------

describe("S6: a pack gives back credits for its own line only", () => {
  async function shop(label: string) {
    const { w } = await academy(label, {});
    const product = (kind: string, name: string, priceMinor: number, sessions: number | null) =>
      commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind,
          name,
          description: name,
          priceMinor,
          currency: "AED",
          returnWindowDays: kind === "kit" ? 30 : null,
          variants: [],
          sessions,
          active: true,
        },
        { authData: w.owner },
      );
    const pack = (await product("session_pack", "3-session pack", 30_000, 3)).id;
    const kit = (await product("kit", "Training kit", 20_000, null)).id;
    return { w, pack, kit };
  }
  const order = async (w: World, lines: { productId: string; athleteId?: string }[]) => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: w.family.userID,
        scopeId: w.rootScopeId,
        lines: lines.map((l) => ({ ...l, quantity: 1 })),
        submit: true,
      },
      { authData: w.owner },
    );
    await payCash(w, o.invoice!.id, o.total.amountMinor);
    return o;
  };
  const available = async (w: World, athleteId: string) =>
    Number(
      (
        await sql<{ n: string }>(
          w,
          `SELECT COALESCE(SUM(e.units), 0)::text AS n FROM entitlement_entries e
             JOIN entitlement_grants g ON g.id = e.grant_id
            WHERE g.athlete_id = ? AND e.bucket = 'available'`,
          [fromPublicId("athlete", athleteId)],
        )
      )[0]!.n,
    );
  /** Refund `amountMinor` to the wallet, tied to a return of `lineId` when given. */
  const refund = (w: World, orderId: string, amountMinor: number, lineId: string | null) =>
    writeOp(
      systemActor(w.tenantId, "Test refund"),
      { op: "testRefund", key: `test-refund:${randomUUID()}`, request: {} },
      async (tx) => {
        let returnId: string | null = null;
        if (lineId) {
          const r = tx.em.create(ReturnRow, {
            id: newPublicId("return"),
            tenantId: tx.tenantID as never,
            orderId: orderId as never,
            lineId,
            payerUserId: w.family.userID as never,
            itemName: "returned line",
            quantity: 1,
            reason: "other",
            resolution: "refund",
            exchangeVariant: null,
            note: "",
            status: "received",
            requestedAt: tx.now,
            windowEndsOn: today(),
            history: [],
            refundId: null,
          });
          await tx.em.flush();
          returnId = r.id;
        }
        await createRefund(tx, await loadSettings(tx.em), {
          orderId,
          invoiceId: null,
          amountMinor,
          destination: "wallet",
          reason: "other",
          note: "Test refund",
          requestedBy: "staff",
          returnId,
          preApproved: true,
          bySystemRule: true,
        });
      },
    );

  it("a part refund takes back its share, rounded up", async () => {
    const { w, pack } = await shop("s6part");
    const kid = newPublicId("athlete");
    const o = await order(w, [{ productId: pack, athleteId: kid }]);
    expect(await available(w, kid)).toBe(3);
    // 10.00 of 315.00 (VAT included): 3 × 1000 / 31500 → 0.095 credits, rounded up to 1.
    await refund(w, o.id, 1_000, null);
    expect(await available(w, kid)).toBe(2);
    // A second small refund: 2000 of 31500 in all → still 1 owed, nothing more taken.
    await refund(w, o.id, 1_000, null);
    expect(await available(w, kid)).toBe(2);
  });

  it("a mixed invoice: refunding the returned kit line takes no credits", async () => {
    const { w, pack, kit } = await shop("s6mixed");
    const kid = newPublicId("athlete");
    const o = await order(w, [{ productId: pack, athleteId: kid }, { productId: kit }]);
    const kitLine = o.lines.find((l) => l.kind === "kit")!;
    await refund(w, o.id, kitLine.net.amountMinor + kitLine.tax.amountMinor, kitLine.id);
    expect(await available(w, kid)).toBe(3);
  });

  it("two siblings' packs on one invoice: a return of one child's line touches only that lot", async () => {
    const { w, pack } = await shop("s6sibs");
    const a = newPublicId("athlete");
    const b = newPublicId("athlete");
    const o = await order(w, [
      { productId: pack, athleteId: a },
      { productId: pack, athleteId: b },
    ]);
    const lineA = o.lines.find((l) => l.athleteId === a)!;
    await refund(w, o.id, lineA.net.amountMinor + lineA.tax.amountMinor, lineA.id);
    expect(await available(w, a)).toBe(0);
    expect(await available(w, b)).toBe(3);
  });

  it("a lost dispute on a card-paid pack takes its credits back", async () => {
    const { w, pack } = await shop("s6disp");
    const kid = newPublicId("athlete");
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: w.family.userID,
        scopeId: w.rootScopeId,
        lines: [{ productId: pack, quantity: 1, athleteId: kid }],
        submit: true,
      },
      { authData: w.owner },
    );
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: w.family },
    );
    const pi = paid.paymentIntent!.providerRef;
    await webhook(
      event("payment_intent.succeeded", {
        id: pi,
        object: "payment_intent",
        amount: o.total.amountMinor,
        currency: "aed",
        status: "succeeded",
        metadata: { tenant_id: w.tenantId, invoice_id: paid.invoice.id },
      }),
    );
    expect(await available(w, kid)).toBe(3);
    const du = `du_${randomBytes(6).toString("hex")}`;
    const dispute = {
      id: du,
      object: "dispute",
      amount: o.total.amountMinor,
      currency: "aed",
      payment_intent: pi,
      reason: "fraudulent",
    };
    await webhook(event("charge.dispute.created", { ...dispute, status: "needs_response" }));
    await webhook(event("charge.dispute.closed", { ...dispute, status: "lost" }));
    expect(await available(w, kid)).toBe(0);
  });
});

// --- review round: notes ------------------------------------------------------------------------------

describe("notes: fail closed, ZATCA balances", () => {
  it("staff can't Invoice a held session when the pause state is unknown (fail closed) or paused", () => {
    expect(heldInvoiceRefusal(null)?.message).toMatch(/try again/);
    expect((heldInvoiceRefusal(null) as { code?: string }).code).toBe("unavailable");
    expect((heldInvoiceRefusal(false) as { code?: string }).code).toBe("failed_precondition");
    expect(heldInvoiceRefusal(true)).toBeNull();
  });

  it("a cancelled part-paid PAYG invoice on a ZATCA issuer raises a finance alert", async () => {
    const { w, policy } = await academy("zatbal", { paygMode: "invoice_after" });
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
       VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'payg', '[]'::jsonb, 1, 10000, 'SAR', ?::ltree, ?,
         now() + interval '2 days', now(), now())`,
      [
        randomUUID(),
        fromPublicId("sessionBooking", b.booking),
        fromPublicId("event", b.session),
        fromPublicId("athlete", b.athlete),
        fromPublicId("user", w.family.userID),
        w.riyadh.path,
        policy,
      ],
    );
    const m1 = mark(w, b, "present", 1);
    await onAttendanceRecorded(m1);
    const [o] = await charges(w, paygKey(b.booking));
    await payCash(w, toPublicId("invoice", o!.invoice_id!), 1_000);
    await onAttendanceCorrected(correction(w, b, m1, "excused"));
    const alerts = await sql<{ kind: string; amount: string }>(
      w,
      `SELECT kind, amount_minor::text AS amount FROM finance_alerts WHERE invoice_id = ?`,
      [o!.invoice_id],
    );
    // The open balance (total less what was paid), not the invoice total (review minor).
    expect(alerts).toContainEqual({
      kind: "payg_balance_open",
      amount: String(Number(o!.total) - 1_000),
    });
  });
});

// --- second review: should-fixes 1 and 2, minors -----------------------------------------------------

describe("second review 1: a mark taken while the payment hold runs waits for the payment", () => {
  it("kiosk check-in before the start, payment two minutes later: one consumption, nothing left for staff", async () => {
    const { w } = await academy("rv1kiosk", { paygMode: "online" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.family },
    );
    const b = { session: req.session.sessionId, athlete: req.athleteId };
    await onAttendanceRecorded(mark(w, b, "present", 1));
    // Inside the hold: no exception yet, nothing consumed.
    expect(await fundingStatus(w, booking)).toBe("held");
    expect(await exceptionsOf(w, booking)).toEqual([]);
    await payCash(w, held.paymentDue!.invoiceId, held.paymentDue!.amountMinor);
    expect(await fundingStatus(w, booking)).toBe("consumed");
    expect((await exceptionsOf(w, booking)).filter((x) => x.status === "open")).toEqual([]);
    // Long after the session: no unresolved reservation either.
    await sweepUnresolved(w.tenantId, new Date(Date.parse(req.session.startsAt) + 72 * HOUR));
    expect(await exceptionsOf(w, booking)).toEqual([]);
  });

  it("marked after the hold ran out: staff see payment_pending; a late payment closes it and applies the mark", async () => {
    const { w } = await academy("rv1late", { paygMode: "online" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.family },
    );
    await sql(
      w,
      `UPDATE booking_fundings SET hold_expires_at = now() - interval '1 second' WHERE booking_id = ?`,
      [fromPublicId("sessionBooking", booking)],
    );
    await onAttendanceRecorded(
      mark(w, { session: req.session.sessionId, athlete: req.athleteId }, "present", 1),
    );
    expect((await exceptionsOf(w, booking))[0]).toMatchObject({
      kind: "payment_pending",
      status: "open",
    });
    await payCash(w, held.paymentDue!.invoiceId, held.paymentDue!.amountMinor);
    expect(await fundingStatus(w, booking)).toBe("consumed");
    const [closed] = await sql<{
      status: string;
      resolution: string;
      resolved_by: string | null;
      reason: string;
    }>(
      w,
      `SELECT status, resolution, resolved_by::text AS resolved_by, resolution_reason AS reason
         FROM entitlement_exceptions WHERE booking_id = ? AND kind = 'payment_pending'`,
      [fromPublicId("sessionBooking", booking)],
    );
    expect(closed).toEqual({
      status: "resolved",
      resolution: "keep",
      resolved_by: null,
      reason: "Paid in the app",
    });
    // Review L6: the system's close is in the audit trail.
    const audits = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'audit-recorded'
          AND payload->>'action' = 'entitlement_exception.resolved'
          AND payload->>'reason' = 'Paid in the app'`,
    );
    expect(audits[0]!.n).toBe(1);
  });

  it("review L6: an excused mark paid late becomes an unresolved reservation, audited as raised", async () => {
    const { w } = await academy("l6unres", { paygMode: "online", excused: "release" });
    const req = ask(w);
    const booking = newPublicId("sessionBooking");
    const held = await commerce.reserveFunding(
      { ...req, bookingId: booking },
      { authData: w.family },
    );
    await onAttendanceRecorded(
      mark(w, { session: req.session.sessionId, athlete: req.athleteId }, "excused", 1),
    );
    await payCash(w, held.paymentDue!.invoiceId, held.paymentDue!.amountMinor);
    expect(
      (await exceptionsOf(w, booking)).filter((x) => x.kind === "unresolved_reservation"),
    ).toHaveLength(1);
    const audits = await sql<{ n: number }>(
      w,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'audit-recorded'
          AND payload->>'action' = 'entitlement_exception.raised'
          AND payload->>'reason' = 'Paid after the register marked the session'`,
    );
    expect(audits[0]!.n).toBe(1);
  });
});

describe("second review 2: accepting a waitlist offer and the hold sweeper never both act", () => {
  it("the offer ran out before the accept: refused; the accept came first: the sweeper's stale pick leaves it", async () => {
    const { w } = await academy("rv2race", { paygMode: "online" });
    const offerFor = (holdMs = HOUR) => {
      const booking = newPublicId("sessionBooking");
      return {
        ...ask(w),
        bookingId: booking,
        holdUntil: new Date(Date.now() + holdMs).toISOString(),
      };
    };
    // (a) The offer's time is up (not swept yet): the family's booking is refused.
    const late = offerFor();
    await commerce.reserveFunding(late, { authData: w.family });
    await sql(
      w,
      `UPDATE booking_fundings SET hold_expires_at = now() - interval '1 second' WHERE booking_id = ?`,
      [fromPublicId("sessionBooking", late.bookingId)],
    );
    const err = await commerce
      .reserveFunding({ ...late, holdUntil: null }, { authData: w.family })
      .then(
        () => null,
        (e: { message?: string }) => e,
      );
    expect(err?.message).toMatch(/offer has expired/);
    expect(await charges(w, paygKey(late.bookingId))).toHaveLength(0);
    // (b) The sweeper picked the offer when it was due, but the family accepted first: when the
    // sweeper's write gets the row, the hold is renewed and it leaves it.
    // An offer about to run out, accepted just before its end; the sweeper's pass right after the
    // old end.
    const won = offerFor(5_000);
    await commerce.reserveFunding(won, { authData: w.family });
    const oldEnd = new Date(Date.parse(won.holdUntil));
    await commerce.reserveFunding({ ...won, holdUntil: null }, { authData: w.family });
    const uuid = fromPublicId("sessionBooking", won.bookingId);
    expect(await expireHold(w.tenantId, uuid, new Date(oldEnd.getTime() + 1_000), oldEnd)).toBe(
      false,
    );
    expect(await fundingStatus(w, won.bookingId)).toBe("held");
    // The renewed hold (10 minutes): when the sweeper sees that end pass, it takes it.
    const [renewed] = await sql<{ end: string | Date }>(
      w,
      `SELECT hold_expires_at AS end FROM booking_fundings WHERE booking_id = ?`,
      [uuid],
    );
    const newEnd = new Date(renewed!.end);
    expect(newEnd.getTime()).toBeGreaterThan(oldEnd.getTime());
    // (Part (a)'s refused offer goes too.)
    expect(await expireHolds(w.tenantId, new Date(newEnd.getTime() + 1_000))).toBe(2);
    expect(await fundingStatus(w, won.bookingId)).toBe("expired");
  });
});

describe("second review minors", () => {
  it("a free online session needs no payment sheet and no payment window", async () => {
    const { w } = await academy("rvfree", { paygMode: "online" }, 0);
    const booking = newPublicId("sessionBooking");
    const f = await commerce.reserveFunding(
      { ...ask(w, 0.05), clientCaps: [], bookingId: booking },
      { authData: w.family },
    );
    expect(f.paymentDue).toBeNull();
    const c = await commerce.confirmFunding({ bookingId: booking }, { authData: w.family });
    expect(c.status).toBe("reserved");
  });
});
