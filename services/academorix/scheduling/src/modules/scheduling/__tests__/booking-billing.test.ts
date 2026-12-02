import { randomUUID } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people, scheduling, settings, tenancy } from "~encore/clients";

import { forgetIdempotency, idempotencyActor } from "#lib/idempotency";
import { idem } from "#lib/testing";
import { onAttendanceRecorded } from "../../../../../../pay/commerce/src/modules/entitlements/listeners/consumption.listener";
import {
  expireHolds,
  PAY_SHEET,
} from "../../../../../../pay/commerce/src/modules/entitlements/actions/funding.action";
import type { SessionBookingReleaseV1 } from "../../../../../../pay/commerce/src/infra/topics";
import { onSessionBookingRelease } from "../actions/bookings.action";
import { idempotencyStore } from "../../../infra/cache";
import { SessionWaitlistRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { getOrm as commerceOrm } from "../../../../../../pay/commerce/src/database/orm";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";
import { offerFreeSeats } from "../actions/waitlist.action";

/*
 * Billing day 1 (owner decisions 2026-11-14) through the booking endpoints:
 *   D4  an academy taking pay as you go "online at booking": the quote offers it (and only then),
 *       the booking answers the invoice to pay and stays unconfirmed until it is paid; an unpaid
 *       booking gives its seat back when the hold ends.
 *   D5  while the academy is read-only a family may still cancel its own booking; a manager's
 *       cancel and every other booking write stay refused.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;

const fundingOf = async (bookingId: string) =>
  (
    await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ status: string }[]>(
        `SELECT status FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ?`,
        [fromPublicId("sessionBooking", bookingId)],
      ),
    )
  )[0]?.status;

const put = (key: string, value: unknown) =>
  settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: w.owner });

beforeAll(async () => {
  w = await opsWorld("sbb");
  // Settings are read through commerce's cached client: set before the first read. (The default,
  // invoice after + block, offering no switch is covered in commerce's charge-safety test.)
  await put("booking.funding", "entitlements");
  await put("payg.mode", "online");
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: w.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      priceMinor: 10_000,
      currency: "AED",
    },
    { authData: w.owner },
  );
});

async function bookableSession(days: number) {
  const id = await oneOff(w, days, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id, bookable: true, capacity: 2 },
    { authData: w.owner },
  );
  return id;
}

describe("D4: pay as you go online at booking", () => {
  it("online: offered; the booking waits for its payment, which confirms it", async () => {
    const session = await bookableSession(7);
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId: w.u10.athletes[0]!, clientCaps: [PAY_SHEET] },
      { authData: w.guardian },
    );
    expect(q.quote).toMatchObject({ paygAvailable: true, paygMode: "online" });

    const key = idem();
    const request = {
      idempotencyKey: key,
      id: session,
      athleteId: w.u10.athletes[0]!,
      paygAuthorized: true,
      clientCaps: [PAY_SHEET],
    };
    const b = await scheduling.bookSession(request, { authData: w.guardian });
    expect(b.paymentDue).not.toBeNull();
    expect(b.paymentDue!.amountMinor).toBeGreaterThan(0);
    expect(await fundingOf(b.id)).toBe("held");

    // S9: a retry whose stored answer was lost finds the booking made and answers the same payment.
    await forgetIdempotency(idempotencyStore, {
      tenant: w.tenantId,
      actor: idempotencyActor(w.guardian),
      op: "bookSession",
      key,
    });
    const again = await scheduling.bookSession(request, { authData: w.guardian });
    expect(again.id).toBe(b.id);
    expect(again.paymentDue).toEqual(b.paymentDue);

    // Item 12: the booking list says the booking waits for its payment, until it is paid.
    const listed = await scheduling.sessionBookings({ id: session }, { authData: w.guardian });
    expect(listed.bookings.find((x) => x.id === b.id)?.waitingForPayment).toMatchObject({
      invoiceId: b.paymentDue!.invoiceId,
    });

    await commerce.recordInvoicePayment(
      {
        id: b.paymentDue!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: b.paymentDue!.amountMinor,
        reference: "RCPT-D4",
      },
      { authData: w.owner },
    );
    expect(await fundingOf(b.id)).toBe("reserved");
    const after = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(after.bookings.find((x) => x.id === b.id)?.waitingForPayment).toBeNull();
  });

  it("online, never paid: the hold ends, the invoice is void and the seat goes back", async () => {
    const session = await bookableSession(8);
    const b = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: session,
        athleteId: w.u10.athletes[1]!,
        paygAuthorized: true,
        clientCaps: [PAY_SHEET],
      },
      { authData: w.otherGuardian },
    );
    expect(b.paymentDue).not.toBeNull();
    expect(
      (await scheduling.sessionBookings({ id: session }, { authData: w.owner })).seats.booked,
    ).toBe(1);
    await expireHolds(w.tenantId, new Date(Date.now() + 11 * 60_000));
    expect(await fundingOf(b.id)).toBe("expired");
    // S4: the release travels through commerce's outbox; scheduling's subscriber cancels the
    // booking (delivered here by hand, twice: a redelivery changes nothing).
    const [staged] = await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ payload: SessionBookingReleaseV1 }[]>(
        `SELECT payload FROM event_outbox WHERE topic = 'session-booking-release'
            AND payload->>'bookingId' = ?`,
        [b.id],
      ),
    );
    expect(staged).toBeDefined();
    await onSessionBookingRelease(staged!.payload);
    await onSessionBookingRelease(staged!.payload);
    const after = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(after.seats.booked).toBe(0);
    const inv = await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ status: string }[]>(
        `SELECT status FROM invoices WHERE tenant_id = ${T} AND id = ?`,
        [fromPublicId("invoice", b.paymentDue!.invoiceId)],
      ),
    );
    expect(inv[0]!.status).toBe("void");
  });

  it("C-08: staff keep an attended, unpaid booking: the list says attended, still owed, until paid", async () => {
    const session = await bookableSession(13);
    const athleteId = w.u10.athletes[0]!;
    const b = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: session,
        athleteId,
        paygAuthorized: true,
        clientCaps: [PAY_SHEET],
      },
      { authData: w.guardian },
    );
    const due = b.paymentDue!;
    const entry = async () =>
      (await scheduling.sessionBookings({ id: session }, { authData: w.owner })).bookings.find(
        (x) => x.id === b.id,
      )?.waitingForPayment;
    // Held: a countdown, no `attended` flag.
    expect(await entry()).toMatchObject({ invoiceId: due.invoiceId });
    expect(await entry()).not.toHaveProperty("attended");

    // The child is marked present before the family paid: payment_pending, then staff keep it.
    const id = `aev-${randomUUID()}`;
    await onAttendanceRecorded({
      version: 1,
      dedupeKey: id,
      attendanceEventId: id,
      tenantId: w.tenantId,
      eventId: session,
      athleteId,
      teamId: w.u10.id,
      scopePath: w.rootPath,
      status: "present",
      chargeable: true,
      revision: 1,
      occurredAt: new Date().toISOString(),
    });
    const end = Date.now() + 11 * 60_000;
    expect(await expireHolds(w.tenantId, new Date(end))).toBe(0);
    const [ex] = await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ id: string }[]>(
        `SELECT id::text AS id FROM entitlement_exceptions
          WHERE tenant_id = ${T} AND booking_id = ? AND kind = 'payment_pending'`,
        [fromPublicId("sessionBooking", b.id)],
      ),
    );
    await commerce.resolveEntitlementException(
      {
        idempotencyKey: idem(),
        id: toPublicId("entitlementException", ex!.id),
        resolution: "keep",
        reason: "Collect it at the desk next session",
      },
      { authData: w.owner },
    );
    expect(await expireHolds(w.tenantId, new Date(end + 60_000))).toBe(1);
    expect(await fundingOf(b.id)).toBe("consumed");

    // The pass-through to `GET /events/:id/bookings` carries `attended: true`, the same invoice
    // and amount, and the seat is kept.
    const listed = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(listed.seats.booked).toBe(1);
    expect(listed.bookings.find((x) => x.id === b.id)?.waitingForPayment).toMatchObject({
      invoiceId: due.invoiceId,
      amountMinor: due.amountMinor,
      currency: due.currency,
      attended: true,
    });

    // Part paid: the list shows what is still owed, in integer minor units.
    const part = Math.floor(due.amountMinor / 3);
    await commerce.recordInvoicePayment(
      {
        id: due.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: part,
        reference: "RCPT-C08-PART",
      },
      { authData: w.owner },
    );
    const owed = await entry();
    expect(owed).toMatchObject({ invoiceId: due.invoiceId, attended: true });
    expect(owed!.amountMinor).toBe(due.amountMinor - part);
    expect(Number.isInteger(owed!.amountMinor)).toBe(true);

    // Paid in full: it leaves the list.
    await commerce.recordInvoicePayment(
      {
        id: due.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: due.amountMinor - part,
        reference: "RCPT-C08-REST",
      },
      { authData: w.owner },
    );
    expect(await entry()).toBeNull();
  });
});

describe("B2: an app that can't pay is told to update, never held", () => {
  it("no pay_sheet: the quote offers no switch and the booking is refused with a clear code", async () => {
    const session = await bookableSession(10);
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    expect(q.quote).toMatchObject({ paygAvailable: false });
    const err = await scheduling
      .bookSession(
        {
          idempotencyKey: idem(),
          id: session,
          athleteId: w.u10.athletes[0]!,
          paygAuthorized: true,
        },
        { authData: w.guardian },
      )
      .then(
        () => null,
        (e: { code?: string; message?: string }) => e,
      );
    expect(err?.code).toBe("failed_precondition");
    expect(err?.message).toBe("Update the app to pay for this session");
    // No seat was taken.
    expect(
      (await scheduling.sessionBookings({ id: session }, { authData: w.owner })).seats.booked,
    ).toBe(0);
  });
});

describe("D5: a family cancels its own booking while the academy is read-only", () => {
  it("the family's cancel goes through; a manager's cancel and a new booking stay refused", async () => {
    await put("booking.funding", "off");
    const session = await bookableSession(9);
    const mine = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    const theirs = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[1]! },
      { authData: w.otherGuardian },
    );
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: w.owner });
    await tenancy.devExpireTrial({ authData: w.owner });
    const ro = <A extends object>(a: A) => ({ ...a, tenantReadOnly: true });

    const cancelled = await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: mine.id },
      { authData: ro(w.guardian) },
    );
    expect(cancelled.status).toBe("cancelled");
    expect(
      await code(
        scheduling.cancelSessionBooking(
          { idempotencyKey: idem(), id: theirs.id },
          { authData: ro(w.owner) },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]! },
          { authData: ro(w.guardian) },
        ),
      ),
    ).toBe("failed_precondition");
    // A suspended academy refuses even the family.
    expect(
      await code(
        scheduling.cancelSessionBooking(
          { idempotencyKey: idem(), id: theirs.id },
          { authData: { ...ro(w.otherGuardian), tenantStatus: "suspended" } },
        ),
      ),
    ).toBe("failed_precondition");
    const left = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(left.bookings.map((b) => b.id)).toEqual([theirs.id]);
    await tenancy.setAcademyPlan({ plan: "pro" }, { authData: w.owner });
  });
});

describe("item 7: the desk books a visiting child, paid on the spot", () => {
  it("register the guest, see price and deadline, book pay as you go, take payment; the booking stands", async () => {
    await put("booking.funding", "entitlements"); // the D5 test turned it off
    const session = await bookableSession(11);
    const guest = await people.registerGuestAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Visiting",
          lastName: "Child",
          dateOfBirth: "2016-06-01",
          gender: "female",
        },
        guardian: {
          email: `visitor.${Date.now()}@example.com`,
          firstName: "Sara",
          lastName: "Visitor",
        },
        // ACA-2584 (CTO ruling, FIG-88): the desk no longer records the guardian's medical consent.
        consent: { version: "visitor-2026-11", terms: true, photo: false, medical: false },
      },
      { authData: w.owner },
    );
    const athleteId = guest.athlete.id;
    // Before confirming: the price as the family sees it and the cancellation deadline.
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId, paygAuthorized: true, paygCollect: "desk" },
      { authData: w.owner },
    );
    expect(q.quote).toMatchObject({ source: "payg", paygAvailable: true });
    expect(q.quote?.cancelDeadline).toBeTruthy();
    const b = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId, paygAuthorized: true, paygCollect: "desk" },
      { authData: w.owner },
    );
    expect(b.paymentDue).toBeNull();
    expect(b.invoiceToCollect).not.toBeNull();
    expect(await fundingOf(b.id)).toBe("reserved");
    // Cash at the desk; the receipt follows the paid invoice (an invoice-changed `paid`).
    await commerce.recordInvoicePayment(
      {
        id: b.invoiceToCollect!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: b.invoiceToCollect!.amountMinor,
        reference: "DESK-GUEST",
      },
      { authData: w.owner },
    );
    const inv = await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ status: string }[]>(
        `SELECT status FROM invoices WHERE tenant_id = ${T} AND id = ?`,
        [fromPublicId("invoice", b.invoiceToCollect!.invoiceId)],
      ),
    );
    expect(inv[0]!.status).toBe("paid");
  });
});

describe("review H1: the desk can't name a payer outside desk pay as you go", () => {
  it("a desk booking naming another family as payer without desk collection: that family is never the payer", async () => {
    await put("booking.funding", "entitlements");
    const session = await bookableSession(12);
    const stranger = w.otherGuardian.userID;
    const athleteId = w.u10.athletes[0]!;
    // Counted against what the other family already had from its own bookings in this world.
    const counts = async () =>
      (
        await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
          Promise.all([
            em.execute<{ n: number }[]>(
              `SELECT COUNT(*)::int AS n FROM booking_fundings WHERE tenant_id = ${T} AND payer_user_id = ?`,
              [fromPublicId("user", stranger)],
            ),
            em.execute<{ n: number }[]>(
              `SELECT COUNT(*)::int AS n FROM invoices WHERE tenant_id = ${T} AND payer_user_id = ?`,
              [fromPublicId("user", stranger)],
            ),
          ]),
        )
      ).map((r) => r[0]!.n);
    const before = await counts();
    const outcome = await code(
      scheduling.bookSession(
        {
          idempotencyKey: idem(),
          id: session,
          athleteId,
          paygAuthorized: true,
          payerUserId: stranger,
        },
        { authData: w.owner },
      ),
    );
    // Without a payer the desk booking has nothing to fund it here (no units): refused. Either
    // way, nobody was made payer and nobody was invoiced.
    expect(["ok", "failed_precondition"]).toContain(outcome);
    expect(await counts()).toEqual(before);
  });
});

describe("re-review M: a staff-joined waitlist offer never makes the staff member the payer", () => {
  it("the desk joins a child; the freed seat is offered and held without a payer, nobody invoiced", async () => {
    // Fill the session with funding off, then turn pay as you go back on before the seat frees.
    await put("booking.funding", "off");
    const session = await oneOff(w, 14, "17:00");
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: session, bookable: true, capacity: 1 },
      { authData: w.owner },
    );
    const filler = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[2]! },
      { authData: w.owner },
    );
    await scheduling.joinSessionWaitlist(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]!, paygAuthorized: true },
      { authData: w.owner },
    );
    await put("booking.funding", "entitlements");
    const staffPays = async () =>
      (
        await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
          Promise.all([
            em.execute<{ n: number }[]>(
              `SELECT COUNT(*)::int AS n FROM booking_fundings WHERE tenant_id = ${T} AND payer_user_id = ?`,
              [fromPublicId("user", w.owner.userID!)],
            ),
            em.execute<{ n: number }[]>(
              `SELECT COUNT(*)::int AS n FROM invoices WHERE tenant_id = ${T} AND payer_user_id = ?`,
              [fromPublicId("user", w.owner.userID!)],
            ),
          ]),
        )
      ).map((r) => r[0]!.n);
    const before = await staffPays();
    await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: filler.id },
      { authData: w.owner },
    );
    const line = await scheduling.sessionWaitlist({ id: session }, { authData: w.owner });
    expect(line.entries[0]).toMatchObject({ athleteId: w.u10.athletes[0], status: "offered" });
    // Before the fix the hold named the desk as payer (an invoice and the booking notices to the
    // staff member); now the offer holds without a payer and the family pays when it accepts.
    expect(await staffPays()).toEqual(before);
    // Final review 5: the child's guardian accepts the offer and pays; the booking is theirs.
    const b = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: session,
        athleteId: w.u10.athletes[0]!,
        paygAuthorized: true,
        clientCaps: [PAY_SHEET],
      },
      { authData: w.guardian },
    );
    expect(b.status).toBe("booked");
    expect(b.paymentDue).not.toBeNull();
    const payer = await withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ payer: string }[]>(
        `SELECT payer_user_id::text AS payer FROM invoices WHERE tenant_id = ${T} AND id = ?`,
        [fromPublicId("invoice", b.paymentDue!.invoiceId)],
      ),
    );
    expect(payer[0]!.payer).toBe(fromPublicId("user", w.guardian.userID!));
    await commerce.recordInvoicePayment(
      {
        id: b.paymentDue!.invoiceId,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: b.paymentDue!.amountMinor,
        reference: "RCPT-WL",
      },
      { authData: w.owner },
    );
    expect(await fundingOf(b.id)).toBe("reserved");
    expect(await staffPays()).toEqual(before);
  });
});

describe("spec 058 E.39: a waitlist offer's funding hold ends with the offer", () => {
  it("held while offered; given back when the family declines and when the next offer lapses", async () => {
    // Fill the session with funding off, then fund bookings again before the seat frees.
    await put("booking.funding", "off");
    const session = await oneOff(w, 15, "17:00");
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: session, bookable: true, capacity: 1 },
      { authData: w.owner },
    );
    const filler = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[2]! },
      { authData: w.owner },
    );
    const first = await scheduling.joinSessionWaitlist(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]!, paygAuthorized: true },
      { authData: w.guardian },
    );
    await scheduling.joinSessionWaitlist(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[1]!, paygAuthorized: true },
      { authData: w.otherGuardian },
    );
    await put("booking.funding", "entitlements");
    const held = async (athleteId: string) =>
      (
        await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.findOneOrFail(
            SessionWaitlistRow,
            { eventId: session as never, athleteId: athleteId as never },
            { filters: { scope: false } },
          ),
        )
      ).heldBookingId as string | null;

    await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: filler.id },
      { authData: w.owner },
    );
    const holdA = await held(w.u10.athletes[0]!);
    expect(holdA).not.toBeNull();
    expect(await fundingOf(holdA!)).toBe("held");

    // The first family declines: its hold is given back and the next family's offer is held.
    await scheduling.leaveSessionWaitlist(
      { idempotencyKey: idem(), id: first.id },
      { authData: w.guardian },
    );
    expect(await fundingOf(holdA!)).toBe("released");
    const holdB = await held(w.u10.athletes[1]!);
    expect(holdB).not.toBeNull();
    expect(await fundingOf(holdB!)).toBe("held");

    // The next offer lapses: the sweep expires it and gives its hold back; nobody is left to offer.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const offered = await em.findOneOrFail(
        SessionWaitlistRow,
        { eventId: session as never, status: "offered" },
        { filters: { scope: false } },
      );
      offered.offerExpiresAt = new Date(Date.now() - 1000);
      await em.flush();
    });
    expect(await offerFreeSeats(w.tenantId, session)).toBe(0);
    expect(await fundingOf(holdB!)).toBe("released");
  });
});
