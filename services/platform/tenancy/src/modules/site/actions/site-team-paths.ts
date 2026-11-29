import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * Where each chosen team sits in the academy's structure, for the website's offers (sites revamp
 * wave 3g): a discount limited to a branch or a team names scope paths, and marketing decides
 * which of the programmes the site shows it covers. Paths only: never a name.
 *
 *   siteTeamPaths   internal, no caller: marketing passes the tenant it resolved from the website
 *                   host (never client input) and the team refs the site chose. Active nodes only.
 */

const teamUuid = (ref: string): string | null => {
  try {
    return fromPublicId("team", ref);
  } catch {
    return null;
  }
};

export const siteTeamPaths = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-team-paths" },
  async (req: {
    tenantId: string;
    refs: string[];
  }): Promise<{ teams: { ref: string; path: string }[] }> =>
    guard(async () => {
      // A team IS a `team` scope node: the same uuid under the two public prefixes.
      const ids = [...new Set(req.refs.slice(0, 50).flatMap((r) => teamUuid(r) ?? []))];
      if (!ids.length) return { teams: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<{ id: string; path: string }[]>(
          `SELECT id::text AS id, path::text AS path FROM scopes
            WHERE tenant_id = ?::uuid AND type = 'team' AND status <> 'archived'
              AND id = ANY(?::uuid[])`,
          [fromPublicId("tenant", req.tenantId), `{${ids.join(",")}}`],
        );
        return { teams: rows.map((r) => ({ ref: toPublicId("team", r.id), path: r.path })) };
      });
    }),
);
