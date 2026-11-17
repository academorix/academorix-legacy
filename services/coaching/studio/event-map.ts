// Academorix file contract:
// Purpose: event map, part of this unit.
// Boundary: what event-map declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  checkMapEvent,
  heatGrid,
  sessionTrend,
  sport,
  zoneStats,
  type EventMapConfig,
  type MapEvent,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { people } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { MapEventRow, type MapEventEntity } from "./src/modules/boards/models/entities.model";
import { getOrm } from "./orm";
import {
  canEditTeam,
  isStaff,
  requireStaff,
  teamOr404,
} from "./src/modules/boards/services/shared.service";

/*
 * Shot & event maps (row 12.24): storage and API for two-tap tagging. The model, zones and
 * aggregations are `@academorix/domain`'s (`sport(key).studio.eventMap`); this file only stores,
 * guards and aggregates.
 *
 *   tag / void (undo)   `studio.team.edit` on the athlete's team (its coaches, owner / admin)
 *   read a team map     `studio.use` on the team node (coaches, console staff)
 *   read an athlete     staff with `studio.use` on the row's team, or the athlete / a guardian
 *
 * Performance data of a minor: never marketing; nothing deleted — undo sets `voided_at`.
 */

const HEAT_COLS = 12;
const HEAT_ROWS = 8;

export interface MapEventWire {
  id: string;
  athleteId: string;
  sessionId: string;
  teamId: string;
  kind: string;
  from: { x: number; y: number };
  target: string | null;
  result: string;
  t: number;
  period: number | null;
  voided: boolean;
}

export interface EventMapTallyWire {
  attempts: number;
  successes: number;
  pct: number | null;
}

export interface EventMapWire {
  sportKey: string;
  events: MapEventWire[];
  zones: (EventMapTallyWire & { zone: string })[];
  trend: (EventMapTallyWire & { sessionId: string })[];
  /** Attempt counts, row-major, `heatCols` × `heatRows` (row 0 at the target end). */
  heat: number[];
  heatCols: number;
  heatRows: number;
}

const wire = (r: MapEventEntity): MapEventWire => ({
  id: r.id,
  athleteId: r.athleteId,
  sessionId: r.sessionId,
  teamId: r.teamId,
  kind: r.kind,
  from: r.fromPoint,
  target: r.target ?? null,
  result: r.result,
  t: r.tMs,
  period: r.period ?? null,
  voided: !!r.voidedAt,
});

const asMapEvent = (r: MapEventEntity): MapEvent => ({
  id: r.id,
  athleteId: r.athleteId as never,
  sessionId: r.sessionId as never,
  kind: r.kind,
  from: r.fromPoint,
  target: r.target ?? null,
  result: r.result as MapEvent["result"],
  t: r.tMs,
  period: r.period ?? null,
});

const configOf = (sportKey: string): EventMapConfig | undefined => sport(sportKey).studio.eventMap;

/** One map per sport: the live (non-voided) events and their zone / trend / heat aggregations. */
export function buildMaps(rows: readonly MapEventEntity[]): EventMapWire[] {
  const bySport = new Map<string, MapEventEntity[]>();
  for (const r of rows) bySport.set(r.sportKey, [...(bySport.get(r.sportKey) ?? []), r]);
  return [...bySport].flatMap(([sportKey, list]) => {
    const config = configOf(sportKey);
    if (!config) return [];
    const live = list.filter((r) => !r.voidedAt).map(asMapEvent);
    return [
      {
        sportKey,
        events: list.map(wire),
        zones: zoneStats(config, live),
        trend: sessionTrend(live),
        heat: heatGrid(live, HEAT_COLS, HEAT_ROWS),
        heatCols: HEAT_COLS,
        heatRows: HEAT_ROWS,
      },
    ];
  });
}

/** The athlete's own record and the guardian's children (people's relationships feed). */
async function family(): Promise<Set<string>> {
  try {
    const r = await people.relationships();
    return new Set([...r.childIds, ...(r.athleteId ? [r.athleteId] : [])]);
  } catch {
    return new Set(); // fail closed: no relationships, no family access
  }
}

interface TagRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  /** The training session (`evt_…`) or fixture (`fxt_…`). */
  sessionId: string;
  athleteId: string;
  kind: string;
  from: { x: number; y: number };
  target: string | null;
  result: "success" | "fail";
  /** Milliseconds from the session start. */
  t: number;
  period: number | null;
}

/** Tag one event (the second tap of two-tap tagging). */
export const tagMapEvent = api(
  { expose: true, auth: true, method: "POST", path: "/studio/map-events" },
  async (req: TagRequest): Promise<MapEventWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      if (!tryFromPublicId("event", req.sessionId) && !tryFromPublicId("fixture", req.sessionId))
        throw coded.invalidArgument("studio_unknown_session", "unknown session");
      if (!tryFromPublicId("athlete", req.athleteId))
        throw coded.invalidArgument("studio_unknown_athlete", "unknown athlete");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "tagMapEvent",
          key: req.idempotencyKey,
        },
        async () => {
          const t = await teamOr404(a, req.teamId);
          if (!canEditTeam(a, t))
            throw coded.permissionDenied(
              "studio_you_cannot_tag_for_this_team",
              "you can't tag for this team",
            );
          const config = configOf(t.sportKey);
          if (!config)
            throw coded.failedPrecondition(
              "studio_this_sport_has_no_event_map",
              "this sport has no event map",
            );
          if (!t.roster.some((r) => r.athleteId === req.athleteId))
            throw coded.invalidArgument(
              "studio_athlete_is_not_on_this_team",
              "the athlete isn't on this team",
            );
          const id = newPublicId("mapEvent");
          const problem = checkMapEvent(config, {
            id,
            athleteId: req.athleteId as never,
            sessionId: req.sessionId as never,
            kind: req.kind,
            from: req.from,
            target: req.target,
            result: req.result,
            t: req.t,
            period: req.period,
          });
          if (problem) throw coded.invalidArgument("studio_event_map_invalid_input", problem);
          const orm = await getOrm();
          const row = await withTenant(orm, a, async (em) => {
            const created = em.create(MapEventRow, {
              id,
              tenantId: a.tenantID as never,
              teamId: t.id,
              scopePath: t.scopePath,
              sportKey: t.sportKey,
              sessionId: req.sessionId,
              athleteId: req.athleteId as never,
              kind: req.kind,
              fromPoint: { x: req.from.x, y: req.from.y },
              target: req.target,
              result: req.result,
              tMs: req.t,
              period: req.period,
              taggedBy: a.userID as never,
              createdAt: new Date(),
              voidedAt: null,
            });
            await em.flush();
            return created;
          });
          return wire(row);
        },
      );
    }),
);

/**
 * Void or restore a tagged event — the server side of undo / redo in the Studio operation
 * layer. Idempotent: setting the state it already has is a no-op.
 */
export const voidMapEvent = api(
  { expose: true, auth: true, method: "PUT", path: "/studio/map-events/:id/void" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    voided: boolean;
  }): Promise<MapEventWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      if (!tryFromPublicId("mapEvent", req.id))
        throw coded.notFound("studio_event_not_found", "event not found");
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const r = await em.findOne(MapEventRow, { id: req.id as never });
        if (!r || !can(a, "studio.use", r.scopePath))
          throw coded.notFound("studio_event_not_found", "event not found");
        if (!canEditTeam(a, { id: r.teamId, scopePath: r.scopePath }))
          throw coded.permissionDenied(
            "studio_you_cannot_change_this_team_s",
            "you can't change this team's events",
          );
        if (!!r.voidedAt !== req.voided) {
          r.voidedAt = req.voided ? new Date() : null;
          await em.flush();
        }
        return wire(r);
      });
    }),
);

/** A team's map (optionally one session) — coaches and console staff. */
export const teamEventMap = api(
  { expose: true, auth: true, method: "GET", path: "/studio/teams/:teamId/event-map" },
  async (q: {
    teamId: string;
    sessionId?: Query<"sessionId">;
  }): Promise<{ maps: EventMapWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const t = await teamOr404(a, q.teamId);
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(
          MapEventRow,
          { teamId: t.id, ...(q.sessionId ? { sessionId: q.sessionId } : {}) },
          { orderBy: { createdAt: "asc" }, limit: 5000 },
        ),
      );
      return { maps: buildMaps(rows) };
    }),
);

/** Whether the caller may read this athlete's map rows: staff on the row's team, or family. */
export function readableRows(
  a: AuthData,
  rows: readonly MapEventEntity[],
  isFamily: boolean,
): MapEventEntity[] {
  if (isFamily) return [...rows];
  return isStaff(a) ? rows.filter((r) => can(a, "studio.use", r.scopePath)) : [];
}

/** One athlete's maps across their teams — their coaches, console staff, the athlete, guardians. */
export const athleteEventMap = api(
  { expose: true, auth: true, method: "GET", path: "/studio/athletes/:athleteId/event-map" },
  async (q: { athleteId: string }): Promise<{ maps: EventMapWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("athlete", q.athleteId))
        throw coded.notFound("studio_athlete_not_found", "athlete not found");
      const isFamily = (await family()).has(q.athleteId);
      if (!isFamily && !isStaff(a))
        throw coded.notFound("studio_athlete_not_found", "athlete not found");
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(
          MapEventRow,
          { athleteId: q.athleteId as never },
          { orderBy: { createdAt: "asc" }, limit: 5000 },
        ),
      );
      const visible = readableRows(a, rows, isFamily);
      if (!visible.length && rows.length)
        throw coded.notFound("studio_athlete_not_found", "athlete not found");
      // No tags yet: only an athlete of this academy answers (an empty list); another
      // academy's id is not_found, like every other cross-tenant read.
      if (!rows.length && !isFamily) {
        const { athletes } = await people.athleteSummaries({ ids: [q.athleteId] });
        if (!athletes.length) throw coded.notFound("studio_athlete_not_found", "athlete not found");
      }
      // Family never sees voided (undone) tags.
      return { maps: buildMaps(isFamily ? visible.filter((r) => !r.voidedAt) : visible) };
    }),
);
