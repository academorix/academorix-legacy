// Academorix file contract:
// Purpose: Seals and opens tokens at rest, holds the cross-instance refresh lock, builds the per-tenant token manager and API client, and keeps the weekly request meter.
// Boundary: what footbar-client.service declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { WEEKLY_REQUEST_CAP } from "@academorix/domain";
import {
  budgetStatus,
  createFootbarClient,
  createRequestBudget,
  createTokenManager,
  isoWeekStart,
  refreshTokens,
  type BudgetStatus,
  type ConnectionLock,
  type FootbarClient,
  type RetryOptions,
  type StoredTokens,
  type TokenManager,
  type TokenStore,
} from "@academorix/footbar";
import { warn } from "encore.dev/log";

import {
  footbarClientSecret,
  footbarConfig,
  footbarFetch,
  tokenKeyring,
} from "./footbar-config.service";
import { ConnectionRow } from "../../../database/entities/entities";
import { wearableConnectionChanged } from "../events/wearable-events.event";
import { getOrm } from "../../../database/orm";
import { recordSystemAudit } from "../functions/audit-publish.function";

/*
 * Footbar wiring: the encrypted token store, the cross-instance refresh lock, the per-tenant
 * token manager and API client, and the weekly request meter.
 *
 * Tokens are one AES-256-GCM blob per connection (AAD = the connection id, so a blob copied
 * onto another row fails to open). They are decrypted only here, never logged, never returned.
 */

// --- tokens at rest ----------------------------------------------------------------------------

export function sealTokens(connectionId: string, t: StoredTokens) {
  const s = tokenKeyring().seal(JSON.stringify(t), `footbar:${connectionId}`);
  return { tokenKeyId: s.keyId, tokenBlob: s.blob, tokenExpiresAt: new Date(t.expiresAt) };
}

export function openTokens(row: {
  id: string;
  tokenKeyId?: string | null;
  tokenBlob?: string | null;
}): StoredTokens | null {
  if (!row.tokenBlob || !row.tokenKeyId) return null;
  return JSON.parse(
    tokenKeyring().open({ keyId: row.tokenKeyId, blob: row.tokenBlob }, `footbar:${row.id}`),
  ) as StoredTokens;
}

/** Discard the tokens and flag the connection; notify whoever connected it. */
export async function markNeedsReconnect(tenantId: string, connectionId: string, reason: string) {
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const c = await em.findOne(ConnectionRow, { id: connectionId as never });
    if (!c) return null;
    Object.assign(c, {
      status: "needs_reconnect",
      statusReason: reason,
      tokenBlob: null,
      tokenKeyId: null,
      tokenExpiresAt: null,
      updatedAt: new Date(),
    });
    await em.flush();
    return c;
  });
  if (!row) return;
  await wearableConnectionChanged.publish({
    version: 1,
    dedupeKey: `xcn:${connectionId}:needs_reconnect:${Date.now()}`,
    tenantId,
    connectionId,
    athleteId: row.athleteId,
    provider: "footbar",
    kind: "needs_reconnect",
    reason,
    notifyUserIds: [row.connectedBy],
    occurredAt: new Date().toISOString(),
  });
  await recordSystemAudit(tenantId, "Footbar token refresh", {
    action: "wearable_connection.flagged",
    scopePath: await athleteScopeHint(tenantId, row.athleteId),
    target: {
      type: "wearable_connection",
      id: connectionId,
      athleteId: row.athleteId,
      label: "Footbar",
    },
    reason,
    dedupeKey: newPublicId("event"),
  });
}

/** A tenant-root-ish path for audit: the athlete's first placement, else the tenant marker. */
export async function athleteScopeHint(tenantId: string, athleteId: string): Promise<string> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", tenantId);
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ scope_path: string }[]>(
      "SELECT scope_path::text AS scope_path FROM athlete_placements WHERE tenant_id = ?::uuid AND athlete_id = ? ORDER BY active DESC, updated_at DESC LIMIT 1",
      [tenantUuid, fromPublicId("athlete", athleteId)],
    ),
  );
  return rows[0]?.scope_path ?? "root";
}

export function tokenStore(tenantId: string): TokenStore {
  return {
    async get(connectionId) {
      const orm = await getOrm();
      return withTenant(orm, { tenantID: tenantId }, async (em) => {
        const c = await em.findOne(ConnectionRow, { id: connectionId as never });
        return c && c.status === "connected" ? openTokens(c) : null;
      });
    },
    async save(connectionId, tokens) {
      const orm = await getOrm();
      // Durable before it resolves: the transaction commits here (the old refresh token is dead).
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const c = await em.findOneOrFail(ConnectionRow, { id: connectionId as never });
        Object.assign(c, sealTokens(connectionId, tokens), { updatedAt: new Date() });
        await em.flush();
      });
    },
    markNeedsReconnect: (connectionId, reason) =>
      markNeedsReconnect(tenantId, connectionId, reason),
  };
}

/**
 * Cross-instance mutual exclusion: a Postgres advisory lock held by one transaction for the
 * whole refresh (`pg_advisory_xact_lock` releases on commit / rollback, so a crash can't leak it).
 */
export const advisoryLock: ConnectionLock = {
  async withLock(key, fn) {
    const orm = await getOrm();
    return withGlobal(orm, async (em) => {
      await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [key]);
      return fn();
    });
  },
};

const managers = new Map<string, TokenManager>();

/** One token manager per tenant: single-flight in process + the advisory lock across instances. */
export function tokenManager(tenantId: string): TokenManager {
  let m = managers.get(tenantId);
  if (!m) {
    const cfg = footbarConfig();
    m = createTokenManager({
      store: tokenStore(tenantId),
      lock: advisoryLock,
      refresh: (refreshToken) =>
        refreshTokens({
          fetch: footbarFetch,
          clientId: cfg.clientId,
          clientSecret: footbarClientSecret(),
          refreshToken,
          baseUrl: cfg.baseUrl,
        }),
    });
    managers.set(tenantId, m);
  }
  return m;
}

/** An API client acting for one connection. Every request that reaches Footbar is metered. */
export function clientFor(
  tenantId: string,
  connectionId: string,
  retry?: RetryOptions,
): FootbarClient {
  const tm = tokenManager(tenantId);
  return createFootbarClient({
    fetch: footbarFetch,
    baseUrl: footbarConfig().baseUrl,
    getAccessToken: (o) =>
      o?.stale ? tm.invalidate(connectionId, o.stale) : tm.getAccessToken(connectionId),
    onRequest: async (kind) => {
      if (kind === "database") await budget().record(1);
    },
    retry,
  });
}

// --- the weekly request meter --------------------------------------------------------------------

const weekKey = (weekStart: string) => weekStart.slice(0, 10);

let meter: ReturnType<typeof createRequestBudget> | null = null;

/** Discovery caps database requests at 100 / week per app (all academies); alert once at 70 %. */
export function budget() {
  meter ??= createRequestBudget({
    weeklyCap: WEEKLY_REQUEST_CAP[footbarConfig().tier],
    store: {
      async get(weekStart) {
        const orm = await getOrm();
        const rows = await withGlobal(orm, (em) =>
          em.execute<{ used: number }[]>(
            "SELECT used FROM request_budget WHERE week_start = ?::date",
            [weekKey(weekStart)],
          ),
        );
        return rows[0]?.used ?? 0;
      },
      async add(weekStart, n) {
        const orm = await getOrm();
        const rows = await withGlobal(orm, (em) =>
          em.execute<{ used: number }[]>(
            `INSERT INTO request_budget (week_start, used) VALUES (?::date, ?)
             ON CONFLICT (week_start) DO UPDATE SET used = request_budget.used + EXCLUDED.used
             RETURNING used`,
            [weekKey(weekStart), n],
          ),
        );
        return rows[0]!.used;
      },
    },
    onAlert: async (s) => {
      // Once per week across instances: the row's alerted_at is the latch.
      const orm = await getOrm();
      const latched = await withGlobal(orm, (em) =>
        em.execute<{ week_start: string }[]>(
          `UPDATE request_budget SET alerted_at = now() WHERE week_start = ?::date AND alerted_at IS NULL
           RETURNING week_start`,
          [weekKey(s.weekStart)],
        ),
      );
      if (latched.length)
        warn("footbar weekly request budget alert (platform ops)", {
          used: s.used,
          cap: s.cap,
          level: s.level,
          resetsAt: s.resetsAt,
        });
    },
  });
  return meter;
}

export async function budgetNow(): Promise<BudgetStatus> {
  const cap = WEEKLY_REQUEST_CAP[footbarConfig().tier];
  const week = isoWeekStart(new Date());
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ used: number }[]>("SELECT used FROM request_budget WHERE week_start = ?::date", [
      weekKey(week.toISOString()),
    ]),
  );
  return budgetStatus(rows[0]?.used ?? 0, cap, week);
}
