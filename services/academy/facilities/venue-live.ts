import type { Id, SchedulingResource } from "@academorix/domain";
import { scheduling } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import type { ActionContext } from "../../lib/kit/action";
import { blockOf, bookingOf } from "./context";
import { BlockRow, BookingRow } from "./entities";
import {
  computeVenueLive,
  type VenueLiveSpaceWire,
  type VenueLiveTotals,
} from "./venue-live-state";
import { publishedModelOf, venueOr404, type Resource } from "./venues";

/*
 * Venue in 3D, the live page (L1 to L3; VENUE-3D-REQUIREMENTS S1): what is on each drawn space of a venue at
 * a moment, read from scheduling's calendar and this service's bookings and blocks. `facilities.view` at the
 * venue's scope; tenant and scope come from the session; a venue the caller cannot see is `not_found`.
 * Counts only: no field of the answer is a person (a hire reads "Hired", whoever hires).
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

/** `at` is an ISO 8601 moment; absent means now. */
function momentOf(at: string | undefined): number {
  if (at == null || at === "" || at === "now") return Date.now();
  const ms = Date.parse(at);
  if (!Number.isFinite(ms))
    throw coded.invalidArgument("facilities_venue_live_at_is_iso", "at is an ISO 8601 time");
  return ms;
}

/**
 * Step 1 of `venueLive` (the generated wrapper awaits it before it uses a connection): the moment,
 * scheduling's calendar around it, and the venue, `not_found` when the caller cannot see it.
 */
export async function prepareVenueLive(a: AuthData, req: { venueId: string; at?: string }) {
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
  return { at, occ, resources, venue };
}

/** Body of `venueLive`: what is on each drawn space of a venue at a moment. */
export async function venueLiveHandler(
  { em }: ActionContext,
  _req: { venueId: string; at?: string },
  { at, occ, resources, venue }: Awaited<ReturnType<typeof prepareVenueLive>>,
): Promise<VenueLiveWire> {
  const model = await publishedModelOf(em, venue.id);
  const bookings = (
    await em.find(BookingRow, {
      status: { $ne: "cancelled" },
      startsAt: { $lt: new Date(at + AHEAD) },
      endsAt: { $gt: new Date(at - HOUR) },
    })
  ).map(bookingOf);
  const blocks = (
    await em.find(BlockRow, {
      removedAt: null,
      startsAt: { $lt: new Date(at + AHEAD) },
      endsAt: { $gt: new Date(at - HOUR) },
    })
  ).map(blockOf);
  const base = {
    venueId: venue.id,
    at: new Date(at).toISOString(),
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
  const live = computeVenueLive({
    at,
    model,
    resources,
    sessions: occ.sessions.map((s) => ({
      id: s.id,
      title: s.title,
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
    // No attendance read gives checked-in counts per session yet (open item): "in" stays 0.
  });
  return { ...base, ...live };
}
