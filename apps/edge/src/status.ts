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
// Runbook: docs/runbooks/incident.md, "Status in the product".

import type { MaintenanceKv } from "./maintenance.ts";
import {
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
  const file = servedStatus(await readStatus(env.MAINTENANCE, now), now);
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
