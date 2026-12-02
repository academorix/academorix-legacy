// The outage page the edge answers while maintenance is on (ACA-2928, src/functions/maintenance.ts): the same
// state page as the unknown-host 404 (src/functions/state-page.function.ts), with a second action, the status
// page's own address. Its words are the `edge.page.outage.*` keys of @academorix/i18n in the fifteen
// languages, bundled at build time (src/functions/edge-pages.generated.ts); the academy-sites Worker's cold-cache
// copy is generated from the same keys. No new wording, no copy kept by hand.
//
// The language: the visitor's first browser language of the fifteen, else English (the console's
// hosts have no language prefix in the path, unlike an academy website): the one helper in
// src/functions/language.function.ts.
import { edgeLang } from "./language.function.ts";
import { outageHtml } from "./state-page.function.ts";

/** The status page: the one place a visitor is sent for news while the console is away. */
export const STATUS_URL = "https://status.academorix.com";

/**
 * Where "Try again" goes: this address's path and query, with any run of leading slashes collapsed
 * to one (a `//host` path would be read as another site; apps/sites/sites/src/functions/outage.function.ts `retryHref`).
 */
export const retryHref = (url: URL): string => `/${url.pathname.replace(/^\/+/, "")}${url.search}`;

/** The whole outage document for a visit to `url` in the visitor's language. */
export function outagePage(url: URL, acceptLanguage: string | null): string {
  return outageHtml({
    lang: edgeLang(acceptLanguage),
    retryHref: retryHref(url),
    status: STATUS_URL,
  });
}
