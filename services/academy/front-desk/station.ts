import {
  matchesStationQuery,
  parseStationQuery,
  STATION_LOOKUP_LIMIT,
  stationLabel,
  stationLabelOfFullName,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { getOrm } from "./orm";
import {
  boardSessions,
  performDeskCheckIn,
  safetyRosters,
  sessionRow,
  stagesFor,
} from "./reception";
import { canCheckInAt } from "./shared";
import type { StationBoardWire, StationCheckInWire, StationMatchWire } from "./wire";

/*
 * The check-in station's own endpoints (review H3, M2). The station is a screen families stand in
 * front of, so it never reads the reception desk's board or search: those carry names, photos,
 * pickup people, guardians and balances. Here:
 *
 *   - the tenant and the scope come from the session (`tenantCaller`, the caller's grants, and
 *     their active scope when one is set); there are no tenant or scope parameters;
 *   - only today's sessions, and only the children expected at them;
 *   - the board is counts plus `{ athleteId, state }`; the search answers a short label
 *     ("Sam K.") for an exact first name + last initial, and nothing else about the child.
 */

const STATION_PERMISSION = "reception.use" as const;

/** Today's sessions for the station: counts and ids with a state, nothing that names a child. */
export const stationBoard = api(
  { expose: true, auth: true, method: "GET", path: "/front-desk/station/board" },
  async (): Promise<StationBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, STATION_PERMISSION, null);
      const { day, mine } = await boardSessions(a, undefined, undefined, true);
      const rosters = await safetyRosters(mine.map((s) => s.event.id));
      const orm = await getOrm();
      const now = new Date();
      const rows = await withTenant(orm, a, async (em) => {
        const stages = await stagesFor(
          em,
          mine.map((s) => s.event.id),
        );
        return mine.map((s) => sessionRow(a, s, stages, now, rosters.get(s.event.id)));
      });
      const sessions = rows.map((r) => ({
        eventId: r.eventId,
        title: r.title,
        teamName: r.teamName,
        startsAt: r.startsAt,
        endsAt: r.endsAt,
        phase: r.phase,
        cancelled: r.cancelled,
        counts: r.counts,
        athletes: r.cancelled
          ? []
          : r.arrivals.map((x) => ({ athleteId: x.athleteId, state: x.state })),
        canCheckIn: r.canCheckIn,
      }));
      return { date: day.date, sessions, can: { checkIn: sessions.some((s) => s.canCheckIn) } };
    }),
);

/**
 * Find a child expected today by first name + last initial ("Sam K"). Exact first name, no
 * prefix search; an unparseable query finds nobody; at most STATION_LOOKUP_LIMIT answers.
 */
export const stationLookup = api(
  { expose: true, auth: true, method: "GET", path: "/front-desk/station/lookup" },
  async (q: { q: Query<"q"> }): Promise<{ matches: StationMatchWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, STATION_PERMISSION, null);
      const parsed = parseStationQuery(q.q ?? "");
      if (!parsed) return { matches: [] };
      const { mine } = await boardSessions(a, undefined, undefined, true);
      const live = mine.filter((s) => s.event.status !== "cancelled");
      const hits = live.flatMap((s) =>
        s.roster.filter((r) => matchesStationQuery(r, parsed)).map((r) => ({ s, r })),
      );
      if (!hits.length) return { matches: [] };
      const orm = await getOrm();
      const now = new Date();
      const matches = await withTenant(orm, a, async (em) => {
        const stages = await stagesFor(
          em,
          hits.map((h) => h.s.event.id),
        );
        return hits.slice(0, STATION_LOOKUP_LIMIT).map((h): StationMatchWire => {
          const state =
            sessionRow(a, h.s, stages, now).arrivals.find((x) => x.athleteId === h.r.athleteId)
              ?.state ?? "expected";
          return {
            athleteId: h.r.athleteId,
            label: stationLabel(h.r),
            eventId: h.s.event.id,
            sessionTitle: h.s.event.title,
            state,
            canCheckIn: canCheckInAt(a, h.s.scopePath),
          };
        });
      });
      return { matches };
    }),
);

/**
 * Check one child in at the station ("Checked in" only). The same rules and writes as the desk's
 * check-in (`performDeskCheckIn`: scope, roster, require-code, safety's timeline), but the answer
 * is a short label and the session's counts, not the session's roster.
 */
export const stationCheckIn = api(
  { expose: true, auth: true, method: "POST", path: "/front-desk/station/check-in" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    athleteId: string;
  }): Promise<StationCheckInWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, STATION_PERMISSION, null);
      if (!req.athleteId)
        throw coded.invalidArgument("front_desk_choose_who_s_here", "choose who's here");
      const row = await performDeskCheckIn(a, {
        idempotencyKey: req.idempotencyKey,
        eventId: req.eventId,
        athleteIds: [req.athleteId],
        stage: "checked_in",
      });
      const who = row.arrivals.find((x) => x.athleteId === req.athleteId);
      return {
        label: who ? stationLabelOfFullName(who.name) : "",
        eventId: row.eventId,
        counts: row.counts,
      };
    }),
);
