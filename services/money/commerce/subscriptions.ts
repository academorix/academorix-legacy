import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { facilities, tenancy } from "~encore/clients";

import {
  bookingCancelled,
  bookingCreated,
  type BookingCancelledV1,
  type BookingCreatedV1,
} from "../../academy/facilities/events";
import { authAs } from "../../lib/synthetic-auth";
import { athleteRegistered, type AthleteRegisteredV1 } from "../../academy/people/events";
import { InvoiceRow, OrderRow } from "./entities";
import { invoiceChanged, type InvoiceChangedV1 } from "./events";
import { voidExternalOrder } from "./external-orders";
import { resolveIssuer } from "./issuer";
import { systemActor, tenantRoot, writeOp } from "./op";
import { createOrder } from "./orders";
import { getOrm } from "./orm";
import { engine as workflowEngine, registrationBilling, runsAwaitingInvoice } from "./workflows";
import { loadSettings } from "./settings";

/*
 * commerce follows:
 *   people.athlete-registered    → the `registration-billing` workflow (workflows.ts): the
 *                                  membership on the chosen plan + its first invoice, its
 *                                  announcement, the wait for payment (deduped on the dedupeKey);
 *   commerce.invoice-changed     → paid / voided settles that run's payment wait;
 *   facilities.booking-created   → a member hire awaiting payment becomes an order + invoice
 *                                  (VAT by the tenant's entity), then facilities.attachBookingOrder;
 *   commerce.invoice-changed paid → facilities.confirmBookingPayment for a hire's order;
 *   facilities.booking-cancelled → the unpaid hire order is cancelled and its invoice voided
 *                                  (a reversing ledger posting; history is never edited).
 */

const system = (tenantID: string) => authAs({ tenantID, name: "Commerce" });

/**
 * `people.athlete-registered` with a plan → the `registration-billing` workflow (workflows.ts):
 * membership + first invoice, `invoice-issued-for-registration` through the outbox, then the wait
 * for payment. Keyed by the event's dedupeKey, so a redelivery returns the same run.
 */
export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  if (!msg.membership) return;
  await workflowEngine.start(registrationBilling, {
    tenantId: msg.tenantId,
    actor: { userId: msg.actorUserId, name: "Registration" },
    input: {
      dedupeKey: msg.dedupeKey,
      athleteId: msg.athleteId,
      scopePath: msg.scopePath,
      planId: msg.membership.planId,
      payerUserId: msg.membership.payerUserId,
      startsOn: msg.enrollment?.startedOn ?? msg.occurredAt.slice(0, 10),
      source: msg.source,
      sourceId: msg.sourceId,
    },
    key: `registration:${msg.dedupeKey}`,
  });
}

export const _athleteRegistered = new Subscription(athleteRegistered, "commerce-start-membership", {
  handler: onAthleteRegistered,
});

export async function onBookingCreated(msg: BookingCreatedV1): Promise<void> {
  if (!msg.awaitsPayment || !msg.customerUserId || !msg.quote || msg.quote.totalMinor <= 0) return;
  const actor = systemActor(msg.tenantId, "Facility booking");
  const orm = await getOrm();
  let root = await withTenant(orm, { tenantID: msg.tenantId }, (em) => tenantRoot({ em, actor }));
  // A tenant whose first commerce touch is a booking: ask tenancy for the root (the owner).
  if (root === "unknown") root = (await tenancy.rootScope({ authData: system(msg.tenantId) })).path;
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
              {
                kind: "event",
                description: `Facility hire · ${msg.title} · ${msg.startsAt.slice(0, 16).replace("T", " ")}`,
                unitMinor: msg.quote!.totalMinor,
                quantity: 1,
              },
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

/**
 * `invoice-changed` → the registration-billing run waiting on that invoice: `paid` completes its
 * `await-payment` step, `voided` fails it. `payment_failed` changes nothing (the family can pay
 * again; dunning reminds them).
 */
export async function onRegistrationInvoice(msg: InvoiceChangedV1): Promise<void> {
  if (msg.kind !== "paid" && msg.kind !== "voided") return;
  for (const runId of await runsAwaitingInvoice(msg.tenantId, msg.invoiceId)) {
    const ref = { workflow: registrationBilling.name, runId, step: "await-payment" };
    if (msg.kind === "paid")
      await workflowEngine.completeStep(msg.tenantId, ref, { paidAt: msg.occurredAt });
    else await workflowEngine.failStep(msg.tenantId, ref, `invoice ${msg.number} was voided`);
  }
}

export const _registrationInvoice = new Subscription(
  invoiceChanged,
  "commerce-registration-payment",
  {
    handler: onRegistrationInvoice,
  },
);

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
