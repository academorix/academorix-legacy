import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { InvoiceRow, OrderRow } from "./entities";
import { voidExternalOrder } from "./external-orders";
import { moneyGate } from "./gate";
import { resolveIssuer } from "./issuer";
import { DERIVED, systemActor, userActor, writeOp, type Actor } from "./op";
import { createOrder } from "./orders";
import { insertPayLink } from "./pay-links";
import { loadSettings } from "./settings";
import { withoutDemoTenants } from "../../lib/demo-tenants";
import { tenancy } from "~encore/clients";
import { getOrm } from "./orm";
import { knownTenants } from "./outbox";
import { guestContactRetentionDays, guestPayLinkDays } from "./settings-read";
import { ensureWalkInPayer } from "./walk-in";

/*
 * Guest invoices (V21, owner YES 19 Nov): an outside hirer with NO account pays a facility hire through a pay link.
 * Commerce bills members only, so the guest is billed to the academy's synthetic walk-in payer (`walk-in.ts`: not an
 * identity user, skipped by dunning), the hirer's NAME goes in the invoice snapshot (the document says who paid) and
 * the hire's own caller keeps the contact. Internal (`expose: false`), called by facilities with the acting user's auth.
 *
 *   createGuestInvoice  idempotent by `externalRef` ("hire-quote:<quoteId>"): the same ref returns the same invoice and
 *                       mints a fresh link (the token is the credential: only its hash is stored, so a replay cannot
 *                       return the first one). Lines are VAT-INCLUDED when `entry` is "gross"; the invoice total must
 *                       equal `expectedTotalMinor` (what the hirer accepted) or NOTHING is created. The link lives
 *                       `commerce.guestPayLinkDays`, never past `linkExpiresBy` (the end of the quote's validity).
 *   voidGuestInvoice    voids an UNPAID guest invoice (a replaced or declined quote); a paid one is refused.
 *
 * The paid status comes only from the signed provider path (pay-links.ts, `payment_intent.succeeded`): there is no
 * endpoint here that marks anything paid. Amounts are integer minor units. No deposit: the hire is the invoice.
 *
 * Money module gate (owner decision D2, ACA-1712): a guest invoice is an order and an online card payment, so both
 * creates refuse with `money_module_off` while the academy's `payments` module is off, before any other work. The
 * signed-in create asks with the caller's AuthData; the public hire page (no session) asks for the academy's own
 * answer. The void stays open: an unpaid invoice made while the module was on can still be withdrawn after it is
 * switched off. The retention sweep is a job and is never gated.
 */

const REF = /^hire-quote:[A-Za-z0-9_.-]{4,140}$/;
const DAY_MS = 86_400_000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export interface GuestInvoiceLine {
  /** A generic word ("Space hire", "Extra"): never the hirer's or the space's name. */
  description: string;
  /** A whole number. */
  quantity: number;
  /** Integer minor units; VAT-included when `entry` is "gross". */
  unitMinor: number;
}

export interface GuestInvoiceWire {
  invoiceId: string;
  invoiceNumber: string;
  /** The pay link's credential, shown once: never stored, never logged. */
  token: string;
  expiresAt: string;
  /** The invoice total, integer minor units. */
  totalMinor: number;
  currency: string;
}

const invalid = (message: string) =>
  coded.invalidArgument("commerce_guest_invoice_input_is_invalid", message);

export type GuestInvoiceRequest = {
  externalRef: string;
  payerName: string;
  payerEmail: string;
  scopeId: string;
  currency: string;
  /** `gross`: the line prices include VAT (a hire quote); `net`: before VAT. */
  entry: "gross" | "net";
  /** The VAT-included hire total the hirer accepted; a different computed total refuses, creating nothing. */
  expectedTotalMinor: number;
  lines: GuestInvoiceLine[];
  /**
   * The latest the link may work (ISO time), such as the end of the quote's validity: the link lives the shorter of
   * this and `commerce.guestPayLinkDays`. Already passed: refused (`commerce_guest_invoice_link_window_passed`) before
   * anything is created. Absent: the setting alone.
   */
  linkExpiresBy?: string;
};

const linkWindowPassed = () =>
  coded.failedPrecondition(
    "commerce_guest_invoice_link_window_passed",
    "the offer this link pays for has already closed",
  );

/** The whole create, for whoever acts: a signed-in manager (`userActor`) or the public hire page (`systemActor`). */
async function createGuest(actor: Actor, req: GuestInvoiceRequest): Promise<GuestInvoiceWire> {
  if (!REF.test(req.externalRef)) throw invalid("externalRef is malformed");
  const payerName = req.payerName.trim();
  if (payerName.length < 1 || payerName.length > 120)
    throw invalid("payerName is 1 to 120 characters");
  if (!EMAIL.test(req.payerEmail.trim()) || req.payerEmail.length > 254)
    throw invalid("payerEmail is not an email address");
  if (!/^[A-Z]{3}$/.test(req.currency)) throw invalid("currency is a three-letter code");
  if (req.entry !== "gross" && req.entry !== "net") throw invalid("entry is gross or net");
  if (!Number.isSafeInteger(req.expectedTotalMinor) || req.expectedTotalMinor < 0)
    throw invalid("expectedTotalMinor is a whole number of minor units");
  if (!req.lines.length || req.lines.length > 50)
    throw invalid("a guest invoice has 1 to 50 lines");
  for (const l of req.lines) {
    if (!Number.isSafeInteger(l.unitMinor) || l.unitMinor < 0)
      throw invalid("prices are whole minor units of at least 0");
    if (!Number.isSafeInteger(l.quantity) || l.quantity < 1 || l.quantity > 1000)
      throw invalid("a quantity is a whole number from 1 to 1000");
    if (!l.description.trim() || l.description.length > 200)
      throw invalid("a line needs a short description");
  }
  let capMs: number | null = null;
  if (req.linkExpiresBy !== undefined) {
    capMs = Date.parse(req.linkExpiresBy);
    if (!Number.isFinite(capMs)) throw invalid("linkExpiresBy is an ISO date-time");
    if (capMs <= Date.now()) throw linkWindowPassed();
  }
  const issuer = await resolveIssuer(actor, req.scopeId, req.currency);
  const days = await guestPayLinkDays(actor.tenantID);
  // 1. The order and its invoice, once per externalRef (a replay finds them).
  const invoiceId = await writeOp(
    actor,
    {
      op: "guestInvoice",
      key: req.externalRef,
      request: { ref: req.externalRef },
      actorKey: DERIVED,
    },
    async (tx) => {
      const existing = await tx.em.findOne(
        OrderRow,
        { externalRef: req.externalRef },
        { filters: { scope: false } },
      );
      if (existing?.invoiceId) return existing.invoiceId as string;
      const s = await loadSettings(tx.em);
      const o = await createOrder(
        tx,
        {
          payerUserId: await ensureWalkInPayer(tx.em),
          scopeId: issuer.scopeId,
          lines: req.lines.map((l) => ({
            kind: "event",
            description: l.description.trim(),
            unitMinor: l.unitMinor,
            quantity: l.quantity,
            athleteId: null,
          })),
          note: null,
          externalRef: req.externalRef,
          taxEntry: req.entry,
          payerName,
          submit: true,
        },
        issuer,
        s,
      );
      // What the hirer accepted is what is charged, to the fils: a rate or rounding drift creates nothing (the
      // transaction rolls back with the order).
      if (o.totalMinor !== req.expectedTotalMinor)
        throw coded.failedPrecondition(
          "commerce_guest_invoice_total_differs_from_the_quote",
          "the invoice total differs from the quote total",
        );
      await tx.em.flush();
      // The address for the receipt (the snapshot holds the name only): one row per guest invoice, ids and the
      // address, erased with the tenant and swept after `commerce.guestContactRetentionDays`.
      await tx.em.execute(
        `INSERT INTO guest_invoice_contacts (invoice_id, tenant_id, payer_email)
             VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?)
             ON CONFLICT (invoice_id) DO NOTHING`,
        [fromPublicId("invoice", o.invoiceId as string), req.payerEmail.trim()],
      );
      return o.invoiceId as string;
    },
  );
  // 2. A fresh pay link. The token is the credential: it leaves through a closure, never through the stored result
  //    of the write (the idempotency store keeps responses), and every call has its own key.
  const minted: {
    link?: {
      token: string;
      expiresAt: string;
      totalMinor: number;
      currency: string;
      number: string;
    };
  } = {};
  await writeOp(
    actor,
    {
      op: "guestInvoiceLink",
      key: `${req.externalRef}:link:${Date.now()}`,
      request: { ref: req.externalRef },
      actorKey: DERIVED,
    },
    async (tx) => {
      const inv = await tx.em.findOneOrFail(
        InvoiceRow,
        { id: invoiceId as never },
        { filters: { scope: false } },
      );
      // The link never outlives what it pays for: the shorter of the setting and `linkExpiresBy` (a part of a day).
      const ttlDays = capMs === null ? days : Math.min(days, (capMs - tx.now.getTime()) / DAY_MS);
      if (ttlDays <= 0) throw linkWindowPassed();
      const { token, expiresAt } = await insertPayLink(
        tx.em,
        tx.tenantID,
        invoiceId,
        null,
        tx.now,
        "system",
        ttlDays,
      );
      minted.link = {
        token,
        expiresAt: expiresAt.toISOString(),
        totalMinor: inv.totalMinor,
        currency: inv.currency,
        number: inv.number,
      };
    },
  );
  const link = minted.link;
  // Two calls for the same ref in the same millisecond share a link key: the second replays the first's stored
  // answer, its closure never runs and no token reaches it. It asks again; nothing is lost (the invoice is there).
  if (!link)
    throw coded.aborted(
      "commerce_guest_invoice_link_try_again",
      "the pay link could not be made; try again",
    );
  return {
    invoiceId,
    invoiceNumber: link.number,
    token: link.token,
    expiresAt: link.expiresAt,
    totalMinor: link.totalMinor,
    currency: link.currency,
  };
}

export const createGuestInvoice = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/guest-invoices",
    tags: ["writes-as-caller"],
    sensitive: true,
  },
  async (req: GuestInvoiceRequest): Promise<GuestInvoiceWire> =>
    guard(async () => {
      const a = tenantCaller();
      await moneyGate.requireModule("payments", a.tenantID);
      return createGuest(userActor(a), req);
    }),
);

/**
 * The same create for the PUBLIC hire page: the hirer who accepts a quote has no session, so facilities calls this
 * with the tenant it resolved from the host (never from client input). Internal only (`expose: false`, no public
 * route); the scope must belong to that tenant or the invoicing entity read refuses it. Acts as the system actor
 * "Hire page"; idempotent by externalRef exactly like `createGuestInvoice`. Refuses with `money_module_off` while
 * the academy's own `payments` module is off (no member's override: there is no member).
 */
export const createGuestInvoiceForTenant = api(
  {
    expose: false,
    auth: false,
    method: "POST",
    path: "/internal/commerce/guest-invoices/for-tenant",
    sensitive: true,
  },
  async (req: GuestInvoiceRequest & { tenantId: string }): Promise<GuestInvoiceWire> =>
    guard(async () => {
      const { tenantId, ...rest } = req;
      fromPublicId("tenant", tenantId);
      await moneyGate.requireModuleForAcademy("payments", tenantId);
      return createGuest(systemActor(tenantId, "Hire page"), rest);
    }),
);

/**
 * Void the UNPAID guest invoice behind `externalRef` (a replaced or declined quote). A paid one is refused. Not gated:
 * withdrawing an invoice made while `payments` was on must still work once it is switched off.
 */
export const voidGuestInvoice = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/guest-invoices/void",
    tags: ["writes-as-caller"],
  },
  async (req: { externalRef: string; reason: string }): Promise<{ voided: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REF.test(req.externalRef)) throw invalid("externalRef is malformed");
      const voided = await writeOp(
        userActor(a),
        {
          op: "voidGuestInvoice",
          key: req.externalRef,
          request: { ref: req.externalRef },
          actorKey: DERIVED,
        },
        async (tx) => {
          const o = await tx.em.findOne(
            OrderRow,
            { externalRef: req.externalRef },
            { filters: { scope: false } },
          );
          if (!o) return false;
          if (o.status === "paid" || o.status === "fulfilled")
            throw coded.failedPrecondition(
              "commerce_guest_invoice_is_already_paid",
              "this invoice is already paid; a refund goes through commerce",
            );
          return voidExternalOrder(
            tx,
            req.externalRef,
            req.reason.slice(0, 300) || "Quote replaced",
          );
        },
      );
      return { voided };
    }),
);

/** Daily: delete the contact addresses of guest invoices older than `commerce.guestContactRetentionDays`, per academy. */
export const purgeGuestContacts = api(
  { expose: false, method: "POST", path: "/internal/commerce/guest-contacts/purge" },
  async (): Promise<{ deleted: number }> => {
    let deleted = 0;
    for (const t of await withoutDemoTenants(await knownTenants(), () =>
      tenancy.demoTenantRegistry(),
    ))
      try {
        const days = await guestContactRetentionDays(t);
        deleted += await withTenant(await getOrm(), { tenantID: t }, async (em) => {
          const rows = await em.execute<{ invoice_id: string }[]>(
            `DELETE FROM guest_invoice_contacts
              WHERE created_at < now() - make_interval(days => ?) RETURNING invoice_id`,
            [days],
          );
          return rows.length;
        });
      } catch (e) {
        error("guest contact purge failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { deleted };
  },
);

export const _guestContactsPurge = new CronJob("commerce-guest-contacts-purge", {
  title: "Delete guest invoice contact addresses past their retention",
  schedule: "40 1 * * *",
  endpoint: purgeGuestContacts,
});
