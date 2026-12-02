// The status file at the edge (ACA-2938): `GET /_status.json` on the hosts that switch to the outage
// page (the console's hosts, Ops, Oversight). The console, Ops and the phone app read it for their
// incident banner. It lives at the edge, not the API, so it answers while the API is down.
//
// Where it comes from: the cron (every minute, src/index.ts `scheduled`) reads the status page's PUBLIC
// feed (`STATUS_FEED_URL`, `https://status.academorix.com/feed.rss`; no token of any kind), reduces it
// with src/status-feed.ts and keeps the answer in KV under STATUS_KEY, in the namespace the maintenance
// switch already uses (binding MAINTENANCE; its own key, never a `maintenance:` one). It writes only a
// change, or the same answer again once it is HEARTBEAT_MS old, so the read time stays fresh at about
// 300 writes a day at most. A feed that cannot be read or is not a feed changes nothing.
//
// Serving: one in-isolate copy for READ_CACHE_MS, so KV is read at most once per 30 s per isolate. An
// answer older than STALE_MS (the feed has not been read for a quarter of an hour), no answer at all,
// or no binding is served as "operational": the banner never shows on a guess. A KV failure keeps the
// last answer. The response is public, short-lived (`max-age=30`), never personal, and never indexed.
//
// STAGING ONLY: STATUS_OVERRIDE_KEY forces a state by hand for a test (staging reads the production
// feed, so there is no other way to see a banner there). Outside staging the key is never read.
// Runbook: apps/academorix/docs/src/internal/runbooks/incident.md, "Status in the product".

import type { MaintenanceKv } from "./maintenance.ts";
import {
  cleanTitle,
  type MaintenancePhase,
  operational,
  parseStatusFeed,
  parseStoredStatus,
  sameStatus,
  type StatusFile,
} from "./status-feed.ts";

/** The same-origin path of the status file. A copy lives in packages/academorix/domain (a test pins it). */
export const STATUS_FILE_PATH = "/_status.json";
/** The KV key of the kept answer (namespace MAINTENANCE). */
export const STATUS_KEY = "status:file";
/** The public status page; the feed's links must point here. */
export const STATUS_URL = "https://status.academorix.com";
/** The feed read when `STATUS_FEED_URL` is not set. */
export const DEFAULT_FEED_URL = `${STATUS_URL}/feed.rss`;
/** How long an isolate keeps its copy. */
export const READ_CACHE_MS = 30_000;
/** An answer the cron has not confirmed for this long is not served. */
export const STALE_MS = 15 * 60_000;
/** The cron writes the same answer again after this long, so its read time stays fresh. */
export const HEARTBEAT_MS = 5 * 60_000;
/** How long the cron waits for the feed. */
export const FEED_TIMEOUT_MS = 5_000;

/** What the cron fetches the feed with (the global `fetch` by default; a stand-in in tests). */
export type FeedFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface StatusEnv {
  MAINTENANCE?: MaintenanceKv;
  /** "staging" | "production" (wrangler.jsonc `vars`): STATUS_OVERRIDE_KEY is read in staging only. */
  EDGE_ENV?: string;
  /** The status page's public feed (wrangler.jsonc `vars`; not a secret). */
  STATUS_FEED_URL?: string;
}

/** The feed URL, only ever https; anything else falls back to the default. */
export function feedUrl(env: StatusEnv): string {
  const v = env.STATUS_FEED_URL?.trim();
  if (!v) return DEFAULT_FEED_URL;
  try {
    return new URL(v).protocol === "https:" ? v : DEFAULT_FEED_URL;
  } catch {
    return DEFAULT_FEED_URL;
  }
}

/** The status page the feed belongs to (its origin), which the file's links must stay on. */
export function statusPageOf(feed: string): string {
  try {
    return new URL(feed).origin;
  } catch {
    return STATUS_URL;
  }
}

/** The feed's text, or null on any failure (timeout, non-2xx, network). */
export async function readFeedText(url: string, f: FeedFetch = fetch): Promise<string | null> {
  try {
    const res = await f(url, {
      method: "GET",
      headers: { Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9" },
      cache: "no-store",
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    } as RequestInit);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * One cron run: read the feed, and write the answer when it changed or its heartbeat is due. Returns
 * what was written, or null when nothing was (no binding, an unreadable feed, nothing new).
 */
export async function runStatusCron(
  env: StatusEnv,
  now: number,
  f: FeedFetch = fetch,
): Promise<StatusFile | null> {
  const kv = env.MAINTENANCE;
  if (!kv) return null;
  const url = feedUrl(env);
  const text = await readFeedText(url, f);
  if (text === null) return null;
  const next = parseStatusFeed(text, now, statusPageOf(url));
  if (!next) return null;
  let prev: StatusFile | null = null;
  try {
    prev = parseStoredStatus(await kv.get(STATUS_KEY));
  } catch {
    prev = null;
  }
  const fresh =
    prev?.checkedAt !== null &&
    prev?.checkedAt !== undefined &&
    now - Date.parse(prev.checkedAt) < HEARTBEAT_MS;
  if (sameStatus(prev, next) && fresh) return null;
  await kv.put(STATUS_KEY, JSON.stringify(next));
  return next;
}

let held: { at: number; file: StatusFile | null } | null = null;

/** Test hook: forget the in-isolate copy. */
export function resetStatusCache(): void {
  held = null;
  heldOverride = null;
}

/** The kept answer, read at most once per READ_CACHE_MS per isolate; null when there is none. */
export async function readStatus(
  kv: MaintenanceKv | undefined,
  now: number,
): Promise<StatusFile | null> {
  if (!kv) return null;
  if (held && now - held.at < READ_CACHE_MS) return held.file;
  let file: StatusFile | null;
  try {
    file = parseStoredStatus(await kv.get(STATUS_KEY));
  } catch {
    file = held?.file ?? null;
  }
  held = { at: now, file };
  return file;
}

/** What is served: the kept answer while the cron keeps confirming it, otherwise "operational". */
export function servedStatus(file: StatusFile | null, now: number): StatusFile {
  if (!file || !file.checkedAt) return operational(file?.url ?? STATUS_URL, null);
  const age = now - Date.parse(file.checkedAt);
  if (Number.isNaN(age) || age > STALE_MS) return operational(STATUS_URL, file.checkedAt);
  return file;
}

/**
 * STAGING ONLY (CTO ruling, ACA-2938 r2). Staging reads the production feed, so a tester forces the
 * banner's state by hand with this key, in the same namespace (MAINTENANCE):
 *
 *   {"state":"incident"|"maintenance"|"operational","phase":"planned"|"running","title":"…",
 *    "until":"<ISO time>","ref":"…"}
 *
 * `phase` is for maintenance (default "running"); `title` is optional (cut to TITLE_MAX); `until`, when
 * set, ends the override at that time; `ref` (1 to 64 of A-Z a-z 0-9 _ -) gives a new dismiss key
 * (the file's id is `override/<ref>`, default `override/staging`). While it stands it wins over the
 * feed's answer. Anything unreadable, or an `until` in the past, is ignored. Outside staging
 * (EDGE_ENV other than OVERRIDE_ENV) the key is never even read, so it cannot reach a production
 * banner (src/status.test.ts proves it). Delete the key to end it. Runbook: incident.md section 6.
 */
export const STATUS_OVERRIDE_KEY = "status:override";
/** The one environment the override is honoured in. */
export const OVERRIDE_ENV = "staging";

/** A stored override → the file it forces, or null (absent, unreadable, or its `until` passed). */
export function parseOverride(raw: string | null, now: number): StatusFile | null {
  if (!raw) return null;
  let v: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    v = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const state = v.state;
  if (state !== "operational" && state !== "incident" && state !== "maintenance") return null;
  if (v.until !== undefined && v.until !== null) {
    const until = typeof v.until === "string" ? Date.parse(v.until) : Number.NaN;
    if (Number.isNaN(until) || until <= now) return null;
  }
  const checkedAt = new Date(now).toISOString();
  if (state === "operational") return operational(STATUS_URL, checkedAt);
  const phase: MaintenancePhase | null =
    state === "maintenance" ? (v.phase === "planned" ? "planned" : "running") : null;
  const title = typeof v.title === "string" && v.title.trim() ? cleanTitle(v.title) : null;
  const ref = typeof v.ref === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v.ref) ? v.ref : "staging";
  return {
    v: 1,
    state,
    phase,
    title: title || null,
    start: null,
    end: null,
    url: STATUS_URL,
    id: `override/${ref}`,
    checkedAt,
  };
}

let heldOverride: { at: number; raw: string | null } | null = null;

/**
 * The override in force, or null. Staging only: in any other environment this returns null without
 * touching KV. Read at most once per READ_CACHE_MS per isolate; a KV failure is no override.
 */
export async function readOverride(env: StatusEnv, now: number): Promise<StatusFile | null> {
  if (env.EDGE_ENV !== OVERRIDE_ENV || !env.MAINTENANCE) return null;
  let raw: string | null;
  if (heldOverride && now - heldOverride.at < READ_CACHE_MS) raw = heldOverride.raw;
  else {
    try {
      raw = await env.MAINTENANCE.get(STATUS_OVERRIDE_KEY);
    } catch {
      raw = null;
    }
    heldOverride = { at: now, raw };
  }
  return parseOverride(raw, now);
}

/** Whether a request is for the status file (GET or HEAD only). */
export const isStatusRequest = (req: Request, url: URL): boolean =>
  url.pathname === STATUS_FILE_PATH && (req.method === "GET" || req.method === "HEAD");

/** The status file's response. `security` is the edge's header set (src/index.ts). */
export async function statusResponse(
  req: Request,
  env: StatusEnv,
  now: number,
  security: Readonly<Record<string, string>>,
  edgeHeader: string,
): Promise<Response> {
  // Staging only: a hand-set override wins (readOverride is null everywhere else).
  const forced = await readOverride(env, now);
  const file = forced ?? servedStatus(await readStatus(env.MAINTENANCE, now), now);
  return new Response(req.method === "HEAD" ? null : JSON.stringify(file), {
    status: 200,
    headers: {
      ...security,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=30",
      "X-Robots-Tag": "noindex, nofollow",
      [edgeHeader]: "status",
    },
  });
}
