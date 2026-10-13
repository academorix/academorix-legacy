import { invoiceIssuedEntries } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { applyTransition } from "./billing";
import { InvoiceRow, OrderRow, type Order } from "./entities";
import { resolveIssuer } from "./issuer";
import { invoicePayments, post } from "./ledger";
import { loadNames } from "./names";
import { userActor, writeOp, type Tx } from "./op";
import { createOrder } from "./orders";
import { loadSettings } from "./settings";
import { read } from "./shared";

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
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/external-orders" },
  async (req: {
    externalRef: string;
    payerUserId: string;
    scopeId: string;
    lines: ExternalOrderLine[];
    note?: string | null;
  }): Promise<ExternalOrderWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REF.test(req.externalRef)) throw APIError.invalidArgument("externalRef is malformed");
      fromPublicId("user", req.payerUserId);
      fromPublicId("scope", req.scopeId);
      if (!req.lines.length) throw APIError.invalidArgument("an order needs at least one line");
      for (const l of req.lines)
        if (!Number.isSafeInteger(l.unitMinor) || l.unitMinor < 0)
          throw APIError.invalidArgument("prices are whole minor units ≥ 0");
      const actor = userActor(a);
      const s0 = await read(a, (em) => loadSettings(em));
      const issuer = await resolveIssuer(actor, req.scopeId, s0.currency);
      const id = await writeOp(
        actor,
        { op: "externalOrder", key: req.externalRef, request: req },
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
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/external-orders/cancel" },
  async (req: { externalRef: string; reason: string }): Promise<{ cancelled: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REF.test(req.externalRef)) throw APIError.invalidArgument("externalRef is malformed");
      const cancelled = await writeOp(
        userActor(a),
        { op: "cancelExternalOrder", key: req.externalRef, request: { ref: req.externalRef } },
        (tx) => voidExternalOrder(tx, req.externalRef, req.reason),
      );
      return { cancelled };
    }),
);

/**
 * In a write transaction: cancel the pending order behind `externalRef` and void its invoice
 * when nothing was paid (a reversing posting). False when there is nothing to cancel.
 */
export async function voidExternalOrder(tx: Tx, externalRef: string, reason: string) {
  const o = await tx.em.findOne(OrderRow, { externalRef }, { filters: { scope: false } });
  if (!o || o.status !== "pending_payment") return false; // paid orders are refunded by staff
  const inv = o.invoiceId
    ? await tx.em.findOne(InvoiceRow, { id: o.invoiceId }, { filters: { scope: false } })
    : null;
  if (inv && inv.status !== "void" && (await invoicePayments(tx.em, inv.id)).total === 0) {
    // Reverse the issue posting (Dr revenue + vat, Cr receivable); the original stays.
    await post(tx.em, {
      kind: "invoice_issued",
      memo: `Void ${inv.number} (${reason})`,
      entries: invoiceIssuedEntries(
        inv.payerUserId,
        inv.subtotalMinor - inv.discountMinor,
        inv.taxMinor,
        inv.currency,
      ).map((e) => ({ ...e, amountMinor: -e.amountMinor })),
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
      reason,
      dedupeKey: `invoice.voided:${inv.id}`,
    });
  }
  applyTransition(o, "cancelled", {
    at: tx.now.toISOString(),
    byUserId: tx.actor.auth?.userID ?? null,
    note: `cancelled: ${reason}`,
  });
  return true;
}
