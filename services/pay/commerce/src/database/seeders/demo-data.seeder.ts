import { createHash, randomUUID } from "node:crypto";
import { coded } from "#lib/errors";

import { unitMoves } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { applyPayment, PAYABLE } from "../../modules/billing/functions/billing.function";
import { onAttendanceConflict } from "../../modules/entitlements/actions/exceptions.action";
import { lockAthleteUnits } from "../../modules/entitlements/listeners/consumption.listener";
import { recogniseDraws } from "../../modules/entitlements/functions/deferred.function";
import { applyExtraMark } from "../../modules/entitlements/actions/extras.action";
import { athleteGrants, postUnits } from "../../modules/entitlements/services/units.service";
import {
  DisputeRow,
  InvoiceRow,
  PaymentAttemptRow,
  PaymentIntentRow,
  ProductRow,
} from "../entities/entities";
import { invoicePayments } from "../../modules/commerce/services/ledger.service";
import { systemActor, tenantRoot, writeOp } from "../../modules/commerce/services/op.service";
import { getOrm } from "../orm";
import { recordPaymentAttempt } from "../../modules/payment/actions/payment-attempts.action";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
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
    if (!/^[A-Z]{2}$/.test(req.country))
      throw coded.invalidArgument("commerce_country_is_iso_alpha_2", "country is ISO alpha-2");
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
          scopePath: await tenantRoot(tx),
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
        if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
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
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const amountMinor = inv.totalMinor - (await invoicePayments(em, inv.id)).settled;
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
        // The provider's outcomes for this intent, as the webhook records them (payment_attempts →
        // the reports read model): the first card was declined, the second one went through.
        if (!(await em.findOne(PaymentAttemptRow, { paymentIntentId: pi.id as never }))) {
          await recordPaymentAttempt(
            tx,
            pi,
            demoRef("evt", req.tenantId, inv.id, "declined"),
            "failed",
            pi.amountMinor,
            "insufficient_funds",
          );
          await recordPaymentAttempt(
            tx,
            pi,
            demoRef("evt", req.tenantId, inv.id, "succeeded"),
            "succeeded",
            pi.amountMinor,
            null,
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
 * An invoice that fell due earlier than the demo run: `due_on` moved back `days` days (only an
 * open invoice, only backwards; the issue date is frozen by the database) so the real dunning sweep (`runDunning`) finds it past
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
      throw coded.invalidArgument("commerce_days_is_1_60", "days is 1–60");
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const inv = await em.findOne(
        InvoiceRow,
        { id: req.invoiceId as never },
        { filters: { scope: false } },
      );
      if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
      if (inv.status !== "issued") return { issuedOn: inv.issuedOn, dueOn: inv.dueOn };
      const back = (d: string) =>
        new Date(Date.parse(`${d}T00:00:00Z`) - req.days * 86_400_000).toISOString().slice(0, 10);
      // The issue date is frozen once issued (a database guard, money audit D-B2): only the due
      // date moves, which is all the dunning sweep reads.
      inv.dueOn = back(inv.dueOn);
      inv.updatedAt = new Date();
      await em.flush();
      return { issuedOn: inv.issuedOn, dueOn: inv.dueOn };
    });
  },
);

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/**
 * The academy's session price book (spec 058 E.7) — `price_versions`, `payg_rates`,
 * `credit_rules` — as the pricing screens will publish it (no writer endpoint exists yet): the
 * session pack's terms (its credits, valid 90 days), a drop-in PAYG rate, and matches costing two
 * credits. Versions take effect from `effectiveFrom`. Writes nothing when a version exists.
 * shortcut: inserted here until the pricing endpoints land (E.7 screens); then call those instead.
 */
export const seedDemoPricing = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/pricing" },
  async (req: {
    tenantId: string;
    packProductId: string;
    paygMinor: number;
    effectiveFrom: string;
  }): Promise<{ created: boolean }> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    const packUuid = fromPublicId("product", req.packProductId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.effectiveFrom))
      throw coded.invalidArgument(
        "commerce_effectivefrom_is_yyyy_mm_dd",
        "effectiveFrom is YYYY-MM-DD",
      );
    if (!Number.isSafeInteger(req.paygMinor) || req.paygMinor <= 0)
      throw coded.invalidArgument(
        "commerce_paygminor_is_positive_whole_number",
        "paygMinor is a positive whole number of minor units",
      );
    return writeOp(
      systemActor(req.tenantId, "Pricing (demo)"),
      { op: "demoPricing", key: `demo-pricing:${req.tenantId}`, request: req },
      async (tx) => {
        const { em } = tx;
        const [have] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM price_versions WHERE tenant_id = ${T}`,
        );
        if ((have?.n ?? 0) > 0) return { created: false };
        const pack = await em.findOne(
          ProductRow,
          { id: req.packProductId as never },
          { filters: { scope: false } },
        );
        if (!pack || pack.kind !== "session_pack")
          throw coded.notFound("commerce_session_pack_not_found", "session pack not found");
        const at = tx.now.toISOString();
        const version = (offerKind: string, offerUuid: string, priceMinor: number, terms: object) =>
          em.execute(
            `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
               price_minor, currency, terms, eligibility, created_at)
             VALUES (?, ${T}, ?, ?, 1, ?, ?, ?, ?::jsonb, '{}'::jsonb, ?)`,
            [
              fromPublicId("priceVersion", newPublicId("priceVersion")),
              offerKind,
              offerUuid,
              req.effectiveFrom,
              priceMinor,
              pack.currency,
              JSON.stringify(terms),
              at,
            ],
          );
        await version("pack", packUuid, pack.priceMinor, {
          credits: pack.sessions ?? 5,
          validityDays: 90,
        });
        const rate = fromPublicId("paygRate", newPublicId("paygRate"));
        await em.execute(
          `INSERT INTO payg_rates (id, tenant_id, name, active, created_at, updated_at)
           VALUES (?, ${T}, 'Drop-in session', true, ?, ?)`,
          [rate, at, at],
        );
        await version("payg", rate, req.paygMinor, {});
        await em.execute(
          `INSERT INTO credit_rules (id, tenant_id, rule_id, version, effective_from, kind, units,
             created_at)
           VALUES (gen_random_uuid(), ${T}, ?, 1, ?, 'match', 2, ?)`,
          [fromPublicId("creditRule", newPublicId("creditRule")), req.effectiveFrom, at],
        );
        return { created: true };
      },
    );
  },
);

export interface DemoEntitlementsRequest {
  tenantId: string;
  /** The athlete holding the paid pack (`ath_…`). */
  packAthleteId: string;
  /** A team-mate with no pack (`ath_…`): their unbooked attendance becomes an extra. */
  extraAthleteId: string;
  /** Three past sessions of that team, oldest first. */
  sessions: { id: string; scopePath: string; occurredAt: string }[];
}

export interface DemoEntitlementsResponse {
  recognisedMinor: number;
  extraStatus: string | null;
}

/**
 * What attendance does to entitlements when nobody booked the seat (spec 058 E.14 / E.16 / E.28),
 * for the demo academy, through the same functions the attendance subscriptions call:
 *
 *   session 1   the pack athlete is marked present: a unit of the paid pack is consumed
 *               (`consume_direct`) and its share of the deferred revenue is recognised
 *               (`deferred_revenue_postings`, ledger `revenue_recognised`)
 *   session 2   the team-mate is marked present with no pack: an extra session (`extra_sessions`,
 *               priced at the pay-as-you-go rate, treated by the academy's extras mode)
 *   session 3   a second device's late mark lost to the register: an `attendance_conflict`
 *               (`entitlement_exceptions`) for staff to keep or correct
 *
 * No provider is called. Replay-safe under its own key.
 */
export const seedDemoEntitlements = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/entitlements" },
  async (req: DemoEntitlementsRequest): Promise<DemoEntitlementsResponse> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    const pack = fromPublicId("athlete", req.packAthleteId);
    fromPublicId("athlete", req.extraAthleteId);
    const [used, extra, conflict] = req.sessions;
    if (!used || !extra || !conflict)
      throw coded.invalidArgument(
        "commerce_three_past_sessions_are_needed",
        "three past sessions are needed",
      );
    const out = await writeOp(
      systemActor(req.tenantId, "Attendance (demo)"),
      { op: "demoEntitlements", key: `demo-entitlements:${req.tenantId}`, request: req },
      async (tx) => {
        await lockAthleteUnits(tx, pack);
        const grant = (await athleteGrants(tx.em, pack, true)).find(
          (g) => g.source === "pack" && !g.frozen && g.available >= 1,
        );
        let recognisedMinor = 0;
        if (grant) {
          const key = `direct:${pack}:${fromPublicId("event", used.id)}:${randomUUID()}`;
          const posted = await postUnits(tx, {
            kind: "consume_direct",
            key,
            athleteUuid: pack,
            entries: unitMoves.consume_direct(grant.id, 1),
          });
          if (posted.created)
            recognisedMinor = await recogniseDraws(
              tx,
              [{ grantId: grant.id, units: 1 }],
              `recognise:${key}`,
            );
        }
        const extraStatus = await applyExtraMark(tx, {
          attendanceEventId: randomUUID(),
          eventId: extra.id,
          athleteId: req.extraAthleteId,
          scopePath: extra.scopePath,
          status: "present",
          occurredAt: extra.occurredAt,
        });
        return { recognisedMinor, extraStatus };
      },
    );
    await onAttendanceConflict({
      version: 1,
      dedupeKey: `demo-conflict:${conflict.id}:${req.packAthleteId}`,
      tenantId: req.tenantId,
      eventId: conflict.id,
      athleteId: req.packAthleteId,
      teamId: "",
      scopePath: conflict.scopePath,
      keptStatus: "present",
      incomingStatus: "absent",
      reason: "newer_mark",
      recordedAt: conflict.occurredAt,
      occurredAt: conflict.occurredAt,
    });
    return out;
  },
);
