import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * The programme (team) each trial session runs for, so an academy website can give a trial its
 * programme's sport, branch and ages (sites revamp, content contract §1), and the session's lead
 * coach, so the booked page can say "Your coach: Omar" (canvas SiteTrialInstant). Refs only: never
 * a title, venue, note or anyone booked. Marketing asks tenancy for the team's facts, shows a coach
 * only with their own "show me on the website" yes (site-coaches.ts) and never sends a ref to the
 * public.
 *
 *   siteTrialTeams   internal, no caller: marketing passes the tenant it resolved from the website
 *                    host (never client input) and the trial refs the published site names.
 */

/** Refs read per call (a site names far fewer). */
export const MAX_SITE_TRIALS = 50;

export interface SiteTrialTeam {
  /** `evt_…` */
  ref: string;
  /** `tea_…` */
  teamRef: string;
  /** The session's lead coach (`stf_…`, the first of its coaches), or null when it has none. */
  coachRef: string | null;
}

const STAFF_REF = /^stf_[A-Za-z0-9]{6,40}$/;

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

/** `POST /internal/scheduling/site-trial-teams` — the team of each named trial session. */
export const siteTrialTeams = api(
  { expose: false, method: "POST", path: "/internal/scheduling/site-trial-teams" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ trials: SiteTrialTeam[] }> =>
    guard(async () => {
      const ids = [...new Set(req.refs)]
        .slice(0, MAX_SITE_TRIALS)
        .flatMap((r) => tryFromPublicId("event", r) ?? []);
      if (!ids.length) return { trials: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<{ id: string; team_id: string; coach: string | null }[]>(
          `SELECT id::text AS id, team_id::text AS team_id, coach_staff_ids[1] AS coach FROM events
            WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[]) AND kind = 'trial'`,
          [fromPublicId("tenant", req.tenantId), pgArray(ids)],
        ),
      );
      return {
        trials: rows.map((r) => ({
          ref: toPublicId("event", r.id),
          teamRef: toPublicId("team", r.team_id),
          coachRef: r.coach && STAFF_REF.test(r.coach) ? r.coach : null,
        })),
      };
    }),
);
