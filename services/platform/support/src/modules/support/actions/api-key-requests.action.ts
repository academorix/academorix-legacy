import { toPublicId, tryFromPublicId, uuidv7, withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { caller, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import { withPrivileged } from "../services/store.service";

/*
 * The developer API's request log and requests meter, per API key (ACA-949; Settings → Users &
 * access → API keys → Requests). Every tenant-data service's middleware (platform/service-kit/impersonation.ts)
 * reports each request an academy API key made once it has been served: method, the route
 * TEMPLATE (`/people/athletes/:id`, platform/service-kit/api-key-log.ts), the HTTP status, the time taken and
 * when. Never a body, a query string, an IP address or a user agent, so the log holds no personal
 * data. The key and the academy come from the caller's AuthData (the authHandler), never from the
 * request. Stored in `api_key_requests` (RLS ENABLE + FORCE per academy), kept 90 days.
 *
 *   POST /internal/support/api-key-requests      record one served request (as the key's caller)
 *   GET  /support/api-keys/:keyId/requests       the key's log, newest first, page by page, and its
 *                                                meter (last 24 h, last 30 days, failed in 30 days);
 *                                                owners / admins (`settings.tenant.edit`), like the keys
 *   POST /internal/support/api-key-requests/retention   cron: drop rows older than 90 days
 */

export const API_KEY_LOG_DAYS = 90;
const DAY_MS = 86_400_000;
const PAGE_MAX = 100;

export interface ApiKeyRequestEntryWire {
  /** evt_… */
  id: string;
  at: string;
  method: string;
  route: string;
  status: number;
  latencyMs: number;
}

export interface ApiKeyRequestMeterWire {
  last24h: number;
  last30d: number;
  /** Answered 4xx or 5xx in the last 30 days. */
  failed30d: number;
}

export interface ApiKeyRequestsWire {
  entries: ApiKeyRequestEntryWire[];
  nextCursor: string | null;
  meter: ApiKeyRequestMeterWire;
}

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

/** Pure: the record as stored, bounded; null when it is not worth a row (bad method or status). */
export function cleanRecord(r: {
  method: string;
  route: string;
  status: number;
  latencyMs: number;
}): { method: string; route: string; status: number; latencyMs: number } | null {
  const method = String(r.method ?? "").toUpperCase();
  if (!METHODS.has(method)) return null;
  const status = Math.trunc(Number(r.status));
  if (!Number.isFinite(status) || status < 100 || status > 599) return null;
  // The template only: anything after a `?` or `#` never reaches the table.
  const route = (String(r.route ?? "").split(/[?#]/, 1)[0] ?? "").slice(0, 300) || "/";
  const latencyMs = Math.max(0, Math.min(3_600_000, Math.trunc(Number(r.latencyMs) || 0)));
  return { method, route, status, latencyMs };
}

/** Record one request an academy API key made (called by every tenant-data service). */
export const recordApiKeyRequest = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/support/api-key-requests",
    tags: ["writes-as-caller"],
  },
  async (req: {
    method: string;
    route: string;
    status: number;
    latencyMs: number;
  }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = caller();
      // Only an API key's own request is recorded, and only into the key's academy.
      const keyUuid = a.apiKeyId ? tryFromPublicId("apiKey", a.apiKeyId) : null;
      const tenantUuid = a.tenantID ? tryFromPublicId("tenant", a.tenantID) : null;
      if (!keyUuid || !tenantUuid) return { recorded: false };
      const row = cleanRecord(req);
      if (!row) return { recorded: false };
      await withTenant(await getOrm(), { tenantID: a.tenantID! }, (em) =>
        em.execute(
          `INSERT INTO api_key_requests (id, tenant_id, key_id, method, route, status, latency_ms, at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?, ?, now())`,
          [uuidv7(), tenantUuid, keyUuid, row.method, row.route, row.status, row.latencyMs],
        ),
      );
      return { recorded: true };
    }),
);

/** One key's requests, newest first, and its meter (owners / admins of the academy). */
export const apiKeyRequests = api(
  { expose: true, auth: true, method: "GET", path: "/support/api-keys/:keyId/requests" },
  async (req: {
    keyId: string;
    /** The `nextCursor` of the previous page. */
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<ApiKeyRequestsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const keyUuid = tryFromPublicId("apiKey", req.keyId);
      if (!keyUuid) throw coded.notFound("support_api_key_not_found", "API key not found");
      const limit = Math.max(1, Math.min(PAGE_MAX, Math.trunc(req.limit ?? 50)));
      const before = req.cursor ? cursorOf(req.cursor) : null;
      const now = Date.now();
      // The academy's own rows only (RLS on app.tenant_id); a key of another academy reads empty.
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<
          {
            id: string;
            at: Date | string;
            method: string;
            route: string;
            status: number;
            latency_ms: number;
          }[]
        >(
          `SELECT id, at, method, route, status, latency_ms FROM api_key_requests
            WHERE key_id = ?::uuid ${before ? "AND (at, id) < (?::timestamptz, ?::uuid)" : ""}
            ORDER BY at DESC, id DESC LIMIT ?`,
          before ? [keyUuid, before.at, before.id, limit + 1] : [keyUuid, limit + 1],
        );
        const [m] = await em.execute<{ d1: string; d30: string; f30: string }[]>(
          `SELECT count(*) FILTER (WHERE at >= ?::timestamptz) AS d1,
                  count(*) AS d30,
                  count(*) FILTER (WHERE status >= 400) AS f30
             FROM api_key_requests WHERE key_id = ?::uuid AND at >= ?::timestamptz`,
          [
            new Date(now - DAY_MS).toISOString(),
            keyUuid,
            new Date(now - 30 * DAY_MS).toISOString(),
          ],
        );
        const page = rows.slice(0, limit);
        const last = page[page.length - 1];
        return {
          entries: page.map((r) => ({
            id: toPublicId("event", r.id),
            at: new Date(r.at).toISOString(),
            method: r.method,
            route: r.route,
            status: Number(r.status),
            latencyMs: Number(r.latency_ms),
          })),
          nextCursor:
            rows.length > limit && last ? `${new Date(last.at).toISOString()}|${last.id}` : null,
          meter: {
            last24h: Number(m?.d1 ?? 0),
            last30d: Number(m?.d30 ?? 0),
            failed30d: Number(m?.f30 ?? 0),
          },
        };
      });
    }),
);

function cursorOf(cursor: string): { at: string; id: string } {
  const [at, id] = cursor.split("|");
  const t = at ? new Date(at) : null;
  if (!t || Number.isNaN(t.getTime()) || !id || !/^[0-9a-f-]{36}$/i.test(id))
    throw coded.invalidArgument("support_invalid_cursor", "invalid cursor");
  return { at: t.toISOString(), id };
}

/** Cron (jobs.ts, daily): the log is kept 90 days. Counts only are logged. */
export const apiKeyRequestRetention = api(
  { expose: false, method: "POST", path: "/internal/support/api-key-requests/retention" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => {
      const cutoff = new Date(Date.now() - API_KEY_LOG_DAYS * DAY_MS).toISOString();
      // A cross-academy retention sweep: the migration-bypass clause for this one transaction.
      const deleted = await withPrivileged(async (em) => {
        const r = await em.execute<{ n: string }[]>(
          `WITH d AS (DELETE FROM api_key_requests WHERE at < ?::timestamptz RETURNING 1)
           SELECT count(*) AS n FROM d`,
          [cutoff],
        );
        return Number(r[0]?.n ?? 0);
      });
      if (deleted) info("support: API request log past retention removed", { deleted });
      return { deleted };
    }),
);
