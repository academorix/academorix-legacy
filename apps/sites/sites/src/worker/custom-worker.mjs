// The Worker entry of the academy sites (wrangler.jsonc `main`, every environment): OpenNext's
// generated worker behind one edge step (ADR-0021 §4).
//   in   the visitor's Cookie / Authorization are dropped before the app runs (src/functions/edge-request.function.ts)
//   out  no Set-Cookie; CSP, HSTS, nosniff on every answer; X-Robots-Tag: noindex outside
//        production (security-headers.mjs); the form paths' CSP also allows the security
//        check's script and frame (challenges.cloudflare.com), every other path keeps the policy
//   503  a page the app could not draw (the API is unreachable and no copy is held) is answered with
//        the outage page (src/functions/outage.function.ts), never an empty 500
//   404  a page that isn't there is answered with the not-found view rendered on the server
//        (Next alone sends an empty document for `notFound()` and draws it in the browser)
//   nosite a host with no published academy site (unknown or unpublished: the view misses too) is
//        answered with the neutral Academorix not-found page (src/functions/no-site.function.ts): 404, lang and dir
//        set, light and dark, the same bytes for every such host, drawn as the Worker's state page
//        with the brand set's `academy` drawing (src/functions/state-page.function.ts), never Next's bare 404
//   preview  `/~preview/<token>/…` (the Website editor's draft, plan sites-builder §10) takes its
//        own branch: the same edge rules and headers, then the R1 exception on a 200 only
//        (src/functions/preview.function.ts); a miss is a plain 404.
//   rsc    a soft navigation or prefetch of the App Router's client (`RSC: 1`, `?_rsc=`) is the page
//        in another format and follows the page's rules (src/functions/edge-request.function.ts `asRscAnswer`): the full
//        `Vary`, never shared (`private, no-store`), and a miss, redirect or outage is an empty HTML
//        answer so the client loads the address itself (a hard navigation draws the 404 view or the
//        outage page). The credentials are dropped like any request's.
//   embed  `/~embed/<widget>` (the embeddable widgets, study 03) takes its own branch the same way:
//        the edge rules and headers, then the embed exception on a 200 only (src/functions/embed.function.ts): framable
//        by the embedding page's one origin when it is on the publishable key's allowed sites (as
//        the API answers them, remembered a minute per host and key), the console's origin (the
//        set-up preview) or the local test page; unframable on any miss. A render with a key is
//        counted on the embedding site after the answer (nothing about the visitor), as a filter
//        when one of the frame's own filter chips asked for it (`by=filter`); a press on a
//        booking button is counted by the `/~embed/go` route on its way to the academy's page.
//        Every other path is answered as before.
//   case   a language code written in another case (`/zh-hans`, `/PT-BR`) answers 308 to the exact
//        code (src/functions/edge-request.function.ts `canonicalLocaleRedirect`), query kept, before anything else.
//   access  `POST /~site-access` (a password-mode site's holding page, src/functions/site-access.function.ts) is answered
//        here, never by the app: the password goes to the API, a right one sets the site's one access
//        cookie (the only Set-Cookie an academy site sends) and goes back to the page. On every
//        other request only that cookie's value travels on to the app, in an internal header the
//        Worker sets itself; the API checks it on every read (the Worker decides nothing).
//   body   every request body (any method but GET / HEAD, any content type: the forms' posts, the
//        password form, the purge) is counted as it streams and refused with 413 past the cap
//        (src/functions/edge-request.function.ts `withBodyCap`), a chunked body with no length included; the password
//        form holds its own smaller cap (src/functions/site-access.function.ts).
// `.open-next/worker.js` is written by `opennextjs-cloudflare build`; scripts/check-worker-entry.mjs
// fails the build when this file is not the entry.
import openNext from "../../.open-next/worker.js";
import {
  asNotFound,
  asRscAnswer,
  canonicalLocaleRedirect,
  isNotFoundViewPath,
  isRscRequest,
  notFoundViewRequest,
  tooLarge,
  withBodyCap,
  withSiteAccess,
  withoutCredentials,
  withoutSetCookie,
} from "../functions/edge-request.function.ts";
import {
  accessCache,
  apiAccess,
  edgeOf,
  embedEventOf,
  embedKeyOf,
  embedWidgetOf,
  isEmbedPath,
  refererOrigin,
  reportEmbedView,
  withEmbedHeaders,
} from "../functions/embed.function.ts";
import { noSiteResponse } from "../functions/no-site.function.ts";
import { isPageRequest, outageResponse } from "../functions/outage.function.ts";
import {
  isConsoleOrigin,
  isPreviewPath,
  withPreviewHeaders,
} from "../functions/preview.function.ts";
import { handleSiteAccess, isSiteAccessPath } from "../functions/site-access.function.ts";
import { withResponseHeaders } from "../functions/security-headers.function.mjs";

// OpenNext's Durable Objects (queue, tag cache, purge) must be exported by the entry module.
export * from "../../.open-next/worker.js";

/** Publishable keys' allowed sites, per site host and key, for a minute (per isolate). */
let keyAccess = null;
const accessFor = (env, host, key, edge) => {
  keyAccess ??= accessCache((h, k, e) => apiAccess(env.ACADEMORIX_API_URL)(h, k, e));
  return keyAccess(host, key, edge);
};

export default {
  async fetch(incoming, env, ctx) {
    // Every body is counted as it streams, before anything reads it: past the cap (a chunked body
    // with no length included) the answer is 413 and nothing downstream sees it.
    const arrived = await withBodyCap(incoming).catch(() => null);
    if (!arrived)
      return withResponseHeaders(
        tooLarge(),
        env.ACADEMORIX_APP_ENV,
        new URL(incoming.url).pathname,
      );
    // The request as the rest of this entry handles it: as it arrived, plus the site's own access
    // value (a password-mode site, src/functions/site-access.function.ts) in the internal header the Worker alone sets.
    // The Cookie itself still goes in `withoutCredentials` below, like every credential.
    const request = withSiteAccess(arrived);
    // One fetch for every path, always through the credential-stripping wrapper.
    const path = new URL(request.url).pathname;
    // A language code in another case (`/zh-hans`, `/PT-BR`) moves permanently to its exact code,
    // for every path (a page, a preview, a widget frame), before the app runs.
    const moved = canonicalLocaleRedirect(request);
    if (moved) return withResponseHeaders(moved, env.ACADEMORIX_APP_ENV, path);
    // The password form of a password-mode site: answered here; its 303 may set the access cookie.
    if (isSiteAccessPath(path))
      return withResponseHeaders(
        await handleSiteAccess(arrived, env).catch(() => new Response(null, { status: 500 })),
        env.ACADEMORIX_APP_ENV,
        path,
      );
    const served = openNext.fetch(withoutCredentials(request), env, ctx);
    let res = await served.catch(() => new Response(null, { status: 500 }));
    // Soft navigation (the client's data request for a page): see the header. Before the steps
    // below, which draw documents.
    if (isRscRequest(request) && isPageRequest(request)) {
      if (isNotFoundViewPath(path)) res = new Response(null, { status: 404 });
      return withResponseHeaders(withoutSetCookie(asRscAnswer(res)), env.ACADEMORIX_APP_ENV, path);
    }
    // The API can not be reached and nothing is held to draw the site with (cold cache): a page a
    // person asked for gets the outage page, a 503 with the catalogue's last good words or the
    // minimal copy shipped in the build (src/functions/outage.function.ts), never an empty 500.
    if (res.status >= 500 && isPageRequest(request) && !isPreviewPath(path) && !isEmbedPath(path))
      res = outageResponse(request);
    // The editor's preview (R1): no not-found view (that would draw the published site; an unknown
    // or ended token is a plain 404), then the exception headers on a 200 only (src/functions/preview.function.ts).
    // The token is in the path only; nothing here logs it.
    if (isPreviewPath(path))
      return withPreviewHeaders(
        withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV, path),
        env.ACADEMORIX_APP_ENV,
      );
    // A widget frame (src/functions/embed.function.ts): the same edge rules and headers, no not-found view (a widget
    // that is off or unknown is a plain 404), then the embed exception on a 200 only: framable by
    // the embedding page's one origin when the key's allowed sites, the console origin or
    // SITES_EMBED_FRAMING allow it, else `frame-ancestors 'none'` as today. The key is read
    // from the address only; nothing here logs it.
    if (isEmbedPath(path)) {
      const url = new URL(request.url);
      const key = embedKeyOf(url.searchParams);
      const out = await withEmbedHeaders(
        withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV, path),
        env.SITES_EMBED_FRAMING,
        {
          access:
            key && res.status === 200
              ? await accessFor(env, url.hostname, key, edgeOf(request, env))
              : null,
          console: (origin) => isConsoleOrigin(origin, env.ACADEMORIX_APP_ENV),
        },
      );
      const parent = refererOrigin(request.headers.get("referer"));
      const widget = embedWidgetOf(path);
      if (key && parent && widget && res.status === 200)
        ctx.waitUntil(
          reportEmbedView(
            env.ACADEMORIX_API_URL,
            {
              host: url.hostname,
              key,
              widget,
              parent,
              event: embedEventOf(url.searchParams),
            },
            undefined,
            edgeOf(request, env),
          ),
        );
      return out;
    }
    if (res.status === 404) {
      const view = notFoundViewRequest(request);
      if (view) {
        const drawn = await openNext.fetch(view, env, ctx).catch(() => null);
        // The view misses too: the host has no published site (unknown or unpublished alike, one
        // uniform answer), so the neutral Academorix page (src/functions/no-site.function.ts), never Next's bare 404.
        // An outage (no answer or a 5xx) keeps the plain answer, as before.
        res = drawn?.status === 404 ? noSiteResponse(request) : asNotFound(res, drawn);
      } else if (
        isNotFoundViewPath(path) &&
        (request.method === "GET" || request.method === "HEAD")
      ) {
        // A direct visit to the view's own address on a host with no published site.
        res = noSiteResponse(request);
      }
    } else if (res.status === 200 && isNotFoundViewPath(path)) {
      // The view's own address is not a page: a direct visit is a 404 as well.
      res = new Response(res.body, { status: 404, headers: res.headers });
    }
    return withResponseHeaders(withoutSetCookie(res), env.ACADEMORIX_APP_ENV, path);
  },
};
