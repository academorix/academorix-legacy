import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import { facilities } from "~encore/clients";

import {
  bookingCancelled,
  bookingCreated,
  type BookingCancelledV1,
  type BookingCreatedV1,
} from "../../../../../../operations/facilities/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import {
  athleteRegistered,
  type AthleteRegisteredV1,
} from "../../../../../../academy/people/src/infra/topics";
import { InvoiceRow, OrderRow, PlanRow } from "../../../database/entities/entities";
import {
  invoiceChanged,
  invoiceIssuedForRegistration,
  type InvoiceChangedV1,
} from "../../../infra/topics";
import { BOOKING_DEPOSIT_LINE, voidExternalOrder } from "../actions/external-orders.action";
import { startMembershipCore } from "../actions/internal.action";
import { resolveIssuer } from "../services/issuer.service";
import { invoicePayments } from "../services/ledger.service";
import { systemActor, tenantRoot, writeOp } from "../services/op.service";
import { createOrder } from "../functions/orders.function";
import { getOrm } from "../../../database/orm";
import { regionalPlanPrice } from "../functions/region-price.function";
import { loadSettings } from "../../settings/functions/settings.function";

/*
 * commerce follows:
 *   people.athlete-registered    → the membership on the chosen plan + its first invoice
 *                                  (deduped on the event's dedupeKey);
 *   facilities.booking-created   → a member hire awaiting payment becomes an order + invoice
 *                                  (VAT by the tenant's entity), then facilities.attachBookingOrder;
 *   commerce.invoice-changed paid → facilities.confirmBookingPayment for a hire's order;
 *   facilities.booking-cancelled → the unpaid hire order is cancelled and its invoice voided
 *                                  (a reversing ledger posting; history is never edited).
 */

const system = (tenantID: string) => authAs({ tenantID, name: "Commerce" });

export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  if (!msg.membership) return;
  const actor = systemActor(msg.tenantId, "Registration");
  const orm = await getOrm();
  const plan = await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
    em.findOne(PlanRow, { id: msg.membership!.planId as never }),
  );
  if (!plan) {
    warn("athlete-registered names a plan commerce doesn't have; no membership started", {
      plan: msg.membership.planId,
    });
    return;
  }
  const issuer = await resolveIssuer(actor, { path: msg.scopePath }, plan.currency);
  // Row 20.18: the branch's commercial region may have its own price for this plan.
  const price = regionalPlanPrice(plan, issuer.regionId, issuer.currency);
  const m = await startMembershipCore(actor, {
    athleteId: msg.athleteId,
    payerUserId: msg.membership.payerUserId,
    scopeId: issuer.scopeId,
    planId: plan.id,
    planName: plan.name,
    priceMinor: price.priceMinor,
    promoCode: msg.membership.promoCode ?? null,
    cadence: plan.cadence as "monthly",
    startsOn: msg.enrollment?.startedOn ?? msg.occurredAt.slice(0, 10),
    sourceKey: msg.dedupeKey,
  });
  // Report the first invoice back to people (offer / registration pay link).
  const first = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const inv = await em.findOne(
      InvoiceRow,
      { membershipId: m.id as never },
      { orderBy: { createdAt: "asc" }, filters: { scope: false } },
    );
    if (!inv) return null;
    const paid = (await invoicePayments(em, inv.id)).settled;
    return { inv, due: Math.max(0, inv.totalMinor - paid) };
  });
  if (!first) return;
  await invoiceIssuedForRegistration.publish({
    version: 1,
    dedupeKey: `registration-invoice:${msg.dedupeKey}`,
    tenantId: msg.tenantId,
    athleteId: msg.athleteId,
    source: msg.source,
    sourceId: msg.sourceId,
    membershipId: m.id,
    invoiceId: first.inv.id,
    number: first.inv.number,
    status: first.inv.status,
    amountDue: { amountMinor: first.due, currency: first.inv.currency },
    dueOn: String(first.inv.dueOn).slice(0, 10),
    payPath: `/pay/${first.inv.id}`,
    occurredAt: new Date().toISOString(),
  });
}

export const _athleteRegistered = new Subscription(athleteRegistered, "commerce-start-membership", {
  handler: onAthleteRegistered,
  // One shared 512 MiB instance in production: a seed or import burst must queue, not pile up.
  maxConcurrency: 2,
});

export async function onBookingCreated(msg: BookingCreatedV1): Promise<void> {
  const depositMinor = Math.max(0, msg.depositMinor ?? 0);
  if (!msg.awaitsPayment || !msg.customerUserId || !msg.quote) return;
  if (msg.quote.totalMinor + depositMinor <= 0) return;
  const when = msg.startsAt.slice(0, 16).replace("T", " ");
  const actor = systemActor(msg.tenantId, "Facility booking");
  const orm = await getOrm();
  // A tenant whose first commerce touch is a booking: tenantRoot asks tenancy for the root.
  const root = await withTenant(orm, { tenantID: msg.tenantId }, (em) => tenantRoot({ em, actor }));
  const s = await withTenant(orm, { tenantID: msg.tenantId }, (em) => loadSettings(em));
  const issuer = await resolveIssuer(actor, { path: root }, msg.quote.currency);
  const order = await writeOp(
    actor,
    { op: "bookingOrder", key: `booking:${msg.bookingId}`, request: { id: msg.bookingId } },
    async (tx) => {
      const existing = await tx.em.findOne(OrderRow, { externalRef: `booking:${msg.bookingId}` });
      const o =
        existing ??
        (await createOrder(
          tx,
          {
            payerUserId: msg.customerUserId!,
            scopeId: issuer.scopeId,
            lines: [
              ...(msg.quote!.totalMinor > 0
                ? [
                    {
                      kind: "event",
                      description: `Facility hire · ${msg.title} · ${when}`,
                      unitMinor: msg.quote!.totalMinor,
                      quantity: 1,
                    },
                  ]
                : []),
              // The refundable deposit is its own line, so releasing it refunds exactly this line.
              ...(depositMinor > 0
                ? [
                    {
                      kind: "event",
                      description: `${BOOKING_DEPOSIT_LINE} · ${msg.title} · ${when}`,
                      unitMinor: depositMinor,
                      quantity: 1,
                    },
                  ]
                : []),
            ],
            submit: true,
            note: `booking ${msg.bookingId}`,
            externalRef: `booking:${msg.bookingId}`,
          },
          issuer,
          s,
        ));
      return { id: o.id, number: o.number };
    },
  );
  await facilities.attachBookingOrder(
    { bookingId: msg.bookingId, orderId: order.id, orderNumber: order.number },
    { authData: system(msg.tenantId) },
  );
}

export const _bookingCreated = new Subscription(bookingCreated, "commerce-booking-order", {
  handler: onBookingCreated,
});

export async function onHirePaid(msg: InvoiceChangedV1): Promise<void> {
  if (msg.kind !== "paid") return;
  const ref = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const inv = await em.findOne(InvoiceRow, { id: msg.invoiceId as never });
    const o = inv?.orderId ? await em.findOne(OrderRow, { id: inv.orderId as never }) : null;
    return o?.externalRef ?? null;
  });
  if (!ref?.startsWith("booking:")) return;
  await facilities.confirmBookingPayment(
    { bookingId: ref.slice("booking:".length) },
    { authData: system(msg.tenantId) },
  );
}

export const _hirePaid = new Subscription(invoiceChanged, "commerce-confirm-booking", {
  handler: onHirePaid,
});

export async function onBookingCancelled(msg: BookingCancelledV1): Promise<void> {
  const actor = systemActor(msg.tenantId, "Facility booking");
  await writeOp(
    actor,
    {
      op: "voidBookingOrder",
      key: `booking-cancelled:${msg.bookingId}`,
      request: { id: msg.bookingId },
    },
    async (tx) => {
      await voidExternalOrder(tx, `booking:${msg.bookingId}`, `booking cancelled: ${msg.reason}`);
    },
  );
}

export const _bookingCancelled = new Subscription(bookingCancelled, "commerce-void-booking-order", {
  handler: onBookingCancelled,
});
