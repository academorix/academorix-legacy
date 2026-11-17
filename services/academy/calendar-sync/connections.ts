import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";

import { api } from "encore.dev/api";
import { pkcePair, randomToken, sha256Hex } from "@academorix/backend-kit/token-crypto";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import type { ActionContext, Caller } from "../../lib/kit/action";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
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
  publishBusy,
  schedulingSink,
  type BusySink,
} from "./core";
import {
  BusyItemRow,
  CalendarConnectionRow,
  PushedEventRow,
  type CalendarConnection,
} from "./entities";
import { getOrm } from "./orm";
import { authorizeUrl } from "./providers";
import {
  wire,
  type CalendarConnectionWire,
  type ConnectRequest,
  type DisconnectRequest,
  type SettingsRequest,
} from "./wire";

/*
 * A staff member connects their own Google / Microsoft calendar (the connection belongs to the
 * caller's user in the active tenant — nobody connects someone else's calendar):
 *
 *   connect    PKCE + state (SHA-256 stored with the sealed verifier, 10 min) → authorize URL
 *   callback   PUBLIC https GET per provider (callback.ts): state consumed once, code exchanged
 *              server-side with the provider's client secret, tokens sealed, first sync + push
 *              channel, 302 → the caller's return target (`returnTo`, from an allow-list —
 *              never a URL):
 *                `app`      academorix://integrations/calendar/connected?provider=…&state=…
 *                `console`  <consoleUrl>/settings/calendar?provider=…&state=…
 *   settings   push (write our sessions) / free-busy (read busy times) switches
 *   disconnect channel stopped, tokens purged, busy times withdrawn from scheduling
 *
 * `myCalendars` and `calendarSettings` are generated (service.declaration.ts): their handlers are
 * the plain functions below. The other three endpoints stay by hand (handWritten there).
 */

const STATE_TTL_MS = 10 * 60_000;

export function returnTarget(r: string | undefined): CalendarReturn {
  const t = r ?? "app";
  if (!(CALENDAR_RETURNS as readonly string[]).includes(t))
    throw coded.invalidArgument(
      "calendar_sync_returnto_is_app_or_console",
      "returnTo is app or console",
    );
  return t as CalendarReturn;
}

export function provider(p: string): Provider {
  if (!(PROVIDERS as readonly string[]).includes(p))
    throw coded.invalidArgument(
      "calendar_sync_provider_is_google_or_microsoft",
      "provider is google or microsoft",
    );
  return p as Provider;
}

/** Body of `myCalendars`: the caller's calendar connections in the active tenant. */
export async function myCalendarsHandler({
  a,
  em,
}: ActionContext): Promise<{ connections: CalendarConnectionWire[] }> {
  const rows = await em.find(CalendarConnectionRow, {
    userId: a.userID as never,
    status: { $ne: "pending" },
  });
  return { connections: rows.map(wire) };
}

/** Input check of `calendarSettings`: the provider, before the replay; its answer is the handler's. */
export function prepareCalendarSettings(req: SettingsRequest): Provider {
  return provider(req.provider);
}

/** Body of `calendarSettings`: switch pushing sessions / reading free-busy; answers the row. */
export async function calendarSettingsHandler(
  { a, em }: ActionContext,
  req: SettingsRequest,
  p: Provider,
): Promise<CalendarConnection> {
  const row = await em.findOne(CalendarConnectionRow, {
    userId: a.userID as never,
    provider: p,
  });
  if (!row || row.status === "pending")
    throw coded.notFound("calendar_sync_calendar_not_connected", "calendar not connected");
  if (req.pushEnabled !== undefined) row.pushEnabled = req.pushEnabled;
  if (req.freeBusyEnabled !== undefined) row.freeBusyEnabled = req.freeBusyEnabled;
  row.updatedAt = new Date();
  await em.flush();
  return row;
}

/** After the commit of `calendarSettings`: publish the busy times when the switch changed. */
export async function finishCalendarSettings(
  c: CalendarConnection,
  a: Caller,
  req: SettingsRequest,
): Promise<CalendarConnectionWire> {
  if (req.freeBusyEnabled !== undefined && c.status === "connected")
    await publishBusy(a.tenantID, c, schedulingSink);
  return wire(c);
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
        throw coded.failedPrecondition(
          "calendar_sync_return_url_is_not_configured",
          `the ${returnTo} return URL is not configured`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `connectCalendar:${p}:${returnTo}`,
          key: req.idempotencyKey,
        },
        async () => {
          const cfg = providerConfig(p);
          if (!cfg.clientId || !cfg.redirectUri)
            throw coded.failedPrecondition(
              "calendar_sync_calendar_is_not_configured",
              `${p} calendar is not configured`,
            );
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
      if (!c || c.status !== "connected")
        throw coded.notFound("calendar_sync_calendar_not_connected", "calendar not connected");
      await calendarSyncRequested.publish({
        tenantId: a.tenantID,
        connectionId: c.id,
        reason: "manual",
      });
      return { queued: true };
    }),
);

/** Stop the channel, purge the tokens and busy times, withdraw them from scheduling. */
export const disconnectCalendar = api(
  { expose: true, auth: true, method: "POST", path: "/calendar-sync/disconnect" },
  async (req: DisconnectRequest): Promise<CalendarConnectionWire> =>
    guard(async () => {
      const a = tenantCaller();
      const p = provider(req.provider);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `disconnectCalendar:${p}`,
          key: req.idempotencyKey,
        },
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
  if (!c || c.status === "pending")
    throw coded.notFound("calendar_sync_calendar_not_connected", "calendar not connected");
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
