// The edge Worker (ACA-2088): owns the zone's routes that src/functions/owned.function.ts lists, resolves each
// request's host with the table in src/functions/table.function.ts and hands the request, unchanged, to the app's
// Worker through its service binding. The app sees the original URL, headers and body; nothing is
// read, logged or stored here. Reserved and unknown hosts answer 404 from the edge itself.
// Runbook: apps/academorix/docs/src/internal/runbooks/edge.md.
//
// What the edge answers itself: a branded 404 page for a host nobody serves (unknown, reserved, or one
// that stays out of the edge: api., downloads., assets., investors.), never the console; the same page
// for a host whose app has no service binding in this environment; a permanent redirect (docs. → help.);
// and the academy-host rule for X-Tenant-Hint (below). While maintenance is on (ACA-2928,
// src/maintenance.ts) the console's, Ops' and Oversight's hosts answer the outage page (src/outage.ts),
// a 503 that is never cached or indexed; a cron every minute switches it on after 3 failed API health
// checks in a row and off at the first healthy one. On the same hosts the edge answers the status file
// itself (ACA-2938, src/status.ts): `GET /_status.json`, the status page's public feed reduced to one
// small answer for the incident banner, read from KV, so it answers while the API is down and while
// maintenance is on; the same cron reads the feed.
import {
  effective,
  type MaintenanceKv,
  opsPassThrough,
  readMaintenance,
  runMaintenanceCron,
  switchedHost,
} from "./functions/maintenance.ts";
import { outagePage } from "./functions/outage.ts";
import { isStatusRequest, runStatusCron, statusResponse } from "./functions/status.ts";
import {
  type AppKey,
  type EdgeEnv,
  normaliseHost,
  resolveHost,
  TABLES,
} from "./functions/table.function.ts";
import { edgeLang } from "./functions/language.function.ts";
import { notFoundHtml } from "./functions/state-page.function.ts";

/** A service binding (Cloudflare `Fetcher`); only `fetch` is used. */
export interface Fetcher {
  fetch(req: Request): Promise<Response>;
}

export interface Env {
  /** Which table this Worker reads: "staging" | "production" (wrangler.jsonc `vars`). */
  EDGE_ENV?: string;
  /** "sites-resolve" turns on the website custom-domain lookup; anything else = off. */
  CUSTOM_HOST_LOOKUP?: string;
  /** The API the lookup asks (wrangler.jsonc `vars`; not a secret). */
  API_ORIGIN?: string;
  CONSOLE?: Fetcher;
  DOCS?: Fetcher;
  OPS?: Fetcher;
  WEB?: Fetcher;
  SITES?: Fetcher;
  OVERSIGHT?: Fetcher;
  PITCH?: Fetcher;
  /**
   * The maintenance switch (ACA-2928): a KV namespace shared with the Ops Worker. Absent = off (a
   * Worker deployed without it never switches anything).
   */
  MAINTENANCE?: MaintenanceKv;
  /**
   * The status page's public feed (ACA-2938, wrangler.jsonc `vars`; not a secret, no token). The cron
   * reads it into the status file (src/status.ts). Absent = `https://status.academorix.com/feed.rss`.
   */
  STATUS_FEED_URL?: string;
}

/**
 * The service binding of an app in this environment, or null when the Worker has none (wrangler.jsonc
 * `services` does not list it, or the binding is not a Fetcher). One entry per app of the table
 * (AppKey), so a new app fails to compile until it is listed here, with its BINDINGS name in table.ts.
 */
export function bindingOf(env: Env, key: AppKey): Fetcher | null {
  const fetchers: Readonly<Record<AppKey, Fetcher | undefined>> = {
    console: env.CONSOLE,
    docs: env.DOCS,
    ops: env.OPS,
    web: env.WEB,
    sites: env.SITES,
    oversight: env.OVERSIGHT,
    pitch: env.PITCH,
  };
  const target = fetchers[key];
  return target && typeof target.fetch === "function" ? target : null;
}

/** Response header naming the app the edge handed the request to (the post-move check reads it). */
export const EDGE_HEADER = "X-Academorix-Edge";

/** Is `host` a verified website custom domain? Injected so tests never reach the network. */
export type CustomHostLookup = (host: string, env: Env) => Promise<boolean>;

/**
 * Today every academy domain reaches the console (its `*\/*` route) and website custom domains are
 * off (ADR-0021, review S2). With `CUSTOM_HOST_LOOKUP=sites-resolve` the edge asks the public
 * `GET /sites/resolve?host=` (cached 5 minutes): a 200 means a verified, live website domain, so
 * the sites Worker serves it; anything else, or any failure, keeps the console.
 */
export const sitesResolveLookup: CustomHostLookup = async (host, env) => {
  if (!env.API_ORIGIN) return false;
  try {
    const res = await fetch(
      `${env.API_ORIGIN.replace(/\/+$/, "")}/sites/resolve?host=${encodeURIComponent(host)}`,
      {
        cf: { cacheTtl: 300, cacheEverything: true },
        signal: AbortSignal.timeout(1500),
      } as RequestInit,
    );
    return res.status === 200;
  } catch {
    return false;
  }
};

/** Headers of the pages the edge draws itself (the 404 and the 301): the ADR 0014 §9 set. */
export const EDGE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

/** The branded 404 page (src/functions/state-page.function.ts) in the visitor's language (one of the fifteen). */
const notFound = (req: Request, why: "reserved" | "unknown" | "excluded"): Response =>
  new Response(notFoundHtml(edgeLang(req.headers.get("Accept-Language"))), {
    status: 404,
    headers: {
      ...EDGE_SECURITY_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      Vary: "Accept-Language",
      "X-Robots-Tag": "noindex, nofollow",
      [EDGE_HEADER]: why,
    },
  });

/**
 * The outage page while maintenance is on (ACA-2928): 503 with Retry-After, never stored by a cache
 * or a browser, never indexed, no script, cookie or third-party file (the CSP allows inline style
 * only). HEAD gets the headers alone.
 */
export const outageResponse = (req: Request, url: URL): Response =>
  new Response(req.method === "HEAD" ? null : outagePage(url, req.headers.get("Accept-Language")), {
    status: 503,
    headers: {
      ...EDGE_SECURITY_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "60",
      Vary: "Accept-Language",
      "X-Robots-Tag": "noindex, nofollow",
      [EDGE_HEADER]: "maintenance",
    },
  });

/** A permanent redirect to the same path and query on `host` (docs. → help.). */
const redirectTo = (host: string, url: URL): Response =>
  new Response(null, {
    status: 301,
    headers: {
      ...EDGE_SECURITY_HEADERS,
      Location: `https://${host}${url.pathname}${url.search}`,
      "Cache-Control": "public, max-age=300",
      [EDGE_HEADER]: "redirect",
    },
  });

/**
 * ADR 0014 §5: an academy host's page sends `X-Tenant-Hint: <public tenant id>` on its API calls,
 * and the server takes it only for a tenant the caller belongs to. The edge never makes a hint up
 * (the id comes from the API's Bootstrap Config; the edge knows a slug at most, and the console's
 * same-origin `/api` proxy forwards the page's own header, so overwriting it would break the per-tab
 * academy). What it does: the header the visitor sent is handed on ONLY to the console on an academy
 * host (an `<slug>.academorix.com` host or an academy's own domain), and dropped on every other
 * host (landing, help, ops, pitch, sites, the console's own hosts), where no academy is chosen.
 */
export const TENANT_HINT_HEADER = "X-Tenant-Hint";

export function edgeEnv(env: Env): EdgeEnv | null {
  return env.EDGE_ENV === "staging" || env.EDGE_ENV === "production" ? env.EDGE_ENV : null;
}

/** The request without the visitor's X-Tenant-Hint; everything else unchanged. */
function withoutHint(req: Request): Request {
  const headers = new Headers(req.headers);
  headers.delete(TENANT_HINT_HEADER);
  return new Request(req, { headers });
}

export async function handle(
  req: Request,
  env: Env,
  lookup: CustomHostLookup = sitesResolveLookup,
): Promise<Response> {
  const which = edgeEnv(env);
  // Fail closed: a Worker without its environment never guesses a table.
  if (!which)
    return new Response("Edge misconfigured", { status: 500, headers: { [EDGE_HEADER]: "error" } });
  const url = new URL(req.url);
  const host = normaliseHost(url.hostname);
  const r = resolveHost(host, TABLES[which]);
  if (r.kind === "reserved" || r.kind === "unknown" || r.kind === "excluded")
    return notFound(req, r.kind);
  if (r.kind === "redirect") return redirectTo(r.to, url);
  let key: AppKey = r.app;
  if (
    r.kind === "custom" &&
    env.CUSTOM_HOST_LOOKUP === "sites-resolve" &&
    (await lookup(host, env))
  )
    key = "sites";
  // ACA-2938: the status file, on the hosts that switch. Before the maintenance check and the
  // binding: it is the edge's own answer, so it keeps answering while maintenance is on and while
  // the API or the app's Worker is down.
  if (switchedHost(host, r, key) && isStatusRequest(req, url))
    return statusResponse(req, env, Date.now(), EDGE_SECURITY_HEADERS, EDGE_HEADER);
  // ACA-2928: maintenance. Checked before the binding, so a switched host never reaches its app;
  // Ops keeps the pages an operator needs to turn it off (src/maintenance.ts `opsPassThrough`).
  if (
    switchedHost(host, r, key) &&
    !(key === "ops" && opsPassThrough(url.pathname)) &&
    effective(await readMaintenance(env.MAINTENANCE, Date.now()), Date.now()).on
  )
    return outageResponse(req, url);
  // ACA-2088: an app whose Worker is not bound in this environment (Oversight's staging Worker does
  // not exist yet, production has no Oversight) answers the branded 404, exactly like a host nobody
  // serves. It never throws, never answers a 5xx and is never another app or the console.
  const target = bindingOf(env, key);
  if (!target) return notFound(req, "unknown");
  const academyHost = key === "console" && (r.kind === "slug" || r.kind === "custom");
  const forwarded = !academyHost && req.headers.has(TENANT_HINT_HEADER) ? withoutHint(req) : req;
  const res = await target.fetch(forwarded);
  // A WebSocket upgrade (101) can't be re-wrapped; it passes through untouched.
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  out.headers.set(EDGE_HEADER, key);
  return out;
}

/** The part of the scheduled event's context the cron uses. */
interface WaitUntil {
  waitUntil(p: Promise<unknown>): void;
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => handle(req, env),
  // ACA-2928: every minute (wrangler.jsonc `triggers`), the API health check behind automatic maintenance.
  // ACA-2938: the same minute, the status page's feed into the status file. Two separate jobs: one
  // failing never stops the other.
  scheduled: (_event: unknown, env: Env, ctx: WaitUntil): void => {
    ctx.waitUntil(runMaintenanceCron(env, Date.now()));
    ctx.waitUntil(runStatusCron(env, Date.now()).catch(() => null));
  },
};
