import { withScope } from "@academorix/db";
import { likePattern, parseSearchRequest } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { staffReadScope } from "#lib/coach-scope";
import { coded, guard } from "#lib/errors";
import { EventRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "../functions/gate.function";

/*
 * Command-center search, sessions (row 2.69, §10.13): sessions by title under the caller's
 * session reach — the board's (`teams.view` paths + a coach's teams). Tenant and scope from
 * AuthData only; the title index is trigram (migration 8). The console merges this with the
 * other services' `/search` answers.
 */

/** The search contract's hit (`SearchHitBase` in @academorix/domain), spelled out for Encore. */
export interface SessionSearchHitWire {
  kind: "session";
  /** The session (event) id. */
  id: string;
  title: string;
  /** When it starts (ISO); the console formats it. */
  subtitle: string | null;
  /** The team node the session sits on. */
  scopeId: string | null;
}

/** `GET /schedule/search?q=` — up to `limit` (1–10, default 5) sessions, latest start first. */
export const searchSessions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/schedule/search" },
  async (req: {
    q: Query<"q">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: SessionSearchHitWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const parsed = parseSearchRequest(req.q, req.limit);
      if ("error" in parsed)
        throw coded.invalidArgument("scheduling_invalid_argument", parsed.error);
      requirePermission(a, "console.access", null);
      const reach = staffReadScope(a, "teams.view");
      if (!reach.paths.length) return { items: [] };
      const orm = await getOrm();
      const ctx = { tenantID: a.tenantID, grantedPaths: reach.paths, activeScopePath: null };
      return withScope(orm, ctx, async (em) => {
        const rows = await em.find(
          EventRow,
          { title: { $ilike: likePattern(parsed.term) }, status: { $ne: "cancelled" } },
          { orderBy: { startsAt: "desc" }, limit: parsed.limit },
        );
        return {
          items: rows.map((e) => ({
            kind: "session" as const,
            id: e.id,
            title: e.title,
            subtitle: e.startsAt.toISOString(),
            scopeId: e.scopeId,
          })),
        };
      });
    }),
);
