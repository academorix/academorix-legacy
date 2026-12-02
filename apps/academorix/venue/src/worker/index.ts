import {
  cacheControlFor,
  PAGE_PATH,
  planFor,
  REVALIDATE_CACHE,
} from "../functions/worker-route.function.ts";

/*
 * Venue's own Worker, `academorix-venue` (ADR 0079 decision 2). It has no route, no custom domain and no address of
 * its own: the console Worker forwards `/venue` and `/venue/*` to it through the service binding `VENUE`, wraps the
 * answer in the headers of ADR 0014 section 9 (`secured()`), and keeps the session, the tenant hint and the API proxy
 * for itself. So this Worker only serves the static build that sits under `/venue/` in its assets:
 *
 *   a file of the build        -> that file (hashed `assets/` for a year, the rest revalidated)
 *   any other address, no file -> the page shell `/venue/index.html` (the router reads the path)
 *   a missing file             -> 404 (a stale hashed chunk must never answer with the page; chunk-reload handles it)
 *   anything but GET and HEAD  -> 405
 *   anything outside `/venue`  -> 404
 *
 * It reads no cookie, no header and no query, calls no API and holds no secret or variable.
 */

/** The one binding: the static assets of the build (`wrangler.jsonc`, `assets`). */
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
}

const plain = (status: number, headers: Record<string, string> = {}): Response =>
  new Response(status === 404 ? "Not found" : "Method not allowed", {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": REVALIDATE_CACHE,
      ...headers,
    },
  });

/** The asset's answer with this build's cache rule for `pathname`; errors and redirects keep theirs. */
function cached(pathname: string, res: Response): Response {
  if (!res.ok) return res;
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", cacheControlFor(pathname));
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const plan = planFor(req.method, url.pathname);
    if (plan.kind === "refuse")
      return plain(plan.status, plan.status === 405 ? { Allow: "GET, HEAD" } : {});
    const file = await env.ASSETS.fetch(req);
    if (file.status !== 404) return cached(plan.pathname, file);
    if (!plan.fallback) return plain(404);
    const page = await env.ASSETS.fetch(new Request(new URL(PAGE_PATH, url), req));
    return page.ok ? cached(PAGE_PATH, page) : plain(404);
  },
};
