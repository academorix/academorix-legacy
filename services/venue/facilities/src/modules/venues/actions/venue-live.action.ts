import type { Id, SchedulingResource } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { attendance, scheduling } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { blockOf, bookingOf } from "../../facilities/actions/endpoints.action";
import { BlockRow, BookingRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  allCounted,
  computeVenueLive,
  type VenueLiveSpaceWire,
  type VenueLiveTotals,
} from "../functions/venue-live-state.function";
import { createNameCache } from "../functions/team-names-cache.function";
import {
  publishedModelOf,
  venueOr404,
  type Resource,
} from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Venue in 3D, the live page (L1 to L3; VENUE-3D-REQUIREMENTS S1): what is on each drawn space of a venue at
 * a moment, read from scheduling's calendar and this service's bookings and blocks. `facilities.view` at the
 * venue's scope; tenant and scope come from the session; a venue the caller cannot see is `not_found`.
 * Counts only: no field of the answer is a person (a hire reads "Hired", whoever hires). A line is a team's
 * name or a fixed word, never a session's or a hold's free-text title (L2).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How far ahead the Details tab looks for what is coming. */
const AHEAD = 18 * HOUR;

export type { VenueLiveSpaceWire, VenueLiveTotals };

export interface VenueLiveWire {
  venueId: string;
  /** The moment this state is true for (ISO 8601). */
  at: string;
  /** By the model's space id. A space not listed (or with no schedule link) is free. */
  spaces: Record<string, VenueLiveSpaceWire>;
  /** Model space ids whose floodlights are on. */
  lightsOn: string[];
  totals: VenueLiveTotals;
  /** True when "in" counts come from attendance check-ins; false until that read exists (expected only). */
  checkInsCounted: boolean;
  /** The branch's time zone, to show the moments in its clock. */
  timeZone: string;
  /** When the server computed this (for "Updated 17:02"). */
  updatedAt: string;
}

/** Names kept for a minute per academy, so an open page's 5 s poll does not read whole rosters from scheduling each time. */
const teamNames = createNameCache();
/** Kept in place of a name for an id scheduling did not return (a name is never empty, so this cannot be one). */
const NO_TEAM = "";

/**
 * Team / group names for the sessions' teams, from scheduling (already this service's dependency). Names only:
 * the roster that comes with them is dropped here, and a name is kept for a minute (a rename shows within it).
 * Failing to read them is not an error: lines read "Session".
 */
async function teamNamesOf(
  tenantId: string,
  teamIds: readonly string[],
): Promise<Record<string, string>> {
  const ids = [...new Set(teamIds)];
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const known = teamNames.get(tenantId, id);
    if (known === undefined) missing.push(id);
    else if (known !== NO_TEAM) out[id] = known; // NO_TEAM: scheduling had no active team by that id a moment ago
  }
  if (!missing.length) return out;
  try {
    const { teams } = await scheduling.teamsInfo({ teamIds: missing });
    const answered = new Set<string>();
    for (const t of teams) {
      answered.add(t.id);
      out[t.id] = t.name;
      teamNames.set(tenantId, t.id, t.name);
    }
    // an id scheduling did not return (inactive, removed) is remembered too, so it is not asked for on every poll
    for (const id of missing) if (!answered.has(id)) teamNames.set(tenantId, id, NO_TEAM);
  } catch {
    // names are a nicety: the lines read "Session"
  }
  return out;
}

/**
 * How many athletes are observed in at each of these sessions (L1), from attendance: counts only. Null when attendance
 * cannot answer: the page then says "expected" and not "in" (`checkInsCounted: false`), never a wrong zero. A session
 * attendance leaves out of the answer is unknown too (no observed mark yet, or the caller lacks `attendance.view`).
 */
async function checkedInOf(sessionIds: readonly string[]): Promise<Record<string, number> | null> {
  const ids = [...new Set(sessionIds)];
  if (!ids.length) return {};
  try {
    return (await attendance.checkedInCountsFor({ eventIds: ids })).counts;
  } catch {
    return null;
  }
}

/** `at` is an ISO 8601 moment; absent means now. */
function momentOf(at: string | undefined): number {
  if (at == null || at === "" || at === "now") return Date.now();
  const ms = Date.parse(at);
  if (!Number.isFinite(ms))
    throw coded.invalidArgument("facilities_venue_live_at_is_iso", "at is an ISO 8601 time");
  return ms;
}

export const venueLive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/venues/:venueId/live",
  },
  async (req: { venueId: string; at?: Query<string> }): Promise<VenueLiveWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      const at = momentOf(req.at);
      const occ = await scheduling.occupancy({
        from: new Date(at - HOUR).toISOString(),
        to: new Date(at + AHEAD).toISOString(),
      });
      const resources: Resource[] = occ.resources.map((r) => ({
        ...r,
        id: r.id as Id<"resource">,
        kind: r.kind as SchedulingResource["kind"],
        branchScopeId: r.branchScopeId as Id<"scope">,
        parentId: (r.parentId ?? null) as Id<"resource"> | null,
        staffId: (r.staffId ?? null) as Id<"staff"> | null,
        sportKeys: r.sportKeys as SchedulingResource["sportKeys"],
      }));
      const venue = venueOr404(resources, a, req.venueId);
      const orm = await getOrm();
      const { model, bookings, blocks } = await withTenant(orm, a, async (em) => ({
        model: await publishedModelOf(em, venue.id),
        bookings: (
          await em.find(BookingRow, {
            status: { $ne: "cancelled" },
            startsAt: { $lt: new Date(at + AHEAD) },
            endsAt: { $gt: new Date(at - HOUR) },
          })
        ).map(bookingOf),
        blocks: (
          await em.find(BlockRow, {
            removedAt: null,
            startsAt: { $lt: new Date(at + AHEAD) },
            endsAt: { $gt: new Date(at - HOUR) },
          })
        ).map(blockOf),
      }));
      const base = {
        venueId: venue.id,
        at: new Date(at).toISOString(),
        // false until attendance has answered for the sessions running now (set below)
        checkInsCounted: false,
        timeZone: occ.timeZone,
        updatedAt: new Date().toISOString(),
      };
      // A venue with no published shape has nothing to light: every space is free.
      if (!model)
        return {
          ...base,
          spaces: {},
          lightsOn: [],
          totals: { sessions: 0, hires: 0, clashes: 0, expected: 0, in: 0 },
        };

      const rosterSizes: Record<string, number> = {};
      for (const s of occ.sessions) rosterSizes[s.teamId] = s.rosterSize;
      // Check-ins matter for the sessions on now only; counts per session, never an athlete (L1).
      const running = occ.sessions.filter(
        (x) => Date.parse(x.start) <= at && at < Date.parse(x.end),
      );
      const checkedIn = await checkedInOf(running.map((x) => x.id));
      const live = computeVenueLive({
        at,
        model,
        resources,
        teamNames: await teamNamesOf(
          a.tenantID,
          occ.sessions.map((s) => s.teamId),
        ),
        sessions: occ.sessions.map((s) => ({
          id: s.id,
          teamId: s.teamId,
          start: s.start,
          end: s.end,
          resourceIds: s.resourceIds,
          status: s.status,
        })),
        rosterSizes,
        bookings,
        blocks,
        timeZone: occ.timeZone,
        ...(checkedIn ? { checkedIn } : {}),
      });
      // "in" is claimed only when attendance knows every running session: a missing one is unknown, never zero (V3)
      return {
        ...base,
        checkInsCounted: allCounted(
          running.map((x) => x.id),
          checkedIn,
        ),
        ...live,
      };
    }),
);
