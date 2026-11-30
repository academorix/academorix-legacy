import { fromPublicId, toPublicId } from "@academorix/db";
import { createOutbox } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { CronJob } from "encore.dev/cron";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { announce, memberChange, recordChange } from "../../lib/realtime/changes";
import { auditRecorded, type AuditRecordedV1 } from "../../platform/audit/events";
import { recordChanged } from "../../platform/live/events";
import {
  commerceNotice,
  entitlementNotice,
  extraSessionChanged,
  guestInvoicePaid,
  invoiceChanged,
  membershipSuspended,
  paymentAttemptRecorded,
  planChanged,
  refundChanged,
  sessionBookingRelease,
  sessionUnitsExpiring,
  walletCredited,
  type CommerceNoticeV1,
  type EntitlementNoticeV1,
  type ExtraSessionChangedV1,
  type InvoiceChangedV1,
  type MembershipSuspendedV1,
  type PaymentAttemptRecordedV1,
  type PlanChangedV1,
  type GuestInvoicePaidV1,
  type RefundChangedV1,
  type SessionBookingReleaseV1,
  type SessionUnitsExpiringV1,
  type WalletCreditedV1,
} from "./events";
import { afterCommerceRelay } from "./cron-heartbeats";
import { getOrm } from "./orm";

/*
 * Transactional outbox (BL 14.18: the workflows library's standalone `emit` + drain, table
 * `event_outbox`). A financial write stages its audit event and domain events in the SAME
 * database transaction as the ledger posting; `flushOutbox` publishes them after commit, in order
 * per tenant, and a cron relays anything left behind. Publishing twice is safe: audit and
 * subscribers dedupe on dedupeKey / eventId.
 */

export type OutboxMessage =
  | { topic: "audit-recorded"; message: AuditRecordedV1 }
  | { topic: "invoice-changed"; message: InvoiceChangedV1 }
  | { topic: "guest-invoice-paid"; message: GuestInvoicePaidV1 }
  | { topic: "refund-changed"; message: RefundChangedV1 }
  | { topic: "payment-attempt-recorded"; message: PaymentAttemptRecordedV1 }
  | { topic: "wallet-credited"; message: WalletCreditedV1 }
  | { topic: "session-units-expiring"; message: SessionUnitsExpiringV1 }
  | { topic: "membership-suspended"; message: MembershipSuspendedV1 }
  | { topic: "commerce-notice"; message: CommerceNoticeV1 }
  | { topic: "entitlement-notice"; message: EntitlementNoticeV1 }
  | { topic: "extra-session-changed"; message: ExtraSessionChangedV1 }
  | { topic: "plan-changed"; message: PlanChangedV1 }
  | { topic: "session-booking-release"; message: SessionBookingReleaseV1 };

export async function stage(em: EntityManager, tenantId: string, m: OutboxMessage): Promise<void> {
  await outbox.emit(em, tenantId, m.topic, m.message);
}

async function publish(m: OutboxMessage): Promise<void> {
  switch (m.topic) {
    case "audit-recorded":
      await auditRecorded.publish(m.message);
      return;
    case "invoice-changed": {
      await invoiceChanged.publish(m.message);
      const op =
        m.message.kind === "issued" ? "create" : m.message.kind === "voided" ? "archive" : "update";
      await announce(
        recordChanged.publish(
          recordChange(m.message.tenantId, m.message.scopePath, "invoice", m.message.invoiceId, op),
        ),
      );
      // The payer's own pay screens and receipts refresh too (member-targeted: only they hear it).
      if (m.message.payerUserId)
        await announce(
          recordChanged.publish(
            memberChange(
              m.message.tenantId,
              m.message.payerUserId,
              "payer_invoice",
              m.message.invoiceId,
              op,
            ),
          ),
        );
      return;
    }
    case "guest-invoice-paid":
      await guestInvoicePaid.publish(m.message);
      return;
    case "refund-changed":
      await refundChanged.publish(m.message);
      return;
    case "payment-attempt-recorded":
      await paymentAttemptRecorded.publish(m.message);
      return;
    case "wallet-credited":
      await walletCredited.publish(m.message);
      return;
    case "session-units-expiring":
      await sessionUnitsExpiring.publish(m.message);
      return;
    case "membership-suspended":
      await membershipSuspended.publish(m.message);
      return;
    case "commerce-notice":
      await commerceNotice.publish(m.message);
      return;
    case "entitlement-notice":
      await entitlementNotice.publish(m.message);
      return;
    case "extra-session-changed":
      await extraSessionChanged.publish(m.message);
      return;
    case "plan-changed":
      await planChanged.publish(m.message);
      return;
    case "session-booking-release":
      await sessionBookingRelease.publish(m.message);
      return;
  }
}

/** The workflows library's outbox over this service's `event_outbox` (14.18). */
const outbox = createOutbox({
  getOrm,
  publish: (topic, message) => publish({ topic, message } as OutboxMessage),
  onDeferred: (e) => warn("outbox drain deferred to the relay cron", { error: String(e) }),
});

/** Publish a tenant's pending messages in order; each is marked once its publish returned. */
export const flushOutbox = (tenantId: string): Promise<number> => outbox.drain(tenantId);

/** Best-effort flush right after a commit; the relay cron covers a failure here. */
export const flushSoon = (tenantId: string): Promise<void> => outbox.drainSoon(tenantId);

/** Every tenant this service has written for (crons iterate it, then enter each tenant). */
export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>(`SELECT tenant_id::text AS tenant_id FROM known_tenants`);
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function rememberTenant(
  em: EntityManager,
  tenantId: string,
  rootPath: string | null,
): Promise<void> {
  await em.execute(
    `INSERT INTO known_tenants (tenant_id, root_path, first_seen_at) VALUES (?, ?::ltree, now())
     ON CONFLICT (tenant_id) DO UPDATE SET root_path = COALESCE(known_tenants.root_path, EXCLUDED.root_path)`,
    [fromPublicId("tenant", tenantId), rootPath],
  );
}

/**
 * Internal: the cron's body — drain every known tenant's pending events (the library's drainer),
 * then ping the Better Stack heartbeat when the drain finished (ACA-2933).
 */
export const relayOutbox = api(
  { expose: false, method: "POST", path: "/internal/commerce/relay-outbox" },
  async (): Promise<{ published: number }> => ({
    published: await afterCommerceRelay(async () => outbox.drainAll(await knownTenants())),
  }),
);

export const _relay = new CronJob("commerce-outbox-relay", {
  title: "Relay commerce's audit + domain events left in the outbox",
  every: "1m",
  endpoint: relayOutbox,
});
