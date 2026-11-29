import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { EventRow, ResourceRow, RosterRow } from "../../../database/entities/entities";
import { loadCalendar, resourceOf } from "../../scheduling/services/model";
import { getOrm } from "../../../database/orm";

/*
 * What a public "free / not available" view of a space needs from the calendar (backlog row V18, ACA-1239), read
 * for an academy by its id: facilities passes the tenant that its own caller resolved from the website host (never
 * client input), the same contract as `siteWeeklySlots`. No caller, so nothing here is scoped to a member.
 *
 * The answer is the shape facilities' clash check reads (`occupancy`), with everything a visitor must never learn
 * taken out: no session title, team, coach, booking or person. A session is its time, the spaces it uses and how
 * many it brings (shared-capacity maths); a closed day is its dates. Coach calendars are not spaces and stay out.
 */

/** The widest window one read may cover (facilities asks for two weeks plus a day each side). */
export const SITE_SPACE_MAX_DAYS = 32;

export interface SiteSpaceResource {
  id: string;
  kind: string;
  name: string;
  branchScopeId: string;
  parentId: string | null;
  capacity: number | null;
  shared: boolean;
  sportKeys: string[];
  order: number;
}

export interface SiteSpaceSession {
  /** ISO instants. */
  start: string;
  end: string;
  resourceIds: string[];
  /** How many the session brings onto a shared space (its team's roster size), never who. */
  headcount: number;
}

export interface SiteSpaceOccupancy {
  timeZone: string;
  resources: SiteSpaceResource[];
  sessions: SiteSpaceSession[];
  /** Days the academy is closed, local `YYYY-MM-DD`, inclusive. */
  closedDays: { startsOn: string; endsOn: string }[];
}

const DAY = 86_400_000;

/** The checked window, or invalid_argument (pure; exported for tests). */
export function siteSpaceWindow(from: string, to: string): { from: Date; to: Date } {
  const f = new Date(from);
  const t = new Date(to);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || !(f < t))
    throw coded.invalidArgument(
      "scheduling_invalid_argument",
      "from and to are instants, from before to",
    );
  if (t.getTime() - f.getTime() > SITE_SPACE_MAX_DAYS * DAY)
    throw coded.invalidArgument(
      "scheduling_invalid_argument",
      `a window covers at most ${SITE_SPACE_MAX_DAYS} days`,
    );
  return { from: f, to: t };
}

/** The spaces and their busy times around [from, to) for one academy, with nothing that names anyone. */
export const siteSpaceOccupancy = api(
  { expose: false, method: "POST", path: "/internal/scheduling/site-space-occupancy" },
  async (req: { tenantId: string; from: string; to: string }): Promise<SiteSpaceOccupancy> =>
    guard(async () => {
      if (!tryFromPublicId("tenant", req.tenantId))
        throw coded.notFound("scheduling_resource_not_found", "space not found");
      const w = siteSpaceWindow(req.from, req.to);
      const orm = await getOrm();
      const { resources, sessions } = await withTenant(
        orm,
        { tenantID: req.tenantId },
        async (em) => {
          const res = (
            await em.find(ResourceRow, { archivedAt: null }, { orderBy: { sortOrder: "asc" } })
          ).filter((r) => r.kind !== "coach");
          const events = await em.find(EventRow, {
            status: { $ne: "cancelled" },
            startsAt: { $lt: w.to },
            endsAt: { $gt: w.from },
          });
          const counts = new Map<string, number>();
          const teamIds = [...new Set(events.map((e) => e.teamId))];
          if (teamIds.length)
            for (const r of await em.find(RosterRow, { teamId: { $in: teamIds as never[] } }))
              counts.set(r.teamId, (counts.get(r.teamId) ?? 0) + 1);
          return {
            resources: res.map((row): SiteSpaceResource => {
              const r = resourceOf(row);
              return {
                id: r.id,
                kind: r.kind,
                name: r.name,
                branchScopeId: r.branchScopeId,
                parentId: r.parentId ?? null,
                capacity: r.capacity ?? null,
                shared: r.shared,
                sportKeys: [...r.sportKeys],
                order: r.order,
              };
            }),
            sessions: events
              .filter((e) => e.resourceIds.length > 0)
              .map((e): SiteSpaceSession => ({
                start: e.startsAt.toISOString(),
                end: e.endsAt.toISOString(),
                resourceIds: [...e.resourceIds],
                headcount: counts.get(e.teamId) ?? 0,
              })),
          };
        },
      );
      const cal = await loadCalendar(req.tenantId);
      return {
        timeZone: cal.timeZone,
        resources,
        sessions,
        closedDays: cal.breaks
          .filter((b) => b.closed)
          .map((b) => ({ startsOn: b.startsOn, endsOn: b.endsOn })),
      };
    }),
);
