import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../lib/seed/tenant-data";
import { applyPayment, PAYABLE } from "./billing";
import { DisputeRow, InvoiceRow, PaymentIntentRow } from "./entities";
import { invoicePayments } from "./ledger";
import { systemActor, writeOp } from "./op";
import { getOrm } from "./orm";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "commerce", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo-world writers (private) -----------------------------------------------------------------
//
// What only Stripe (or a clock) produces, for the demo academy — never calling Stripe: no key is
// read and no provider is called. Every id is an obviously fake test-mode id (`acct_demo_…`,
// `cus_demo_…`, `pi_demo_…`, `dp_demo_…`). Each write runs in `writeOp` (one transaction inside
// `withTenant`, ledger postings + audit + outbox events exactly as the webhook's handlers do,
// replay-safe under its own key in financial_idempotency); RLS stays FORCE.

const demoRef = (prefix: string, ...parts: string[]) =>
  `${prefix}_demo_${createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 20)}`;

export interface DemoConnectResponse {
  accountRef: string;
  created: boolean;
}

/**
 * `connect_accounts` — the academy's Stripe Connect account as if onboarding was submitted and
 * is under review (charges / payouts not yet enabled, so no payment is ever routed to it).
 */
export const seedDemoConnectAccount = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/connect-account" },
  async (req: { tenantId: string; country: string }): Promise<DemoConnectResponse> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    if (!/^[A-Z]{2}$/.test(req.country)) throw APIError.invalidArgument("country is ISO alpha-2");
    return writeOp(
      systemActor(req.tenantId, "Stripe Connect (demo)"),
      { op: "demoConnectAccount", key: `demo-connect:${req.tenantId}`, request: req },
      async (tx) => {
        const have = await tx.em.execute<{ account_ref: string }[]>(
          `SELECT account_ref FROM connect_accounts WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", tx.tenantID)],
        );
        if (have[0]) return { accountRef: have[0].account_ref, created: false };
        const accountRef = demoRef("acct", req.tenantId);
        await tx.em.execute(
          `INSERT INTO connect_accounts (tenant_id, account_ref, country, charges_enabled,
             payouts_enabled, details_submitted, currently_due, created_at, updated_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, false, false,
             true, '{}', now(), now())`,
          [accountRef, req.country],
        );
        await tx.em.execute(
          `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at)
           VALUES (?, ?, 'connect_account', now()) ON CONFLICT DO NOTHING`,
          [accountRef, fromPublicId("tenant", req.tenantId)],
        );
        await tx.audit({
          action: "connect.account_created",
          scopePath: "unknown",
          target: { type: "connect_account", id: accountRef, label: `…${accountRef.slice(-4)}` },
          changes: [{ field: "country", after: req.country, class: "public" }],
        });
        return { accountRef, created: true };
      },
    );
  },
);

export interface DemoCardPaymentRequest {
  tenantId: string;
  /** An open invoice (`inv_…`) the payer settles by card. */
  invoiceId: string;
  /** Also open a chargeback on the payment (as `charge.dispute.created` does). */
  dispute: boolean;
}

export interface DemoCardPaymentResponse {
  paymentIntentRef: string;
  customerRef: string;
  disputeId: string | null;
}

/**
 * A card payment the way the webhook settles one (`payment_intent.succeeded`): the payer's
 * Stripe customer (`stripe_customers`), a succeeded PaymentIntent (`payment_intents`), the
 * payment applied to the invoice (ledger + invoice-changed); optionally the chargeback the
 * family's bank opened on it (`disputes`, needs_response, evidence due in 7 days).
 */
export const seedDemoCardPayment = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/card-payment" },
  async (req: DemoCardPaymentRequest): Promise<DemoCardPaymentResponse> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    fromPublicId("invoice", req.invoiceId);
    return writeOp(
      systemActor(req.tenantId, "Stripe webhook (demo)"),
      { op: "demoCardPayment", key: `demo-card:${req.invoiceId}`, request: req },
      async (tx) => {
        const { em } = tx;
        const inv = await em.findOne(
          InvoiceRow,
          { id: req.invoiceId as never },
          { filters: { scope: false } },
        );
        if (!inv) throw APIError.notFound("invoice not found");
        const customerRef = demoRef("cus", req.tenantId, inv.payerUserId);
        await em.execute(
          `INSERT INTO stripe_customers (tenant_id, user_id, customer_ref, created_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now())
           ON CONFLICT (tenant_id, user_id, account_ref) DO NOTHING`,
          [fromPublicId("user", inv.payerUserId), customerRef],
        );
        const paymentIntentRef = demoRef("pi", req.tenantId, inv.id);
        let pi = await em.findOne(PaymentIntentRow, { providerRef: paymentIntentRef });
        if (!pi) {
          if (!PAYABLE.has(inv.status))
            throw APIError.failedPrecondition("This invoice is not payable");
          const amountMinor = inv.totalMinor - (await invoicePayments(em, inv.id)).total;
          await applyPayment(
            tx,
            inv,
            amountMinor,
            { kind: "card", providerRef: paymentIntentRef },
            `card_payment:${paymentIntentRef}`,
          );
          pi = em.create(PaymentIntentRow, {
            id: newPublicId("paymentIntent"),
            tenantId: req.tenantId as never,
            invoiceId: inv.id as never,
            payerUserId: inv.payerUserId as never,
            providerRef: paymentIntentRef,
            clientSecret: null,
            amountMinor,
            currency: inv.currency,
            status: "succeeded",
            paymentMethodId: null,
            accountRef: null,
            applicationFeeMinor: 0,
            createdAt: tx.now,
            updatedAt: tx.now,
          });
          await em.execute(
            `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at)
             VALUES (?, ?, 'payment_intent', now()) ON CONFLICT DO NOTHING`,
            [paymentIntentRef, fromPublicId("tenant", req.tenantId)],
          );
        }
        let disputeId: string | null = null;
        if (req.dispute) {
          const providerRef = demoRef("dp", req.tenantId, inv.id);
          const existing = await em.findOne(DisputeRow, { providerRef });
          if (existing) disputeId = existing.id;
          else {
            const d = em.create(DisputeRow, {
              id: newPublicId("dispute"),
              tenantId: req.tenantId as never,
              providerRef,
              accountRef: pi.accountRef ?? null,
              orderId: (inv.orderId ?? null) as never,
              invoiceId: inv.id as never,
              payerUserId: inv.payerUserId as never,
              amountMinor: pi.amountMinor,
              currency: inv.currency,
              reason: "product_not_received",
              status: "needs_response",
              openedAt: tx.now,
              evidenceDueBy: new Date(tx.now.getTime() + 7 * 86_400_000),
              evidence: [],
              submittedAt: null,
              closedAt: null,
            });
            await tx.audit({
              action: "dispute.opened",
              scopePath: inv.scopePath,
              target: {
                type: "dispute",
                id: d.id,
                label: inv.number,
                parent: { type: "invoice", id: inv.id },
              },
              changes: [{ field: "amountMinor", after: d.amountMinor, class: "public" }],
              dedupeKey: `dispute.opened:${providerRef}`,
            });
            disputeId = d.id;
          }
        }
        return { paymentIntentRef, customerRef, disputeId };
      },
    );
  },
);

/**
 * An invoice issued earlier than the demo run: `issued_on` / `due_on` moved back `days` days
 * (only an open invoice, only backwards) so the real dunning sweep (`runDunning`) finds it past
 * due — the invoice-changed `overdue` event, the reminders and `dunning_steps` then come from
 * the sweep itself. `issueOneOffInvoice` refuses a due date in the past, by design.
 */
export const backdateDemoInvoice = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/backdate-invoice" },
  async (req: {
    tenantId: string;
    invoiceId: string;
    days: number;
  }): Promise<{ issuedOn: string; dueOn: string }> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    fromPublicId("invoice", req.invoiceId);
    if (!Number.isInteger(req.days) || req.days < 1 || req.days > 60)
      throw APIError.invalidArgument("days is 1–60");
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const inv = await em.findOne(
        InvoiceRow,
        { id: req.invoiceId as never },
        { filters: { scope: false } },
      );
      if (!inv) throw APIError.notFound("invoice not found");
      if (inv.status !== "issued") return { issuedOn: inv.issuedOn, dueOn: inv.dueOn };
      const back = (d: string) =>
        new Date(Date.parse(`${d}T00:00:00Z`) - req.days * 86_400_000).toISOString().slice(0, 10);
      inv.issuedOn = back(inv.issuedOn);
      inv.dueOn = back(inv.dueOn);
      inv.updatedAt = new Date();
      await em.flush();
      return { issuedOn: inv.issuedOn, dueOn: inv.dueOn };
    });
  },
);
