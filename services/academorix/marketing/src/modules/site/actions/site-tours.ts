import { api, type Header, type Query } from "encore.dev/api";
import { facilities } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hit, hitIp } from "../../../../../../platform/service-kit/rate-limit";
import { sendLimits } from "../../../infra/cache";
import { liveAcademy } from "./site-news.action";

/*
 * The website's data for the virtual tour block (LV9, ACA-1496): the venues an academy shows as a tour on its own
 * website, each a venue model of places only (@academorix/venue `publicTourModel`: the chosen spaces of the published
 * plan, never a schedule link, a gate's note, a fixture's name or, unless the academy chose it, the map pin). No
 * person is ever in a tour.
 *
 *   GET /sites/tours?host=&venue=   PUBLIC: the academy's published tours (one venue with `venue`)
 *
 * Tenant from the host (never from the request), resolved the way every public read of the redesigned site is
 * (`liveAcademy`: a live v2 site open to this visitor). Facilities decides what is shown and holds the gate: with
 * the flag `facilities.venueTour` off for the academy, or no published tour, the list is empty. The tour screen of
 * apps/sites and the open-day block's link to it are not built yet (design first; the link waits for ACA-2673).
 * Rate-limited per IP and per academy.
 */

/** Public reads per visitor IP: a page asks once. */
export const TOURS_IP = { bucket: "site-tours-ip", max: 600, windowMs: 600_000 };
/** Public reads per academy. */
export const TOURS_TENANT = { bucket: "site-tours-tenant", max: 6000, windowMs: 600_000 };

/** A venue id as the website names it (`res_…`). */
const VENUE_ID = /^res_[A-Za-z0-9]{1,64}$/;

export interface PublicVenueTour {
  venueId: string;
  name: string;
  /** A `VenueModel` of @academorix/venue: places only. */
  model: unknown;
}

/**
 * `GET /sites/tours?host=&venue=` — PUBLIC on purpose: the academy's published venue tours. `not_found` (the same for
 * every miss) for an unknown host or a site that is not live on the redesigned renderer; an empty list while the
 * academy shows no tour (the flag off, nothing published, or `venue` not one of its tours).
 */
export const publicSiteTours = api(
  { expose: true, auth: false, method: "GET", path: "/sites/tours", sensitive: true },
  async (req: {
    host: Query<"host">;
    venue?: Query<"venue">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<{ tours: PublicVenueTour[] }> =>
    guard(async () => {
      await hitIp(sendLimits, TOURS_IP);
      const host = (req.host ?? "").slice(0, 253);
      const live = host ? await liveAcademy(host, req.siteAccess?.slice(0, 80)) : null;
      if (!live) throw coded.notFound("marketing_site_not_found", "site not found");
      await hit(sendLimits, TOURS_TENANT, live.tenantId);
      const venue = req.venue?.slice(0, 80);
      if (venue !== undefined && venue !== "" && !VENUE_ID.test(venue)) return { tours: [] };
      const { tours } = await facilities.siteVenueTours({
        tenantId: live.tenantId,
        ...(venue ? { venueId: venue } : {}),
      });
      return {
        tours: tours.map((t) => ({ venueId: t.venueId, name: t.name, model: t.model })),
      };
    }),
);
