// Academorix file contract:
// Purpose: sessions, part of this unit.
// Boundary: what sessions declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  checkEptsEligible,
  matchWearableSession,
  sumLoad,
  weekStartUtc,
  weeklyLoad,
  type SessionMatch,
  type WearableActivity,
  type WearableMetrics,
} from "@academorix/domain";
import { toActivity, toWearableMetrics, type FootbarSessionDetail } from "@academorix/footbar";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Query } from "encore.dev/api";
import { people, scheduling } from "~encore/clients";

import { coded } from "#lib/errors";
import type { ActionContext } from "#lib/kit/action";
import { authAs } from "#lib/synthetic-auth";
import {
  allowedForAthlete,
  allowedForTeam,
  athleteAccess,
  requireForAthlete,
} from "../access/athlete-access.policy";
import {
  PlacementRow,
  SessionRow,
  type Connection,
  type WearableSessionEntity,
} from "../../../database/entities/entities";
import { wearableSessionImported, type SuggestionInputV1 } from "../events/wearable-events.event";
import { familyConsented, requireFamilyConsent } from "./family-consent.service";
import { getOrm } from "../../../database/orm";
import type { SessionMatchWire, WearableMetricsWire } from "../functions/wire.function";
import { eptsView, type EptsTimelineWire } from "../functions/epts-view.function";
import { eventInfos, matchLabelOf, type MatchedEventInfo } from "../functions/names.function";

/*
 * Imported sessions: the import (upsert + matching to a scheduled session + the development
 * event), and the reads — an athlete's / team's sessions, one session, team and event load.
 */

// --- import ------------------------------------------------------------------------------------------

export interface MatchableEventWire {
  id: string;
  kind: string;
  status: string;
  teamId: string;
  startsAt: string;
  endsAt: string;
}

/** Scheduled sessions around a window, from scheduling (as the tenant's system caller). */
export type EventSource = (tenantId: string, from: Date, to: Date) => Promise<MatchableEventWire[]>;

export const schedulingEvents: EventSource = async (tenantId, from, to) => {
  const r = await scheduling.sessionsBetween(
    { from: from.toISOString(), to: to.toISOString() },
    { authData: authAs({ tenantID: tenantId, name: "Footbar import" }) },
  );
  return r.sessions.map((s) => ({
    id: s.event.id,
    kind: s.event.kind,
    status: s.event.status,
    teamId: s.event.teamId,
    startsAt: s.event.startsAt,
    endsAt: s.event.endsAt,
  }));
};

const HOUR = 3_600_000;

/** A uuid[] literal (the driver would otherwise expand a JS array into a value list). */
const pgArray = (uuids: string[]) => `{${uuids.join(",")}}`;

/**
 * Upsert one Footbar session for a connection, match it to the athlete's scheduled session
 * (same team, overlapping ≥ half the shorter window, ±15 min), and publish
 * `wearable-session-imported` with the athlete's recent measurements for development.
 */
export async function importSession(
  tenantId: string,
  conn: Pick<Connection, "id" | "athleteId">,
  detail: FootbarSessionDetail,
  events: EventSource = schedulingEvents,
): Promise<{ id: string; created: boolean; match: SessionMatch }> {
  const orm = await getOrm();
  const metrics = toWearableMetrics(detail);
  const startsAt = new Date(detail.start_date);
  const endsAt = new Date(detail.stop_date);
  const { teamIds, sport } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const acc = await athleteAccess(em, conn.athleteId);
    return { teamIds: acc.teamIds, sport: acc.sports[0] ?? null };
  });
  let candidates: MatchableEventWire[] = [];
  if (teamIds.length) {
    try {
      candidates = await events(
        tenantId,
        new Date(startsAt.getTime() - HOUR),
        new Date(endsAt.getTime() + HOUR),
      );
    } catch {
      candidates = []; // scheduling unavailable: import as own training, re-matched on the next update
    }
  }
  const match = matchWearableSession(
    { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
    teamIds,
    candidates as never,
  );
  const now = new Date();
  const res = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const existing = await em.findOne(SessionRow, {
      connectionId: conn.id as never,
      externalId: String(detail.id),
    });
    const values = {
      title: detail.title ?? "Footbar session",
      activity: toActivity(detail.match_type),
      position: detail.position ?? null,
      startsAt,
      endsAt,
      metrics,
      match,
      matchEventId: (match.kind === "event" ? match.eventId : null) as never,
      matchTeamId: (match.kind === "event" ? match.teamId : null) as never,
      updatedAt: now,
    };
    let row: WearableSessionEntity;
    if (existing) {
      Object.assign(existing, values);
      row = existing;
    } else
      row = em.create(SessionRow, {
        id: newPublicId("wearableSession") as never,
        tenantId: tenantId as never,
        connectionId: conn.id as never,
        athleteId: conn.athleteId as never,
        provider: "footbar",
        externalId: String(detail.id),
        importedAt: now,
        ...values,
      });
    await em.flush();
    const recent = await em.find(
      SessionRow,
      { athleteId: conn.athleteId as never },
      { orderBy: { startsAt: "desc" }, limit: 10 },
    );
    return { row, created: !existing, recent };
  });
  await wearableSessionImported.publish({
    version: 1,
    dedupeKey: `wrs:${res.row.id}:${now.getTime()}`,
    tenantId,
    athleteId: conn.athleteId,
    wearableSessionId: res.row.id,
    provider: "footbar",
    sportKey: sport,
    activity: res.row.activity,
    matchedEventId: match.kind === "event" ? match.eventId : null,
    matchedTeamId: match.kind === "event" ? match.teamId : null,
    recent: res.recent.map((s) => suggestionInput(s.startsAt, s.metrics)),
    occurredAt: now.toISOString(),
  });
  return { id: res.row.id, created: res.created, match };
}

const suggestionInput = (at: Date, m: WearableMetrics): SuggestionInputV1 => ({
  startsAt: at.toISOString(),
  durationS: m.durationS,
  playingTimeS: m.playingTimeS,
  maxSprintSpeedMps: m.maxSprintSpeedMps,
  accelerationS: m.accelerationS,
  shotCount: m.shotCount,
  maxShotSpeedMps: m.maxShotSpeedMps,
});

// --- reads -------------------------------------------------------------------------------------------

export interface WearableSessionRowWire {
  id: string;
  athleteId: string;
  athleteName: string;
  title: string;
  activity: string;
  startsAt: string;
  endsAt: string;
  durationS: number;
  distanceM: number;
  hsrPlusM: number | null;
  sprintCount: number;
  maxSprintSpeedMps: number | null;
  shotCount: number;
  match: SessionMatchWire;
  /** "U10 Boys training", "vs Dubai Stars FC" or "Own training". */
  matchLabel: string;
  eptsStatus: "none" | "preparing" | "ready";
}

export async function names(tenantId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  try {
    const r = await people.athleteSummaries(
      { ids: [...new Set(ids)] },
      { authData: authAs({ tenantID: tenantId, name: "Wearables" }) },
    );
    return new Map(r.athletes.map((x) => [x.id, `${x.firstName} ${x.lastName}`.trim()]));
  } catch {
    return new Map();
  }
}

async function eptsStatuses(
  em: EntityManager,
  tenantUuid: string,
  ids: string[],
): Promise<Map<string, "preparing" | "ready">> {
  if (!ids.length) return new Map();
  const rows = await em.execute<{ id: string; status: string }[]>(
    `SELECT wearable_session_id::text AS id, status FROM epts_requests
      WHERE tenant_id = ?::uuid AND wearable_session_id = ANY(?::uuid[]) AND status IN ('queued','preparing','ready')`,
    [tenantUuid, pgArray(ids.map((i) => fromPublicId("wearableSession", i)))],
  );
  const out = new Map<string, "preparing" | "ready">();
  for (const r of rows) {
    const id = sessionIdOf(r.id);
    if (r.status === "ready" || !out.has(id))
      out.set(id, r.status === "ready" ? "ready" : "preparing");
  }
  return out;
}

const sessionIdOf = (uuid: string) => toPublicId("wearableSession", uuid);

const matchedEventIds = (sessions: WearableSessionEntity[]) =>
  sessions.flatMap((s) => (s.match.kind === "event" ? [s.match.eventId as string] : []));

function rowWire(
  s: WearableSessionEntity,
  name: string,
  epts: "none" | "preparing" | "ready",
  events: Map<string, MatchedEventInfo>,
): WearableSessionRowWire {
  return {
    id: s.id,
    athleteId: s.athleteId,
    athleteName: name,
    title: s.title,
    activity: s.activity,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    durationS: s.metrics.durationS,
    distanceM: s.metrics.distanceM,
    hsrPlusM: s.metrics.hsrPlusM,
    sprintCount: s.metrics.sprintCount,
    maxSprintSpeedMps: s.metrics.maxSprintSpeedMps,
    shotCount: s.metrics.shotCount,
    match: s.match as SessionMatchWire,
    matchLabel: matchLabelOf(s.match, events),
    eptsStatus: epts,
  };
}

export interface SessionsQuery {
  athleteId?: Query<string>;
  teamId?: Query<string>;
  from?: Query<string>;
  to?: Query<string>;
}

/** "athleteId or teamId is required", before a connection is used. */
export function prepareSessions(q: SessionsQuery): SessionsQuery {
  if (!q.athleteId && !q.teamId)
    throw coded.invalidArgument(
      "wearables_athleteid_or_teamid_is_required",
      "athleteId or teamId is required",
    );
  return q;
}

/** What `wearableSessionsHandler` reads inside the transaction. */
export interface SessionsRead {
  tenantId: string;
  sessions: WearableSessionEntity[];
  epts: Map<string, "preparing" | "ready">;
}

/** An athlete's or a team's imported sessions (newest first, at most 100): the transaction's part. */
export async function wearableSessionsHandler(
  { a, em }: ActionContext,
  q: SessionsQuery,
  _checked: SessionsQuery,
): Promise<SessionsRead> {
  let athleteIds: string[];
  if (q.athleteId) {
    fromPublicId("athlete", q.athleteId);
    await requireForAthlete(a, "wearables.view", await athleteAccess(em, q.athleteId));
    // The child's data is served only while the family consent stands (as video and AI reads).
    await requireFamilyConsent(a, q.athleteId);
    athleteIds = [q.athleteId];
  } else {
    fromPublicId("team", q.teamId!);
    const placements = await em.find(
      PlacementRow,
      { teamId: q.teamId as never, active: true },
      { filters: { scope: false } },
    );
    const path = placements[0]?.scopePath;
    if (!path || !allowedForTeam(a, "wearables.view", { id: q.teamId!, scopePath: path }))
      throw coded.notFound("wearables_team_not_found", "team not found");
    // A team's list leaves out a child whose family consent does not stand.
    const roster = placements.map((p) => p.athleteId);
    const allowed = await familyConsented(a.tenantID, roster, a);
    athleteIds = roster.filter((id) => allowed.has(id));
  }
  if (!athleteIds.length)
    return {
      tenantId: a.tenantID,
      sessions: [],
      epts: new Map<string, "preparing" | "ready">(),
    };
  const sessions = await em.find(
    SessionRow,
    {
      athleteId: { $in: athleteIds as never[] },
      ...(q.from ? { endsAt: { $gt: new Date(q.from) } } : {}),
      ...(q.to ? { startsAt: { $lt: new Date(q.to) } } : {}),
    },
    { orderBy: { startsAt: "desc" }, limit: 100 },
  );
  return {
    tenantId: a.tenantID,
    sessions,
    epts: await eptsStatuses(
      em,
      fromPublicId("tenant", a.tenantID),
      sessions.map((s) => s.id),
    ),
  };
}

/** After the transaction: the athletes' names and the matched sessions' titles. */
export async function finishWearableSessions(
  rows: SessionsRead,
): Promise<{ sessions: WearableSessionRowWire[] }> {
  const [n, events] = await Promise.all([
    names(
      rows.tenantId,
      rows.sessions.map((s) => s.athleteId),
    ),
    eventInfos(matchedEventIds(rows.sessions)),
  ]);
  return {
    sessions: rows.sessions.map((s) =>
      rowWire(s, n.get(s.athleteId) ?? "", rows.epts.get(s.id) ?? "none", events),
    ),
  };
}

export interface WearableSessionDetailWire extends WearableSessionRowWire {
  provider: string;
  externalId: string;
  position: string | null;
  metrics: WearableMetricsWire;
  importedAt: string;
  matchedEvent: MatchedEventInfo | null;
  epts: EptsTimelineWire | null;
  /** Eligible (a match / small-sided game) AND the viewer may pay for it. */
  canFetchEpts: boolean;
  eptsBlockedReason: string | null;
}

/** `fromPublicId` of the session id, before a connection is used. */
export function prepareWearableSessionId(req: { id: string }): string {
  fromPublicId("wearableSession", req.id);
  return req.id;
}

/** What `wearableSessionHandler` reads inside the transaction. */
export interface SessionRead {
  tenantId: string;
  s: WearableSessionEntity;
  canFetch: boolean;
  epts: EptsTimelineWire | null;
}

/** One session with its metrics and EPTS timeline (if fetched): the transaction's part. */
export async function wearableSessionHandler(
  { a, em }: ActionContext,
  _req: { id: string },
  id: string,
): Promise<SessionRead> {
  const s = await em.findOne(SessionRow, { id: id as never });
  if (!s) throw coded.notFound("wearables_session_not_found", "session not found");
  const acc = await athleteAccess(em, s.athleteId);
  await requireForAthlete(a, "wearables.view", acc);
  // The child's data is served only while the family consent stands (as video and AI reads).
  await requireFamilyConsent(a, s.athleteId);
  const canFetch = await allowedForAthlete(a, "wearables.epts.fetch", acc);
  return { tenantId: a.tenantID, s, canFetch, epts: await eptsView(em, s.id) };
}

/** After the transaction: names, the matched session's title and the EPTS wording. */
export async function finishWearableSession(read: SessionRead): Promise<WearableSessionDetailWire> {
  const out = { s: read.s, canFetch: read.canFetch, epts: read.epts };
  const [n, events] = await Promise.all([
    names(read.tenantId, [out.s.athleteId]),
    eventInfos(matchedEventIds([out.s])),
  ]);
  const status = out.epts ? (out.epts.status === "ready" ? "ready" : "preparing") : "none";
  const eligible = checkEptsEligible({ activity: out.s.activity as WearableActivity });
  const matched = out.s.match.kind === "event" ? (events.get(out.s.match.eventId) ?? null) : null;
  return {
    ...rowWire(out.s, n.get(out.s.athleteId) ?? "", status, events),
    provider: out.s.provider,
    externalId: out.s.externalId,
    position: out.s.position ?? null,
    metrics: { ...out.s.metrics, splits: [...out.s.metrics.splits] },
    importedAt: out.s.importedAt.toISOString(),
    matchedEvent: matched,
    epts: out.epts,
    canFetchEpts: eligible === null && out.canFetch,
    eptsBlockedReason:
      eligible ??
      (out.canFetch
        ? null
        : "Only the athlete's coach or an academy admin can fetch match timelines"),
  };
}

export interface TeamLoadWire {
  teamId: string;
  weeks: number;
  weekStarts: string[];
  rosterCount: number;
  connectedCount: number;
  rows: {
    athleteId: string;
    athleteName: string;
    connection: string | null;
    sessions: number;
    distanceM: number;
    hsrPlusM: number;
    sprints: number;
    maxSprintSpeedMps: number | null;
    weekly: {
      weekStart: string;
      sessions: number;
      distanceM: number;
      hsrPlusM: number;
      sprints: number;
      durationS: number;
      maxSprintSpeedMps: number | null;
    }[];
  }[];
}

/** What `prepareTeamLoad` works out before a connection is used: the week window. */
export interface TeamLoadWindow {
  teamId: string;
  w: number;
  now: Date;
  since: Date;
}

/** `fromPublicId` of the team id and the week window (`weeks` clamped to 1..26). */
export function prepareTeamLoad(req: { teamId: string; weeks?: Query<number> }): TeamLoadWindow {
  const { teamId, weeks } = req;
  fromPublicId("team", teamId);
  const w = Math.max(1, Math.min(weeks ?? 6, 26));
  const now = new Date();
  const since = new Date(weekStartUtc(now).getTime() - (w - 1) * 7 * 86_400_000);
  return { teamId, w, now, since };
}

/** What `teamLoadHandler` reads inside the transaction. */
export interface TeamLoadRead extends TeamLoadWindow {
  tenantId: string;
  /** Every athlete placed on the team. */
  rosterCount: number;
  /** The placed athletes whose family consent stands: the only ones whose data is read. */
  ids: string[];
  sessions: WearableSessionEntity[];
  conns: { athlete_id: string; status: string }[];
}

/** Weekly load per rostered athlete of a team (the coach's load report): the transaction's part. */
export async function teamLoadHandler(
  { a, em }: ActionContext,
  _req: { teamId: string; weeks?: Query<number> },
  window: TeamLoadWindow,
): Promise<TeamLoadRead> {
  const { teamId, since } = window;
  const placements = await em.find(
    PlacementRow,
    { teamId: teamId as never, active: true },
    { filters: { scope: false } },
  );
  const path = placements[0]?.scopePath;
  if (!path || !allowedForTeam(a, "wearables.view", { id: teamId, scopePath: path }))
    throw coded.notFound("wearables_team_not_found", "team not found");
  // The report leaves out a child whose family consent does not stand (no row, no data).
  const roster = placements.map((p) => p.athleteId);
  const allowed = await familyConsented(a.tenantID, roster, a);
  const ids = roster.filter((id) => allowed.has(id));
  const sessions = ids.length
    ? await em.find(SessionRow, {
        athleteId: { $in: ids as never[] },
        startsAt: { $gte: since },
      })
    : [];
  const conns = ids.length
    ? await em.execute<{ athlete_id: string; status: string }[]>(
        "SELECT athlete_id::text AS athlete_id, status FROM connections WHERE athlete_id = ANY(?::uuid[])",
        [pgArray(ids.map((i) => fromPublicId("athlete", i)))],
      )
    : [];
  return { ...window, tenantId: a.tenantID, rosterCount: roster.length, ids, sessions, conns };
}

/** After the transaction: the names, the weekly sums and the roster counts. */
export async function finishTeamLoad(data: TeamLoadRead): Promise<TeamLoadWire> {
  const { teamId, w, now } = data;
  const n = await names(data.tenantId, data.ids);
  const status = new Map<string, string>(
    data.conns.map((c) => [toPublicId("athlete", c.athlete_id) as string, c.status]),
  );
  const rows = data.ids.map((athleteId: string) => {
    const mine = data.sessions
      .filter((s) => s.athleteId === athleteId)
      .map((s) => ({ metrics: s.metrics, startsAt: s.startsAt.toISOString() }));
    const t = sumLoad(mine);
    return {
      athleteId,
      athleteName: n.get(athleteId) ?? "",
      connection: status.get(athleteId) ?? null,
      sessions: t.sessions,
      distanceM: t.distanceM,
      hsrPlusM: t.hsrPlusM,
      sprints: t.sprints,
      maxSprintSpeedMps: t.maxSprintSpeedMps,
      weekly: weeklyLoad(mine, now, w).map((x) => ({ ...x })),
    };
  });
  return {
    teamId,
    weeks: w,
    weekStarts:
      rows[0]?.weekly.map((x) => x.weekStart) ?? weeklyLoad([], now, w).map((x) => x.weekStart),
    rosterCount: data.rosterCount,
    connectedCount: rows.filter((r) => r.connection === "connected").length,
    rows,
  };
}

export interface EventLoadWire {
  eventId: string;
  rows: { athleteId: string; athleteName: string; session: WearableSessionRowWire | null }[];
}

/** `fromPublicId` of the event id, before a connection is used. */
export function prepareEventId(req: { eventId: string }): string {
  fromPublicId("event", req.eventId);
  return req.eventId;
}

/** What `eventLoadHandler` reads inside the transaction. */
export interface EventLoadRead {
  tenantId: string;
  eventId: string;
  rows: WearableSessionEntity[];
}

/** Every imported session matched to one scheduled session / match: the transaction's part. */
export async function eventLoadHandler(
  { a, em }: ActionContext,
  _req: { eventId: string },
  eventId: string,
): Promise<EventLoadRead> {
  const sessions = await em.find(SessionRow, { matchEventId: eventId as never });
  const teamId = sessions[0]?.matchTeamId;
  if (!teamId) return { tenantId: a.tenantID, eventId, rows: [] };
  const p = await em.findOne(
    PlacementRow,
    { teamId: teamId as never },
    { filters: { scope: false } },
  );
  if (!p || !allowedForTeam(a, "wearables.view", { id: teamId, scopePath: p.scopePath }))
    throw coded.notFound("wearables_session_not_found", "session not found");
  // A child whose family consent does not stand is left out.
  const allowed = await familyConsented(
    a.tenantID,
    sessions.map((x) => x.athleteId),
    a,
  );
  return {
    tenantId: a.tenantID,
    eventId,
    rows: sessions.filter((x) => allowed.has(x.athleteId)),
  };
}

/** After the transaction: names and the matched session's title. */
export async function finishEventLoad(read: EventLoadRead): Promise<EventLoadWire> {
  const { eventId, rows } = read;
  const [n, events] = await Promise.all([
    names(
      read.tenantId,
      rows.map((s) => s.athleteId),
    ),
    rows.length ? eventInfos([eventId]) : Promise.resolve(new Map<string, MatchedEventInfo>()),
  ]);
  return {
    eventId,
    rows: rows.map((s) => ({
      athleteId: s.athleteId,
      athleteName: n.get(s.athleteId) ?? "",
      session: rowWire(s, n.get(s.athleteId) ?? "", "none", events),
    })),
  };
}
