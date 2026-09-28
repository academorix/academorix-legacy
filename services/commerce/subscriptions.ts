import { invoiceIssuedEntries } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import log from "encore.dev/log";
import { facilities } from "~encore/clients";

import { bookingCancelled, bookingCreated } from "../facilities/events";
import { authAs } from "../lib/synthetic-auth";
import { athleteRegistered } from "../people/events";
import { applyTransition } from "./billing";
import { InvoiceRow, OrderRow, PlanRow } from "./entities";
import { invoiceChanged } from "./events";
import { startMembershipCore } from "./internal";
import { resolveIssuer } from "./issuer";
import { invoicePayments, post } from "./ledger";
import { systemActor, tenantRoot, writeOp } from "./op";
import { createOrder } from "./orders";
import { getOrm } from "./orm";
import { loadSettings } from "./settings";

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

export const _athleteRegistered = new Subscription(athleteRegistered, "commerce-start-membership", {
  handler: async (msg) => {
    if (!msg.membership) return;
    const actor = systemActor(msg.tenantId, "Registration");
    const plan = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
      em.findOne(PlanRow, { id: msg.membership!.planId as never }),
    );
    if (!plan) {
      log.warn("athlete-registered names a plan commerce doesn't have; no membership started", {
        plan: msg.membership.planId,
      });
      return;
    }
    const issuer = await resolveIssuer(actor, { path: msg.scopePath }, plan.currency);
    await startMembershipCore(actor, {
      athleteId: msg.athleteId,
      payerUserId: msg.membership.payerUserId,
      scopeId: issuer.scopeId,
      planName: plan.name,
      priceMinor: plan.priceMinor,
      cadence: plan.cadence as "monthly",
      startsOn: msg.enrollment?.startedOn ?? msg.occurredAt.slice(0, 10),
      sourceKey: msg.dedupeKey,
    });
  },
});

export const _bookingCreated = new Subscription(bookingCreated, "commerce-booking-order", {
  handler: async (msg) => {
    if (!msg.awaitsPayment || !msg.customerUserId || !msg.quote || msg.quote.totalMinor <= 0) return;
    const actor = systemActor(msg.tenantId, "Facility booking");
    const orm = await getOrm();
    const root = await withTenant(orm, { tenantID: msg.tenantId }, (em) => tenantRoot({ em, actor }));
    if (root === "unknown") throw new Error("tenant root not known yet — retry"); // redelivered later
    const s = await withTenant(orm, { tenantID: msg.tenantId }, (em) => loadSettings(em));
    const issuer = await resolveIssuer(actor, { path: root }, msg.quote.currency);
    const order = await writeOp(actor, { op: "bookingOrder", key: `booking:${msg.bookingId}`, request: { id: msg.bookingId } }, async (tx) => {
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
    });
    await facilities.attachBookingOrder(
      { bookingId: msg.bookingId, orderId: order.id, orderNumber: order.number },
      { authData: system(msg.tenantId) },
    );
  },
});

export const _hirePaid = new Subscription(invoiceChanged, "commerce-confirm-booking", {
  handler: async (msg) => {
    if (msg.kind !== "paid") return;
    const ref = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
      const inv = await em.findOne(InvoiceRow, { id: msg.invoiceId as never });
      const o = inv?.orderId ? await em.findOne(OrderRow, { id: inv.orderId as never }) : null;
      return o?.externalRef ?? null;
    });
    if (!ref?.startsWith("booking:")) return;
    await facilities.confirmBookingPayment({ bookingId: ref.slice("booking:".length) }, { authData: system(msg.tenantId) });
  },
});

export const _bookingCancelled = new Subscription(bookingCancelled, "commerce-void-booking-order", {
  handler: async (msg) => {
    const actor = systemActor(msg.tenantId, "Facility booking");
    await writeOp(actor, { op: "voidBookingOrder", key: `booking-cancelled:${msg.bookingId}`, request: { id: msg.bookingId } }, async (tx) => {
      const o = await tx.em.findOne(OrderRow, { externalRef: `booking:${msg.bookingId}` });
      if (!o || o.status !== "pending_payment") return; // paid hires are refunded by staff, not voided
      const inv = o.invoiceId ? await tx.em.findOne(InvoiceRow, { id: o.invoiceId as never }) : null;
      if (inv && (await invoicePayments(tx.em, inv.id)).total === 0 && inv.status !== "void") {
        // Reverse the issue posting (Dr revenue + vat, Cr receivable); the original stays.
        await post(tx.em, {
          kind: "invoice_issued",
          memo: `Void ${inv.number} (booking cancelled)`,
          entries: invoiceIssuedEntries(inv.payerUserId, inv.subtotalMinor - inv.discountMinor, inv.taxMinor, inv.currency).map((e) => ({
            ...e,
            amountMinor: -e.amountMinor,
          })),
          ref: { invoiceId: inv.id, orderId: o.id },
          costCentre: inv.scopePath,
          key: `invoice_voided:${inv.id}`,
          at: tx.now,
        });
        inv.status = "void";
        await tx.audit({
          action: "invoice.voided",
          scopePath: inv.scopePath,
          target: { type: "invoice", id: inv.id, label: inv.number },
          reason: msg.reason,
          dedupeKey: `invoice.voided:${inv.id}`,
        });
      }
      applyTransition(o, "cancelled", { at: tx.now.toISOString(), byUserId: null, note: `booking cancelled: ${msg.reason}` });
    });
  },
});
