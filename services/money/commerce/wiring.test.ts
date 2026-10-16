import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, facilities, frontdesk } from "~encore/clients";

import { onRefundChanged } from "../../academy/front-desk/approvals";
import { BookingRow } from "../../academy/facilities/entities";
import { getOrm as facilitiesOrm } from "../../academy/facilities/orm";
import { idem } from "../../lib/testing";
import { at, opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { InvoiceRow, MembershipRow, OrderRow } from "./entities";
import { runDunningFor } from "./internal";
import { getOrm } from "./orm";
import {
  onAthleteRegistered,
  onBookingCancelled,
  onBookingCreated,
  onHirePaid,
  onRegistrationInvoice,
} from "./subscriptions";
import { engine as workflowEngine, registrationBilling } from "./workflows";
import { makeWorld, type World } from "./test-world";

/*
 * Integration wiring: facilities bookings ↔ commerce orders, the walk-in payer, the first
 * membership invoice from `athlete-registered`, and a refund decided from the front-desk inbox.
 */

async function booking(w: OpsWorld, bookingId: string) {
  return withTenant(await facilitiesOrm(), w.owner as never, (em) =>
    em.findOne(BookingRow, { id: bookingId as never }),
  );
}

async function orderFor(tenantId: string, bookingId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const o = await em.findOne(
      OrderRow,
      { externalRef: `booking:${bookingId}` },
      { filters: { scope: false } },
    );
    const inv = o?.invoiceId
      ? await em.findOne(InvoiceRow, { id: o.invoiceId as never }, { filters: { scope: false } })
      : null;
    const n = await em.count(
      OrderRow,
      { externalRef: `booking:${bookingId}` },
      { filters: { scope: false } },
    );
    return { o, inv, n };
  });
}

describe("commerce ↔ facilities booking handlers", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("cbk");
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.venue,
        version: 0,
        pricing: { currency: "AED", hourlyMinor: 20_000, peakHourlyMinor: null, peak: [] },
      },
      { authData: w.owner },
    );
  });

  async function memberHire(days: number) {
    const b = await facilities.createFacilityBooking(
      {
        resourceId: w.resources.pitch2,
        kind: "hire",
        title: "Family kickabout",
        start: at(days, "09:00").toISOString(),
        end: at(days, "10:00").toISOString(),
        headcount: 8,
        customer: { kind: "member", userId: w.guardian.userID },
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
      },
      { authData: w.owner },
    );
    expect(b.status).toBe("pending_payment");
    return {
      version: 1 as const,
      dedupeKey: `booking-created:${b.id}`,
      tenantId: w.tenantId,
      bookingId: b.id,
      resourceId: w.resources.pitch2,
      kind: "hire" as const,
      status: b.status,
      title: "Pitch 2 hire · Family kickabout",
      startsAt: at(days, "09:00").toISOString(),
      endsAt: at(days, "10:00").toISOString(),
      headcount: 8,
      customerKind: "member",
      customerUserId: w.guardian.userID,
      quote: { currency: "AED", totalMinor: b.quote!.totalMinor, minutes: 60 },
      awaitsPayment: true,
      occurredAt: new Date().toISOString(),
    };
  }

  it("booking-created opens ONE order + invoice for a member hire and attaches it (redelivery-safe)", async () => {
    const msg = await memberHire(4);
    await onBookingCreated(msg);
    await onBookingCreated(msg); // redelivery
    const { o, inv, n } = await orderFor(w.tenantId, msg.bookingId);
    expect(n).toBe(1);
    expect(o?.status).toBe("pending_payment");
    expect(inv?.totalMinor).toBe(msg.quote.totalMinor);
    const b = await booking(w, msg.bookingId);
    expect(b?.orderId).toBe(o!.id);
    expect(b?.orderNumber).toBe(o!.number);
  });

  it("an external / free booking opens nothing", async () => {
    const bookingId = newPublicId("facilityBooking");
    await onBookingCreated({
      version: 1,
      dedupeKey: "x",
      tenantId: w.tenantId,
      bookingId,
      resourceId: w.resources.pitch2,
      kind: "hire",
      status: "confirmed",
      title: "x",
      startsAt: new Date().toISOString(),
      endsAt: new Date().toISOString(),
      headcount: 1,
      customerKind: "external",
      customerUserId: null,
      quote: { currency: "AED", totalMinor: 5_000, minutes: 60 },
      awaitsPayment: false,
      occurredAt: new Date().toISOString(),
    });
    expect((await orderFor(w.tenantId, bookingId)).n).toBe(0);
  });

  it("the hire's invoice paid → the booking is confirmed", async () => {
    const msg = await memberHire(6);
    await onBookingCreated(msg);
    const { inv } = await orderFor(w.tenantId, msg.bookingId);
    await onHirePaid({
      version: 1,
      dedupeKey: `paid:${inv!.id}`,
      tenantId: w.tenantId,
      kind: "paid",
      invoiceId: inv!.id,
      number: inv!.number,
      payerUserId: w.guardian.userID,
      athleteId: null,
      scopePath: inv!.scopePath,
      total: { amountMinor: inv!.totalMinor, currency: "AED" },
      amountDue: { amountMinor: 0, currency: "AED" },
      dueOn: String(inv!.dueOn),
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });
    expect((await booking(w, msg.bookingId))?.status).toBe("confirmed");
  });

  it("booking-cancelled cancels the unpaid order and voids its invoice with a reversing posting (once)", async () => {
    const msg = await memberHire(8);
    await onBookingCreated(msg);
    const cancel = {
      version: 1 as const,
      dedupeKey: `booking-cancelled:${msg.bookingId}`,
      tenantId: w.tenantId,
      bookingId: msg.bookingId,
      orderId: null,
      reason: "Rain",
      occurredAt: new Date().toISOString(),
    };
    await onBookingCancelled(cancel);
    await onBookingCancelled(cancel); // redelivery
    const { o, inv } = await orderFor(w.tenantId, msg.bookingId);
    expect(o?.status).toBe("cancelled");
    expect(inv?.status).toBe("void");
    const postings = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT COUNT(*)::text AS n FROM ledger_transactions WHERE idempotency_key = ?`,
        [`invoice_voided:${inv!.id}`],
      ),
    );
    expect(postings[0]?.n).toBe("1");
  });
});

describe("walk-in payer, first membership invoice, refund decided at the desk", () => {
  let W: World;
  beforeAll(async () => {
    W = await makeWorld("wir");
  });

  it("one synthetic walk-in payer per academy; labelled; never chased by dunning", async () => {
    const proposed = newPublicId("user");
    const a = await commerce.walkInPayer({ proposedUserId: proposed }, { authData: W.frontDesk });
    const b = await commerce.walkInPayer(
      { proposedUserId: newPublicId("user") },
      { authData: W.owner },
    );
    expect(a).toEqual({ userId: proposed, label: "Walk-in customer" });
    expect(b.userId).toBe(proposed);
    const labels = await commerce.payerLabels(
      { userIds: [proposed, W.family.userID] },
      { authData: W.owner },
    );
    expect(labels.labels).toEqual([{ userId: proposed, label: "Walk-in customer" }]);

    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: proposed,
        scopeId: W.dubai.id,
        lines: [
          {
            productId: null,
            kind: "event",
            description: "Day pass",
            unitMinor: 5_000,
            quantity: 1,
          },
        ],
        submit: true,
      },
      { authData: W.frontDesk },
    );
    await runDunningFor(W.tenantId, "2099-01-01");
    const inv = await withTenant(await getOrm(), W.owner, (em) =>
      em.findOne(InvoiceRow, { orderId: o.id as never }, { filters: { scope: false } }),
    );
    expect(inv?.status).toBe("issued"); // not overdue, no reminders
    const dunning = await commerce.adminDunning({ authData: W.owner });
    expect(dunning.rows.map((r) => r.payer.userId)).not.toContain(proposed);
  });

  it("athlete-registered with a plan → membership + first invoice, once", async () => {
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 40_000,
        currency: "AED",
        description: "",
        active: true,
      },
      { authData: W.owner },
    );
    const msg = {
      version: 1 as const,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      scopeId: W.dubai.id,
      scopePath: W.dubai.path,
      athleteId: W.athleteId,
      athlete: { firstName: "Kid", lastName: "One", dateOfBirth: "2015-01-01" },
      guardians: [{ userId: W.family.userID, isPrimary: true }],
      enrollment: null,
      membership: { planId: plan.id, payerUserId: W.family.userID },
      source: "offer" as const,
      sourceId: newPublicId("offer"),
      actorUserId: null,
      occurredAt: new Date().toISOString(),
    };
    await onAthleteRegistered(msg);
    await onAthleteRegistered(msg);
    const rows = await withTenant(await getOrm(), W.owner, async (em) => {
      const ms = await em.find(
        MembershipRow,
        { sourceKey: msg.dedupeKey },
        { filters: { scope: false } },
      );
      const invs = ms[0]
        ? await em.find(
            InvoiceRow,
            { membershipId: ms[0].id as never },
            { filters: { scope: false } },
          )
        : [];
      return { ms, invs };
    });
    expect(rows.ms).toHaveLength(1);
    expect(rows.invs).toHaveLength(1);
    expect(rows.invs[0]!.payerUserId).toBe(W.family.userID);

    // Backlog 14.15: one registration-billing run (the redelivery returned it), now waiting for
    // the invoice's payment; `invoice-changed paid` completes it.
    const runs = (
      await workflowEngine.listRuns(W.tenantId, { workflow: registrationBilling.name, limit: 100 })
    ).items.filter((r) => r.key === `registration:${msg.dedupeKey}`);
    expect(runs).toHaveLength(1);
    let run = await workflowEngine.getRun(W.tenantId, runs[0]!.id);
    expect(run.state).toBe("waiting");
    expect(run.steps.map((s) => [s.name, s.state])).toEqual([
      ["start-membership", "done"],
      ["announce-invoice", "done"],
      ["await-payment", "waiting"],
    ]);
    const inv = rows.invs[0]!;
    const changed = {
      version: 1 as const,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      invoiceId: inv.id as string,
      number: inv.number,
      payerUserId: W.family.userID,
      athleteId: W.athleteId,
      scopePath: W.dubai.path,
      total: { amountMinor: inv.totalMinor, currency: inv.currency },
      amountDue: { amountMinor: 0, currency: inv.currency },
      dueOn: String(inv.dueOn).slice(0, 10),
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    };
    await onRegistrationInvoice({ ...changed, kind: "payment_failed" });
    expect((await workflowEngine.getRun(W.tenantId, run.id)).state).toBe("waiting");
    await onRegistrationInvoice({ ...changed, kind: "paid" });
    run = await workflowEngine.getRun(W.tenantId, run.id);
    expect(run.state).toBe("done");
    expect(run.steps.at(-1)).toMatchObject({ name: "await-payment", state: "done" });
  });

  it("an over-threshold refund reaches the front-desk inbox and the owner approves it there", async () => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [
          { productId: null, kind: "event", description: "Camp", unitMinor: 80_000, quantity: 1 },
        ],
        submit: true,
      },
      { authData: W.owner },
    );
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: "T-9" },
      { authData: W.frontDesk },
    );
    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 60_000,
        destination: "card",
        reason: "billing_error",
        note: "Charged twice",
      },
      { authData: W.finance },
    );
    expect(r.status).toBe("pending_approval");
    await onRefundChanged({
      version: 1,
      dedupeKey: `refund-requested:${r.id}`,
      tenantId: W.tenantId,
      kind: "requested",
      refundId: r.id,
      orderId: o.id,
      invoiceId: null,
      payerUserId: W.family.userID,
      amount: { amountMinor: 60_000, currency: "AED" },
      destination: "card",
      occurredAt: new Date().toISOString(),
    });
    const inbox = await frontdesk.approvals({}, { authData: W.owner });
    const row = inbox.rows.find((x) => x.id === `refund:${r.id}`);
    expect(row?.can.decide).toBe(true);
    const d = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [row!.id], approve: true },
      { authData: W.owner },
    );
    expect(d.failed).toEqual([]);
    const list = await commerce.adminRefunds({}, { authData: W.owner });
    expect(list.refunds.find((x) => x.id === r.id)?.status).toBe("processed");
  });
});
