import {
  matchesStationQuery,
  parseStationQuery,
  STATION_LOOKUP_LIMIT,
  stationLabel,
  stationLabelOfFullName,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { hit, rateLimitNow, type RateLimitRule } from "#lib/rate-limit";
import { stationLookups } from "../services/station-cache.service";
import { getOrm } from "../../../database/orm";
import {
  boardSessions,
  performDeskCheckIn,
  safetyRosters,
  sessionRow,
  stagesFor,
} from "../../front_desk/actions/reception.action";
import { canCheckInAt } from "../functions/shared.function";
import type {
  StationBoardWire,
  StationCheckInWire,
  StationMatchWire,
} from "../../front_desk/functions/wire.function";
import { gate } from "../../front_desk/functions/gate.function";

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

/** A signed-in session may search this often: enough for a queue, too slow to walk the academy. */
export const STATION_LOOKUP_RULE: RateLimitRule = {
  bucket: "station-lookup",
  max: 30,
  windowMs: 60_000,
};
/**
 * And an hourly ceiling, so a patient script can't walk the academy a few names a minute. 600 an
 * hour keeps a busy arrival hour (250 children plus typos) working; the real bound on enumeration
 * is the exact first name + initial, and 30 a minute (review S7).
 */
export const STATION_LOOKUP_HOURLY_RULE: RateLimitRule = {
  bucket: "station-lookup-hour",
  max: 600,
  windowMs: 3_600_000,
};
export const stationLookupRules = [STATION_LOOKUP_RULE, STATION_LOOKUP_HOURLY_RULE] as const;

/**
 * How a child was found at the station, and what that records. A scanned card (`code`) or a member
 * of staff (`staff`, the PIN was entered) checks the child in; a name search (`name`) only records
 * that they arrived, because anyone can type "Sam K". This is the ONE place the owner can change
 * that choice.
 */
export type StationCheckInMethod = "code" | "name" | "staff";
export const STATION_CHECK_IN_STAGE: Record<StationCheckInMethod, "arrived" | "checked_in"> = {
  code: "checked_in",
  staff: "checked_in",
  name: "arrived",
};
const methodOf = (m: string): StationCheckInMethod => (m === "code" || m === "staff" ? m : "name");

/** Today's sessions for the station: counts and ids with a state, nothing that names a child. */
export const stationBoard = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/front-desk/station/board",
  },
  async (): Promise<StationBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/station/lookup",
    tags: ["safety-always"],
  },
  // POST, so the typed text travels in the body and never in a URL that request logs keep.
  async (q: { q: string }): Promise<{ matches: StationMatchWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, STATION_PERMISSION, null);
      // Both windows are counted, and the endpoint refuses while the counter is down (fail closed).
      const who = `${a.tenantID}:${a.sessionRef ?? a.userID}`;
      for (const rule of stationLookupRules)
        await hit(stationLookups, rule, who, rateLimitNow(), true);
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
 * Record one child at the station: "Checked in" for a scanned card or a staff PIN, "Arrived" for a
 * name search (`STATION_CHECK_IN_STAGE`). The same rules and writes as the desk's
 * check-in (`performDeskCheckIn`: scope, roster, require-code, safety's timeline), but the answer
 * is a short label and the session's counts, not the session's roster.
 */
export const stationCheckIn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/station/check-in",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    athleteId: string;
    /** How the child was found: "code" (scanned), "name" (searched) or "staff" (PIN entered). */
    method: string;
  }): Promise<StationCheckInWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, STATION_PERMISSION, null);
      if (!req.athleteId)
        throw coded.invalidArgument("front_desk_choose_who_s_here", "choose who's here");
      // Only one of today's sessions the board shows this caller (not any session by id).
      const { mine } = await boardSessions(a, undefined, undefined, true);
      if (!mine.some((s) => s.event.id === req.eventId))
        throw coded.notFound("front_desk_session_not_found", "session not found");
      const row = await performDeskCheckIn(a, {
        idempotencyKey: req.idempotencyKey,
        eventId: req.eventId,
        athleteIds: [req.athleteId],
        stage: STATION_CHECK_IN_STAGE[methodOf(req.method)],
        source: "station",
      });
      const who = row.arrivals.find((x) => x.athleteId === req.athleteId);
      return {
        label: who ? stationLabelOfFullName(who.name) : "",
        eventId: row.eventId,
        counts: row.counts,
        state: who?.state ?? "",
      };
    }),
);
