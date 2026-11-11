import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { CronJob } from "encore.dev/cron";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { announce, memberChange, recordChange } from "../../lib/realtime/changes";
import { auditRecorded, type AuditRecordedV1 } from "../../platform/audit/events";
import { recordChanged } from "../../platform/live/events";
import {
  commerceNotice,
  invoiceChanged,
  membershipSuspended,
  paymentAttemptRecorded,
  refundChanged,
  sessionUnitsExpiring,
  walletCredited,
  type CommerceNoticeV1,
  type InvoiceChangedV1,
  type MembershipSuspendedV1,
  type PaymentAttemptRecordedV1,
  type RefundChangedV1,
  type SessionUnitsExpiringV1,
  type WalletCreditedV1,
} from "./events";
import { getOrm } from "./orm";

/*
 * Transactional outbox. A financial write stages its audit event and domain events in the SAME
 * database transaction as the ledger posting; `flushOutbox` publishes them after commit and a
 * cron relays anything left behind. Publishing twice is safe: audit and subscribers dedupe.
 */

export type OutboxMessage =
  | { topic: "audit-recorded"; message: AuditRecordedV1 }
  | { topic: "invoice-changed"; message: InvoiceChangedV1 }
  | { topic: "refund-changed"; message: RefundChangedV1 }
  | { topic: "payment-attempt-recorded"; message: PaymentAttemptRecordedV1 }
  | { topic: "wallet-credited"; message: WalletCreditedV1 }
  | { topic: "session-units-expiring"; message: SessionUnitsExpiringV1 }
  | { topic: "membership-suspended"; message: MembershipSuspendedV1 }
  | { topic: "commerce-notice"; message: CommerceNoticeV1 };

export async function stage(em: EntityManager, tenantId: string, m: OutboxMessage): Promise<void> {
  await em.execute(
    `INSERT INTO outbox (id, tenant_id, topic, message, created_at) VALUES (?, ?, ?, ?::jsonb, now())`,
    [
      fromPublicId("event", newPublicId("event")),
      fromPublicId("tenant", tenantId),
      m.topic,
      JSON.stringify(m.message),
    ],
  );
}

async function publish(m: OutboxMessage): Promise<void> {
  switch (m.topic) {
    case "audit-recorded":
      await auditRecorded.publish(m.message);
      return;
    case "invoice-changed":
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
  }
}

/** Publish a tenant's pending messages in order; each is marked once its publish returned. */
export async function flushOutbox(tenantId: string): Promise<number> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    const rows = await em.execute<{ id: string; topic: string; message: unknown }[]>(
      `SELECT id::text AS id, topic, message FROM outbox
        WHERE tenant_id = ?::uuid AND published_at IS NULL
        ORDER BY created_at LIMIT 500 FOR UPDATE SKIP LOCKED`,
      [tenantUuid],
    );
    for (const r of rows) {
      await publish({ topic: r.topic, message: r.message } as OutboxMessage);
      await em.execute(
        `UPDATE outbox SET published_at = now() WHERE tenant_id = ?::uuid AND id = ?`,
        [tenantUuid, r.id],
      );
    }
    return rows.length;
  });
}

/** Best-effort flush right after a commit; the relay cron covers a failure here. */
export async function flushSoon(tenantId: string): Promise<void> {
  try {
    await flushOutbox(tenantId);
  } catch (e) {
    warn("outbox flush deferred to the relay cron", { error: String(e) });
  }
}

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

/** Internal: relay every tenant's pending outbox messages (the cron's body). */
export const relayOutbox = api(
  { expose: false, method: "POST", path: "/internal/commerce/relay-outbox" },
  async (): Promise<{ published: number }> => {
    let published = 0;
    for (const t of await knownTenants()) published += await flushOutbox(t);
    return { published };
  },
);

export const _relay = new CronJob("commerce-outbox-relay", {
  title: "Relay commerce's audit + domain events left in the outbox",
  every: "1m",
  endpoint: relayOutbox,
});
