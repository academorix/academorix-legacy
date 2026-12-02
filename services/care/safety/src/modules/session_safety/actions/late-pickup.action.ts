import { latePickupIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { notifications, scheduling, settings } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import {
  athletesById,
  dslRota,
  loadSettings,
  type Em,
} from "../../read_model/services/core.service";
import { noticeLeads } from "../../safeguarding/actions/lead-scope.action";
import { afterLatePickups } from "../../safety/services/cron-heartbeats";
import { MarkRow } from "../../../database/entities/entities";
import { knownTenants } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";

/*
 * Late-pickup alert (spec 057 V.45 / S2). Every 5 minutes: a session whose coach ended it at
 * least `frontDesk.pickup.lateAlertMinutes` ago (default 15; 0 = off) and still has children
 * not picked up alerts the coach who ended it and the pickup lead (the safety settings' alert
 * user, else the safeguarding leads who cover the waiting children's nodes plus the root's leads,
 * ACA-3101: never a lead of another branch) — once per session and person, with a count only,
 * never a child's name. Sessions ended more than 2 hours ago are left alone (the desk has long acted).
 * A session the coach never ended in the app starts the clock at its scheduled end instead: the
 * children who arrived and weren't picked up count, and the alert goes to whoever started it
 * (the "running" mark) and the pickup lead.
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

const ARRIVED = new Set(["arrived", "checked_in", "running"]);

/**
 * Pure: sessions with no "End session" mark whose scheduled end fell between `from` and `to`,
 * with the children who arrived and weren't picked up, and who started the session.
 */
export function waitingAfterScheduledEnd(
  marks: readonly { eventId: string; athleteId: string; stage: string; at: Date; byUser: string }[],
  endsAt: ReadonlyMap<string, Date>,
  from: Date,
  to: Date,
): { eventId: string; waiting: number; endedAt: Date; endedBy: string[] }[] {
  const out: { eventId: string; waiting: number; endedAt: Date; endedBy: string[] }[] = [];
  for (const [eventId, end] of endsAt) {
    if (end < from || end > to) continue;
    const mine = marks.filter((m) => m.eventId === eventId);
    if (mine.some((m) => m.stage === "ended")) continue;
    const picked = new Set(mine.filter((m) => m.stage === "picked_up").map((m) => m.athleteId));
    const waiting = new Set(
      mine.filter((m) => ARRIVED.has(m.stage) && !picked.has(m.athleteId)).map((m) => m.athleteId),
    ).size;
    if (!waiting) continue;
    const endedBy = [...new Set(mine.filter((m) => m.stage === "running").map((m) => m.byUser))];
    out.push({ eventId, waiting, endedAt: end, endedBy });
  }
  return out;
}

/**
 * Pure (ACA-3101): per session, the children still waiting: every child with a mark in the session
 * and no `picked_up` mark. Their nodes decide which safeguarding leads hear of the late pickup.
 */
export function waitingChildren(
  marks: readonly { eventId: string; athleteId: string; stage: string }[],
): Map<string, string[]> {
  const picked = new Set(
    marks.filter((m) => m.stage === "picked_up").map((m) => `${m.eventId}:${m.athleteId}`),
  );
  const out = new Map<string, Set<string>>();
  for (const m of marks) {
    if (!m.athleteId || picked.has(`${m.eventId}:${m.athleteId}`)) continue;
    const s = out.get(m.eventId) ?? new Set<string>();
    s.add(m.athleteId);
    out.set(m.eventId, s);
  }
  return new Map([...out].map(([eventId, ids]) => [eventId, [...ids].sort()]));
}

/** What the late-pickup read hands out of its transaction (ids and paths only). */
interface LateRead {
  late: { eventId: string; waiting: number; endedAt: Date; endedBy: string[] }[];
  /** The academy's pickup alert person, when set (they alone are the pickup lead). */
  alertUserId: string | null;
  /** The safeguarding lead rota's user ids (when no alert person is set). */
  rota: string[];
  /** Per late session, the waiting children's node paths (null: not known, the root's leads). */
  paths: Map<string, (string | null)[]>;
}

/** Sessions of the academy that were scheduled to end between `from` and `to` (id → end). */
async function scheduledEnds(tenantId: string, from: Date, to: Date): Promise<Map<string, Date>> {
  try {
    const { sessions } = await scheduling.sessionsBetween(
      { from: from.toISOString(), to: to.toISOString() },
      { authData: authAs({ tenantID: tenantId, name: "Safety" }) },
    );
    return new Map(
      sessions
        .filter((x) => x.event.status !== "cancelled")
        .map((x) => [x.event.id, new Date(x.event.endsAt)] as const)
        .filter(([, end]) => end >= from && end <= to),
    );
  } catch (e) {
    warn("safety: scheduled session ends unavailable", {
      error: e instanceof Error ? e.message : String(e),
    });
    return new Map();
  }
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
  const ends = await scheduledEnds(tenantId, from, to);
  const read = async (em: Em): Promise<LateRead> => {
    const ended = await em.find(MarkRow, { stage: "ended", at: { $gte: from, $lte: to } });
    const eventIds = [...new Set(ended.map((m) => m.eventId as string))];
    const picked = eventIds.length
      ? await em.find(MarkRow, { stage: "picked_up", eventId: { $in: eventIds as never[] } })
      : [];
    const plain = (rows: typeof ended) =>
      rows.map((m) => ({
        eventId: m.eventId as string,
        athleteId: m.athleteId as string,
        stage: m.stage,
        at: m.at,
        byUser: m.byUser as string,
      }));
    const unended = ends.size
      ? waitingAfterScheduledEnd(
          plain(await em.find(MarkRow, { eventId: { $in: [...ends.keys()] as never[] } })),
          ends,
          from,
          to,
        )
      : [];
    const lateInner = [
      ...waitingBySession(plain([...ended, ...picked]), from, to),
      ...unended.filter((u) => !eventIds.includes(u.eventId)),
    ];
    const none: LateRead = { late: lateInner, alertUserId: null, rota: [], paths: new Map() };
    if (!lateInner.length) return none;
    const policy = (await loadSettings(em, tenantId)).pickupPolicy;
    if (policy.alertUserId) return { ...none, alertUserId: policy.alertUserId as string };
    // ACA-3101: the leads who cover the waiting children's nodes (ids and paths only, read here;
    // iam and tenancy are asked after this transaction).
    const lateIds = lateInner.map((s) => s.eventId);
    const marks = await em.find(MarkRow, { eventId: { $in: lateIds as never[] } });
    const kids = waitingChildren(
      marks.map((m) => ({
        eventId: m.eventId as string,
        athleteId: m.athleteId as string,
        stage: m.stage,
      })),
    );
    const known = await athletesById(em, [...new Set([...kids.values()].flat())]);
    const paths = new Map(
      [...kids].map(([eventId, ids]) => [
        eventId,
        ids.map((id) => known.get(id)?.scopePath ?? null),
      ]),
    );
    return { ...none, rota: (await dslRota(em)).map((r) => r.userId), paths };
  };
  const { late, alertUserId, rota, paths } = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    read,
  );
  const leadsFor = alertUserId
    ? () => [alertUserId]
    : await noticeLeads(tenantId, rota, "late_pickup");
  const intents = late.flatMap((s) =>
    latePickupIntents({
      eventId: s.eventId,
      waiting: s.waiting,
      minutes,
      endedAt: s.endedAt.toISOString(),
      recipientUserIds: [...s.endedBy, ...leadsFor(paths.get(s.eventId) ?? [])],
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

/** The cron's endpoint: the check, then the Better Stack heartbeat when it finished (ACA-2933). */
export const latePickupsNow = api(
  { expose: false, method: "POST", path: "/internal/safety/late-pickups/cron" },
  async (): Promise<{ sessions: number }> => afterLatePickups(() => runLatePickups({})),
);
