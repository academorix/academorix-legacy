import { latePickupIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { notifications, settings } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import { dslRota, loadSettings } from "./core";
import { MarkRow } from "./entities";
import { knownTenants } from "./internal";
import { getOrm } from "./orm";

/*
 * Late-pickup alert (spec 057 V.45 / S2). Every 5 minutes: a session whose coach ended it at
 * least `frontDesk.pickup.lateAlertMinutes` ago (default 15; 0 = off) and still has children
 * not picked up alerts the coach who ended it and the pickup lead (the safety settings' alert
 * user, else the DSL rota) — once per session and person, with a count only, never a child's
 * name. Sessions ended more than 2 hours ago are left alone (the desk has long acted).
 * shortcut: the clock starts at the coach's "End session" mark; a session never ended in the
 * app raises no alert — add the scheduled end time from scheduling if desks ask for it.
 */

export const LATE_PICKUP_KEY = "frontDesk.pickup.lateAlertMinutes";
export const LATE_PICKUP_DEFAULT_MINUTES = 15;
const MINUTE = 60_000;
const WINDOW_MS = 2 * 60 * MINUTE;

/** A stored value that isn't a whole number of minutes in range keeps the default. */
export const lateMinutesOf = (v: unknown): number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 120
    ? (v as number)
    : LATE_PICKUP_DEFAULT_MINUTES;

/**
 * Pure: per session, the children marked ended between `from` and `to` and not picked up, and
 * who ended it (the earliest end mark is when the clock started).
 */
export function waitingBySession(
  marks: readonly { eventId: string; athleteId: string; stage: string; at: Date; byUser: string }[],
  from: Date,
  to: Date,
): { eventId: string; waiting: number; endedAt: Date; endedBy: string[] }[] {
  const picked = new Set(
    marks.filter((m) => m.stage === "picked_up").map((m) => `${m.eventId}:${m.athleteId}`),
  );
  const out = new Map<
    string,
    { eventId: string; waiting: number; endedAt: Date; endedBy: string[] }
  >();
  for (const m of marks) {
    if (m.stage !== "ended" || picked.has(`${m.eventId}:${m.athleteId}`)) continue;
    const s = out.get(m.eventId) ?? { eventId: m.eventId, waiting: 0, endedAt: m.at, endedBy: [] };
    s.waiting++;
    if (m.at < s.endedAt) s.endedAt = m.at;
    if (!s.endedBy.includes(m.byUser)) s.endedBy.push(m.byUser);
    out.set(m.eventId, s);
  }
  // Alert only once the earliest end of the session is old enough, and not stale.
  return [...out.values()].filter((s) => s.endedAt >= from && s.endedAt <= to);
}

async function minutesFor(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "frontDesk." });
    return lateMinutesOf(entries.find((x) => x.key === LATE_PICKUP_KEY)?.value);
  } catch {
    return LATE_PICKUP_DEFAULT_MINUTES;
  }
}

/** One academy: alert for every session with children still waiting. Answers the sessions. */
export async function latePickupsFor(tenantId: string, now: Date): Promise<number> {
  const minutes = await minutesFor(tenantId);
  if (minutes <= 0) return 0;
  const to = new Date(now.getTime() - minutes * MINUTE);
  const from = new Date(now.getTime() - WINDOW_MS);
  const { late, leads } = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const ended = await em.find(MarkRow, { stage: "ended", at: { $gte: from, $lte: to } });
    if (!ended.length) return { late: [], leads: [] as string[] };
    const eventIds = [...new Set(ended.map((m) => m.eventId as string))];
    const picked = await em.find(MarkRow, {
      stage: "picked_up",
      eventId: { $in: eventIds as never[] },
    });
    const late = waitingBySession(
      [...ended, ...picked].map((m) => ({
        eventId: m.eventId as string,
        athleteId: m.athleteId as string,
        stage: m.stage,
        at: m.at,
        byUser: m.byUser as string,
      })),
      from,
      to,
    );
    if (!late.length) return { late, leads: [] as string[] };
    const policy = (await loadSettings(em, tenantId)).pickupPolicy;
    const leads = policy.alertUserId
      ? [policy.alertUserId as string]
      : (await dslRota(em)).map((r) => r.userId);
    return { late, leads };
  });
  const intents = late.flatMap((s) =>
    latePickupIntents({
      eventId: s.eventId,
      waiting: s.waiting,
      minutes,
      endedAt: s.endedAt.toISOString(),
      recipientUserIds: [...s.endedBy, ...leads],
      at: now.toISOString(),
    }),
  );
  if (intents.length)
    try {
      await notifications.emitIntents(
        {
          intents: intents.map((i) => ({ ...i, athleteId: null, data: i.data as never })),
        },
        { authData: authAs({ tenantID: tenantId, name: "Safety" }) },
      );
    } catch (e) {
      warn("safety: late-pickup alerts not handed off", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  return late.length;
}

export const runLatePickups = api(
  { expose: false, method: "POST", path: "/internal/safety/late-pickups/run" },
  async (req: { at?: string }): Promise<{ sessions: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    let sessions = 0;
    for (const t of await knownTenants())
      try {
        sessions += await latePickupsFor(t, now);
      } catch (e) {
        error("late-pickup check failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { sessions };
  },
);

export const latePickupsNow = api(
  { expose: false, method: "POST", path: "/internal/safety/late-pickups/cron" },
  async (): Promise<{ sessions: number }> => runLatePickups({}),
);

export const _latePickups = new CronJob("safety-late-pickups", {
  title: "Late pickup: children still waiting after their session ended (count only)",
  every: "5m",
  endpoint: latePickupsNow,
});
