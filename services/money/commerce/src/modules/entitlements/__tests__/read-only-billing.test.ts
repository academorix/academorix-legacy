import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, settings, tenancy } from "~encore/clients";

import type {
  AttendanceCorrectedV1,
  AttendanceRecordedV1,
} from "../../../../../../academy/attendance/src/modules/attendance/events/events.event";
import type { SessionBookingChangedV1 } from "../../../../../../academy/scheduling/src/infra/topics";
import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { paygOrderRef } from "../functions/payg";
import {
  onAttendanceCorrected,
  onAttendanceRecorded,
  onSessionBookingChanged,
} from "../listeners/consumption";

/*
 * Owner rule (November 2026): registers stay open while an academy is read-only (child safety),
 * and "the family should not be billed by a paused academy" (`mayIssueNewInvoices`). A register
 * marked then still consumes units exactly as today, but raises no order, charge or invoice: a
 * pay-as-you-go session stays consumed with no `payg:<booking>` order, an extra that would be
 * invoiced at once waits in `pending_review` for staff. The same marks in a normal academy bill as
 * before. Driven through commerce's `attendance-recorded` handler, as attendance publishes it.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const today = () => new Date().toISOString().slice(0, 10);

const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

/** A pay-as-you-go booking (invoiced at attendance) and an unbooked athlete with a standing yes. */
async function academy(label: string, readOnly: boolean) {
  const w = await makeWorld(label);
  const payer = fromPublicId("user", w.family.userID);
  const policy = randomUUID();
  await sql(
    w,
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree, 1, current_date, ?::jsonb, now())`,
    [
      policy,
      w.rootPath,
      JSON.stringify({ extrasMode: "preauthorized", paygMode: "invoice_after" }),
    ],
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

  const payg = {
    athlete: newPublicId("athlete"),
    session: newPublicId("event"),
    booking: newPublicId("sessionBooking"),
  };
  await sql(
    w,
    `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
       status, source, draws, units, amount_minor, currency, session_scope_path, policy_version_id,
       cancel_deadline, created_at, updated_at)
     VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'payg', '[]'::jsonb, 1, 10000, 'AED', ?::ltree, ?,
       now() + interval '2 days', now(), now())`,
    [
      randomUUID(),
      fromPublicId("sessionBooking", payg.booking),
      fromPublicId("event", payg.session),
      fromPublicId("athlete", payg.athlete),
      payer,
      w.rootPath,
      policy,
    ],
  );

  // The extra: no booking, no units left (a spent grant names the payer), a standing yes.
  const extra = { athlete: newPublicId("athlete"), session: newPublicId("event") };
  const grant = randomUUID();
  await sql(
    w,
    `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
       units, valid_from, granted_at)
     VALUES (?, ${T}, ?, ?, ?, 'pack', 1, current_date, now())`,
    [grant, `pack:${grant}:0`, fromPublicId("athlete", extra.athlete), payer],
  );
  await sql(
    w,
    `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope,
       consent_version, channel, authorized_by, authorized_at)
     VALUES (?, ${T}, ?, ?, 'standing', 'extras-2026-11', 'app', ?, now())`,
    [randomUUID(), payer, fromPublicId("athlete", extra.athlete), payer],
  );

  if (readOnly) await pause(w);
  return { w, payg, extra, policy };
}

/** The trial ends: the academy is read-only from now on. */
async function pause(w: World) {
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: w.owner });
  await tenancy.devExpireTrial({ authData: w.owner });
  expect(await tenancy.planState({ tenantId: w.tenantId })).toMatchObject({ readOnly: true });
}

const orderCount = async (w: World) =>
  Number((await sql<{ n: string }>(w, `SELECT count(*)::text AS n FROM orders`))[0]!.n);

/** Another pay-as-you-go booking (reserved, invoiced at attendance), deadline as given. */
async function paygBooking(w: World, policy: string, deadline: Date) {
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

const present = (w: World, b: { session: string; athlete: string }): AttendanceRecordedV1 => {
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
    status: "present",
    chargeable: true,
    revision: 1,
    occurredAt: new Date().toISOString(),
  };
};

async function markBoth(label: string, readOnly: boolean) {
  const { w, payg, extra } = await academy(label, readOnly);
  const orders = async () =>
    Number((await sql<{ n: string }>(w, `SELECT count(*)::text AS n FROM orders`))[0]!.n);
  const before = await orders();
  await onAttendanceRecorded(present(w, payg));
  await onAttendanceRecorded(present(w, extra));
  const funding = await sql<{ status: string }>(
    w,
    `SELECT status FROM booking_fundings WHERE booking_id = ?`,
    [fromPublicId("sessionBooking", payg.booking)],
  );
  const paygOrders = await sql(w, `SELECT id FROM orders WHERE external_ref = ?`, [
    paygOrderRef(fromPublicId("sessionBooking", payg.booking)),
  ]);
  const x = await sql<{ status: string; order_id: string | null }>(
    w,
    `SELECT status, order_id::text AS order_id FROM extra_sessions WHERE athlete_id = ?`,
    [fromPublicId("athlete", extra.athlete)],
  );
  return {
    newOrders: (await orders()) - before,
    fundingStatus: funding[0]?.status,
    paygOrders: paygOrders.length,
    extra: x[0],
  };
}

describe("a register marked in a read-only academy bills nobody", () => {
  it("read-only: the session is consumed, the extra waits for staff review, no order or invoice", async () => {
    const r = await markBoth("robill", true);
    expect(r.fundingStatus).toBe("consumed");
    expect(r.paygOrders).toBe(0);
    expect(r.extra).toEqual({ status: "pending_review", order_id: null });
    expect(r.newOrders).toBe(0);
  });

  it("a normal academy bills the same marks as before", async () => {
    const r = await markBoth("robilln", false);
    expect(r.fundingStatus).toBe("consumed");
    expect(r.paygOrders).toBe(1);
    expect(r.extra?.status).toBe("invoiced");
    expect(r.extra?.order_id).toBeTruthy();
    expect(r.newOrders).toBe(2);
  });
});

describe("while paused, money still goes BACK to the family; nothing new is charged", () => {
  it("an invoiced pay-as-you-go session corrected to excused: the invoice is voided, no new order", async () => {
    const { w, payg } = await academy("rogive", false);
    const first = present(w, payg);
    await onAttendanceRecorded(first);
    const ref = paygOrderRef(fromPublicId("sessionBooking", payg.booking));
    const invoiced = await sql<{ status: string }>(
      w,
      `SELECT status FROM orders WHERE external_ref = ?`,
      [ref],
    );
    expect(invoiced[0]?.status).toBe("pending_payment");

    await pause(w);
    const before = await orderCount(w);
    const excused: AttendanceCorrectedV1 = {
      ...present(w, payg),
      status: "excused",
      chargeable: false,
      revision: 2,
      supersedesEventId: first.attendanceEventId,
      previousStatus: "present",
      source: "correction",
    };
    await onAttendanceCorrected(excused);
    const after = await sql<{ status: string; invoice: string | null }>(
      w,
      `SELECT o.status, i.status AS invoice FROM orders o LEFT JOIN invoices i ON i.id = o.invoice_id
        WHERE o.external_ref = ?`,
      [ref],
    );
    expect(after).toEqual([{ status: "cancelled", invoice: "void" }]);
    const funding = await sql<{ status: string }>(
      w,
      `SELECT status FROM booking_fundings WHERE booking_id = ?`,
      [fromPublicId("sessionBooking", payg.booking)],
    );
    expect(funding[0]?.status).toBe("released");
    expect(await orderCount(w)).toBe(before);
  });

  it("a late family cancel (forfeit) of a pay-as-you-go session while paused raises no order", async () => {
    const { w, policy } = await academy("roforfeit", true);
    const b = await paygBooking(w, policy, new Date(Date.now() - 3_600_000));
    const before = await orderCount(w);
    const msg: SessionBookingChangedV1 = {
      version: 1,
      dedupeKey: `session-booking.cancelled:${b.booking}`,
      tenantId: w.tenantId,
      bookingId: b.booking,
      eventId: b.session,
      athleteId: b.athlete,
      scopePath: w.rootPath,
      kind: "cancelled",
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      at: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    };
    await onSessionBookingChanged(msg);
    const funding = await sql<{ status: string }>(
      w,
      `SELECT status FROM booking_fundings WHERE booking_id = ?`,
      [fromPublicId("sessionBooking", b.booking)],
    );
    expect(funding[0]?.status).toBe("forfeited");
    expect(await orderCount(w)).toBe(before);
  });
});
