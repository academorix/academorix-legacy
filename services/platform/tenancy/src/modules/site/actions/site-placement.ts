import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * Where a team runs, for an academy website's sport and branch filters (sites revamp, content
 * contract §1): the sport key, the branch the team sits under and its age band, for teams the
 * website's programmes, timetable or trials name. Keys, a branch ref and two numbers only: never
 * a team, branch or staff name, an address or any free text written for staff. Marketing turns
 * the branch ref into the site's own public key, and only for a branch the academy chose for
 * the site; the ref itself never leaves marketing.
 *
 *   siteTeamPlaces   internal, no caller: marketing passes the tenant it resolved from the
 *                    website host (never client input) and the refs the published site names.
 *
 * No eligibility rule here (active, the floor of six): `siteTeams` decides whether a programme
 * shows at all; a trial's programme only lends it its sport, branch and ages.
 */

/** Refs read per call (a site names far fewer). */
export const MAX_SITE_PLACES = 100;

export interface SiteTeamPlace {
  ref: string;
  /** Registry sport keys (one per team today). */
  sports: string[];
  /** The nearest branch above the team (`scp_…`, not archived), or null. */
  branchRef: string | null;
  /**
   * That branch's name as staff keep it: for the Teams page of the Website editor only (internal
   * staff view). The public live data names a branch by the words the academy typed, never this.
   */
  branchName: string | null;
  minAge: number | null;
  maxAge: number | null;
}

const SPORT_KEY = /^[a-z_]{2,30}$/;

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

const age = (n: unknown): number | null =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 120 ? n : null;

/** `POST /internal/tenancy/site-team-places` — sport, branch and ages of the named teams. */
export const siteTeamPlaces = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-team-places" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ teams: SiteTeamPlace[] }> =>
    guard(async () => {
      const refs = [...new Set(req.refs)].slice(0, MAX_SITE_PLACES).flatMap((ref) => {
        const id = tryFromPublicId("team", ref);
        return id ? [{ ref, id }] : [];
      });
      if (!refs.length) return { teams: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<
          {
            team_id: string;
            sport: string | null;
            min_age: unknown;
            max_age: unknown;
            branch_id: string | null;
            branch_name: string | null;
          }[]
        >(
          // A team IS a `team` scope node (the same uuid): its branch is the nearest live
          // `branch` node on its path.
          `SELECT t.team_id::text AS team_id, t.input->>'sportKey' AS sport,
                  t.input->'ageRule'->'minAge' AS min_age, t.input->'ageRule'->'maxAge' AS max_age,
                  (SELECT b.id::text FROM scopes s JOIN scopes b
                      ON b.tenant_id = s.tenant_id AND b.type = 'branch'
                     AND b.status <> 'archived' AND b.path @> s.path AND b.id <> s.id
                    WHERE s.tenant_id = t.tenant_id AND s.id = t.team_id
                    ORDER BY nlevel(b.path) DESC LIMIT 1) AS branch_id,
                  (SELECT b.name FROM scopes s JOIN scopes b
                      ON b.tenant_id = s.tenant_id AND b.type = 'branch'
                     AND b.status <> 'archived' AND b.path @> s.path AND b.id <> s.id
                    WHERE s.tenant_id = t.tenant_id AND s.id = t.team_id
                    ORDER BY nlevel(b.path) DESC LIMIT 1) AS branch_name
             FROM structure_teams t
            WHERE t.tenant_id = ?::uuid AND t.team_id = ANY(?::uuid[])`,
          [fromPublicId("tenant", req.tenantId), pgArray(refs.map((r) => r.id))],
        ),
      );
      const byId = new Map(rows.map((r) => [r.team_id, r]));
      return {
        teams: refs.flatMap(({ ref, id }) => {
          const r = byId.get(id);
          if (!r) return [];
          return [
            {
              ref,
              sports: r.sport && SPORT_KEY.test(r.sport) ? [r.sport] : [],
              branchRef: r.branch_id ? toPublicId("scope", r.branch_id) : null,
              branchName: r.branch_name ?? null,
              minAge: age(r.min_age),
              maxAge: age(r.max_age),
            },
          ];
        }),
      };
    }),
);
