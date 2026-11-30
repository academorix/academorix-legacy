// The edge Worker (ACA-2088): owns the zone's routes that src/functions/owned.function.ts lists, resolves each
// request's host with the table in src/functions/table.function.ts and hands the request, unchanged, to the app's
// Worker through its service binding. The app sees the original URL, headers and body; nothing is
// read, logged or stored here. Reserved and unknown hosts answer 404 from the edge itself.
// Runbook: apps/academorix/docs/src/internal/runbooks/edge.md.
import {
  type AppKey,
  BINDINGS,
  type EdgeEnv,
  normaliseHost,
  resolveHost,
  TABLES,
} from "./functions/table.function.ts";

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

const notFound = (why: "reserved" | "unknown"): Response =>
  new Response("Not found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, nofollow",
      [EDGE_HEADER]: why,
    },
  });

export function edgeEnv(env: Env): EdgeEnv | null {
  return env.EDGE_ENV === "staging" || env.EDGE_ENV === "production" ? env.EDGE_ENV : null;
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
  const host = normaliseHost(new URL(req.url).hostname);
  const r = resolveHost(host, TABLES[which]);
  if (r.kind === "reserved" || r.kind === "unknown") return notFound(r.kind);
  let key: AppKey = r.app;
  if (
    r.kind === "custom" &&
    env.CUSTOM_HOST_LOOKUP === "sites-resolve" &&
    (await lookup(host, env))
  )
    key = "sites";
  const target = env[BINDINGS[key] as keyof Env] as Fetcher | undefined;
  if (!target || typeof target.fetch !== "function")
    return new Response("Edge misconfigured", { status: 502, headers: { [EDGE_HEADER]: "error" } });
  const res = await target.fetch(req);
  // A WebSocket upgrade (101) can't be re-wrapped; it passes through untouched.
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  out.headers.set(EDGE_HEADER, key);
  return out;
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => handle(req, env),
};
