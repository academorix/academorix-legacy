import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { Topic } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import { scheduling } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import { randomToken, safeEqual, sha256Hex } from "@academorix/backend-kit/token-crypto";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { tokenKeyring, type Provider } from "./config.service";
import {
  BusyItemRow,
  CalendarConnectionRow,
  StaffLinkRow,
  type CalendarConnection,
} from "../../../database/entities/entities";
import {
  ProviderError,
  refreshToken,
  stopWatch,
  syncChanges,
  watch,
  type TokenSet,
} from "../functions/providers.function";
import { getOrm } from "../../../database/orm";

/*
 * The calendar-sync engine: sealed tokens with a single-flight refresh (Postgres advisory lock
 * per connection, re-read inside the lock), incremental sync into `busy_items` (times only),
 * the busy feed to scheduling, and push channels.
 */

export const SYNC_BACK_MS = 86_400_000;
export const SYNC_AHEAD_MS = 60 * 86_400_000;

/** Internal queue: a push notification (or "sync now") for one connection. */
export interface CalendarSyncRequested {
  tenantId: string;
  connectionId: string;
  reason: "notification" | "manual" | "connected" | "renewal";
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const calendarSyncRequested = new Topic<CalendarSyncRequested>("calendar-sync-requested", {
  deliveryGuarantee: "at-least-once",
});

// --- tokens ------------------------------------------------------------------------------------------

export function sealTokens(connectionId: string, t: TokenSet) {
  const s = tokenKeyring().seal(JSON.stringify(t), `calendar:${connectionId}`);
  return { tokenKeyId: s.keyId, tokenBlob: s.blob, tokenExpiresAt: new Date(t.expiresAt) };
}

export function openTokens(
  c: Pick<CalendarConnection, "id" | "tokenKeyId" | "tokenBlob">,
): TokenSet | null {
  if (!c.tokenBlob || !c.tokenKeyId) return null;
  return JSON.parse(
    tokenKeyring().open({ keyId: c.tokenKeyId, blob: c.tokenBlob }, `calendar:${c.id}`),
  ) as TokenSet;
}

export class ReconnectRequired extends Error {
  constructor() {
    super("calendar needs to be reconnected");
    this.name = "ReconnectRequired";
  }
}

const load = async (tenantId: string, connectionId: string) => {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(CalendarConnectionRow, { id: connectionId as never }),
  );
};

/** A valid access token; refreshes once across instances (advisory lock + re-read). */
export async function accessToken(tenantId: string, connectionId: string): Promise<string> {
  const c = await load(tenantId, connectionId);
  const t = c && c.status === "connected" ? openTokens(c) : null;
  if (!c || !t) throw new ReconnectRequired();
  if (t.expiresAt - 120_000 > Date.now()) return t.accessToken;
  const orm = await getOrm();
  return withGlobal(orm, async (em) => {
    await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `calendar:${connectionId}`,
    ]);
    const again = await load(tenantId, connectionId);
    const cur = again && again.status === "connected" ? openTokens(again) : null;
    if (!again || !cur) throw new ReconnectRequired();
    if (cur.expiresAt - 120_000 > Date.now()) return cur.accessToken;
    let next: TokenSet;
    try {
      next = await refreshToken(again.provider as Provider, cur.refreshToken);
    } catch (e) {
      if (e instanceof ProviderError && e.code === "invalid_grant") {
        await flagReconnect(tenantId, connectionId, "Calendar access was revoked or expired");
        throw new ReconnectRequired();
      }
      throw e;
    }
    await withTenant(orm, { tenantID: tenantId }, async (tx) => {
      const row = await tx.findOneOrFail(CalendarConnectionRow, { id: connectionId as never });
      Object.assign(row, sealTokens(connectionId, next), { updatedAt: new Date() });
      await tx.flush();
    });
    return next.accessToken;
  });
}

export async function flagReconnect(tenantId: string, connectionId: string, reason: string) {
  const orm = await getOrm();
  const c = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(CalendarConnectionRow, { id: connectionId as never });
    if (!row) return null;
    Object.assign(row, {
      status: "needs_reconnect",
      statusReason: reason,
      tokenBlob: null,
      tokenKeyId: null,
      tokenExpiresAt: null,
      syncToken: null,
      updatedAt: new Date(),
    });
    await em.flush();
    return row;
  });
  if (!c) return;
  await withGlobal(orm, (em) =>
    em.execute("DELETE FROM calendar_channels WHERE connection_id = ?", [
      fromPublicId("calendarLink", connectionId),
    ]),
  );
  await recordSystemAudit(tenantId, "Calendar sync", {
    action: "calendar_connection.flagged",
    scopePath: "root",
    target: { type: "calendar_connection", id: connectionId, label: c.provider },
    reason,
  });
}

// --- busy feed ---------------------------------------------------------------------------------------

export interface BusyFeed {
  staffId: string;
  provider: Provider;
  from: string;
  to: string;
  blocks: { start: string; end: string }[];
}

/** Where busy blocks go: scheduling's feed (times only). Injectable for tests. */
export type BusySink = (tenantId: string, feed: BusyFeed) => Promise<void>;

export const schedulingSink: BusySink = async (tenantId, feed) => {
  await scheduling.replaceBusyBlocks(feed, {
    authData: authAs({ tenantID: tenantId, name: "Calendar sync" }),
  });
};

/** Publish the connection's busy blocks for every staff record of its user. */
export async function publishBusy(
  tenantId: string,
  c: CalendarConnection,
  sink: BusySink,
  empty = false,
) {
  const orm = await getOrm();
  const from = new Date(Date.now() - SYNC_BACK_MS);
  const to = new Date(Date.now() + SYNC_AHEAD_MS);
  const { staff, items } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    staff: await em.find(StaffLinkRow, { userId: c.userId as never }),
    items: empty
      ? []
      : await em.find(
          BusyItemRow,
          { connectionId: c.id as never, endsAt: { $gt: from }, startsAt: { $lt: to } },
          { orderBy: { startsAt: "asc" } },
        ),
  }));
  const blocks = c.freeBusyEnabled
    ? items.map((i) => ({ start: i.startsAt.toISOString(), end: i.endsAt.toISOString() }))
    : [];
  for (const s of staff)
    await sink(tenantId, {
      staffId: s.staffId,
      provider: c.provider as Provider,
      from: from.toISOString(),
      to: to.toISOString(),
      blocks,
    });
  return { staff: staff.length, blocks: blocks.length };
}

// --- incremental sync ----------------------------------------------------------------------------------

/**
 * Pull changes since the stored sync token (a full window after a 410 or on first sync), keep
 * times only, then feed scheduling. Idempotent: replaying a sync rewrites the same rows.
 */
export async function runSync(
  tenantId: string,
  connectionId: string,
  sink: BusySink = schedulingSink,
): Promise<{ changed: number; blocks: number; staff: number } | null> {
  let c = await load(tenantId, connectionId);
  if (!c || c.status !== "connected") return null;
  const token = await accessToken(tenantId, connectionId);
  const window = {
    from: new Date(Date.now() - SYNC_BACK_MS),
    to: new Date(Date.now() + SYNC_AHEAD_MS),
  };
  let page = await syncChanges(c.provider as Provider, token, c.syncToken ?? null, window);
  let full = !c.syncToken;
  if (page.resync) {
    full = true;
    page = await syncChanges(c.provider as Provider, token, null, window);
  }
  const orm = await getOrm();
  const now = new Date();
  c = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    if (full) await em.nativeDelete(BusyItemRow, { connectionId: connectionId as never });
    for (const it of page.items) {
      const key = sha256Hex(it.id);
      const row = await em.findOne(BusyItemRow, {
        connectionId: connectionId as never,
        itemKey: key,
      });
      if (!it.start || !it.end || !(it.end > it.start)) {
        if (row) em.remove(row);
        continue;
      }
      if (row) Object.assign(row, { startsAt: new Date(it.start), endsAt: new Date(it.end) });
      else
        em.create(BusyItemRow, {
          connectionId: connectionId as never,
          itemKey: key,
          tenantId: tenantId as never,
          startsAt: new Date(it.start),
          endsAt: new Date(it.end),
        });
    }
    const conn = await em.findOneOrFail(CalendarConnectionRow, { id: connectionId as never });
    Object.assign(conn, {
      syncToken: page.nextSyncToken ?? conn.syncToken ?? null,
      lastSyncAt: now,
      updatedAt: now,
    });
    await em.flush();
    return conn;
  });
  const fed = await publishBusy(tenantId, c, sink);
  return { changed: page.items.length, ...fed };
}

// --- channels ------------------------------------------------------------------------------------------

/** Open a push channel (Google) / subscription (Graph) and route it back to this connection. */
export async function openChannel(tenantId: string, connectionId: string): Promise<void> {
  const c = await load(tenantId, connectionId);
  if (!c || c.status !== "connected") return;
  const provider = c.provider as Provider;
  const token = await accessToken(tenantId, connectionId);
  const channelToken = randomToken();
  const ch = await watch(provider, token, `ch_${randomToken(18)}`, channelToken);
  const orm = await getOrm();
  const old = c.channelId ? { id: c.channelId, resourceId: c.channelResourceId ?? null } : null;
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO calendar_channels (channel_id, provider, tenant_id, connection_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        ch.id,
        provider,
        fromPublicId("tenant", tenantId),
        fromPublicId("calendarLink", connectionId),
        sha256Hex(channelToken),
        ch.expiresAt,
      ],
    ),
  );
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.nativeUpdate(
      CalendarConnectionRow,
      { id: connectionId as never },
      {
        channelId: ch.id,
        channelResourceId: ch.resourceId,
        channelExpiresAt: ch.expiresAt,
        updatedAt: new Date(),
      },
    ),
  );
  if (old) await closeChannel(tenantId, connectionId, provider, old, token);
}

export async function closeChannel(
  tenantId: string,
  connectionId: string,
  provider: Provider,
  ch: { id: string; resourceId: string | null },
  token: string | null,
) {
  const orm = await getOrm();
  await withGlobal(orm, (em) =>
    em.execute("DELETE FROM calendar_channels WHERE channel_id = ?", [ch.id]),
  );
  if (!token) return;
  try {
    await stopWatch(provider, token, ch);
  } catch (e) {
    warn("calendar channel stop failed", {
      connectionId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

/** Resolve a push notification to its connection (constant-time token check by hash). */
export async function channelTarget(
  channelId: string,
  channelToken: string,
): Promise<{ tenantId: string; connectionId: string } | null> {
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ tenant_id: string; connection_id: string; token_hash: string }[]>(
      "SELECT tenant_id::text, connection_id::text, token_hash FROM calendar_channels WHERE channel_id = ?",
      [channelId],
    ),
  );
  const r = rows[0];
  if (!r || !safeEqual(r.token_hash, sha256Hex(channelToken))) return null;
  return {
    tenantId: toPublicId("tenant", r.tenant_id),
    connectionId: toPublicId("calendarLink", r.connection_id),
  };
}
