import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import {
  EMERGENCY_LOOKBACK_MS,
  EMERGENCY_STUCK_MS,
  emergencyPathReady,
  pingHeartbeat,
  type HeartbeatResult,
} from "#lib/heartbeat";
import { readAppSecret } from "#lib/secrets";
import { undeliveredUnacknowledged } from "../../safety/listeners/emergency-delivery.listener";
import { STALE_ATTEMPT_MS } from "../listeners/emergency-handoff.listener";
import { getOrm } from "../../../database/orm";
import { betterStackHeartbeatEmergency } from "../../../infra/secrets";

/**
 * How many alerts are stuck, across every academy. Throws when the database does not answer.
 * `onlyTenant` narrows the count to one academy (tests, which share the database with other files
 * writing alerts in parallel: ACA-2279); the heartbeat itself always counts every academy.
 */
export async function stuckEmergencyHandoffs(onlyTenant?: string): Promise<number> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM emergency_broadcasts
        WHERE handoff_completed_at IS NULL AND closed_at IS NULL AND discarded_at IS NULL
          AND sent_at < now() - (? * interval '1 second')
          AND sent_at > now() - (? * interval '1 second')
          AND NOT (handoff_running > 0 AND handoff_gave_up_at IS NULL
                   AND handoff_started_at > now() - (? * interval '1 second'))
          AND (?::uuid IS NULL OR tenant_id = ?::uuid)`,
      [
        EMERGENCY_STUCK_MS / 1000,
        EMERGENCY_LOOKBACK_MS / 1000,
        STALE_ATTEMPT_MS / 1000,
        onlyTenant ?? null,
        onlyTenant ?? null,
      ],
    );
    return rows[0]?.n ?? 0;
  });
}

/** The emergency path's state: counts only, never an alert id or a recipient. */
export interface EmergencyPathState {
  /** Alerts stuck mid hand-off (`stuckEmergencyHandoffs`). */
  handoffStuck: number;
  /** Recipients "not delivered" ("failed") who have not acknowledged (`undeliveredUnacknowledged`). */
  undelivered: number;
  /** `emergencyPathReady` over both: the beat pings only when this is true. */
  healthy: boolean;
}

/**
 * The emergency path's state, the beat's own predicate (ACA-2242 / ACA-2251): alerts stuck mid
 * hand-off and recipients not delivered and not acknowledged. Healthy only when both are 0; a staff
 * "reached another way" confirmation is an acknowledgement, so it clears the second count. Throws
 * when the database does not answer.
 */
export async function emergencyPathState(now = new Date()): Promise<EmergencyPathState> {
  const [handoffStuck, undelivered] = await Promise.all([
    stuckEmergencyHandoffs(),
    undeliveredUnacknowledged(now),
  ]);
  return {
    handoffStuck,
    undelivered,
    healthy: emergencyPathReady({ handoffStuck, notDelivered: undelivered }),
  };
}

/** Internal: one heartbeat run (the cron's endpoint). Never throws. */
export const emergencyHeartbeat = api(
  { expose: false, method: "POST", path: "/internal/safety/emergency/betterstack/ping" },
  async (): Promise<{ result: HeartbeatResult | "unhealthy" }> => {
    const url = readAppSecret(betterStackHeartbeatEmergency);
    if (!url) return { result: "skipped" };
    let state: EmergencyPathState;
    try {
      state = await emergencyPathState();
    } catch {
      warn("heartbeat_check_failed", { beat: "emergency", reason: "database" });
      return { result: "unhealthy" };
    }
    if (!state.healthy) {
      warn("heartbeat_skipped_unhealthy", {
        beat: "emergency",
        handoffStuck: state.handoffStuck,
        notDelivered: state.undelivered,
      });
      return { result: "unhealthy" };
    }
    return { result: await pingHeartbeat("emergency", url, warn) };
  },
);
