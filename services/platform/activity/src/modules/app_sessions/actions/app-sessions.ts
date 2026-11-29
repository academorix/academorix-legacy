import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * App sessions (row 2.20, ANALYTICS.md `comm.app_active_families`). The signed-in app pings once
 * when it opens (and again when it comes back to the foreground after a while); the first ping of
 * a UTC day per member and surface makes a row, later ones only move `last_seen_at`.
 *
 * Who and where come from the session (`AuthData`), never the body — the body names only the
 * surface. The ping is best effort for the client: it ignores a refusal. Reads for reports are
 * internal and return the distinct members active in two windows (ids), nothing per day.
 */

// Spelled out: Encore's parser can't read an indexed-access type in a request shape.
type Surface = "mobile" | "console" | "web";
const SURFACES: readonly Surface[] = ["mobile", "console", "web"];

/** Row retention: a member's own rows older than this are pruned on their next ping. */
const KEEP_DAYS = 400;

/** `POST /activity/app-ping` — record that the caller is using the app now. */
export const appPing = api(
  { expose: true, auth: true, method: "POST", path: "/activity/app-ping" },
  async (req: { surface: Surface }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!SURFACES.includes(req.surface))
        throw coded.invalidArgument(
          "activity_surface_must_be_mobile_console",
          "surface must be mobile, console or web",
        );
      const tenant = fromPublicId("tenant", a.tenantID);
      const user = fromPublicId("user", a.userID);
      await withTenant(await getOrm(), a, async (em) => {
        await em.execute(
          `INSERT INTO app_sessions (tenant_id, user_id, surface, day, first_seen_at, last_seen_at, pings)
           VALUES (?::uuid, ?::uuid, ?, (now() AT TIME ZONE 'UTC')::date, now(), now(), 1)
           ON CONFLICT (tenant_id, user_id, surface, day)
           DO UPDATE SET last_seen_at = now(), pings = app_sessions.pings + 1`,
          [tenant, user, req.surface],
        );
        await em.execute(
          `DELETE FROM app_sessions
            WHERE tenant_id = ?::uuid AND user_id = ?::uuid
              AND day < (now() AT TIME ZONE 'UTC')::date - ${KEEP_DAYS}`,
          [tenant, user],
        );
      });
      return { ok: true };
    }),
);

export interface AppActiveWire {
  /** Members (usr_…) with a session in `[mid, now]`. */
  current: string[];
  /** Members with a session in `[since, mid)`. */
  previous: string[];
}

/**
 * Internal (the reports service): the distinct members active in the last window and in the one
 * before it. The reports service intersects them with the academy's guardians.
 */
export const appActiveForReports = api(
  { expose: false, method: "POST", path: "/internal/activity/reports/app-active" },
  async (req: { tenantId: string; since: string; mid: string }): Promise<AppActiveWire> =>
    guard(async () => {
      const tenant = fromPublicId("tenant", req.tenantId);
      const since = Date.parse(req.since);
      const mid = Date.parse(req.mid);
      if (Number.isNaN(since) || Number.isNaN(mid) || since >= mid)
        throw coded.invalidArgument(
          "activity_since_and_mid_must_be_iso",
          "since and mid must be ISO timestamps, since before mid",
        );
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<{ user_id: string; recent: boolean; earlier: boolean }[]>(
          `SELECT user_id::text AS user_id,
                  bool_or(last_seen_at >= ?::timestamptz) AS recent,
                  bool_or(first_seen_at < ?::timestamptz) AS earlier
             FROM app_sessions
            WHERE tenant_id = ?::uuid AND last_seen_at >= ?::timestamptz
            GROUP BY user_id`,
          [new Date(mid), new Date(mid), tenant, new Date(since)],
        ),
      );
      return {
        current: rows.filter((r) => r.recent).map((r) => toPublicId("user", r.user_id)),
        previous: rows.filter((r) => r.earlier).map((r) => toPublicId("user", r.user_id)),
      };
    }),
);
