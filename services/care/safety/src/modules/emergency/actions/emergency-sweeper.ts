import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import { guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { recordSystemAudit } from "../../safety/functions/audit-publish";
import { STALE_ATTEMPT_MS, stageHandOff } from "../listeners/emergency-handoff";
import { knownTenants } from "../../read_model/actions/internal";
import { getOrm } from "../../../database/orm";

/*
 * The sweeper for interrupted emergency sends (ACA-2190). The hand-off job (emergency-handoff.ts)
 * is retried by Pub/Sub while it runs, but a process that dies, a restart, a lost message or a
 * job that gave out leaves the unsent remainder of an alert with nobody working on it. Every minute
 * this looks, for each academy, at the alerts that asked for a hand-off, are not finished, closed or
 * given up on, and have no live attempt (no heartbeat inside STALE_ATTEMPT_MS), and stages the job
 * again. The job resumes from the recipients that have no `notified_at`, and notifications keys
 * every alert per broadcast and recipient, so a sweep can never tell a family twice.
 *
 * It gives up on an alert after MAX_IDLE_SWEEPS sweeps with no confirmed chunk in between, or when
 * the alert is older than GIVE_UP_AFTER_MS (a stale emergency alert does more harm than good): it
 * records `emergency.send_failed` (ids and counts) and pages on-call with one error-level log of
 * the academy, the alert's id and the counts only, never a recipient or any text. The alert then
 * reads "not sent to everyone" and Send again asks for the hand-off afresh.
 */

/** Sweeps with no confirmed chunk in between before the sweeper gives up. */
export const MAX_IDLE_SWEEPS = 5;

/** An alert still unfinished this long after it was asked for is given up on. */
export const GIVE_UP_AFTER_MS = 60 * 60_000;

/** An alert asked for less than this long ago is left to its own job. */
export const SWEEP_GRACE_MS = 30_000;

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

interface Due {
  id: string;
  handedOff: number;
  total: number;
  sweeps: number;
  expired: boolean;
}

export interface SweepResult {
  resumed: number;
  gaveUp: number;
}

/** One academy: stage the job for every idle unfinished alert, give up on the ones past their limits. */
export async function sweepTenant(
  tenantId: string,
  opts: {
    graceMs?: number;
    giveUpAfterMs?: number;
    maxIdleSweeps?: number;
    /** TESTS ONLY: sweep just these alerts (a shared test academy has other tests' alerts in flight). */
    onlyIds?: readonly string[];
  } = {},
): Promise<SweepResult> {
  const grace = (opts.graceMs ?? SWEEP_GRACE_MS) / 1000;
  const giveUpAfter = (opts.giveUpAfterMs ?? GIVE_UP_AFTER_MS) / 1000;
  const maxIdle = opts.maxIdleSweeps ?? MAX_IDLE_SWEEPS;
  const a = authAs({ tenantID: tenantId, name: "Emergency alert" });
  const orm = await getOrm();
  const only = opts.onlyIds
    ? `{${opts.onlyIds.map((i) => fromPublicId("emergencyBroadcast", i)).join(",")}}`
    : null;
  const due = await withTenant(orm, a, async (em) => {
    const rows = await em.execute<
      {
        id: string;
        handed_off: number;
        total: string;
        sweeps: number;
        expired: boolean;
      }[]
    >(
      `SELECT b.id::text AS id, b.handed_off, b.handoff_sweeps AS sweeps,
              (SELECT count(*) FROM emergency_recipients r WHERE r.broadcast_id = b.id)::text AS total,
              b.handoff_requested_at < now() - make_interval(secs => ?) AS expired
         FROM emergency_broadcasts b
        WHERE b.tenant_id = ${T}
          AND b.handoff_requested_at IS NOT NULL AND b.handoff_completed_at IS NULL
          AND b.closed_at IS NULL AND b.discarded_at IS NULL AND b.handoff_gave_up_at IS NULL
          AND b.handoff_requested_at < now() - make_interval(secs => ?)
          AND NOT (b.handoff_running > 0
                   AND b.handoff_started_at > now() - make_interval(secs => ?))
          AND (?::uuid[] IS NULL OR b.id = ANY(?::uuid[]))
        ORDER BY b.handoff_requested_at
        LIMIT 50`,
      [giveUpAfter, grace, STALE_ATTEMPT_MS / 1000, only, only],
    );
    return rows.map((r): Due => ({
      id: toPublicId("emergencyBroadcast", r.id),
      handedOff: r.handed_off,
      total: Number(r.total),
      sweeps: r.sweeps,
      expired: r.expired,
    }));
  });
  const out: SweepResult = { resumed: 0, gaveUp: 0 };
  for (const d of due) {
    try {
      if (d.expired || d.sweeps >= maxIdle) {
        if (await giveUp(tenantId, d)) out.gaveUp++;
        continue;
      }
      // Count the sweep first: an alert whose job keeps failing is given up on, not retried forever.
      await withTenant(orm, a, (em) =>
        em.execute(
          `UPDATE emergency_broadcasts SET handoff_sweeps = handoff_sweeps + 1
            WHERE id = ? AND tenant_id = ${T}`,
          [fromPublicId("emergencyBroadcast", d.id)],
        ),
      );
      if (await stageHandOff(tenantId, d.id)) out.resumed++;
    } catch (e) {
      warn("safety: emergency sweep failed for an alert", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/**
 * Claim the give-up once (a second sweeper, a race with the job finishing, or a job that took the
 * lease since the sweep read the alert doesn't get it), then page. The page goes out straight after
 * the claim: once `handoff_gave_up_at` is set no later sweep looks at the alert again, so nothing
 * after the claim (the audit) may stand between it and on-call.
 */
async function giveUp(tenantId: string, d: Due): Promise<boolean> {
  const a = authAs({ tenantID: tenantId, name: "Emergency alert" });
  const claimed = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET handoff_gave_up_at = now()
        WHERE id = ? AND tenant_id = ${T}
          AND handoff_gave_up_at IS NULL AND handoff_completed_at IS NULL AND closed_at IS NULL
          AND NOT (handoff_running > 0 AND handoff_started_at > now() - make_interval(secs => ?))
        RETURNING id::text AS id`,
      [fromPublicId("emergencyBroadcast", d.id), STALE_ATTEMPT_MS / 1000],
    ),
  );
  if (!claimed.length) return false;
  error("emergency alert hand-off gave up", {
    tenant: tenantId,
    broadcastId: d.id,
    handedOff: d.handedOff,
    total: d.total,
    sweeps: d.sweeps,
  });
  // Ids and counts only: no recipient, no child, no text. A failed audit never undoes the page.
  try {
    await recordSystemAudit(tenantId, "Emergency alert", {
      action: "emergency.send_failed",
      scopePath: "",
      target: { type: "emergency", id: d.id, label: "emergency" },
      changes: [
        { field: "recipients", after: d.total, class: "internal" },
        { field: "handedOff", after: d.handedOff, class: "internal" },
      ],
    });
  } catch (e) {
    warn("safety: emergency give-up audit failed", {
      tenant: tenantId,
      broadcastId: d.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  return true;
}

export const runEmergencySweep = api(
  { expose: false, method: "POST", path: "/internal/safety/emergency-sweep/run" },
  async (): Promise<SweepResult & { tenants: number }> =>
    guard(async () => {
      const out = { tenants: 0, resumed: 0, gaveUp: 0 };
      for (const t of await knownTenants())
        try {
          const r = await sweepTenant(t);
          out.tenants++;
          out.resumed += r.resumed;
          out.gaveUp += r.gaveUp;
        } catch (e) {
          warn("safety: emergency sweep failed for an academy", {
            tenant: t,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      return out;
    }),
);

export const _emergencySweep = new CronJob("safety-emergency-sweep", {
  title:
    "Emergency alerts: stage the hand-off again for sends that were interrupted, page on-call when one gives up",
  every: "1m",
  endpoint: runEmergencySweep,
});
