import { fakeProviders } from "../../../../../../lib/provider-mode";
import { calendarFetch, providerConfig, type Provider } from "../services/config";

/*
 * Google Calendar and Microsoft Graph, without SDKs. Reads are FREE/BUSY ONLY: every read asks
 * for times (Google `fields=`, Graph `$select=`) and the parsers keep nothing but id, start,
 * end and whether the slot is busy — a title that arrives anyway is dropped here and never
 * reaches a table, a log or an event.
 */

export class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`calendar provider returned ${status} (${code})`);
    this.name = "ProviderError";
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface SyncItem {
  id: string;
  /** null = deleted / cancelled / free (remove it). */
  start: string | null;
  end: string | null;
}

export interface SyncPage {
  items: SyncItem[];
  /** Pass back next time (Google nextSyncToken / Graph deltaLink). */
  nextSyncToken: string | null;
  /** The provider dropped our sync state (410): start over with a full window. */
  resync: boolean;
}

export interface PushEvent {
  title: string;
  startsAt: string;
  endsAt: string;
  location: string | null;
}

const AUTH: Record<Provider, { authorize: string; token: string; scope: string }> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/calendar.events",
  },
  microsoft: {
    authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "offline_access Calendars.ReadWrite",
  },
};

const GCAL = "https://www.googleapis.com/calendar/v3";
const GRAPH = "https://graph.microsoft.com/v1.0";

export function authorizeUrl(p: Provider, state: string, challenge: string): string {
  const cfg = providerConfig(p);
  // A preview's sandbox (row 14.25) has no provider sign-in page: the browser goes straight to
  // our callback, whose code exchange the recorded payloads answer.
  if (fakeProviders()) {
    const back = new URL(cfg.redirectUri);
    back.searchParams.set("code", "preview-sandbox-code");
    back.searchParams.set("state", state);
    return back.toString();
  }
  const u = new URL(AUTH[p].authorize);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", AUTH[p].scope);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (p === "google") {
    u.searchParams.set("access_type", "offline");
    u.searchParams.set("prompt", "consent");
  } else u.searchParams.set("response_mode", "query");
  return u.toString();
}

async function body(res: Response): Promise<Record<string, unknown>> {
  const t = await res.text();
  try {
    return t ? (JSON.parse(t) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function tokenCall(
  p: Provider,
  form: Record<string, string>,
  previousRefresh?: string,
): Promise<TokenSet> {
  const cfg = providerConfig(p);
  const res = await calendarFetch(AUTH[p].token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret(),
      ...form,
    }).toString(),
  });
  const b = await body(res);
  if (!res.ok)
    throw new ProviderError(res.status, typeof b.error === "string" ? b.error : "token_error");
  const access = b.access_token;
  const refresh = (b.refresh_token as string | undefined) ?? previousRefresh;
  if (typeof access !== "string" || !refresh) throw new ProviderError(502, "bad_token_response");
  return {
    accessToken: access,
    refreshToken: refresh,
    expiresAt: Date.now() + Number(b.expires_in ?? 3600) * 1000,
  };
}

export const exchangeCode = (p: Provider, code: string, verifier: string) =>
  tokenCall(p, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: providerConfig(p).redirectUri,
  });

/** Google keeps the refresh token; Microsoft rotates it (both handled). */
export const refreshToken = (p: Provider, rt: string) =>
  tokenCall(p, { grant_type: "refresh_token", refresh_token: rt }, rt);

async function call(
  token: string,
  url: string,
  init: { method?: string; json?: unknown; headers?: Record<string, string> } = {},
): Promise<Record<string, unknown>> {
  const res = await calendarFetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  if (res.status === 204) return {};
  const b = await body(res);
  if (!res.ok) {
    const err = b.error as { code?: string; message?: string } | string | undefined;
    throw new ProviderError(res.status, typeof err === "string" ? err : (err?.code ?? "error"));
  }
  return b;
}

// --- reads (times only) --------------------------------------------------------------------------

type GTime = { dateTime?: string; date?: string } | undefined;
const gTime = (t: GTime) =>
  t?.dateTime
    ? new Date(t.dateTime).toISOString()
    : t?.date
      ? new Date(`${t.date}T00:00:00Z`).toISOString()
      : null;

/** Google: events.list with a sync token (or a full window), fields restricted to times. */
async function syncGoogle(
  token: string,
  syncToken: string | null,
  window: { from: Date; to: Date },
): Promise<SyncPage> {
  const items: SyncItem[] = [];
  let pageToken: string | null = null;
  let next: string | null = null;
  do {
    const u = new URL(`${GCAL}/calendars/primary/events`);
    u.searchParams.set("singleEvents", "true");
    u.searchParams.set("showDeleted", "true");
    u.searchParams.set("maxResults", "250");
    u.searchParams.set(
      "fields",
      "items(id,status,transparency,start,end),nextPageToken,nextSyncToken",
    );
    if (syncToken) u.searchParams.set("syncToken", syncToken);
    else {
      u.searchParams.set("timeMin", window.from.toISOString());
      u.searchParams.set("timeMax", window.to.toISOString());
    }
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    let b: Record<string, unknown>;
    try {
      b = await call(token, u.toString());
    } catch (e) {
      if (e instanceof ProviderError && e.status === 410)
        return { items: [], nextSyncToken: null, resync: true };
      throw e;
    }
    for (const it of (b.items as Record<string, unknown>[] | undefined) ?? []) {
      const free = it.status === "cancelled" || it.transparency === "transparent";
      items.push({
        id: String(it.id),
        start: free ? null : gTime(it.start as GTime),
        end: free ? null : gTime(it.end as GTime),
      });
    }
    pageToken = (b.nextPageToken as string | undefined) ?? null;
    next = (b.nextSyncToken as string | undefined) ?? next;
  } while (pageToken);
  return { items, nextSyncToken: next, resync: false };
}

type MTime = { dateTime?: string; timeZone?: string } | undefined;
/** Graph times are wall times in `timeZone`; we ask for UTC (Prefer header), so append Z. */
const mTime = (t: MTime) =>
  t?.dateTime
    ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(t.dateTime) ? t.dateTime : `${t.dateTime}Z`).toISOString()
    : null;

/** Graph: calendarView/delta (the deltaLink is the sync token), $select restricted to times. */
async function syncMicrosoft(
  token: string,
  deltaLink: string | null,
  window: { from: Date; to: Date },
): Promise<SyncPage> {
  const items: SyncItem[] = [];
  let url: string | null = deltaLink;
  if (!url) {
    const u = new URL(`${GRAPH}/me/calendarView/delta`);
    u.searchParams.set("startDateTime", window.from.toISOString());
    u.searchParams.set("endDateTime", window.to.toISOString());
    u.searchParams.set("$select", "start,end,showAs,isCancelled");
    url = u.toString();
  }
  let next: string | null = null;
  while (url) {
    let b: Record<string, unknown>;
    try {
      b = await call(token, url, {
        headers: { Prefer: 'odata.maxpagesize=200, outlook.timezone="UTC"' },
      });
    } catch (e) {
      if (e instanceof ProviderError && e.status === 410)
        return { items: [], nextSyncToken: null, resync: true };
      throw e;
    }
    for (const it of (b.value as Record<string, unknown>[] | undefined) ?? []) {
      const gone = "@removed" in it || it.isCancelled === true || it.showAs === "free";
      items.push({
        id: String(it.id),
        start: gone ? null : mTime(it.start as MTime),
        end: gone ? null : mTime(it.end as MTime),
      });
    }
    url = (b["@odata.nextLink"] as string | undefined) ?? null;
    next = (b["@odata.deltaLink"] as string | undefined) ?? next;
  }
  return { items, nextSyncToken: next, resync: false };
}

export const syncChanges = (
  p: Provider,
  token: string,
  syncToken: string | null,
  window: { from: Date; to: Date },
) =>
  p === "google" ? syncGoogle(token, syncToken, window) : syncMicrosoft(token, syncToken, window);

// --- push channels ------------------------------------------------------------------------------

export interface Channel {
  id: string;
  resourceId: string | null;
  expiresAt: Date;
}

/** Google events.watch (≤ 7 days) / Graph subscription on me/events (≤ 4230 minutes). */
export async function watch(
  p: Provider,
  token: string,
  channelId: string,
  channelToken: string,
): Promise<Channel> {
  const cfg = providerConfig(p);
  if (p === "google") {
    const exp = Date.now() + 7 * 86_400_000;
    const b = await call(token, `${GCAL}/calendars/primary/events/watch`, {
      method: "POST",
      json: {
        id: channelId,
        type: "web_hook",
        address: cfg.notifyUrl,
        token: channelToken,
        expiration: exp,
      },
    });
    return {
      id: channelId,
      resourceId: (b.resourceId as string | undefined) ?? null,
      expiresAt: new Date(Number(b.expiration ?? exp)),
    };
  }
  const exp = new Date(Date.now() + 4200 * 60_000);
  const b = await call(token, `${GRAPH}/subscriptions`, {
    method: "POST",
    json: {
      changeType: "created,updated,deleted",
      notificationUrl: cfg.notifyUrl,
      resource: "me/events",
      expirationDateTime: exp.toISOString(),
      clientState: channelToken,
    },
  });
  return {
    id: String(b.id),
    resourceId: null,
    expiresAt: new Date(String(b.expirationDateTime ?? exp.toISOString())),
  };
}

/** Graph renews in place; Google channels can't be renewed (the caller watches anew + stops). */
export async function renewMicrosoft(token: string, subscriptionId: string): Promise<Date> {
  const exp = new Date(Date.now() + 4200 * 60_000);
  const b = await call(token, `${GRAPH}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: "PATCH",
    json: { expirationDateTime: exp.toISOString() },
  });
  return new Date(String(b.expirationDateTime ?? exp.toISOString()));
}

export async function stopWatch(
  p: Provider,
  token: string,
  ch: { id: string; resourceId: string | null },
): Promise<void> {
  try {
    if (p === "google")
      await call(token, `${GCAL}/channels/stop`, {
        method: "POST",
        json: { id: ch.id, resourceId: ch.resourceId },
      });
    else
      await call(token, `${GRAPH}/subscriptions/${encodeURIComponent(ch.id)}`, {
        method: "DELETE",
      });
  } catch (e) {
    if (!(e instanceof ProviderError && (e.status === 404 || e.status === 410))) throw e;
  }
}

// --- writing our sessions ---------------------------------------------------------------------------

export async function upsertEvent(
  p: Provider,
  token: string,
  externalId: string | null,
  e: PushEvent,
): Promise<string> {
  if (p === "google") {
    const json = {
      summary: e.title,
      location: e.location ?? undefined,
      start: { dateTime: e.startsAt },
      end: { dateTime: e.endsAt },
      source: { title: "Academorix", url: "https://academorix.app" },
    };
    const b = externalId
      ? await call(token, `${GCAL}/calendars/primary/events/${encodeURIComponent(externalId)}`, {
          method: "PATCH",
          json,
        })
      : await call(token, `${GCAL}/calendars/primary/events`, { method: "POST", json });
    return String(b.id ?? externalId);
  }
  const json = {
    subject: e.title,
    location: e.location ? { displayName: e.location } : undefined,
    start: { dateTime: e.startsAt.replace(/Z$/, ""), timeZone: "UTC" },
    end: { dateTime: e.endsAt.replace(/Z$/, ""), timeZone: "UTC" },
  };
  const b = externalId
    ? await call(token, `${GRAPH}/me/events/${encodeURIComponent(externalId)}`, {
        method: "PATCH",
        json,
      })
    : await call(token, `${GRAPH}/me/events`, { method: "POST", json });
  return String(b.id ?? externalId);
}

export async function deleteEvent(p: Provider, token: string, externalId: string): Promise<void> {
  const url =
    p === "google"
      ? `${GCAL}/calendars/primary/events/${encodeURIComponent(externalId)}`
      : `${GRAPH}/me/events/${encodeURIComponent(externalId)}`;
  try {
    await call(token, url, { method: "DELETE" });
  } catch (e) {
    if (!(e instanceof ProviderError && (e.status === 404 || e.status === 410))) throw e;
  }
}
