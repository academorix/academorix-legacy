import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { auditRecorded, type AuditRecordedV1 } from "../audit/events";
import { verificationChanged, type VerificationChangedV1 } from "./events";
import { getOrm } from "./orm";

/*
 * Transactional outbox. A state change stages its audit event and its domain event in the SAME
 * transaction (so a crash between commit and publish loses nothing); `flushSoon` publishes after
 * commit and the relay cron (jobs.ts) sends whatever was left behind. Publishing twice is safe:
 * audit dedupes on `dedupeKey`, subscribers too.
 */

export type OutboxMessage =
  | { topic: "audit-recorded"; message: AuditRecordedV1 }
  | { topic: "verification-changed"; message: VerificationChangedV1 };

export async function stage(em: EntityManager, tenantId: string, m: OutboxMessage): Promise<void> {
  await em.execute(
    `INSERT INTO verification_outbox (id, tenant_id, topic, message, created_at)
     VALUES (?, ?, ?, ?::jsonb, clock_timestamp())`,
    [
      fromPublicId("event", newPublicId("event")),
      fromPublicId("tenant", tenantId),
      m.topic,
      JSON.stringify(m.message),
    ],
  );
}

async function publish(m: OutboxMessage): Promise<void> {
  if (m.topic === "audit-recorded") await auditRecorded.publish(m.message);
  else await verificationChanged.publish(m.message);
}

/** Publish a tenant's pending messages in order; each is marked once its publish returned. */
export async function flushOutbox(tenantId: string): Promise<number> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    const rows = await em.execute<{ id: string; topic: string; message: unknown }[]>(
      `SELECT id::text AS id, topic, message FROM verification_outbox
        WHERE tenant_id = ?::uuid AND published_at IS NULL
        ORDER BY created_at LIMIT 500 FOR UPDATE SKIP LOCKED`,
      [tenantUuid],
    );
    for (const r of rows) {
      await publish({ topic: r.topic, message: r.message } as OutboxMessage);
      await em.execute(
        `UPDATE verification_outbox SET published_at = now() WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [tenantUuid, r.id],
      );
    }
    // Published rows carry no personal data, but keep the table small.
    await em.execute(
      `DELETE FROM verification_outbox WHERE tenant_id = ?::uuid AND published_at < now() - interval '7 days'`,
      [tenantUuid],
    );
    return rows.length;
  });
}

/** Best-effort flush right after a commit; the relay cron covers a failure here. */
export async function flushSoon(tenantId: string): Promise<void> {
  try {
    await flushOutbox(tenantId);
  } catch (e) {
    warn("verification outbox flush deferred to the relay cron", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Record that this service holds rows for a tenant (the jobs iterate the list). */
export async function rememberTenant(em: EntityManager, tenantId: string): Promise<void> {
  await em.execute(
    `INSERT INTO verification_known_tenants (tenant_id, first_seen_at) VALUES (?, now())
     ON CONFLICT (tenant_id) DO NOTHING`,
    [fromPublicId("tenant", tenantId)],
  );
}

/** Every tenant this service has written for. */
export async function knownTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM verification_known_tenants ORDER BY first_seen_at`,
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}
