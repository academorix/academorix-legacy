import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { providerAmountProblem } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { guard, coded } from "#lib/errors";
import { movedHint } from "../../../../../../platform/service-kit/legacy-window";
import { invoiceDueMinor, invoiceWire, PAYABLE } from "../../billing/functions/billing.function";
import { methodBlocker } from "../functions/refund-cancel-rules.function";
import { refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import {
  InvoiceRow,
  OrderRow,
  PaymentIntentRow,
  type Invoice,
} from "../../../database/entities/entities";
import { chargeAccount } from "./api-connect.action";
import { chargeIntent, createIntentRow, type ChargeParams } from "../services/intents.service";
import { systemActor, userActor, writeOp } from "../services/op.service";
import { getOrm } from "../../../database/orm";
import { holds, me } from "../services/shared.service";
import type { Money } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * Hosted invoice payment links (row 2.59, gap audit G.28). Staff mint a single-invoice link;
 * a guardian without the app opens `<site>/pay/<token>` and pays the amount due by card on the
 * academy's connected account (direct charge + application fee, ADR 0006). The card part settles
 * through the existing signed `payment_intent.succeeded` path (posting key per intent, so a
 * webhook replay posts once).
 *
 * The token is the credential: 32 random bytes, only its SHA-256 and last 4 characters are stored
 * (global `invoice_pay_links`, ids only). Unknown, revoked, expired, paid and void links all
 * answer the same not_found — nothing to probe. A 256-bit token makes guessing moot, so the
 * public endpoints carry no per-address limit (shortcut: add one like scheduling's FEED_LIMITS
 * if a leaked link is ever hammered).
 */

export const PAY_LINK_TTL_DAYS = 14;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** Stripe statuses of an intent the payer can still complete — reused instead of a new one. */
const OPEN_INTENT = new Set([
  "requires_payment_method",
  "requires_confirmation",
  "requires_action",
]);

export const hashPayToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** 32 random bytes, base64url. Never `inv_…`: `/pay/inv_*` opens the app's own invoice route. */
export function newPayToken(): string {
  for (;;) {
    const token = randomBytes(32).toString("base64url");
    if (!token.startsWith("inv_")) return token;
  }
}

/**
 * The pay link the payer gets, the token in the FRAGMENT (`<site>/pay#token=…`, ACA-2952 u5): no
 * server, CDN log, Page Shield report, `Referer` or link preview ever sees it. The site's page reads
 * it in the browser and POSTs it in a body. An older `/pay/<token>` link redirects once to this form.
 */
export const payLinkUrl = (site: string, token: string) =>
  `${site.replace(/\/+$/, "")}/pay#${new URLSearchParams({ token }).toString()}`;

/** True while a link row admits payment (not revoked, not expired). Exported for tests. */
export function linkLive(
  row: { revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  return !row.revokedAt && row.expiresAt.getTime() > now.getTime();
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const gone = () =>
  coded.notFound(
    "commerce_this_payment_link_is_no_longer_valid",
    "This payment link is no longer valid",
  );

interface LinkRow {
  token_hash: string;
  tenant_id: string;
  invoice_id: string;
  expires_at: Date;
  revoked_at: Date | null;
}

/** The live link for a token: its tenant (public id) and invoice (public id), else not_found. */
/** A live link's academy and invoice, from its token (resolveLink). */
type ResolvedLink = { tenantID: string; invoiceId: string };

async function resolveLink(token: string): Promise<ResolvedLink> {
  if (!TOKEN.test(token)) throw gone();
  const hash = hashPayToken(token);
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<LinkRow[]>(
      `SELECT token_hash, tenant_id::text AS tenant_id, invoice_id::text AS invoice_id,
              expires_at, revoked_at
         FROM invoice_pay_links WHERE token_hash = ?`,
      [hash],
    ),
  );
  const row = rows[0];
  if (
    !row ||
    !sameHash(row.token_hash, hash) ||
    !linkLive({ revokedAt: row.revoked_at, expiresAt: new Date(row.expires_at) })
  )
    throw gone();
  return {
    tenantID: toPublicId("tenant", row.tenant_id),
    invoiceId: toPublicId("invoice", row.invoice_id),
  };
}

/** The link's invoice inside the tenant, payable or not_found (paid / void links are dead). */
async function payableLinkInvoice(em: EntityManager, invoiceId: string): Promise<Invoice> {
  const inv = await em.findOne(InvoiceRow, { id: invoiceId as never });
  if (!inv || !PAYABLE.has(inv.status)) throw gone();
  // Cancelling voids an unpaid invoice; a part-paid one stays for its refund — either way the link is dead.
  if (inv.orderId) {
    const order = await em.findOne(OrderRow, { id: inv.orderId as never });
    if (order?.status === "cancelled") throw gone();
  }
  return inv;
}

/** Store a new link row for one invoice; the token itself is returned once and never stored. */
export async function insertPayLink(
  em: EntityManager,
  tenantID: string,
  invoiceId: string,
  createdBy: string | null,
  now: Date,
  source: "staff" | "payer" | "system" = createdBy ? "staff" : "system",
  /** The link's life in days; absent = the standard 14 (a guest hire link reads `commerce.guestPayLinkDays`). */
  ttlDays: number = PAY_LINK_TTL_DAYS,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newPayToken();
  const expiresAt = new Date(now.getTime() + ttlDays * 86_400_000);
  await em.execute(
    `INSERT INTO invoice_pay_links
       (token_hash, tenant_id, invoice_id, token_hint, created_by, expires_at, created_at, source)
     VALUES (?, ?, ?, ?, ?, ?, now(), ?)`,
    [
      hashPayToken(token),
      fromPublicId("tenant", tenantID),
      fromPublicId("invoice", invoiceId),
      token.slice(-4),
      createdBy,
      expiresAt,
      source,
    ],
  );
  return { token, expiresAt };
}

// --- staff: mint ---------------------------------------------------------------------------------

export interface PaymentLinkWire {
  url: string;
  expiresAt: string;
  tokenHint: string;
}

/**
 * `POST /commerce/admin/invoices/:id/payment-link` — mint a link for one open invoice
 * (finance.manage or payments.record_desk). Any earlier link for the invoice is revoked. The URL
 * is returned once and never stored, so a replayed Idempotency-Key is refused (create a new link).
 */
export const createInvoicePaymentLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/:id/payment-link",
    tags: ["financial"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<PaymentLinkWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!holds(a, "finance.manage") && !holds(a, "payments.record_desk"))
        throw coded.permissionDenied(
          "commerce_your_role_cannot_send_payment_links",
          "Your role can't send payment links",
        );
      fromPublicId("invoice", req.id);
      let minted: PaymentLinkWire | null = null;
      await writeOp(
        userActor(a),
        { op: "createInvoicePaymentLink", key: req.idempotencyKey, request: { id: req.id } },
        async (tx) => {
          const inv = await tx.em.findOne(InvoiceRow, { id: req.id as never });
          if (
            !inv ||
            (!holds(a, "finance.manage", inv.scopePath) &&
              !holds(a, "payments.record_desk", inv.scopePath))
          )
            throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          await tx.em.execute(
            `UPDATE invoice_pay_links SET revoked_at = now()
              WHERE tenant_id = ? AND invoice_id = ? AND revoked_at IS NULL`,
            [fromPublicId("tenant", tx.tenantID), fromPublicId("invoice", inv.id)],
          );
          const { token, expiresAt } = await insertPayLink(
            tx.em,
            tx.tenantID,
            inv.id,
            fromPublicId("user", a.userID),
            tx.now,
          );
          await tx.audit({
            action: "invoice.payment_link_created",
            scopePath: inv.scopePath,
            target: { type: "invoice", id: inv.id, label: inv.number },
            changes: [{ field: "expiresAt", after: expiresAt.toISOString(), class: "public" }],
          });
          minted = {
            url: payLinkUrl(envConfig().siteUrl, token),
            expiresAt: expiresAt.toISOString(),
            tokenHint: token.slice(-4),
          };
          // The stored idempotent response carries no token.
          return { tokenHint: minted.tokenHint };
        },
      );
      if (!minted)
        throw coded.failedPrecondition(
          "commerce_this_link_was_already_created_create",
          "This link was already created — create a new one to get its address",
        );
      return minted;
    }),
);

// --- payer: mint a link for one's own invoice ---------------------------------------------------

/** A few links per hour: per payer and per invoice (the token is a credential, not a toy). */
const PAYER_LINKS_PER_USER_HOUR = 10;
const PAYER_LINKS_PER_INVOICE_HOUR = 3;

/**
 * `POST /commerce/invoices/:id/pay-link` — the PAYER mints a hosted pay link for their own open
 * invoice (the mobile app opens it in the browser where Stripe's card page takes the payment).
 * The caller must be that invoice's payer (anyone else, a co-guardian or another academy's member,
 * gets not_found); the invoice must be payable; the academy must take payment links (cards on). The
 * URL is returned once, never stored, logged or audited. The payer's own earlier link is revoked;
 * a link staff sent is left alone.
 */
export const createMyInvoicePayLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/invoices/:id/pay-link",
    tags: ["financial", "read-only-exempt"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      fromPublicId("invoice", req.id);
      let minted: { url: string; expiresAt: string } | null = null;
      await writeOp(
        userActor(a),
        { op: "createMyInvoicePayLink", key: req.idempotencyKey, request: { id: req.id } },
        async (tx) => {
          const inv = await tx.em.findOne(
            InvoiceRow,
            { id: req.id as never, payerUserId: a.userID as never },
            { filters: { scope: false } },
          );
          if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          if (inv.orderId) {
            const order = await tx.em.findOne(OrderRow, { id: inv.orderId as never });
            if (order?.status === "cancelled")
              throw coded.failedPrecondition(
                "commerce_this_invoice_is_not_payable",
                "This invoice is not payable",
              );
          }
          if ((await invoiceDueMinor(tx.em, inv)) <= 0)
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const off = methodBlocker(await refundCancelPolicyAt(tx.actor, inv.scopeId), "payLink");
          if (off) throw coded.failedPrecondition("commerce_pay_links_not_allowed_now", off);
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          const userUuid = fromPublicId("user", a.userID);
          const counts = await tx.em.execute<{ by_user: string; by_invoice: string }[]>(
            `SELECT COUNT(*) FILTER (WHERE created_by = ?)::text AS by_user,
                    COUNT(*) FILTER (WHERE invoice_id = ?)::text AS by_invoice
               FROM invoice_pay_links
              WHERE tenant_id = ? AND source = 'payer' AND created_at > now() - interval '1 hour'`,
            [userUuid, fromPublicId("invoice", inv.id), tenantUuid],
          );
          if (
            Number(counts[0]?.by_user ?? 0) >= PAYER_LINKS_PER_USER_HOUR ||
            Number(counts[0]?.by_invoice ?? 0) >= PAYER_LINKS_PER_INVOICE_HOUR
          )
            throw coded.resourceExhausted(
              "commerce_you_asked_for_several_payment_links_in",
              "You asked for several payment links in the last hour. Use the last one, or try again later.",
            );
          // Only this payer's own earlier link: a link staff sent keeps working.
          await tx.em.execute(
            `UPDATE invoice_pay_links SET revoked_at = now()
              WHERE tenant_id = ? AND invoice_id = ? AND source = 'payer' AND created_by = ?
                AND revoked_at IS NULL`,
            [tenantUuid, fromPublicId("invoice", inv.id), userUuid],
          );
          const { token, expiresAt } = await insertPayLink(
            tx.em,
            tx.tenantID,
            inv.id,
            userUuid,
            tx.now,
            "payer",
          );
          await tx.audit({
            action: "invoice.payment_link_created",
            scopePath: inv.scopePath,
            target: { type: "invoice", id: inv.id, label: inv.number },
            changes: [
              { field: "source", after: "payer", class: "public" },
              { field: "expiresAt", after: expiresAt.toISOString(), class: "public" },
            ],
          });
          minted = {
            url: payLinkUrl(envConfig().siteUrl, token),
            expiresAt: expiresAt.toISOString(),
          };
          // The stored idempotent response carries no token.
          return { ok: true };
        },
      );
      if (!minted)
        throw coded.failedPrecondition(
          "commerce_this_link_was_already_created_ask_for",
          "This link was already created — ask for a new one to get its address",
        );
      return minted;
    }),
);

// --- internal: the link a payment reminder carries -----------------------------------------------

export interface ReminderPayLinkWire {
  /** null: nothing to pay by link (paid, void, cancelled order, nothing due, not this payer's). */
  url: string | null;
  expiresAt: string | null;
}

/**
 * Internal (expose: false): a hosted pay link for the `payments.payment_due` reminder, minted by
 * notifications only once a message is really going out (SMS / WhatsApp shorten it; e-mail keeps
 * it whole). The caller is the tenant's system identity; RLS bounds the invoice and it must
 * belong to the reminder's recipient. Unlike a staff mint it leaves earlier links live, so the
 * e-mail and the SMS of one reminder (and a link staff already sent) all still work; each dies
 * on paid / void / expiry like any other.
 */
export const reminderPayLink = api(
  {
    expose: false,
    method: "POST",
    path: "/commerce/internal/invoices/reminder-pay-link",
    sensitive: true,
  },
  async (req: { invoiceId: string; payerUserId: string }): Promise<ReminderPayLinkWire> =>
    guard(async () => {
      const a = me();
      fromPublicId("invoice", req.invoiceId);
      const none = { url: null, expiresAt: null };
      return withTenant(await getOrm(), a, async (em) => {
        const inv = await payableLinkInvoice(em, req.invoiceId).catch(() => null);
        if (!inv || inv.payerUserId !== req.payerUserId) return none;
        if ((await invoiceDueMinor(em, inv)) <= 0) return none;
        // shortcut: no audit row per reminder link (the dunning step is already recorded); add
        // one if staff need system-minted links in the invoice's history.
        const { token, expiresAt } = await insertPayLink(em, a.tenantID, inv.id, null, new Date());
        return { url: payLinkUrl(envConfig().siteUrl, token), expiresAt: expiresAt.toISOString() };
      });
    }),
);

// --- public: view + pay --------------------------------------------------------------------------

export interface PayLinkViewWire {
  invoiceNumber: string;
  amountDue: Money;
  dueOn: string;
  academy: { name: string | null; logoUrl: string | null; defaultLocale: string | null };
}

async function academyOf(tenantId: string): Promise<PayLinkViewWire["academy"]> {
  // Best-effort: a branding read that fails still shows the amount.
  const b = await tenancy
    .brandingFor({ tenantId })
    .then((r) => r.branding)
    .catch(() => null);
  return {
    name: b?.academy.name ?? null,
    logoUrl: b?.logoUrl ?? null,
    defaultLocale: b?.defaultLocale ?? null,
  };
}

/** What a live link shows: the amount and the academy only — no names, no lines. */
async function payLinkViewOf(link: ResolvedLink): Promise<PayLinkViewWire> {
  const view = await withTenant(await getOrm(), { tenantID: link.tenantID }, async (em) => {
    const inv = await payableLinkInvoice(em, link.invoiceId);
    const w = await invoiceWire(em, inv);
    if (w.amountDue.amountMinor <= 0) throw gone();
    return { invoiceNumber: inv.number, amountDue: w.amountDue, dueOn: String(inv.dueOn) };
  });
  return { ...view, academy: await academyOf(link.tenantID) };
}

/**
 * PUBLIC BY DESIGN — a guardian without the app opens the emailed link. The token is the credential
 * (hashed at rest, single invoice, expiring, revoked by a newer link, dead once the invoice is paid
 * or void) and travels in the BODY, never the path (ACA-2952 u5: an API path lands in request logs
 * and traces). Shows the amount and the academy only — no names, no lines. A read: it changes
 * nothing.
 */
export const payLinkView = api(
  { expose: true, auth: false, method: "POST", path: "/commerce/pay-links/view", sensitive: true },
  async (req: { token: string }): Promise<PayLinkViewWire> =>
    guard(async () => {
      const link = await resolveLink(req.token);
      await gate.requireModuleForAcademy("invoices", link.tenantID);
      return payLinkViewOf(link);
    }),
);

/** What the legacy pay-link rows answer: where the token goes now (never the amount or a secret). */
export const PAY_LINK_MOVED = movedHint("POST /commerce/pay-links/view (token in the body)");

/**
 * `GET /commerce/pay-links/:token` — LEGACY (ACA-2952 u5, trace leak f2). The site's server is the
 * only caller and is deployed with this release, so the row answers ONLY the hint (never the
 * amount or the academy) until it is deleted after 2026-12-15 (lib/legacy-window.ts `payLink`,
 * policy `tokenPaths.legacy`). The path it is called on is recorded by Encore: its trace sampling
 * is 0% for the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const payLinkViewByPath = api(
  { expose: true, auth: false, method: "GET", path: "/commerce/pay-links/:token", sensitive: true },
  async (_req: { token: string }): Promise<PayLinkViewWire> =>
    guard(async () => {
      throw coded.notFound("commerce_this_payment_link_is_no_longer_valid", PAY_LINK_MOVED);
    }),
);

export interface PayLinkIntentWire {
  clientSecret: string | null;
  /** The academy's connected account (`acct_…`) the Payment Element must use; null = platform. */
  stripeAccountId: string | null;
  amount: Money;
}

/** A PaymentIntent for the full amount due of a live link (see payLinkIntent). */
async function payLinkIntentOf(
  link: ResolvedLink,
  req: { idempotencyKey: string; token: string },
): Promise<PayLinkIntentWire> {
  const phase1 = await writeOp(
    systemActor(link.tenantID, "Payment link"),
    {
      op: "payLinkIntent",
      key: req.idempotencyKey,
      request: { token: hashPayToken(req.token) },
    },
    async (
      tx,
    ): Promise<
      | { ready: PayLinkIntentWire; charge: null }
      | { ready: null; charge: ChargeParams; stripeAccountId: string | null; amount: Money }
    > => {
      const { em } = tx;
      const inv = await payableLinkInvoice(em, link.invoiceId);
      const due = await invoiceDueMinor(em, inv);
      if (due <= 0) throw gone();
      const off = methodBlocker(await refundCancelPolicyAt(tx.actor, inv.scopeId), "payLink");
      if (off) throw coded.failedPrecondition("commerce_pay_links_not_allowed_now", off);
      const cardProblem = providerAmountProblem(due, inv.currency);
      if (cardProblem)
        throw coded.invalidArgument("commerce_card_amount_not_accepted", cardProblem);
      const onAccount = await chargeAccount(em, tx.tenantID, due, inv.currency);
      const accountRef = onAccount?.accountRef ?? null;
      const open = (
        await em.find(
          PaymentIntentRow,
          { invoiceId: inv.id as never, amountMinor: due, paymentMethodId: null },
          { orderBy: { createdAt: "desc" } },
        )
      ).find((p) => OPEN_INTENT.has(p.status) && (p.accountRef ?? null) === accountRef);
      if (open?.clientSecret)
        return {
          charge: null,
          ready: {
            clientSecret: open.clientSecret,
            stripeAccountId: accountRef,
            amount: { amountMinor: due, currency: inv.currency },
          },
        };
      // Our row commits before the provider is called (see intents.ts).
      const row = createIntentRow(tx, {
        invoiceId: inv.id,
        payerUserId: inv.payerUserId,
        amountMinor: due,
        currency: inv.currency,
        paymentMethodId: null,
        onAccount,
      });
      return {
        ready: null,
        stripeAccountId: accountRef,
        amount: { amountMinor: due, currency: inv.currency },
        charge: {
          rowId: row.id,
          invoiceId: inv.id,
          amountMinor: due,
          currency: inv.currency,
          paymentMethodRef: null,
          customerRef: null,
          onAccount,
          metadata: {
            tenant_id: tx.tenantID,
            invoice_id: inv.id,
            payment_intent_id: row.id,
            payer_user_id: inv.payerUserId,
            source: "pay_link",
          },
          idempotencyKey: `${tx.tenantID}:${tx.key}`,
          offSession: false,
        },
      };
    },
  );
  if (phase1.ready) return phase1.ready;
  const out = await chargeIntent(link.tenantID, phase1.charge);
  if (!out.clientSecret)
    throw coded.failedPrecondition(
      "commerce_card_could_not_be_started_try_again",
      `The card could not be started (${out.failureCode ?? out.status}). Try again in a moment.`,
    );
  return {
    clientSecret: out.clientSecret,
    stripeAccountId: phase1.stripeAccountId,
    amount: phase1.amount,
  };
}

/**
 * PUBLIC BY DESIGN (see payLinkView) — a PaymentIntent for the full amount due, on the academy's
 * connected account, for the web Payment Element. An open intent for the same amount is reused,
 * so reloading the page never piles up intents. Settled only by the signed webhook. The token
 * travels in the BODY, never the path (ACA-2952 u5).
 */
export const payLinkIntent = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/commerce/pay-links/intent",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    token: string;
  }): Promise<PayLinkIntentWire> =>
    guard(async () => {
      const link = await resolveLink(req.token);
      await gate.requireModuleForAcademy("invoices", link.tenantID);
      return payLinkIntentOf(link, req);
    }),
);

/**
 * `POST /commerce/pay-links/:token/intent` — LEGACY (ACA-2952 u5, trace leak f2): ONLY the hint
 * (never a client secret), like `payLinkViewByPath`, until it is deleted after 2026-12-15.
 */
export const payLinkIntentByPath = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/commerce/pay-links/:token/intent",
    sensitive: true,
    tags: ["financial"],
  },
  async (_req: {
    idempotencyKey: Header<"Idempotency-Key">;
    token: string;
  }): Promise<PayLinkIntentWire> =>
    guard(async () => {
      throw coded.notFound("commerce_this_payment_link_is_no_longer_valid", PAY_LINK_MOVED);
    }),
);
