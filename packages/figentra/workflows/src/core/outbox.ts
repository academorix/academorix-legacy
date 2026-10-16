import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { WORKFLOW_DEFAULTS, type Json } from "../contracts";

import { toMs } from "./duration";

/*
 * The transactional outbox (backlog 14.15: "publish only after commit"). A write stages its
 * events in `workflow_outbox` in the SAME transaction; `flushOutbox` publishes them after the
 * commit and the service's workflow cron relays anything a crash left behind. Delivery is at
 * least once, in staging order per tenant; subscribers dedupe on an id in the payload.
 *
 * Steps get this through `ctx.emit`; any other transaction of a hosting service may call
 * `stageEvent(em, tenantId, …)` directly (it must run inside `withTenant` for that tenant).
 */

export type Publish = (topic: string, payload: Json) => Promise<void>;

const TOPIC = /^[a-z][a-z0-9-]{0,62}$/;

export async function stageEvent(
  em: EntityManager,
  tenantId: string,
  topic: string,
  payload: Json,
  opts: { runId?: string | null; now?: Date } = {},
): Promise<void> {
  if (!TOPIC.test(topic)) throw new Error(`workflows: bad outbox topic "${topic}"`);
  await em.execute(
    `INSERT INTO workflow_outbox (id, tenant_id, run_id, topic, payload, created_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::jsonb, ?::timestamptz)`,
    [
      fromPublicId("event", newPublicId("event")),
      fromPublicId("tenant", tenantId),
      opts.runId ? fromPublicId("workflowRun", opts.runId) : null,
      topic,
      JSON.stringify(payload),
      (opts.now ?? new Date()).toISOString(),
    ],
  );
}

/**
 * Publish one tenant's pending events in order (call inside `withTenant`). Stops at the first
 * failed publish so a later event never overtakes an earlier one; the cron retries it.
 */
export async function publishPending(
  em: EntityManager,
  tenantId: string,
  publish: Publish,
  now: Date,
  limit = 200,
): Promise<{ published: number; failed: number }> {
  const t = fromPublicId("tenant", tenantId);
  const rows = await em.execute<{ id: string; topic: string; payload: Json }[]>(
    `SELECT id::text AS id, topic, payload FROM workflow_outbox
      WHERE tenant_id = ?::uuid AND published_at IS NULL
      ORDER BY created_at, id LIMIT ? FOR UPDATE SKIP LOCKED`,
    [t, limit],
  );
  let published = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      await publish(r.topic, r.payload);
    } catch (e) {
      failed++;
      await em.execute(
        `UPDATE workflow_outbox SET attempts = attempts + 1, last_error = ?
          WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [errorText(e), t, r.id],
      );
      break;
    }
    published++;
    await em.execute(
      `UPDATE workflow_outbox SET published_at = ?::timestamptz, attempts = attempts + 1, last_error = NULL
        WHERE tenant_id = ?::uuid AND id = ?::uuid`,
      [now.toISOString(), t, r.id],
    );
  }
  // Published rows are kept a week for diagnosis, then dropped.
  await em.execute(
    `DELETE FROM workflow_outbox WHERE tenant_id = ?::uuid AND published_at < ?::timestamptz`,
    [t, new Date(now.getTime() - toMs(WORKFLOW_DEFAULTS.publishedOutboxRetention)).toISOString()],
  );
  return { published, failed };
}

/** An error as one short line for a status column: never a stack, never more than 500 chars. */
export function errorText(e: unknown): string {
  const s = e instanceof Error ? e.message || e.name : typeof e === "string" ? e : "error";
  const line = s.replace(/\s+/g, " ").trim();
  return line.length > 500 ? `${line.slice(0, 499)}…` : line || "error";
}
