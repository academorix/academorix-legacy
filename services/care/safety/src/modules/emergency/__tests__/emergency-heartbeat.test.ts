import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { emergencyPathReady } from "../../../../../../lib/heartbeat";
import { emergencyHeartbeat, stuckEmergencyHandoffs } from "../actions/emergency-heartbeat";
import { getOrm } from "../../../database/orm";

/*
 * The thin DB part of the emergency Better Stack heartbeat (Encore test): which stored alerts
 * count as stuck mid hand-off. Other test files share the database and write alerts in parallel,
 * so each test counts only its own academy (a fresh tenant per test; a global baseline drifted:
 * ACA-2279). Under `encore test` the secret reads as unset, so the endpoint skips.
 */

let tenant = fromPublicId("tenant", newPublicId("tenant"));
const sender = fromPublicId("user", newPublicId("user"));
const made: string[] = [];

async function sql(statement: string, params: unknown[] = []) {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute(statement, params);
  });
}

async function addAlert(o: { sentAgo: string; set?: string }) {
  const id = fromPublicId("emergencyBroadcast", newPublicId("emergencyBroadcast"));
  made.push(id);
  await sql(
    `INSERT INTO emergency_broadcasts (id, tenant_id, kind, title, message, sent_by, sent_by_name, sent_at)
     VALUES (?, ?, 'security', 'hb', 'hb', ?, 'Owner', now() - interval '${o.sentAgo}')`,
    [id, tenant, sender],
  );
  if (o.set) await sql(`UPDATE emergency_broadcasts SET ${o.set} WHERE id = ?`, [id]);
}

afterAll(async () => {
  for (const id of made) await sql(`DELETE FROM emergency_broadcasts WHERE id = ?`, [id]);
});

describe("stuckEmergencyHandoffs", () => {
  beforeEach(() => {
    tenant = fromPublicId("tenant", newPublicId("tenant"));
  });

  it("counts an unfinished alert older than 2 minutes, and nothing else", async () => {
    // Stuck: sent 5 min ago, hand-off not complete (notified or not).
    await addAlert({ sentAgo: "5 minutes" });
    await addAlert({ sentAgo: "5 minutes", set: "notified_at = now(), handed_off = 500" });
    // Not stuck: just sent (the request is still handing off), completed, closed, discarded,
    // abandoned for more than a day.
    await addAlert({ sentAgo: "30 seconds" });
    await addAlert({ sentAgo: "5 minutes", set: "handoff_completed_at = now()" });
    await addAlert({ sentAgo: "5 minutes", set: "closed_at = now()" });
    await addAlert({ sentAgo: "5 minutes", set: "discarded_at = now(), closed_at = now()" });
    await addAlert({ sentAgo: "3 days" });
    const stuck = await stuckEmergencyHandoffs(tenant);
    expect(stuck).toBe(2);
    expect(emergencyPathReady({ handoffStuck: stuck })).toBe(false);
  });

  it("an attempt still confirming chunks is not stuck; a crashed one or a give-up is (ACA-2190)", async () => {
    // Not stuck: sent 5 min ago, the job holds the lease and its heartbeat moved on just now.
    await addAlert({
      sentAgo: "5 minutes",
      set: "handoff_requested_at = sent_at, handoff_running = 1, handoff_started_at = now(), handoff_lease = gen_random_uuid()",
    });
    // Stuck: the attempt's heartbeat is older than STALE_ATTEMPT_MS (a crashed attempt).
    await addAlert({
      sentAgo: "5 minutes",
      set: "handoff_requested_at = sent_at, handoff_running = 1, handoff_started_at = now() - interval '3 minutes'",
    });
    // Stuck: asked for, no attempt running (a lost job the sweeper has not resumed yet).
    await addAlert({ sentAgo: "5 minutes", set: "handoff_requested_at = sent_at" });
    // Stuck: the sweeper gave up (on-call was paged), even with a stale running marker left.
    await addAlert({
      sentAgo: "5 minutes",
      set: "handoff_requested_at = sent_at, handoff_gave_up_at = now(), handoff_running = 1, handoff_started_at = now()",
    });
    expect(await stuckEmergencyHandoffs(tenant)).toBe(3);
  });
});

describe("emergencyHeartbeat endpoint", () => {
  it("skips when the secret is unset (always, under encore test): no query, no ping", async () => {
    expect(await emergencyHeartbeat()).toEqual({ result: "skipped" });
  });
});
