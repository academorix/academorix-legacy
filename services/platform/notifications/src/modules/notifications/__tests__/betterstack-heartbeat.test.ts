import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import { afterAll, describe, expect, it } from "vitest";

import { deliveryPathHealthy } from "../../../../../../lib/heartbeat";
import { notificationsBacklog, notificationsHeartbeat } from "../actions/betterstack-heartbeat";
import { getOrm } from "../../../database/orm";

/*
 * The thin DB part of the notifications Better Stack heartbeat (Encore test): what counts as
 * stuck. Other tests share the database, so every assertion is a change from a baseline. Under
 * `encore test` the secret reads as unset, so the endpoint skips without querying or fetching.
 */

const tenant = fromPublicId("tenant", newPublicId("tenant"));
const user = fromPublicId("user", newPublicId("user"));
const ids: { notification: string[]; delivery: string[]; run: string[] } = {
  notification: [],
  delivery: [],
  run: [],
};

async function sql(statement: string, params: unknown[] = []) {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute(statement, params);
  });
}

async function addDelivery(o: {
  status: string;
  mode?: string;
  sendAt?: string;
  nextRetryAt?: string | null;
  updatedAt?: string;
}) {
  const nid = fromPublicId("notification", newPublicId("notification"));
  const did = fromPublicId("delivery", newPublicId("delivery"));
  ids.notification.push(nid);
  ids.delivery.push(did);
  await sql(
    `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data,
                                actions, mandatory, in_inbox, dedupe_key, created_at)
     VALUES (?, ?, ?, 'schedule', 'session.reminder', 't', 'b', '{}', '[]', false, true, ?, now())`,
    [nid, tenant, user, `hb:${nid}`],
  );
  await sql(
    `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status,
                             attempts, send_at, next_retry_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'sms', ?, ?, '[]', ${o.sendAt ?? "now()"}, ${o.nextRetryAt ?? "NULL"},
             now(), ${o.updatedAt ?? "now()"})`,
    [did, tenant, nid, user, o.mode ?? "instant", o.status],
  );
}

afterAll(async () => {
  for (const id of ids.delivery) await sql(`DELETE FROM deliveries WHERE id = ?`, [id]);
  for (const id of ids.notification) await sql(`DELETE FROM notifications WHERE id = ?`, [id]);
  for (const id of ids.run) await sql(`DELETE FROM workflow_runs WHERE id = ?`, [id]);
});

describe("notificationsBacklog", () => {
  it("counts only what has been pending longer than 10 minutes", async () => {
    const before = await notificationsBacklog();
    // Stuck: due 20 min ago and unsent; retry due 20 min ago; sending for 20 min.
    await addDelivery({ status: "queued", sendAt: "now() - interval '20 minutes'" });
    await addDelivery({
      status: "failed",
      nextRetryAt: "now() - interval '20 minutes'",
    });
    await addDelivery({ status: "sending", updatedAt: "now() - interval '20 minutes'" });
    // Not stuck: fresh queued, a digest that is late (the digest cron owns it), a queued row for
    // later (quiet hours), a retry not due yet, a send that just started, finished rows.
    await addDelivery({ status: "queued", sendAt: "now() - interval '2 minutes'" });
    await addDelivery({
      status: "queued",
      mode: "digest",
      sendAt: "now() - interval '2 hours'",
    });
    await addDelivery({ status: "queued", sendAt: "now() + interval '3 hours'" });
    await addDelivery({ status: "failed", nextRetryAt: "now() + interval '5 minutes'" });
    await addDelivery({ status: "failed", nextRetryAt: "NULL" });
    await addDelivery({ status: "sending" });
    await addDelivery({ status: "sent", sendAt: "now() - interval '2 hours'" });
    await addDelivery({ status: "delivered", sendAt: "now() - interval '2 hours'" });

    const after = await notificationsBacklog();
    expect(after.queuedLate - before.queuedLate).toBe(1);
    expect(after.retryLate - before.retryLate).toBe(1);
    expect(after.sendingStale - before.sendingStale).toBe(1);
    expect(after.outboxUnpublished - before.outboxUnpublished).toBe(0);
    expect(deliveryPathHealthy(after)).toBe(false);
  });

  it("counts an unpublished workflow outbox row older than 10 minutes, not a fresh or published one", async () => {
    const before = await notificationsBacklog();
    const run = `hb_run_${newPublicId("tenant")}`;
    ids.run.push(run);
    await sql(
      `INSERT INTO workflow_runs (id, workflow, tenant_id, actor, state, input, created_at, updated_at)
       VALUES (?, 'heartbeat-test', ?, 'system', 'running', '{}', now(), now())`,
      [run, tenant],
    );
    const outbox = (n: string, createdAgo: string, published: boolean) =>
      sql(
        `INSERT INTO workflow_outbox (id, run_id, tenant_id, topic, payload, created_at, published_at)
         VALUES (?, ?, ?, 't', '{}', now() - interval '${createdAgo}', ${published ? "now()" : "NULL"})`,
        [`${run}_${n}`, run, tenant],
      );
    await outbox("stale", "20 minutes", false);
    await outbox("fresh", "1 minute", false);
    await outbox("done", "20 minutes", true);
    const after = await notificationsBacklog();
    expect(after.outboxUnpublished - before.outboxUnpublished).toBe(1);
    // workflow_outbox rows cascade with their run.
  });
});

describe("notificationsHeartbeat endpoint", () => {
  it("skips when the secret is unset (always, under encore test): no query, no ping", async () => {
    expect(await notificationsHeartbeat()).toEqual({ result: "skipped" });
  });
});
