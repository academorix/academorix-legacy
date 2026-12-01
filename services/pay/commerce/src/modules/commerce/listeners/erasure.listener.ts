import { Subscription } from "encore.dev/pubsub";

import {
  EMPTY_JSONB,
  handleTenantErasure,
  TOMBSTONE_UUID,
  type TenantErasureResult,
} from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * commerce's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md). On `due`:
 *
 *   RETAINED (statutory, own retention — retention.financial.years): the double-entry ledger
 *   (ledger_transactions / ledger_entries / credit_allocations — append-only, pseudonymous
 *   account refs whose targets are erased elsewhere) and zatca_submissions (the signed tax
 *   documents; B2C lines carry no payer name).
 *
 *   ANONYMISED (financial records, personal fields removed, amounts / dates / numbers kept):
 *   invoices, orders, refunds, credit notes' companions, returns, disputes, cases, wallet
 *   credit, payment plans + intents and discount redemptions. Person references become the nil
 *   uuid, free text and embedded histories are cleared.
 *
 *   HARD-DELETED: everything operational — saved cards, Stripe customer / connect refs, pay
 *   links, the catalogue, school billing accounts with their athletes, purchase orders and
 *   invoice links / split shares (the school contact's name and email go with the academy), dunning, the outbox and idempotency rows, attendance read model,
 *   reconciliation runs, ZATCA credentials / profiles, settings, counters — plus the global
 *   ids-only rows keyed by the tenant (known_tenants, stripe_events, provider_refs,
 *   invoice_pay_links).
 *
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes / updates zero
 * rows. Counts only are logged, never values.
 */
export const RETAINED_TABLES = [
  "ledger_transactions",
  "ledger_entries",
  "credit_allocations",
  "zatca_submissions",
] as const;

export const ANONYMISED_TABLES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  invoices: {
    payer_user_id: TOMBSTONE_UUID,
    athlete_id: null,
    membership_id: null,
    order_id: null,
    notes: null,
    void_reason: null,
    // The payer's name is frozen in it (money audit D-B2): cleared with the payer.
    snapshot: null,
  },
  orders: {
    payer_user_id: TOMBSTONE_UUID,
    created_by: TOMBSTONE_UUID,
    history: EMPTY_JSONB,
    external_ref: null,
  },
  refunds: {
    payer_user_id: TOMBSTONE_UUID,
    requested_by_user_id: TOMBSTONE_UUID,
    decided_by_user_id: null,
    note: "",
    decision_note: null,
  },
  returns: {
    payer_user_id: TOMBSTONE_UUID,
    note: "",
    history: EMPTY_JSONB,
    exchange_variant: null,
  },
  disputes: {
    payer_user_id: TOMBSTONE_UUID,
    evidence: EMPTY_JSONB,
  },
  cases: {
    payer_user_id: TOMBSTONE_UUID,
    athlete_id: null,
    assignee_user_id: null,
    subject: "",
    description: "",
    notes: EMPTY_JSONB,
    outcome: null,
  },
  credit_grants: {
    payer_user_id: TOMBSTONE_UUID,
    granted_by: null,
    reason: "",
  },
  payment_plans: {
    payer_user_id: TOMBSTONE_UUID,
    payment_method_id: null,
    description: "",
  },
  payment_intents: {
    payer_user_id: TOMBSTONE_UUID,
    payment_method_id: null,
    client_secret: null,
  },
  discount_redemptions: {
    payer_user_id: TOMBSTONE_UUID,
  },
};

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "commerce",
    await getOrm(),
    msg,
    {
      retained: RETAINED_TABLES,
      anonymise: ANONYMISED_TABLES,
      globalTables: {
        known_tenants: "tenant_id",
        stripe_events: "tenant_id",
        provider_refs: "tenant_id",
        invoice_pay_links: "tenant_id",
      },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "commerce-tenant-erasure", {
  handler: onTenantErasure,
});
