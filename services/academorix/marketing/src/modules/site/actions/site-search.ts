import {
  SITE_LOCALES,
  cleanSearchQuery,
  searchSite,
  type SiteLocale,
  type SiteSearchResult,
} from "@academorix/domain";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hit, hitIp } from "../../../../../../platform/service-kit/rate-limit";
import { sendLimits } from "../../../infra/cache";
import { publicSite } from "./site.action";

/*
 * The academy website's search (ACA-2482): `GET /sites/search?host=&q=&locale=`, PUBLIC on purpose,
 * for the results page `/search` of apps/sites and the site's WebSite SearchAction.
 *
 * The academy comes from the host only (its slug host or a verified website domain, resolved by
 * tenancy inside `publicSite`), never from the request: there is no tenant parameter, and anything
 * else a caller sends is ignored. It reads exactly what `/sites/resolve` serves, the live published
 * document after its visibility check (coming soon, maintenance and a password without the
 * visitor's access value are misses), so a draft, an unpublished page or a hidden section is never
 * searched. The search itself is domain `searchSite`: an allow-list of the academy's own words per
 * section, never contact details, quotes, pictures or anything about a person, so a hit is a page's
 * path, title and a short extract. Nothing is stored and nothing is logged (the query included).
 *
 * Rate-limited like the other public site reads: per visitor address (the Worker's proven
 * address) and per academy.
 */

export const SEARCH_IP = { bucket: "site-search-ip", max: 300, windowMs: 600_000 };
export const SEARCH_TENANT = { bucket: "site-search-tenant", max: 3000, windowMs: 600_000 };

/** What `GET /sites/search` answers: the matching pages, the language read, the total. */
export type SiteSearchWire = SiteSearchResult;

/** The site language a query parameter names, or null. */
const localeOf = (v: string | undefined): SiteLocale | null =>
  SITE_LOCALES.find((l) => l === v) ?? null;

export const siteSearch = api(
  { expose: true, auth: false, method: "GET", path: "/sites/search", sensitive: true },
  async (req: {
    host: Query<"host">;
    /** The visitor's words (at most `SITE_SEARCH_LIMITS.query` characters are read). */
    q?: Query<"q">;
    /** The visited language; a language the site doesn't publish reads the default one. */
    locale?: Query<"locale">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<SiteSearchWire> =>
    guard(async () => {
      await hitIp(sendLimits, SEARCH_IP);
      const host = (req.host ?? "").slice(0, 253);
      // The tenant is the one this host resolves to (or none): never client input.
      const live = host ? await publicSite(host, true, req.siteAccess?.slice(0, 80)) : null;
      if (!live) throw coded.notFound("marketing_site_not_found", "site not found");
      // Per academy: its one canonical host stands for it (the tenant id never leaves `publicSite`).
      await hit(sendLimits, SEARCH_TENANT, live.primaryHost);
      return searchSite(live.site, cleanSearchQuery(req.q), localeOf(req.locale));
    }),
);
