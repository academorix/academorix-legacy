import { fromPublicId, uuidv7, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

/*
 * The standalone transactional outbox (BL 14.18). A service that only needs "publish this event
 * once the write commits" does not wrap the write in a workflow: it calls `emit(em, …)` inside its
 * own `withTenant` transaction and `drain(tenantId)` after commit. A cron calls `drainAll()` for
 * the tenants the service has written for; that is the only drainer.
 *
 *   - `emit` inserts into `event_outbox` in the caller's transaction (commit together or not at all).
 *   - `drain` publishes a tenant's pending rows in `seq` order, one drainer per tenant at a time
 *     (advisory lock), and stops at the first failed publish so a later event never overtakes an
 *     earlier one. Each published row is marked in the same transaction; a failure leaves the rest.
 *   - At-least-once: a crash between publish and commit republishes; `eventId` (the row id) is
 *     stable and every subscriber dedupes on it or on the payload's own dedupe key.
 */

export interface OutboxOptions {
  getOrm: () => Promise<MikroORM>;
  /** Publish one event (the service maps topic names to its literal Encore topics). */
  publish(topic: string, payload: unknown, meta: { eventId: string }): Promise<void>;
  /** Rows per drain (default 500). */
  batch?: number;
  /** Called with a failure `drainSoon` / `drainAll` swallowed (the cron retries). */
  onDeferred?: (error: unknown) => void;
}

/** Plain SQL for a service that has no outbox yet (its next `<n>_event_outbox.up.sql`). */
export function outboxTableSql(): string {
  return `CREATE TABLE event_outbox (
  id           uuid PRIMARY KEY,
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX event_outbox_pending_idx ON event_outbox (tenant_id, seq) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS event_outbox_tenant_idx ON event_outbox (tenant_id);
ALTER TABLE event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY event_outbox_tenant_isolation ON event_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY event_outbox_migration_bypass ON event_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');`;
}

/** Turns a service's pre-14.18 `outbox` table into `event_outbox` in place (rows and RLS kept). */
export function adoptLegacyOutboxSql(): string {
  return `ALTER TABLE outbox RENAME TO event_outbox;
ALTER TABLE event_outbox RENAME COLUMN message TO payload;
ALTER TABLE event_outbox ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;
DROP INDEX outbox_pending_idx;
ALTER INDEX outbox_tenant_idx RENAME TO event_outbox_tenant_idx;
CREATE INDEX event_outbox_pending_idx ON event_outbox (tenant_id, seq) WHERE published_at IS NULL;
ALTER POLICY outbox_tenant_isolation ON event_outbox RENAME TO event_outbox_tenant_isolation;
ALTER POLICY outbox_migration_bypass ON event_outbox RENAME TO event_outbox_migration_bypass;`;
}

export function createOutbox(o: OutboxOptions) {
  const batch = Math.trunc(o.batch ?? 500);

  /** Stage an event in the caller's transaction. Returns the event id. */
  async function emit(
    em: EntityManager,
    tenantId: string,
    topic: string,
    payload: unknown,
    opts: { eventId?: string } = {},
  ): Promise<string> {
    const json = JSON.stringify(payload ?? null);
    if (json.length > 256 * 1024) throw new Error(`Event ${topic} is over 256 KB; send a ref`);
    const id = opts.eventId ?? uuidv7();
    await em.execute(
      `INSERT INTO event_outbox (id, tenant_id, topic, payload, created_at)
       VALUES (?, ?, ?, ?::jsonb, now())`,
      [id, fromPublicId("tenant", tenantId), topic, json],
    );
    return id;
  }

  /** Publishes a tenant's pending events in order; returns how many were published. */
  async function drain(tenantId: string): Promise<number> {
    const orm = await o.getOrm();
    let failure: unknown;
    const published = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const tenantUuid = fromPublicId("tenant", tenantId);
      const got = await em.execute<{ locked: boolean }[]>(
        `SELECT pg_try_advisory_xact_lock(hashtextextended(?, 0)) AS locked`,
        [`event_outbox|${tenantUuid}`],
      );
      if (!got[0]?.locked) return 0; // another drainer owns this tenant right now
      const rows = await em.execute<{ id: string; topic: string; payload: unknown }[]>(
        `SELECT id::text AS id, topic, payload FROM event_outbox
          WHERE tenant_id = ?::uuid AND published_at IS NULL
          ORDER BY seq LIMIT ${batch}`,
        [tenantUuid],
      );
      const sent: string[] = [];
      for (const r of rows) {
        try {
          await o.publish(r.topic, r.payload, { eventId: r.id });
        } catch (e) {
          failure = e;
          break;
        }
        sent.push(r.id);
      }
      if (sent.length)
        await em.execute(
          `UPDATE event_outbox SET published_at = now()
            WHERE tenant_id = ?::uuid AND id IN (SELECT jsonb_array_elements_text(?::jsonb)::uuid)`,
          [tenantUuid, JSON.stringify(sent)],
        );
      return sent.length;
    });
    if (failure !== undefined) throw failure;
    return published;
  }

  return {
    emit,
    drain,

    /** Best-effort drain right after a commit; the cron covers a failure here. */
    async drainSoon(tenantId: string): Promise<void> {
      try {
        await drain(tenantId);
      } catch (e) {
        o.onDeferred?.(e);
      }
    },

    /** The cron's body: each tenant in turn; a failing tenant does not stop the rest. */
    async drainAll(tenantIds: readonly string[]): Promise<number> {
      let n = 0;
      for (const t of tenantIds) {
        try {
          n += await drain(t);
        } catch (e) {
          o.onDeferred?.(e);
        }
      }
      return n;
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
