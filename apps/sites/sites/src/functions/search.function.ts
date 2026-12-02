import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import {
  cleanSearchQuery,
  isSiteSearchResult,
  searchSite,
  type PublicSiteDocument,
  type SiteLocale,
  type SiteSearchResult,
} from "@academorix/domain";
import { headers } from "next/headers";

import { requestAccess } from "./site.function";

/**
 * The academy site's search (ACA-2482): `GET /sites/search?host=&q=&locale=`, the public endpoint
 * of services/academorix/marketing (site-search.ts). The host is the only thing that names the academy;
 * the endpoint reads the live published document after its visibility check. Never cached here
 * (`no-store`), nothing logged (the query included). An outage or a refusal is `null`: the page
 * then says the search is not available, never a 500.
 *
 * Without an API (`next dev` on the fixtures) the same domain search runs over the document this
 * request already serves, so the page behaves the same.
 */
export async function getSiteSearch(o: {
  host: string | null;
  query: string;
  locale: SiteLocale;
  /** The document this request serves (the fixtures' stand-in for the endpoint). */
  doc: PublicSiteDocument;
}): Promise<SiteSearchResult | null> {
  const q = cleanSearchQuery(o.query);
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") return searchSite(o.doc, q, o.locale);
  if (!o.host) return null;
  // Per visitor IP, like resolve (lib/site.ts): the edge-set address, trusted by the API only with
  // this Worker's proof (`EDGE_WORKER_SHARED_SECRET`); without it the API limits by the Worker's own.
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  const proof = process.env.EDGE_WORKER_SHARED_SECRET;
  // A password-mode site's visitor: their access value, checked by the API (lib/site-access.ts).
  const access = await requestAccess();
  const params = new URLSearchParams({ host: o.host, q, locale: o.locale });
  try {
    const res = await fetch(`${mode.baseURL}/sites/search?${params.toString()}`, {
      headers: {
        ...(ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : {}),
        ...(access ? { "X-Site-Access": access } : {}),
      },
      // A redirect must never carry the proof header or the access value to another host.
      redirect: "manual",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return isSiteSearchResult(body) ? body : null;
  } catch {
    return null;
  }
}
