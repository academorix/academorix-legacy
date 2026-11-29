import {
  addDays,
  checkBooking,
  zonedWallToUtc,
  type CalendarBreak,
  type FacilityCheckContext,
  type Id,
  type ScheduleSlot,
  type SchedulingResource,
} from "@academorix/domain";
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { config, scheduling } from "~encore/clients";

import { coded, guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { blockOf, bookingOf, profileOf } from "../../facilities/actions/endpoints";
import {
  BlockRow,
  BookingRow,
  HireTermsRow,
  ProfileRow,
} from "../../../database/entities/entities";
import { HIRE_FLAG, isHireable } from "../functions/hire-shared";
import { getOrm } from "../../../database/orm";

/*
 * The public "free / not available" read of a space for hire (backlog row V18, ACA-1239). An academy's website shows
 * a visitor, for one space it put up for hire, which quarter hours of the next days are free and which are not, and
 * nothing more: never why a time is taken, by whom, or what for.
 *
 * `siteSpaceAvailability` is internal and has no caller: the website side passes the tenant it resolved from the
 * website host (never client input), the same contract as scheduling's `siteWeeklySlots`. The calendar comes from
 * scheduling's tenant-keyed `siteSpaceOccupancy`, which already leaves out titles, teams, coaches and people; this
 * service adds its own opening hours, blocks and live bookings and runs the same clash check a booking runs.
 *
 * A time is free only when all of these hold: the hire flag is on for the academy (fails closed), the space has hire
 * terms, the time lies inside the terms' booking window (from `leadMinHours` ahead to `leadMaxDays` ahead), the clash
 * check finds nothing that blocks a booking there, and the free stretch is at least the terms' shortest hire. Any
 * other space id (another academy's, one not for hire, one that never was) answers the same `not_found`.
 */

/** The step of the answer: hire terms run in quarter hours. */
export const CELL_MINUTES = 15;
/** The most days one read covers. */
export const SITE_AVAILABILITY_MAX_DAYS = 14;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface AvailabilityRun {
  /** ISO instants; runs follow each other without a gap. */
  start: string;
  end: string;
  free: boolean;
}

export interface SiteSpaceAvailabilityWire {
  spaceId: string;
  spaceName: string;
  spaceKind: string;
  /** The academy's zone: the website shows the runs in it. */
  timeZone: string;
  /** The first local day, `YYYY-MM-DD`. */
  from: string;
  days: number;
  /** From local midnight of `from` to local midnight `days` later. */
  runs: AvailabilityRun[];
  /** The shortest hire, minutes: a free run is never shorter. */
  minMinutes: number;
}

export interface AvailabilityTerms {
  minMinutes: number;
  leadMinHours: number;
  leadMaxDays: number;
}

/**
 * The free and not-available runs of one space over [start, end) (pure; exported for tests). Each quarter hour is free
 * when it lies in the booking window and the clash check finds no blocking issue for a booking of just that quarter
 * hour; adjacent quarters of the same answer join, and a free run shorter than the shortest hire becomes not
 * available (nobody can hire it).
 */
export function availabilityRuns(
  spaceId: Id<"resource">,
  start: string,
  end: string,
  terms: AvailabilityTerms,
  ctx: FacilityCheckContext,
  now: Date,
): AvailabilityRun[] {
  const step = CELL_MINUTES * MINUTE;
  const from = Date.parse(start);
  const to = Date.parse(end);
  const earliest = now.getTime() + terms.leadMinHours * HOUR;
  const latest = now.getTime() + terms.leadMaxDays * DAY;
  const check: FacilityCheckContext = { ...ctx, now, publicBooking: false };
  const runs: AvailabilityRun[] = [];
  for (let t = from; t < to; t += step) {
    const cellEnd = Math.min(t + step, to);
    const s = new Date(t).toISOString();
    const e = new Date(cellEnd).toISOString();
    const inWindow = t >= earliest && cellEnd <= latest;
    const free =
      inWindow &&
      !checkBooking(
        { resourceId: spaceId, start: s, end: e, headcount: 1, title: "Availability" },
        nearby(check, t, cellEnd),
      ).some((i) => i.severity === "block");
    const last = runs.at(-1);
    if (last && last.free === free) last.end = e;
    else runs.push({ start: s, end: e, free });
  }
  // A free stretch nobody can hire (shorter than the shortest hire) is not available.
  for (const r of runs)
    if (r.free && Date.parse(r.end) - Date.parse(r.start) < terms.minMinutes * MINUTE)
      r.free = false;
  const out: AvailabilityRun[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && last.free === r.free) last.end = r.end;
    else out.push({ ...r });
  }
  return out;
}

/** Only what overlaps the quarter hour reaches the clash check: a fortnight of sessions stays cheap. */
function nearby(ctx: FacilityCheckContext, from: number, to: number): FacilityCheckContext {
  const overlaps = (x: { start: string; end: string }) =>
    Date.parse(x.start) < to && Date.parse(x.end) > from;
  return {
    ...ctx,
    sessions: ctx.sessions.filter(overlaps),
    bookings: ctx.bookings.filter(overlaps),
    blocks: ctx.blocks.filter(overlaps),
  };
}

const notFound = () => coded.notFound("facilities_facility_not_found", "space not found");

/** Whether hiring out is on for this academy; a flag that cannot be read counts as off (fails closed). */
async function hireOnFor(tenantId: string): Promise<boolean> {
  return config
    .capabilityFlag(
      { key: HIRE_FLAG },
      { authData: authAs({ tenantID: tenantId, name: "Facilities" }) },
    )
    .then(
      (r) => r.on,
      () => false,
    );
}

/** Free / not available for one space for hire over `days` local days from `from`. */
export const siteSpaceAvailability = api(
  { expose: false, method: "POST", path: "/internal/facilities/hire/site-availability" },
  async (req: {
    tenantId: string;
    spaceId: string;
    /** The first local day, `YYYY-MM-DD`. */
    from: string;
    /** 1 to 14; 7 when left out. */
    days?: number;
  }): Promise<SiteSpaceAvailabilityWire> =>
    guard(async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.from) || Number.isNaN(Date.parse(`${req.from}T00:00Z`)))
        throw coded.invalidArgument("facilities_date_is_yyyy_mm_dd", "from is YYYY-MM-DD");
      const days = req.days ?? 7;
      if (!Number.isInteger(days) || days < 1 || days > SITE_AVAILABILITY_MAX_DAYS)
        throw coded.invalidArgument(
          "facilities_invalid_argument",
          `days is a whole number from 1 to ${SITE_AVAILABILITY_MAX_DAYS}`,
        );
      if (!tryFromPublicId("tenant", req.tenantId) || !tryFromPublicId("resource", req.spaceId))
        throw notFound();
      if (!(await hireOnFor(req.tenantId))) throw notFound();

      const orm = await getOrm();
      const terms = await withTenant(orm, { tenantID: req.tenantId }, (em) =>
        em.findOne(HireTermsRow, { resourceId: req.spaceId }),
      );
      if (!terms) throw notFound();

      // A first answer for the zone: the occupancy read names it, and the window is built from it.
      const probeFrom = new Date(Date.parse(`${req.from}T00:00:00Z`) - 2 * DAY);
      const probeTo = new Date(Date.parse(`${addDays(req.from, days)}T00:00:00Z`) + 2 * DAY);
      const occ = await scheduling.siteSpaceOccupancy({
        tenantId: req.tenantId,
        from: probeFrom.toISOString(),
        to: probeTo.toISOString(),
      });
      const space = occ.resources.find((r) => r.id === req.spaceId);
      if (!space || !isHireable(space as Pick<SchedulingResource, "kind">)) throw notFound();
      const tz = occ.timeZone;
      const start = zonedWallToUtc(`${req.from}T00:00`, tz);
      const end = zonedWallToUtc(`${addDays(req.from, days)}T00:00`, tz);

      const [profiles, blocks, bookings] = await withTenant(orm, { tenantID: req.tenantId }, (em) =>
        Promise.all([
          em.find(ProfileRow, {}),
          em.find(BlockRow, {
            removedAt: null,
            startsAt: { $lt: probeTo },
            endsAt: { $gt: probeFrom },
          }),
          em.find(BookingRow, {
            status: { $ne: "cancelled" },
            startsAt: { $lt: probeTo },
            endsAt: { $gt: probeFrom },
          }),
        ]),
      );

      const rosters: Record<string, Id<"athlete">[]> = {};
      const sessions: ScheduleSlot[] = occ.sessions.map((s, i) => {
        const teamId = `tea_site_${i}` as Id<"team">;
        rosters[teamId] = Array.from(
          { length: s.headcount },
          (_, n) => `ath_site_${i}_${n}` as Id<"athlete">,
        );
        return {
          id: `evt_site_${i}`,
          title: "",
          teamId,
          start: s.start,
          end: s.end,
          resourceIds: s.resourceIds as Id<"resource">[],
          coachStaffIds: [],
        };
      });
      const ctx: FacilityCheckContext = {
        resources: occ.resources.map((r): SchedulingResource => ({
          ...r,
          id: r.id as Id<"resource">,
          kind: r.kind as SchedulingResource["kind"],
          branchScopeId: r.branchScopeId as Id<"scope">,
          parentId: (r.parentId ?? null) as Id<"resource"> | null,
          staffId: null,
          sportKeys: r.sportKeys as SchedulingResource["sportKeys"],
        })),
        profiles: profiles.map(profileOf),
        blocks: blocks.map(blockOf),
        bookings: bookings.map(bookingOf),
        sessions,
        rosters,
        timeZone: tz,
        breaks: occ.closedDays.map(
          (d, i): CalendarBreak =>
            ({
              id: `brk_site_${i}`,
              kind: "closure",
              name: "",
              startsOn: d.startsOn,
              endsOn: d.endsOn,
              closed: true,
            }) as CalendarBreak,
        ),
      };

      return {
        spaceId: space.id,
        spaceName: space.name,
        spaceKind: space.kind,
        timeZone: tz,
        from: req.from,
        days,
        minMinutes: terms.minMinutes,
        runs: availabilityRuns(
          space.id as Id<"resource">,
          start.toISOString(),
          end.toISOString(),
          {
            minMinutes: terms.minMinutes,
            leadMinHours: terms.leadMinHours,
            leadMaxDays: terms.leadMaxDays,
          },
          ctx,
          new Date(),
        ),
      };
    }),
);
