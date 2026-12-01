import { HIRE_DEPOSIT_LINE } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { applyTransition, syncInvoiceUnderLock } from "../../billing/functions/billing.function";
import { InvoiceRow, OrderRow, type Order } from "../../../database/entities/entities";
import { resolveIssuer } from "../services/issuer.service";
import { invoicePayments } from "../services/ledger.service";
import { loadNames } from "../services/names.service";
import { DERIVED, userActor, writeOp, type Tx } from "../services/op.service";
import { createOrder } from "../functions/orders.function";
import { loadSettings } from "../../settings/functions/settings.function";
import { createRefund, voidInvoice } from "../services/refunds.service";
import { read } from "../services/shared.service";

/*
 * Orders placed on another service's behalf (OPS, 2026-10-03) — first user: scheduling's private
 * sessions. The caller names the order by an `externalRef` ("private:<booking>:<athlete>"),
 * unique per tenant, so placing is idempotent: the same ref returns the same order. Commerce
 * prices it (VAT by the scope's entity), issues the invoice and owns every money rule; the
 * caller never charges. Cancelling voids an UNPAID order's invoice with a reversing ledger
 * posting (history is never edited); a paid one stays for a refund in commerce.
 *
 * Internal (`expose: false`), called with the acting user's auth: the caller gates who may book.
 */

export interface ExternalOrderLine {
  description: string;
  /** Per-unit price before VAT, integer minor units. */
  unitMinor: number;
  athleteId: string | null;
}

export interface ExternalOrderWire {
  externalRef: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  /** The invoice's status, or `pending` before one is issued. */
  invoiceStatus: string;
  payerUserId: string;
  payerName: string;
  /** The order total (VAT included). */
  amount: { amountMinor: number; currency: string };
}

const REF = /^[a-z_]+:[A-Za-z0-9_:.-]{4,150}$/;

async function wiresFor(
  em: Tx["em"],
  orders: Order[],
): Promise<Omit<ExternalOrderWire, "payerName">[]> {
  const invoiceIds = orders.flatMap((o) => (o.invoiceId ? [o.invoiceId] : []));
  const invoices = invoiceIds.length
    ? await em.find(InvoiceRow, { id: { $in: invoiceIds } }, { filters: { scope: false } })
    : [];
  const byId = new Map(invoices.map((i) => [i.id as string, i]));
  return orders.map((o) => {
    const inv = o.invoiceId ? byId.get(o.invoiceId) : undefined;
    return {
      externalRef: o.externalRef ?? "",
      orderId: o.id,
      orderNumber: o.number,
      orderStatus: o.status,
      invoiceId: inv?.id ?? null,
      invoiceNumber: inv?.number ?? null,
      invoiceStatus: inv?.status ?? "pending",
      payerUserId: o.payerUserId,
      amount: { amountMinor: o.totalMinor, currency: o.currency },
    };
  });
}

async function withNames(
  rows: Omit<ExternalOrderWire, "payerName">[],
): Promise<ExternalOrderWire[]> {
  const names = await loadNames(
    [],
    rows.map((r) => r.payerUserId),
  );
  return rows.map((r) => ({ ...r, payerName: names.payer(r.payerUserId).name }));
}

/** Place (or return) the submitted order + invoice for `externalRef`. */
export const placeExternalOrder = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/external-orders",
    tags: ["writes-as-caller"],
  },
  async (req: {
    externalRef: string;
    payerUserId: string;
    scopeId: string;
    lines: ExternalOrderLine[];
    note?: string | null;
  }): Promise<ExternalOrderWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REF.test(req.externalRef))
        throw coded.invalidArgument(
          "commerce_externalref_is_malformed",
          "externalRef is malformed",
        );
      fromPublicId("user", req.payerUserId);
      fromPublicId("scope", req.scopeId);
      if (!req.lines.length)
        throw coded.invalidArgument(
          "commerce_order_needs_at_least_one_line",
          "an order needs at least one line",
        );
      for (const l of req.lines)
        if (!Number.isSafeInteger(l.unitMinor) || l.unitMinor < 0)
          throw coded.invalidArgument(
            "commerce_prices_are_whole_minor_units_0",
            "prices are whole minor units ≥ 0",
          );
      const actor = userActor(a);
      const s0 = await read(a, (em) => loadSettings(em));
      const issuer = await resolveIssuer(actor, req.scopeId, s0.currency);
      const id = await writeOp(
        actor,
        { op: "externalOrder", key: req.externalRef, request: req, actorKey: DERIVED },
        async (tx) => {
          const existing = await tx.em.findOne(
            OrderRow,
            { externalRef: req.externalRef },
            { filters: { scope: false } },
          );
          if (existing) return existing.id;
          const s = await loadSettings(tx.em);
          const o = await createOrder(
            tx,
            {
              payerUserId: req.payerUserId,
              scopeId: issuer.scopeId,
              lines: req.lines.map((l) => ({
                kind: "event",
                description: l.description,
                unitMinor: l.unitMinor,
                quantity: 1,
                athleteId: l.athleteId,
              })),
              note: req.note ?? null,
              externalRef: req.externalRef,
              submit: true,
            },
            issuer,
            s,
          );
          await tx.em.flush();
          return o.id;
        },
      );
      const rows = await read(a, async (em) =>
        wiresFor(em, await em.find(OrderRow, { id }, { filters: { scope: false } })),
      );
      const [out] = await withNames(rows);
      if (!out) throw APIError.internal("order not found after placing it");
      return out;
    }),
);

/** The orders behind these refs (missing refs are left out) — for the caller's payment column. */
export const externalOrders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/external-orders/lookup" },
  async (req: { externalRefs: string[] }): Promise<{ orders: ExternalOrderWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const refs = [...new Set(req.externalRefs)].slice(0, 500);
      if (!refs.length) return { orders: [] };
      const rows = await read(a, async (em) =>
        wiresFor(
          em,
          await em.find(OrderRow, { externalRef: { $in: refs } }, { filters: { scope: false } }),
        ),
      );
      return { orders: await withNames(rows) };
    }),
);

/**
 * Cancel the order behind `externalRef`: an unpaid one is cancelled and its invoice voided; a
 * paid (or part-paid) one is left for a refund in commerce. Idempotent.
 */
export const cancelExternalOrder = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/external-orders/cancel",
    tags: ["writes-as-caller"],
  },
  async (req: { externalRef: string; reason: string }): Promise<{ cancelled: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REF.test(req.externalRef))
        throw coded.invalidArgument(
          "commerce_externalref_is_malformed",
          "externalRef is malformed",
        );
      const cancelled = await writeOp(
        userActor(a),
        {
          op: "cancelExternalOrder",
          key: req.externalRef,
          request: { ref: req.externalRef },
          actorKey: DERIVED,
        },
        (tx) => voidExternalOrder(tx, req.externalRef, req.reason),
      );
      return { cancelled };
    }),
);

/**
 * A facility hire's refundable deposit is its own order line; its description starts with this (the domain's word, which
 * a package quote's guest invoice uses too, ACA-1498).
 */
export const BOOKING_DEPOSIT_LINE = HIRE_DEPOSIT_LINE;

/** A guest invoice of a hire quote (an outside hirer, V21 / ACA-1498): refunded the way it was paid, never a wallet. */
const HIRE_QUOTE_REF = /^hire-quote:[A-Za-z0-9_.-]{4,140}$/;

/**
 * Give a facility hire's deposit back (row 2.34): refund the deposit line of the booking's paid
 * order to the hirer's wallet. Facilities gates who may release (`facilities.manage`) and when
 * (after the hire ended); the deposit was agreed as refundable when it was charged, so it does
 * not wait in the approvals inbox. Idempotent per booking. `refunded: false` when the booking's
 * order carries no deposit line (nothing was charged through commerce).
 *
 * A hire sold through a package quote's pay link (ACA-1498) was paid on the quote's GUEST invoice: facilities names
 * that invoice's `externalRef` ("hire-quote:<quoteId>", read from its own sale row, never from a request), and the
 * deposit line goes back the way it was paid (the pay link's card; a guest has no wallet, so a wallet refund is
 * refused). Still keyed per booking, so a replayed release refunds once.
 */
export const releaseBookingDeposit = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/booking-deposits/release",
  },
  async (req: {
    bookingId: string;
    note: string;
    /** A package quote's guest invoice ("hire-quote:<quoteId>"): its deposit line goes back the way it was paid. */
    externalRef?: string;
  }): Promise<{ refunded: boolean; refundId: string | null; amountMinor: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("facilityBooking", req.bookingId);
      const guestRef = req.externalRef ?? null;
      if (guestRef !== null && !HIRE_QUOTE_REF.test(guestRef))
        throw coded.invalidArgument(
          "commerce_externalref_is_malformed",
          "externalRef is malformed",
        );
      return writeOp(
        userActor(a),
        {
          op: "releaseBookingDeposit",
          key: `booking-deposit:${req.bookingId}`,
          request: { bookingId: req.bookingId, externalRef: guestRef },
        },
        async (tx) => {
          const none = { refunded: false, refundId: null as string | null, amountMinor: 0 };
          const o = await tx.em.findOne(
            OrderRow,
            { externalRef: guestRef ?? `booking:${req.bookingId}` },
            { filters: { scope: false } },
          );
          const line = o?.lines.find((l) => l.description.startsWith(BOOKING_DEPOSIT_LINE));
          if (!o || !line) return none;
          if (o.status === "pending_payment")
            throw coded.failedPrecondition(
              "commerce_deposit_has_not_been_paid_yet",
              "the deposit hasn't been paid yet",
            );
          const amountMinor = line.netMinor + line.taxMinor;
          if (amountMinor <= 0) return none;
          const r = await createRefund(tx, await loadSettings(tx.em), {
            orderId: o.id,
            invoiceId: null,
            amountMinor,
            // a guest has no wallet: the way it was paid (the card of the pay link); never a wallet (refunds.ts refuses)
            destination: guestRef ? "original" : "wallet",
            reason: "other",
            note: (req.note.trim() || "Facility hire deposit released").slice(0, 500),
            requestedBy: "staff",
            preApproved: true,
          });
          return { refunded: true, refundId: r.id as string, amountMinor };
        },
      );
    }),
);

/**
 * In a write transaction: cancel the pending order behind `externalRef` and void its invoice
 * when nothing was paid (a reversing posting). False when there is nothing to cancel — and when
 * anything was paid on it (a part payment included): that order stays live for the caller to
 * settle (refund what was paid, credit the rest), never cancelled while its invoice is still
 * chased (risk R2, billing day 1).
 */
export async function voidExternalOrder(tx: Tx, externalRef: string, reason: string) {
  const o = await tx.em.findOne(OrderRow, { externalRef }, { filters: { scope: false } });
  if (!o || o.status !== "pending_payment") return false; // paid orders are refunded by staff
  const inv = o.invoiceId
    ? await tx.em.findOne(InvoiceRow, { id: o.invoiceId }, { filters: { scope: false } })
    : null;
  if (inv) {
    // The invoice lock first (billing day 1, B1): a payment in flight holds it, so the void waits
    // for it and then sees the payment — never a void posting under a paid invoice.
    await syncInvoiceUnderLock(tx, inv);
    if (inv.status !== "void") {
      if (!VOIDABLE.has(inv.status) || (await invoicePayments(tx.em, inv.id)).total > 0)
        return false;
      await voidInvoice(tx, inv, reason);
    }
    // The order may have moved under the lock too (the payment settled it).
    await tx.em.refresh(o);
    if (o.status !== "pending_payment") return false;
  }
  applyTransition(o, "cancelled", {
    at: tx.now.toISOString(),
    byUserId: tx.actor.auth?.userID ?? null,
    note: `cancelled: ${reason}`,
  });
  return true;
}

// --- charges keyed by a fact (billing day 1, risk R1) ------------------------------------------

/** Invoice states a charge can still be voided from: issued and nothing paid on it. */
const VOIDABLE = new Set(["issued", "overdue"]);

/** Orders that no longer charge anybody: cancelled (invoice void) or refunded in full. */
const DEAD = new Set(["cancelled", "refunded"]);

/**
 * Every order raised for one charge key (`payg:<booking>`, `extra:<athlete>:<event>`): the first
 * under the key itself, each re-raise after a correction under `<key>:r<n>`. Oldest first.
 */
export async function chargeOrders(tx: Pick<Tx, "em">, key: string): Promise<Order[]> {
  return tx.em.find(
    OrderRow,
    { $or: [{ externalRef: key }, { externalRef: { $like: `${key}:r%` } }] },
    { filters: { scope: false }, orderBy: { createdAt: "asc", id: "asc" } },
  );
}

/** The order that charges this key now (neither cancelled nor refunded), newest first; null = none. */
export async function liveChargeOrder(tx: Pick<Tx, "em">, key: string): Promise<Order | null> {
  const live = (await chargeOrders(tx, key)).filter((o) => !DEAD.has(o.status));
  return live.at(-1) ?? null;
}

/**
 * The externalRef for a new charge of `key`: the key itself the first time, `<key>:r<n>` after a
 * correction gave the earlier charge back. A mark corrected away and back again so ends with
 * exactly one live charge, and every earlier one stays in history (voided or credited).
 */
export async function nextChargeRef(tx: Pick<Tx, "em">, key: string): Promise<string> {
  const n = (await chargeOrders(tx, key)).length;
  return n === 0 ? key : `${key}:r${n + 1}`;
}
