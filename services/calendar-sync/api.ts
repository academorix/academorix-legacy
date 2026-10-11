import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { api, APIError, type Header } from "encore.dev/api";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "../lib/authz";
import { staffChanged, type StaffChangedV1 } from "../tenancy/events";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { pkcePair, randomToken, sha256Hex } from "../lib/token-crypto";
import { recordAudit, recordSystemAudit } from "./audit-publish";
import { refusedRaw, type RateLimitRule } from "../lib/rate-limit";
import { idempotencyStore, publicLimits } from "./cache";
import {
  CALENDAR_RETURNS,
  calendarReturnUrl,
  PROVIDERS,
  providerConfig,
  tokenKeyring,
  type CalendarReturn,
  type Provider,
} from "./config";
import {
  accessToken,
  calendarSyncRequested,
  closeChannel,
  openChannel,
  publishBusy,
  runSync,
  schedulingSink,
  sealTokens,
  type BusySink,
} from "./core";
import {
  BusyItemRow,
  CalendarConnectionRow,
  PushedEventRow,
  StaffLinkRow,
  type CalendarConnection,
} from "./entities";
import { getOrm } from "./orm";
import { authorizeUrl, exchangeCode } from "./providers";

/*
 * A staff member connects their own Google / Microsoft calendar (the connection belongs to the
 * caller's user in the active tenant — nobody connects someone else's calendar):
 *
 *   connect    PKCE + state (SHA-256 stored with the sealed verifier, 10 min) → authorize URL
 *   callback   PUBLIC https GET per provider: state consumed once, code exchanged server-side
 *              with the provider's client secret, tokens sealed, first sync + push channel,
 *              302 → the caller's return target (`returnTo`, from an allow-list — never a URL):
 *                `app`      academorix://integrations/calendar/connected?provider=…&state=…
 *                `console`  <consoleUrl>/settings/calendar?provider=…&state=…
 *   settings   push (write our sessions) / free-busy (read busy times) switches
 *   disconnect channel stopped, tokens purged, busy times withdrawn from scheduling
 */

const STATE_TTL_MS = 10 * 60_000;

export interface CalendarConnectionWire {
  id: string;
  provider: string;
  status: string;
  pushEnabled: boolean;
  freeBusyEnabled: boolean;
  lastSyncAt: string | null;
  channelExpiresAt: string | null;
  statusReason: string | null;
}

const wire = (c: CalendarConnection): CalendarConnectionWire => ({
  id: c.id,
  provider: c.provider,
  status: c.status,
  pushEnabled: c.pushEnabled,
  freeBusyEnabled: c.freeBusyEnabled,
  lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
  channelExpiresAt: c.channelExpiresAt?.toISOString() ?? null,
  statusReason: c.statusReason ?? null,
});

function returnTarget(r: string | undefined): CalendarReturn {
  const t = r ?? "app";
  if (!(CALENDAR_RETURNS as readonly string[]).includes(t))
    throw APIError.invalidArgument("returnTo is app or console");
  return t as CalendarReturn;
}

function provider(p: string): Provider {
  if (!(PROVIDERS as readonly string[]).includes(p))
    throw APIError.invalidArgument("provider is google or microsoft");
  return p as Provider;
}

/** The caller's calendar connections in the active tenant. */
export const myCalendars = api(
  { expose: true, auth: true, method: "GET", path: "/calendar-sync/connections" },
  async (): Promise<{ connections: CalendarConnectionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(CalendarConnectionRow, { userId: a.userID as never, status: { $ne: "pending" } }),
      );
      return { connections: rows.map(wire) };
    }),
);

interface ConnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
  /**
   * Where the browser lands after consent: `app` (default, the mobile app's deep link) or
   * `console` (the console's Settings → Calendar). A name from an allow-list, never a URL.
   */
  returnTo?: string;
}

/** Start connecting the caller's own calendar: returns the provider's authorize URL. */
export const connectCalendar = api(
  { expose: true, auth: true, method: "POST", path: "/calendar-sync/connect" },
  async (
    req: ConnectRequest,
  ): Promise<{ authorizeUrl: string; state: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const p = provider(req.provider);
      const returnTo = returnTarget(req.returnTo);
      if (!calendarReturnUrl(returnTo))
        throw APIError.failedPrecondition(`the ${returnTo} return URL is not configured`);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `connectCalendar:${p}:${returnTo}`, key: req.idempotencyKey },
        async () => {
          const cfg = providerConfig(p);
          if (!cfg.clientId || !cfg.redirectUri)
            throw APIError.failedPrecondition(`${p} calendar is not configured`);
          const orm = await getOrm();
          const now = new Date();
          const c = await withTenant(orm, a, async (em) => {
            let row = await em.findOne(CalendarConnectionRow, {
              userId: a.userID as never,
              provider: p,
            });
            if (!row) {
              row = em.create(CalendarConnectionRow, {
                id: newPublicId("calendarLink") as never,
                tenantId: a.tenantID as never,
                userId: a.userID as never,
                provider: p,
                status: "pending",
                pushEnabled: true,
                freeBusyEnabled: true,
                createdAt: now,
                updatedAt: now,
              });
              await em.flush();
            }
            return row;
          });
          const state = randomToken();
          const pk = pkcePair();
          const hash = sha256Hex(state);
          const sealed = tokenKeyring().seal(pk.verifier, `calendar-verifier:${hash}`);
          const expiresAt = new Date(now.getTime() + STATE_TTL_MS);
          await withGlobal(orm, (em) =>
            em.execute(
              `INSERT INTO calendar_oauth_states (state_hash, provider, tenant_id, connection_id, user_id,
               verifier_key_id, verifier_blob, expires_at, return_to, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, now())`,
              [
                hash,
                p,
                fromPublicId("tenant", a.tenantID),
                fromPublicId("calendarLink", c.id),
                fromPublicId("user", a.userID),
                sealed.keyId,
                sealed.blob,
                expiresAt,
                returnTo,
              ],
            ),
          );
          return {
            authorizeUrl: authorizeUrl(p, state, pk.challenge),
            state,
            expiresAt: expiresAt.toISOString(),
          };
        },
      );
    }),
);

export interface CalendarCallbackOutcome {
  status: 302 | 400;
  location: string | null;
  outcome: "connected" | "failed" | "invalid";
}

/** The callback's logic (exported for tests with recorded provider responses). */
export async function handleCalendarCallback(
  p: Provider,
  q: { code?: string | null; state?: string | null; error?: string | null },
  sink: BusySink = schedulingSink,
): Promise<CalendarCallbackOutcome> {
  const state = q.state ?? "";
  if (!state || state.length > 200) return { status: 400, location: null, outcome: "invalid" };
  const hash = sha256Hex(state);
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<
      {
        tenant_id: string;
        connection_id: string;
        user_id: string;
        verifier_key_id: string;
        verifier_blob: string;
        return_to: string;
      }[]
    >(
      `UPDATE calendar_oauth_states SET completed_at = now()
        WHERE state_hash = ? AND provider = ? AND completed_at IS NULL AND expires_at > now()
        RETURNING tenant_id::text, connection_id::text, user_id::text, verifier_key_id, verifier_blob,
                  return_to`,
      [hash, p],
    ),
  );
  const s = rows[0];
  if (!s) return { status: 400, location: null, outcome: "invalid" };
  // The stored target was checked against the allow-list at connect (and by the column's CHECK).
  const base = calendarReturnUrl(s.return_to === "console" ? "console" : "app");
  if (!base) return { status: 400, location: null, outcome: "invalid" };
  const back = (err?: string) =>
    `${base}?provider=${p}&state=${encodeURIComponent(state)}${err ? `&error=${encodeURIComponent(err)}` : ""}`;
  const finish = (o: string) =>
    withGlobal(orm, (em) =>
      em.execute("UPDATE calendar_oauth_states SET outcome = ? WHERE state_hash = ?", [o, hash]),
    );
  if (q.error || !q.code) {
    await finish("failed");
    return { status: 302, location: back(q.error ?? "cancelled"), outcome: "failed" };
  }
  const tenantId = toPublicId("tenant", s.tenant_id);
  const connectionId = toPublicId("calendarLink", s.connection_id);
  try {
    const verifier = tokenKeyring().open(
      { keyId: s.verifier_key_id, blob: s.verifier_blob },
      `calendar-verifier:${hash}`,
    );
    const tokens = await exchangeCode(p, q.code, verifier);
    const now = new Date();
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const c = await em.findOneOrFail(CalendarConnectionRow, { id: connectionId as never });
      Object.assign(c, sealTokens(connectionId, tokens), {
        status: "connected",
        statusReason: null,
        syncToken: null,
        updatedAt: now,
      });
      await em.flush();
    });
    await finish("connected");
    await recordSystemAudit(tenantId, "Calendar OAuth callback", {
      action: "calendar_connection.connected",
      scopePath: "root",
      target: { type: "calendar_connection", id: connectionId, label: p },
    });
    try {
      await runSync(tenantId, connectionId, sink);
      await openChannel(tenantId, connectionId);
    } catch (e) {
      log.warn("calendar first sync / channel deferred", {
        connectionId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
    return { status: 302, location: back(), outcome: "connected" };
  } catch (e) {
    await finish("failed");
    log.warn("calendar connect failed", {
      connectionId,
      error: e instanceof Error ? e.name : "unknown",
    });
    return { status: 302, location: back("connect_failed"), outcome: "failed" };
  }
}

/** OAuth callbacks per network (L.6): a person needs one or two; a state guesser is stopped. */
export const CALLBACK_RULE: RateLimitRule = {
  bucket: "calendar-callback-ip",
  max: 30,
  windowMs: 10 * 60_000,
};

function callbackEndpoint(p: Provider) {
  return async (req: { url?: string; headers: IncomingHttpHeaders }, resp: ServerResponse) => {
    if (await refusedRaw(publicLimits, CALLBACK_RULE, req.headers, resp)) return;
    const url = new URL(req.url ?? "/", "http://callback.local");
    let r: CalendarCallbackOutcome;
    try {
      r = await handleCalendarCallback(p, {
        code: url.searchParams.get("code"),
        state: url.searchParams.get("state"),
        error: url.searchParams.get("error"),
      });
    } catch {
      r = { status: 400, location: null, outcome: "invalid" };
    }
    resp.setHeader("cache-control", "no-store");
    if (r.location) {
      resp.statusCode = 302;
      resp.setHeader("location", r.location);
      resp.end();
    } else {
      resp.statusCode = 400;
      resp.setHeader("content-type", "text/plain; charset=utf-8");
      resp.end("This calendar link has expired. Start again from Academorix.");
    }
  };
}

/** PUBLIC by necessity: Google redirects the browser here after consent. */
export const googleCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/calendar/google/callback",
    sensitive: true,
  },
  async (req, resp) => callbackEndpoint("google")(req, resp),
);

/** PUBLIC by necessity: Microsoft redirects the browser here after consent. */
export const microsoftCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/calendar/microsoft/callback",
    sensitive: true,
  },
  async (req, resp) => callbackEndpoint("microsoft")(req, resp),
);

interface SettingsRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
  pushEnabled?: boolean;
  freeBusyEnabled?: boolean;
}

/** Switch pushing sessions / reading free-busy for the caller's calendar. */
export const calendarSettings = api(
  { expose: true, auth: true, method: "POST", path: "/calendar-sync/settings" },
  async (req: SettingsRequest): Promise<CalendarConnectionWire> =>
    guard(async () => {
      const a = tenantCaller();
      const p = provider(req.provider);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `calendarSettings:${p}`, key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const c = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(CalendarConnectionRow, {
              userId: a.userID as never,
              provider: p,
            });
            if (!row || row.status === "pending") throw APIError.notFound("calendar not connected");
            if (req.pushEnabled !== undefined) row.pushEnabled = req.pushEnabled;
            if (req.freeBusyEnabled !== undefined) row.freeBusyEnabled = req.freeBusyEnabled;
            row.updatedAt = new Date();
            await em.flush();
            return row;
          });
          if (req.freeBusyEnabled !== undefined && c.status === "connected")
            await publishBusy(a.tenantID, c, schedulingSink);
          return wire(c);
        },
      );
    }),
);

/** Queue a sync of the caller's calendar now. */
export const syncCalendarNow = api(
  { expose: true, auth: true, method: "POST", path: "/calendar-sync/sync" },
  async (req: { provider: string }): Promise<{ queued: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const p = provider(req.provider);
      const orm = await getOrm();
      const c = await withTenant(orm, a, (em) =>
        em.findOne(CalendarConnectionRow, { userId: a.userID as never, provider: p }),
      );
      if (!c || c.status !== "connected") throw APIError.notFound("calendar not connected");
      await calendarSyncRequested.publish({
        tenantId: a.tenantID,
        connectionId: c.id,
        reason: "manual",
      });
      return { queued: true };
    }),
);

interface DisconnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
}

/** Stop the channel, purge the tokens and busy times, withdraw them from scheduling. */
export const disconnectCalendar = api(
  { expose: true, auth: true, method: "POST", path: "/calendar-sync/disconnect" },
  async (req: DisconnectRequest): Promise<CalendarConnectionWire> =>
    guard(async () => {
      const a = tenantCaller();
      const p = provider(req.provider);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `disconnectCalendar:${p}`, key: req.idempotencyKey },
        () =>
          disconnectCore(a.tenantID, a.userID, p, schedulingSink, async (c) =>
            recordAudit(a, a.tenantID, {
              action: "calendar_connection.disconnected",
              scopePath: "root",
              target: { type: "calendar_connection", id: c.id, label: p },
              idempotencyKey: req.idempotencyKey ?? null,
            }),
          ),
      );
    }),
);

export async function disconnectCore(
  tenantId: string,
  userId: string,
  p: Provider,
  sink: BusySink,
  audit: (c: CalendarConnection) => Promise<void>,
): Promise<CalendarConnectionWire> {
  const orm = await getOrm();
  const c = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(CalendarConnectionRow, { userId: userId as never, provider: p }),
  );
  if (!c || c.status === "pending") throw APIError.notFound("calendar not connected");
  let token: string | null = null;
  try {
    token = c.status === "connected" ? await accessToken(tenantId, c.id) : null;
  } catch {
    token = null;
  }
  if (c.channelId)
    await closeChannel(
      tenantId,
      c.id,
      p,
      { id: c.channelId, resourceId: c.channelResourceId ?? null },
      token,
    );
  const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOneOrFail(CalendarConnectionRow, { id: c.id as never });
    Object.assign(row, {
      status: "revoked",
      statusReason: "Disconnected",
      tokenBlob: null,
      tokenKeyId: null,
      tokenExpiresAt: null,
      syncToken: null,
      channelId: null,
      channelResourceId: null,
      channelExpiresAt: null,
      updatedAt: new Date(),
    });
    await em.nativeDelete(BusyItemRow, { connectionId: c.id as never });
    await em.nativeDelete(PushedEventRow, { connectionId: c.id as never });
    await em.flush();
    return row;
  });
  await publishBusy(tenantId, done, sink, true);
  await audit(done);
  return wire(done);
}

// --- the staff read model (fed by the staff owner) -------------------------------------------------------

/** Internal: replace which staff records a user is (people / HR own the mapping). */
export const syncStaffLinks = api(
  { expose: false, auth: true, method: "POST", path: "/internal/calendar-sync/staff-links" },
  async (req: { userId: string; staffIds: string[] }): Promise<{ links: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.userId);
      for (const s of req.staffIds) fromPublicId("staff", s);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        await em.nativeDelete(StaffLinkRow, { userId: req.userId as never });
        const now = new Date();
        for (const staffId of new Set(req.staffIds))
          em.create(StaffLinkRow, {
            userId: req.userId as never,
            staffId: staffId as never,
            tenantId: a.tenantID as never,
            updatedAt: now,
          });
        await em.flush();
        return { links: new Set(req.staffIds).size };
      });
    }),
);

/**
 * `tenancy.staff-changed` → the user ↔ staff link (replaces callers of `syncStaffLinks`, kept
 * for tests / the dev seed). A staff record belongs to one login; `left` drops its link.
 */
export async function onStaffChanged(msg: StaffChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const s = msg.staff;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    await em.nativeDelete(StaffLinkRow, { staffId: s.staffId as never });
    if (msg.kind === "saved" && s.userId)
      em.create(StaffLinkRow, {
        userId: s.userId as never,
        staffId: s.staffId as never,
        tenantId: msg.tenantId as never,
        staffName: s.name,
        updatedAt: new Date(),
      });
    await em.flush();
  });
}

export const _staffLinks = new Subscription(staffChanged, "calendar-sync-staff-links", {
  handler: onStaffChanged,
});
