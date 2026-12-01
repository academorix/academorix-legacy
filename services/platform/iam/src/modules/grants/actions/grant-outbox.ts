/**
 * @file grant-outbox.ts
 * @description iam's transactional outbox for `grant-changed` (ACA-2929). Every write that gives
 * or revokes a grant stages the event in its own `withTenant` transaction (`stageGrantChange`), so
 * the event commits with the grant or not at all; right after the commit the write publishes it
 * (`publishGrantChangesSoon`), and the `iam-grant-outbox-relay` cron publishes whatever a crash or a
 * failed publish left behind. Before this, the publish ran after the commit with nothing durable
 * behind it: a process stopping there lost the event for good (a retried write finds the grant
 * already given or revoked and publishes nothing), and safety's safeguarding lead rota, the
 * community's leavers, the website's coach cache and the leavers' staff photos never learnt it.
 *
 * Purpose: make `grant-changed` at least once from the commit onwards.
 * Boundary: the workflows library's standalone outbox over iam's `event_outbox` (migration 13);
 * ids, the role and the path only (the message itself, `grantChangedMessage`).
 * Runtime: Encore (iam service); the relay is an internal endpoint behind a one-minute cron.
 * Governing contract: Linear ACA-2929; BL 14.18 (the outbox pattern, as attendance and
 * development use it).
 */
import { toPublicId, withGlobal } from "@academorix/db";
import { createOutbox } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { grantChanged, type GrantChangedV1 } from "../events/events.event";
import { grantChangedMessage, type GrantChangeFacts } from "./grant-message";
import { getOrm } from "../../../database/orm";

/** The one topic iam stages through its outbox. */
export const GRANT_CHANGED_TOPIC = "grant-changed";

const outbox = createOutbox({
  getOrm,
  publish: async (topic, payload) => {
    if (topic !== GRANT_CHANGED_TOPIC) throw new Error(`Unknown iam outbox topic "${topic}"`);
    await grantChanged.publish(payload as GrantChangedV1);
  },
  onDeferred: (e) =>
    warn("iam grant-changed outbox drain deferred to the relay cron", {
      error: e instanceof Error ? e.message : "unknown",
    }),
});

/**
 * Stage one `grant-changed` in the caller's transaction (it commits with the grant or not at all).
 * Call it inside the same `withTenant` / `withScope` callback that wrote the grant, after the write.
 *
 * @param em - the write's transaction.
 * @param tenantId - the academy (public id).
 * @param kind - given or revoked.
 * @param g - the grant's ids, role or permission and path.
 */
export async function stageGrantChange(
  em: EntityManager,
  tenantId: string,
  kind: GrantChangedV1["kind"],
  g: GrantChangeFacts,
): Promise<void> {
  await outbox.emit(em, tenantId, GRANT_CHANGED_TOPIC, grantChangedMessage(tenantId, kind, g));
}

/**
 * Publish an academy's staged grant changes right after the commit, in order. Best effort: a
 * failure is logged and left to the relay cron (never fails the write that already committed).
 *
 * @param tenantId - the academy (public id).
 */
export const publishGrantChangesSoon = (tenantId: string): Promise<void> =>
  outbox.drainSoon(tenantId);

/**
 * Publish an academy's staged grant changes now, in order, and throw on a failed publish (the
 * relay's per-academy step and tests).
 *
 * @param tenantId - the academy (public id).
 * @returns how many events were published.
 */
export const publishGrantChanges = (tenantId: string): Promise<number> => outbox.drain(tenantId);

/**
 * Academies with a grant change still to publish (ids only; the one cross-academy read here).
 *
 * @returns public tenant ids.
 */
export async function pendingGrantChangeTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    // guard-queries: global the outbox's pending tenant ids only, to drain each under its RLS.
    return em.execute<{ tenant_id: string }[]>(
      "SELECT DISTINCT tenant_id::text AS tenant_id FROM event_outbox WHERE published_at IS NULL",
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** Internal: the relay cron's body — publish every academy's grant changes a crash left behind. */
export const relayGrantOutbox = api(
  { expose: false, method: "POST", path: "/internal/iam/relay-grant-outbox" },
  async (): Promise<{ published: number }> => ({
    published: await outbox.drainAll(await pendingGrantChangeTenants()),
  }),
);

/** Every minute: the grant changes a crash or a failed publish left in the outbox. */
export const _grantOutboxRelay = new CronJob("iam-grant-outbox-relay", {
  title: "Relay iam's grant-changed events left in the outbox",
  every: "1m",
  endpoint: relayGrantOutbox,
});
