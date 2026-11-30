import { SITE_TEAM_DEFAULTS } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";

import { getOrm } from "../../../database/orm";

/*
 * What the published site shows per team (table `site_team_switches`, written by the Teams page's
 * Publish changes, site-teams.ts). Apart from site-teams.ts so the live data (site-v2.ts) reads it
 * without importing the endpoints (which import site-v2.ts).
 */

export interface LiveTeamSwitches {
  onSite: boolean;
  showCoach: boolean;
  showTimetable: boolean;
}

/** The stored switches of a tenant, by team ref; a team with no row is not in the map (all on). */
export async function liveTeamSwitches(tenantId: string): Promise<Map<string, LiveTeamSwitches>> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<
      { team_ref: string; on_site: boolean; show_coach: boolean; show_timetable: boolean }[]
    >(
      `SELECT team_ref, on_site, show_coach, show_timetable FROM site_team_switches
        WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return new Map(
    rows.map((r) => [
      r.team_ref,
      { onSite: r.on_site, showCoach: r.show_coach, showTimetable: r.show_timetable },
    ]),
  );
}

/** A team's stored switches, defaults when it has none (results come from competition). */
export const storedSwitches = (
  m: ReadonlyMap<string, LiveTeamSwitches>,
  ref: string,
): LiveTeamSwitches =>
  m.get(ref) ?? {
    onSite: SITE_TEAM_DEFAULTS.onSite,
    showCoach: SITE_TEAM_DEFAULTS.showCoach,
    showTimetable: SITE_TEAM_DEFAULTS.showTimetable,
  };
